# Address MDM learning app: Postgres schema and data dictionary

Status: current as of v0.1.4 (December 11, 2026). Applied by `db/migrations/001_schema.sql`. No schema change in v0.1.1, v0.1.2, v0.1.3, or v0.1.4. Database: Neon Postgres (Vercel Marketplace), Postgres 16 or later.
Repo location: `docs/SCHEMA.md`. Companion document: `docs/SPEC.md` (master spec with numbered requirements, release plan, test set); decision log: `docs/decisions.md`. Follows the Research Desk spec conventions.

## 1. Overview

| Table | Purpose | Written by |
| --- | --- | --- |
| `master_address` | The golden, standardized address records, one per unit-level address | Seed script, verification path (Geoapify). Never directly from a review reject (D-010) |
| `source_address` | Every raw input plus its parsed parts, the master it linked to, score and method. This is the MDM crosswalk | Online match path (UI, API, batch upload, evaluation) |
| `match_candidate` | The top candidates scored for each source record, with per-component scores (shown in the match tester) | Online match path |
| `review_queue` | Middle-band cases waiting for a person to approve or reject | Online match path; updated by review actions. Reject sends the input to verification (D-010) |
| `city_alias` | Alternate, old or neighbourhood city names mapped to a canonical city group | Seed script (curated list) |
| `abbreviation` | Street type, directional, unit designator and province/state lookups (Canada Post and USPS forms, English and French) | Seed script (curated from standards) |
| `dirty_batch` / `dirty_record` | Generated messy test records and their ground-truth master | Dirty-data generator script |
| `evaluation_run` / `evaluation_result` | One evaluation pass over a dirty batch, and one row per dirty record with the outcome | Evaluation script |
| `v_evaluation_metrics` (view) | Precision per predicted band | Derived |

## 2. ER diagram

```mermaid
erDiagram
  master_address ||--o{ source_address : "linked by master_id"
  master_address ||--o{ match_candidate : "scored as candidate"
  source_address ||--o{ match_candidate : "has top candidates"
  source_address ||--o| review_queue : "middle band"
  master_address ||--o{ review_queue : "suggested / resolved"
  dirty_batch ||--o{ dirty_record : "contains"
  master_address ||--o{ dirty_record : "ground truth"
  dirty_record |o--o| source_address : "evaluated as"
  dirty_batch ||--o{ evaluation_run : "evaluated by"
  evaluation_run ||--o{ evaluation_result : "produces"
  dirty_record ||--o{ evaluation_result : "scored"
  city_alias }o--|| master_address : "city group lookup"
```

## 3. Data architecture and flows

Each node says where the step runs and which table it reads (R) or writes (W).

