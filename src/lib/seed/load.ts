import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Client } from 'pg';
import { from as copyFrom, to as copyTo } from 'pg-copy-streams';
import { stringify } from 'csv-stringify/sync';
import { APPROVED_AREAS } from '@/lib/seed/areas';
import { createClient } from '@/lib/pg-client';
import type { Abbreviation, MasterDraft, SeedReport } from '@/lib/seed/types';

const STAGING_COLUMNS = [
  'country',
  'unit',
  'street_number',
  'street_number_suffix',
  'street_name',
  'street_type',
  'street_direction',
  'city',
  'municipality_raw',
  'province_state',
  'postal_code',
  'postal_area',
  'full_address',
  'latitude',
  'longitude',
  'origin',
  'seed_source',
  'seed_source_id',
] as const;

export async function loadSeed(options: {
  connectionString: string;
  drafts: readonly MasterDraft[];
  rowsRead: number;
  droppedMissingStreet: number;
  droppedOutsideAreas: number;
  abbreviations: readonly Abbreviation[];
  aliases: readonly Record<string, string>[];
  mastersCsvPath: string;
}): Promise<SeedReport> {
  const client = createClient(options.connectionString);
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SET LOCAL statement_timeout = 0`);
    await client.query(`SET LOCAL work_mem = '64MB'`);
    const ready = await client.query<{ ready: string | null }>(`SELECT to_regclass('public.master_address') AS ready`);
    if (!ready.rows[0]?.ready) {
      throw new Error('master_address does not exist. Run npm run migrate first.');
    }

    await client.query(`
      CREATE TEMP TABLE seed_staging (
        country char(2),
        unit text,
        street_number text,
        street_number_suffix text,
        street_name text,
        street_type text,
        street_direction text,
        city text,
        municipality_raw text,
        province_state char(2),
        postal_code text,
        postal_area text,
        full_address text,
        latitude double precision,
        longitude double precision,
        origin text,
        seed_source text,
        seed_source_id text
      ) ON COMMIT DROP
    `);
    await client.query(`
      CREATE TEMP TABLE city_alias_staging (
        alias_name text,
        canonical_city text,
        province_state char(2),
        country char(2),
        alias_kind text,
        notes text
      ) ON COMMIT DROP
    `);
    await client.query(`
      CREATE TEMP TABLE abbreviation_staging (
        category text,
        variant text,
        canonical text,
        language text,
        standard text,
        position_hint text
      ) ON COMMIT DROP
    `);

    await copyCsv(
      client,
      `COPY seed_staging (${STAGING_COLUMNS.join(', ')}) FROM STDIN WITH (FORMAT csv, HEADER true, NULL '')`,
      stringify(
        options.drafts.map((draft) => ({
          country: draft.country,
          unit: draft.unit ?? '',
          street_number: draft.street_number,
          street_number_suffix: draft.street_number_suffix ?? '',
          street_name: draft.street_name,
          street_type: draft.street_type ?? '',
          street_direction: draft.street_direction ?? '',
          city: draft.city,
          municipality_raw: draft.municipality_raw,
          province_state: draft.province_state,
          postal_code: draft.postal_code,
          postal_area: draft.postal_area,
          full_address: draft.full_address,
          latitude: draft.latitude ?? '',
          longitude: draft.longitude ?? '',
          origin: draft.origin,
          seed_source: draft.seed_source,
          seed_source_id: draft.seed_source_id,
        })),
        { header: true, columns: [...STAGING_COLUMNS] },
      ),
    );

    const duplicate = await client.query<{ duplicate_rows: number }>(`
      WITH keyed AS (
        SELECT coalesce(unit, '') AS unit_key,
               immutable_unaccent(upper(concat_ws(' ',
                 street_number, street_name, street_type, street_direction,
                 municipality_raw, province_state::text, postal_code
               ))) AS match_key
        FROM seed_staging
      ), ranked AS (
        SELECT row_number() OVER (PARTITION BY unit_key, match_key) AS rn FROM keyed
      )
      SELECT count(*) FILTER (WHERE rn > 1)::int AS duplicate_rows FROM ranked
    `);

    await client.query(`
      WITH keyed AS (
        SELECT
          country,
          nullif(unit, '') AS unit,
          street_number,
          nullif(street_number_suffix, '') AS street_number_suffix,
          street_name,
          nullif(street_type, '') AS street_type,
          nullif(street_direction, '') AS street_direction,
          city,
          nullif(municipality_raw, '') AS municipality_raw,
          province_state,
          nullif(postal_code, '') AS postal_code,
          nullif(postal_area, '') AS postal_area,
          full_address,
          latitude,
          longitude,
          origin,
          seed_source,
          seed_source_id,
          immutable_unaccent(upper(street_number || ' ' || street_name)) AS street_key,
          immutable_unaccent(upper(concat_ws(' ',
            street_number, street_name, street_type, street_direction,
            municipality_raw, province_state::text, postal_code
          ))) AS match_key
        FROM seed_staging
      ), ranked AS (
        SELECT keyed.*,
               row_number() OVER (
                 PARTITION BY coalesce(unit, ''), match_key
                 ORDER BY seed_source, seed_source_id
               ) AS rn
        FROM keyed
      )
      INSERT INTO master_address (
        country, unit, street_number, street_number_suffix, street_name, street_type, street_direction,
        city, municipality_raw, province_state, postal_code, postal_area, full_address, street_key, match_key,
        latitude, longitude, origin, seed_source, seed_source_id
      )
      SELECT
        country, unit, street_number, street_number_suffix, street_name, street_type, street_direction,
        city, municipality_raw, province_state, postal_code, postal_area, full_address, street_key, match_key,
        latitude, longitude, origin, seed_source, seed_source_id
      FROM ranked
      WHERE rn = 1
      ON CONFLICT (seed_source, seed_source_id) DO UPDATE SET
        country = EXCLUDED.country,
        unit = EXCLUDED.unit,
        street_number = EXCLUDED.street_number,
        street_number_suffix = EXCLUDED.street_number_suffix,
        street_name = EXCLUDED.street_name,
        street_type = EXCLUDED.street_type,
        street_direction = EXCLUDED.street_direction,
        city = EXCLUDED.city,
        municipality_raw = EXCLUDED.municipality_raw,
        province_state = EXCLUDED.province_state,
        postal_code = EXCLUDED.postal_code,
        postal_area = EXCLUDED.postal_area,
        full_address = EXCLUDED.full_address,
        street_key = EXCLUDED.street_key,
        match_key = EXCLUDED.match_key,
        latitude = EXCLUDED.latitude,
        longitude = EXCLUDED.longitude,
        origin = EXCLUDED.origin,
        updated_at = now()
      WHERE master_address.full_address IS DISTINCT FROM EXCLUDED.full_address
         OR master_address.match_key IS DISTINCT FROM EXCLUDED.match_key
         OR master_address.street_key IS DISTINCT FROM EXCLUDED.street_key
         OR master_address.unit IS DISTINCT FROM EXCLUDED.unit
         OR master_address.city IS DISTINCT FROM EXCLUDED.city
         OR master_address.street_type IS DISTINCT FROM EXCLUDED.street_type
         OR master_address.street_direction IS DISTINCT FROM EXCLUDED.street_direction
         OR master_address.latitude IS DISTINCT FROM EXCLUDED.latitude
         OR master_address.longitude IS DISTINCT FROM EXCLUDED.longitude
    `);

    await copyCsv(
      client,
      `COPY city_alias_staging (alias_name, canonical_city, province_state, country, alias_kind, notes) FROM STDIN WITH (FORMAT csv, HEADER true, NULL '')`,
      stringify([...options.aliases], {
        header: true,
        columns: ['alias_name', 'canonical_city', 'province_state', 'country', 'alias_kind', 'notes'],
      }),
    );
    await client.query(`
      INSERT INTO city_alias (alias_name, canonical_city, province_state, country, alias_kind, notes)
      SELECT alias_name, canonical_city, province_state, country, alias_kind, notes
      FROM city_alias_staging
      ON CONFLICT (alias_name, province_state, country) DO UPDATE SET
        canonical_city = EXCLUDED.canonical_city,
        alias_kind = EXCLUDED.alias_kind,
        notes = EXCLUDED.notes
    `);

    await copyCsv(
      client,
      `COPY abbreviation_staging (category, variant, canonical, language, standard, position_hint) FROM STDIN WITH (FORMAT csv, HEADER true, NULL '')`,
      stringify([...options.abbreviations], {
        header: true,
        columns: ['category', 'variant', 'canonical', 'language', 'standard', 'position_hint'],
      }),
    );
    await client.query(`
      INSERT INTO abbreviation (category, variant, canonical, language, standard, position_hint)
      SELECT category, variant, canonical, language, standard, nullif(position_hint, '')
      FROM abbreviation_staging
      ON CONFLICT (category, variant, language) DO UPDATE SET
        canonical = EXCLUDED.canonical,
        standard = EXCLUDED.standard,
        position_hint = EXCLUDED.position_hint
    `);

    await client.query('ANALYZE master_address');
    await client.query('ANALYZE city_alias');
    await client.query('ANALYZE abbreviation');

    const masters = await client.query<{ postal_area: string; city: string; masters: number }>(`
      SELECT postal_area, city, count(*)::int AS masters
      FROM master_address
      WHERE origin = 'seed'
      GROUP BY postal_area, city
    `);
    const totals = await client.query<{ masters: number; aliases: number; abbreviations: number }>(`
      SELECT
        (SELECT count(*)::int FROM master_address WHERE origin = 'seed') AS masters,
        (SELECT count(*)::int FROM city_alias) AS aliases,
        (SELECT count(*)::int FROM abbreviation) AS abbreviations
    `);
    const sources = await client.query<{ seed_source: string }>(`
      SELECT DISTINCT seed_source FROM master_address WHERE seed_source IS NOT NULL ORDER BY seed_source
    `);
    const size = await client.query<{ database_bytes: string; master_bytes: string }>(`
      SELECT pg_database_size(current_database())::bigint AS database_bytes,
             pg_total_relation_size('master_address')::bigint AS master_bytes
    `);

    await writeMastersCsv(client, options.mastersCsvPath);
    await client.query('COMMIT');

    const masterCounts = new Map(masters.rows.map((row) => [row.postal_area, row.masters]));
    const staged = new Map<string, number>();
    for (const draft of options.drafts) {
      staged.set(draft.postal_area, (staged.get(draft.postal_area) ?? 0) + 1);
    }

    return {
      rowsRead: options.rowsRead,
      droppedMissingStreet: options.droppedMissingStreet,
      droppedOutsideAreas: options.droppedOutsideAreas,
      duplicateRows: duplicate.rows[0]?.duplicate_rows ?? 0,
      mastersStored: totals.rows[0]?.masters ?? 0,
      perArea: APPROVED_AREAS.map((area) => ({
        postal_area: area.postalArea,
        city: area.city,
        staged: staged.get(area.postalArea) ?? 0,
        masters: masterCounts.get(area.postalArea) ?? 0,
      })),
      aliasRows: totals.rows[0]?.aliases ?? 0,
      abbreviationRows: totals.rows[0]?.abbreviations ?? 0,
      sources: sources.rows.map((row) => row.seed_source),
      databaseBytes: Number(size.rows[0]?.database_bytes ?? 0),
      masterBytes: Number(size.rows[0]?.master_bytes ?? 0),
    };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

async function copyCsv(client: Client, statement: string, csv: string): Promise<void> {
  const stream = client.query(copyFrom(statement) as never) as NodeJS.WritableStream;
  await pipeline(Readable.from([csv]), stream);
}

async function writeMastersCsv(client: Client, mastersCsvPath: string): Promise<void> {
  await mkdir(path.dirname(mastersCsvPath), { recursive: true });
  const stream = client.query(
    copyTo(`COPY (
      SELECT master_id, country, coalesce(unit, '') AS unit, street_number, street_name,
             coalesce(street_type, '') AS street_type, coalesce(street_direction, '') AS street_direction,
             city, coalesce(municipality_raw, '') AS municipality_raw, province_state,
             coalesce(postal_code, '') AS postal_code, coalesce(postal_area, '') AS postal_area,
             full_address, street_key, match_key, origin, coalesce(seed_source, '') AS seed_source,
             coalesce(seed_source_id, '') AS seed_source_id
      FROM master_address
      WHERE origin = 'seed'
      ORDER BY seed_source, seed_source_id
    ) TO STDOUT WITH (FORMAT csv, HEADER true)`) as never,
  ) as NodeJS.ReadableStream;
  await pipeline(stream, createWriteStream(mastersCsvPath));
}
