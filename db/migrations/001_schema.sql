-- Extensions (all supported on Neon)
CREATE EXTENSION IF NOT EXISTS pg_trgm;        -- trigram similarity + GIN indexes
CREATE EXTENSION IF NOT EXISTS unaccent;       -- strip French accents for matching keys
CREATE EXTENSION IF NOT EXISTS fuzzystrmatch;  -- levenshtein / dmetaphone, optional tie-breaker

-- Immutable wrapper so unaccent can be used in generated columns and indexes
CREATE OR REPLACE FUNCTION immutable_unaccent(text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE AS
$$ SELECT public.unaccent('public.unaccent'::regdictionary, $1) $$;

-- ---------------------------------------------------------------- master_address
CREATE TABLE master_address (
  master_id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  country               char(2) NOT NULL CHECK (country IN ('CA','US')),
  unit                  text,                 -- unit identifier only, e.g. '101', 'BSMT', '4B'
  street_number         text   NOT NULL,      -- text: keeps '21-13' (Queens) and '10A'
  street_number_suffix  text,
  street_name           text   NOT NULL,      -- standardized, uppercase, accents kept for display
  street_type           text,                 -- standardized abbreviation: ST, AVE, RUE, BOUL
  street_direction      text,                 -- N, S, E, W, NE ...
  city                  text   NOT NULL,      -- canonical city group: TORONTO, RICHMOND HILL, MONTREAL...
  municipality_raw      text,                 -- mailing municipality as published: NORTH YORK, WESTMOUNT
  province_state        char(2) NOT NULL,
  postal_code           text,                 -- full: 'M4A2X9' or '11354' (stored without spaces)
  postal_area           text,                 -- CA: FSA (3 chars); US: ZIP5
  full_address          text   NOT NULL,      -- display string
  street_key            text   NOT NULL,      -- unaccented 'street_number street_name' (fallback blocking)
  match_key             text   NOT NULL,      -- unaccented full normalized string (trigram scoring)
  latitude              double precision,
  longitude             double precision,
  origin                text   NOT NULL CHECK (origin IN ('seed','verification')),  -- 'manual' removed: no master from parsed input (D-010)
  seed_source           text,                 -- statcan_nar_2026_06 | nyc_addresspoint | lacounty_cams | cook_county_address_points
  seed_source_id        text,                 -- ADDR_GUID / addresspointid / OBJECTID
  verification_provider text,
  status                text   NOT NULL DEFAULT 'active' CHECK (status IN ('active','retired','merged')),
  merged_into_id        uuid REFERENCES master_address(master_id),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT master_seed_src_uq UNIQUE (seed_source, seed_source_id)
);
CREATE INDEX ma_postal_idx        ON master_address (postal_code);
CREATE INDEX ma_postal_area_idx   ON master_address (postal_area);
CREATE INDEX ma_city_idx          ON master_address (country, city);
CREATE INDEX ma_prov_number_idx   ON master_address (province_state, street_number);
CREATE INDEX ma_unit_key_idx      ON master_address (coalesce(unit,''), match_key);
CREATE INDEX ma_street_key_trgm   ON master_address USING gin (street_key gin_trgm_ops);
CREATE INDEX ma_match_key_trgm    ON master_address USING gin (match_key gin_trgm_ops);

-- ---------------------------------------------------------------- dirty_batch (before dirty_record)
CREATE TABLE dirty_batch (
  dirty_batch_id  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name            text NOT NULL,
  seed            bigint NOT NULL,           -- RNG seed: same seed + same masters = same output
  target_volume   integer NOT NULL CHECK (target_volume BETWEEN 1 AND 10000),
  mix             jsonb NOT NULL,            -- mutation type -> share
  generator_version text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE dirty_record (
  dirty_record_id     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dirty_batch_id      uuid NOT NULL REFERENCES dirty_batch(dirty_batch_id) ON DELETE CASCADE,
  seq                 integer NOT NULL,
  dirty_text          text NOT NULL,
  expected_master_id  uuid REFERENCES master_address(master_id),  -- NULL when is_fake
  is_fake             boolean NOT NULL DEFAULT false,
  mutation_types      text[] NOT NULL,       -- e.g. {abbrev_swap, alias_city}
  expected_outcome    text NOT NULL CHECK (expected_outcome IN
                        ('link_existing','review_or_link','verification_or_new','no_master')),
  notes               text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (dirty_batch_id, seq),
  CHECK ((is_fake AND expected_master_id IS NULL) OR (NOT is_fake AND expected_master_id IS NOT NULL))
);

-- ---------------------------------------------------------------- source_address (crosswalk)
CREATE TABLE source_address (
  source_id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  raw_input             text NOT NULL,
  input_channel         text NOT NULL CHECK (input_channel IN ('ui','api','batch_csv','evaluation')),
  batch_ref             text,                -- upload file name or dirty batch name
  dirty_record_id       uuid REFERENCES dirty_record(dirty_record_id),  -- set only for evaluation runs
  normalized_text       text,
  p_unit                text,
  p_street_number       text,
  p_street_number_suffix text,
  p_street_name         text,
  p_street_type         text,
  p_street_direction    text,
  p_city                text,
  p_province_state      text,
  p_postal_code         text,
  p_country             char(2),
  parser_notes          jsonb,               -- dropped noise ('ATTN'), ambiguous tokens
  master_id             uuid REFERENCES master_address(master_id),   -- final link (NULL if none)
  score                 numeric(5,4) CHECK (score BETWEEN 0 AND 1),
  band                  text CHECK (band IN ('strong','middle','low')),
  blocking_layer        text CHECK (blocking_layer IN ('postal','fsa','city_alias','province_fallback','none')),
  match_method          text CHECK (match_method IN
                          ('auto_strong','review_approved','verification_new',
                           'verification_linked','verification_failed','manual')),
  decision              text NOT NULL DEFAULT 'pending' CHECK (decision IN
                          ('pending','linked','in_review','new_master','unresolved')),
  verification_provider text,
  verification_status   text CHECK (verification_status IN ('not_called','verified','partial','not_found','error','skipped_budget','stub')),
  verification_response jsonb,
  created_at            timestamptz NOT NULL DEFAULT now(),
  decided_at            timestamptz
);
CREATE INDEX sa_master_idx  ON source_address (master_id);
CREATE INDEX sa_created_idx ON source_address (created_at DESC);
CREATE INDEX sa_dirty_idx   ON source_address (dirty_record_id);

-- ---------------------------------------------------------------- match_candidate
CREATE TABLE match_candidate (
  source_id        uuid NOT NULL REFERENCES source_address(source_id) ON DELETE CASCADE,
  master_id        uuid NOT NULL REFERENCES master_address(master_id),
  rank             smallint NOT NULL,
  total_score      numeric(5,4) NOT NULL,
  blocking_layer   text NOT NULL,
  component_scores jsonb NOT NULL,   -- {"street_number":1,"street_name":0.86,"unit":1,"postal_code":1,"city":0.5,...}
  PRIMARY KEY (source_id, master_id)
);

-- ---------------------------------------------------------------- review_queue
CREATE TABLE review_queue (
  review_id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id           uuid NOT NULL UNIQUE REFERENCES source_address(source_id) ON DELETE CASCADE,
  suggested_master_id uuid REFERENCES master_address(master_id),
  score               numeric(5,4),
  status              text NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending','approved','rejected_to_verification')),
  resolved_master_id  uuid REFERENCES master_address(master_id),
  reviewer_note       text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  resolved_at         timestamptz
);
CREATE INDEX rq_status_idx ON review_queue (status, created_at);

-- ---------------------------------------------------------------- city_alias
CREATE TABLE city_alias (
  city_alias_id   serial PRIMARY KEY,
  alias_name      text NOT NULL,       -- normalized uppercase, unaccented: 'OAK RIDGES', 'NORTH YORK'
  canonical_city  text NOT NULL,       -- city group: 'RICHMOND HILL', 'TORONTO', 'NEW YORK CITY'
  province_state  char(2) NOT NULL,
  country         char(2) NOT NULL CHECK (country IN ('CA','US')),
  alias_kind      text NOT NULL CHECK (alias_kind IN
                    ('canonical','former_municipality','community','borough','neighbourhood','postal_city')),
  notes           text,
  UNIQUE (alias_name, province_state, country)
);

-- ---------------------------------------------------------------- abbreviation
CREATE TABLE abbreviation (
  abbreviation_id serial PRIMARY KEY,
  category        text NOT NULL CHECK (category IN
                    ('street_type','directional','unit_designator','province_state','country')),
  variant         text NOT NULL,       -- 'STREET', 'ST.', 'STR'
  canonical       text NOT NULL,       -- 'ST'
  language        text NOT NULL DEFAULT 'en' CHECK (language IN ('en','fr','both')),
  standard        text NOT NULL CHECK (standard IN ('canada_post','usps','both')),
  position_hint   text CHECK (position_hint IN ('before_name','after_name','either')),  -- French types go before
  UNIQUE (category, variant, language)
);

CREATE TABLE evaluation_run (
  evaluation_run_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dirty_batch_id    uuid NOT NULL REFERENCES dirty_batch(dirty_batch_id),
  strong_threshold  numeric(5,4) NOT NULL,
  middle_threshold  numeric(5,4) NOT NULL,
  weights           jsonb NOT NULL,
  verification_mode text NOT NULL DEFAULT 'stub' CHECK (verification_mode IN ('stub','live')),
  started_at        timestamptz NOT NULL DEFAULT now(),
  finished_at       timestamptz
);

CREATE TABLE evaluation_result (
  evaluation_run_id  uuid NOT NULL REFERENCES evaluation_run(evaluation_run_id) ON DELETE CASCADE,
  dirty_record_id    uuid NOT NULL REFERENCES dirty_record(dirty_record_id),
  source_id          uuid REFERENCES source_address(source_id),
  predicted_band     text CHECK (predicted_band IN ('strong','middle','low')),
  predicted_decision text,
  predicted_master_id uuid REFERENCES master_address(master_id),
  expected_master_id uuid REFERENCES master_address(master_id),
  is_correct         boolean,     -- definition depends on band; see docs/SPEC.md §8
  PRIMARY KEY (evaluation_run_id, dirty_record_id)
);

CREATE VIEW v_evaluation_metrics AS
SELECT e.evaluation_run_id,
       'band'::text AS slice_type,
       coalesce(e.predicted_band, 'none') AS slice_value,
       count(*) AS records,
       avg(CASE WHEN e.is_correct THEN 1 ELSE 0 END) AS precision
FROM evaluation_result e
JOIN evaluation_run run ON run.evaluation_run_id = e.evaluation_run_id
WHERE run.finished_at IS NOT NULL
GROUP BY 1, 2, 3;