```mermaid
flowchart TB
  subgraph SEED["Seed path: one-time script on the bot computer"]
    NAR["StatCan NAR June 2026 zip, 1.67 GB<br/>(external download)"]
    US["NYC AddressPoint, LA County CAMS,<br/>Cook County address points<br/>(external APIs)"]
    SAMP["Sample and standardize<br/>chosen FSAs and ZIPs<br/>(one-time script)"]
    ALIAS["Curated alias and<br/>abbreviation lists (repo files)"]
    NAR --> SAMP
    US --> SAMP
  end

  subgraph NEON["Neon Postgres"]
    MA[("master_address")]
    CA[("city_alias")]
    AB[("abbreviation")]
    SA[("source_address")]
    MC[("match_candidate")]
    RQ[("review_queue")]
    DB[("dirty_batch")]
    DR[("dirty_record")]
    ER[("evaluation_run")]
    ERES[("evaluation_result")]
  end

  SAMP -- "W" --> MA
  ALIAS -- "W" --> CA
  ALIAS -- "W" --> AB

  subgraph GEN["Dirty-data generator: one-time script on the bot computer"]
    DG["Apply seeded mutations<br/>(script)"]
  end
  MA -- "R clean masters" --> DG
  DG -- "W" --> DB
  DG -- "W dirty text + ground truth" --> DR

  subgraph ONLINE["Online match path: Vercel Function (Next.js API route)"]
    UI["Match tester, batch CSV upload,<br/>or POST /api/match"]
    NP["Normalize and tokenize<br/>(reads abbreviation)"]
    BL["Candidate blocking, 3 layers<br/>(reads city_alias)"]
    SC["Weighted component score"]
    BD{"Band decision"}
  end
  UI --> NP --> BL --> SC --> BD
  AB -. "R" .-> NP
  CA -. "R" .-> BL
  MA -. "R candidates" .-> BL
  UI -- "W raw input" --> SA
  SC -- "W top candidates" --> MC
  BD -- "strong: W link" --> SA
  BD -- "middle: W" --> RQ
  BD -- "low" --> VER

  VER["Geoapify Geocoding API (v0.1)<br/>(external API)"]
  VER -- "standardized address: W new master" --> MA
  VER -- "W link and verification result" --> SA

  subgraph REVIEW["Review: Vercel Function"]
    RA["Approve or reject"]
  end
  RQ -- "R pending" --> RA
  RA -- "approve: W link; reject: W status" --> RQ
  RA -- "approve: W master_id" --> SA
  RA -- "reject: send to verification" --> VER

  subgraph EVAL["Evaluation: one-time script on the bot computer"]
    EV["Compare results to ground truth<br/>(script)"]
  end
  DR -- "R dirty text" --> EV
  EV -- "calls match path" --> UI
  DR -- "R ground truth" --> EV
  SA -- "R decision, master_id" --> EV
  EV -- "W" --> ER
  EV -- "W" --> ERES
```

## 4. DDL

```sql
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
```

Notes:
- `master_address` deliberately has **no** unique constraint on the address itself. In the sample, Cook County address points repeat the same address up to 15 times with no unit, so the seed script dedupes on `(unit, match_key)` before loading and logs how many duplicates it dropped.
- Trigram GIN indexes are on `street_key` (number + street name, for the province-wide fallback) and `match_key` (full normalized string).

## 5. Data dictionary

Source column values: **seed** (one-time seed script), **parser** (normalize/tokenize), **matcher** (blocking, scoring, banding), **verification API**, **user** (review actions, UI input), **generator** (dirty-data generator), **evaluation**.

### master_address

| Column | Type | Nullable | Description | Example | Source |
| --- | --- | --- | --- | --- | --- |
| master_id | uuid | no | Golden record ID | `3f2a…` | seed / verification API |
| country | char(2) | no | CA or US | `CA` | seed |
| unit | text | yes | Unit identifier without designator | `101` | seed / verification API |
| street_number | text | no | Civic number, text to keep hyphens and letters | `21-13` | seed / verification API |
| street_number_suffix | text | yes | Suffix such as 1/2 or B | `1/2` | seed |
| street_name | text | no | Standardized street name | `DES ÉRABLES` | seed / verification API |
| street_type | text | yes | Standardized street type abbreviation | `AV` | seed / verification API |
| street_direction | text | yes | Standardized directional | `E` | seed / verification API |
| city | text | no | Canonical city group | `TORONTO` | seed (alias mapping) |
| municipality_raw | text | yes | Mailing municipality as published | `NORTH YORK` | seed |
| province_state | char(2) | no | Province or state code | `ON` | seed |
| postal_code | text | yes | Full postal code or ZIP, no spaces | `M4A2X9` | seed / verification API |
| postal_area | text | yes | FSA (CA) or ZIP5 (US) | `M4A` | seed |
| full_address | text | no | Display string | `101-1730 EGLINTON AVE E, NORTH YORK, ON M4A 2X9` | seed |
| street_key | text | no | Unaccented number + street name | `1730 EGLINTON` | seed |
| match_key | text | no | Unaccented full normalized string | `1730 EGLINTON AVE E NORTH YORK ON M4A2X9` | seed |
| latitude / longitude | double precision | yes | Coordinates if the source has them | | seed / verification API |
| origin | text | no | seed, verification (no `manual`: new masters only from the seed or a verified Geoapify result, D-010) | `seed` | seed |
| seed_source | text | yes | Dataset the row came from | `statcan_nar_2026_06` | seed |
| seed_source_id | text | yes | Row ID in that dataset | ADDR_GUID | seed |
| verification_provider | text | yes | Provider that created the row | `geoapify` (v0.1, D-014) | verification API |
| status | text | no | active, retired, merged | `active` | user |
| merged_into_id | uuid | yes | Surviving master if merged | | user |
| created_at / updated_at | timestamptz | no | Timestamps | | system |

### source_address (crosswalk)

| Column | Type | Nullable | Description | Example | Source |
| --- | --- | --- | --- | --- | --- |
| source_id | uuid | no | One row per raw input | | system |
| raw_input | text | no | Input exactly as received | `Unit 101, 1730 Eglinton Ave. East, Toronto ON` | user / generator |
| input_channel | text | no | ui, api, batch_csv, evaluation. `evaluation` rows are left out of the stats page and master source counts (D-022) | `ui` | system |
| batch_ref | text | yes | Upload file or dirty batch name | `dirty_v1` | system |
| dirty_record_id | uuid | yes | Link to the generated dirty record (evaluation only). Set by `scripts/evaluate.ts`; no review row is opened for these (D-022) | | evaluation |
| normalized_text | text | yes | Uppercased, punctuation-stripped, abbreviations expanded to canonical | | parser |
| p_unit … p_country | text | yes | Parsed components | `p_unit = 101` | parser |
| parser_notes | jsonb | yes | Noise removed, ambiguous tokens | `{"noise":["ATTN"]}` | parser |
| master_id | uuid | yes | Final linked master | | matcher / user / verification API |
| score | numeric(5,4) | yes | Best candidate score | `0.9310` | matcher |
| band | text | yes | strong, middle, low | `strong` | matcher |
| blocking_layer | text | yes | Which layer produced the candidates | `city_alias` | matcher |
| match_method | text | yes | How the final link was made | `auto_strong` | matcher / user |
| decision | text | no | pending, linked, in_review, new_master, unresolved | `linked` | matcher / user |
| verification_provider / status / response | text / text / jsonb | yes | Provider (`geoapify` in v0.1), call outcome (not_called, verified, partial, not_found, error, skipped_budget, stub), and the full provider response. `match_type` is recorded on that JSON (D-020) | `geoapify` / `verified` | verification API |
| created_at / decided_at | timestamptz | created_at no | Timestamps | | system |

### match_candidate

| Column | Type | Nullable | Description | Example | Source |
| --- | --- | --- | --- | --- | --- |
| source_id | uuid | no | Source record | | matcher |
| master_id | uuid | no | Candidate master | | matcher |
| rank | smallint | no | 1 = best | `1` | matcher |
| total_score | numeric(5,4) | no | Weighted score | `0.9310` | matcher |
| blocking_layer | text | no | Layer that found it | `postal` | matcher |
| component_scores | jsonb | no | Per-component similarity | `{"street_name":0.86,"city":0.5}` | matcher |

### review_queue

| Column | Type | Nullable | Description | Example | Source |
| --- | --- | --- | --- | --- | --- |
| review_id | uuid | no | | | system |
| source_id | uuid | no | Source record under review (unique) | | matcher |
| suggested_master_id | uuid | yes | Best candidate | | matcher |
| score | numeric(5,4) | yes | Its score | `0.8100` | matcher |
| status | text | no | pending, approved, rejected_to_verification (reject sends the input to verification, D-010) | `approved` | user |
| resolved_master_id | uuid | yes | Master the item ended up linked to (suggested master on approve; existing or verification-created master on reject; NULL if not found) | | user / verification API |
| reviewer_note | text | yes | Free text | | user |
| created_at / resolved_at | timestamptz | resolved_at yes | Timestamps | | system |

### city_alias

| Column | Type | Nullable | Description | Example | Source |
| --- | --- | --- | --- | --- | --- |
| alias_name | text | no | Normalized alternate name | `OAK RIDGES` | seed |
| canonical_city | text | no | City group | `RICHMOND HILL` | seed |
| province_state / country | char(2) | no | | `ON` / `CA` | seed |
| alias_kind | text | no | canonical, former_municipality, community, borough, neighbourhood, postal_city | `community` | seed |
| notes | text | yes | | `Unincorporated community in Richmond Hill, FSA L4E` | seed |

### abbreviation

| Column | Type | Nullable | Description | Example | Source |
| --- | --- | --- | --- | --- | --- |
| category | text | no | street_type, directional, unit_designator, province_state, country | `street_type` | seed |
| variant | text | no | Form seen in input | `STREET` | seed |
| canonical | text | no | Standard abbreviation | `ST` | seed |
| language | text | no | en, fr, both | `fr` | seed |
| standard | text | no | canada_post, usps, both | `canada_post` | seed |
| position_hint | text | yes | French street types come before the name | `before_name` | seed |

### dirty_batch and dirty_record

| Column | Type | Nullable | Description | Example | Source |
| --- | --- | --- | --- | --- | --- |
| dirty_batch.seed | bigint | no | RNG seed for repeatability | `20261210` | generator |
| dirty_batch.target_volume | integer | no | Records to generate | `1000` | generator |
| dirty_batch.mix | jsonb | no | Share per mutation type | `{"typo":0.15}` | generator |
| dirty_record.dirty_text | text | no | Messy source string | `1730 eglinton avenue east, n york` | generator |
| dirty_record.expected_master_id | uuid | yes | Ground-truth master; NULL if fake | | generator |
| dirty_record.is_fake | boolean | no | Address does not exist | `false` | generator |
| dirty_record.mutation_types | text[] | no | Mutations applied | `{alias_city,dropped_postal}` | generator |
| dirty_record.expected_outcome | text | no | link_existing, review_or_link, verification_or_new, no_master | `link_existing` | generator |

### evaluation_run and evaluation_result

```sql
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
```

The view above gives precision per predicted band. It skips `evaluation_run` rows whose `finished_at` is null. Those rows are abandoned (the connection failed before the run finished) and are not a scorecard. Recall per mutation type is computed in the evaluation script and written to a report file (CSV/Markdown), because recall needs the expected outcome as its denominator. docs/SPEC.md §8 defines both.

## 6. How a dirty test record and its ground truth relate to source_address

1. The generator reads clean rows from `master_address` and writes one `dirty_record` per messy string. `dirty_record.expected_master_id` is the master the string was made from. For fake addresses it is NULL and `is_fake = true`.
2. The evaluation script sends each `dirty_record.dirty_text` through the same match path the UI uses. That path writes a `source_address` row with `input_channel = 'evaluation'` and `dirty_record_id` pointing back to the dirty record, plus its `match_candidate` rows.
3. `evaluation_result` joins the two: it compares `source_address.master_id` and `source_address.band` with `dirty_record.expected_master_id` and `expected_outcome`.
4. Evaluation runs should not create real masters from fake addresses. The evaluation script runs verification in `stub` mode by default, which records "would call verification" without calling the provider or inserting a master. A `live` mode is optional.

## 7. Decisions reflected in this schema (December 10, 2026)

See `docs/decisions.md` for the full log.

| ID | Decision | Schema effect |
|---|---|---|
| D-010 | A rejected review goes to verification, not straight to a new master | `review_queue.status` uses `rejected_to_verification` instead of `rejected_new_master` / `rejected_unresolved`. `source_address.match_method` no longer has `review_created_master`. `master_address.origin` allows only `seed` and `verification`. The data-flow diagram routes reject to the verification node |
| D-014 | Geoapify is the v0.1 verification provider | `verification_provider` example is `geoapify`. `verification_status` adds `skipped_budget` (daily budget reached, VER-005) and `stub` (evaluation, PIPE-008) |
| D-015 | Google Address Validation is a documented future option only | No Google-specific columns; `verification_provider` is free text so a later adapter can write its name |
| D-016 | Research Desk spec conventions | This file moves to `docs/SCHEMA.md` in the repo, beside `docs/SPEC.md` and `docs/decisions.md` |
