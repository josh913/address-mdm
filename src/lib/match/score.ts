import type { PoolClient } from 'pg';
import {
  POSTAL_MISSING_SCORE,
  POSTAL_PREFIX_ONLY_SCORE,
  POSTAL_SAME_FSA_SCORE,
  matchConfig,
  type MatchConfig,
  type MatchWeights,
} from '@/lib/match/config';
import { round4 } from '@/lib/match/breakdown';
import type { Band, BlockingLayer, ComponentScores, MatchCandidateView, ParsedAddress, UnitGuard } from '@/lib/match/types';

type ScoreRow = {
  master_id: string;
  full_address: string;
  unit: string | null;
  street_number: string;
  street_name: string;
  street_type: string | null;
  street_direction: string | null;
  city: string;
  province_state: string;
  postal_code: string | null;
  c_number: number | string;
  c_name: number | string;
  c_postal: number | string;
  c_unit: number | string;
  c_type: number | string;
  c_direction: number | string;
  c_city: number | string;
  total_score: number | string;
};

const SELECT_SCORED = `
  SELECT master_id, full_address, unit, street_number, street_name, street_type, street_direction,
         city, province_state, postal_code,
         c_number, c_name, c_postal, c_unit, c_type, c_direction, c_city,
         LEAST(1, GREATEST(0, ROUND((
           c_number::float8 * $9::float8 + c_name::float8 * $10::float8 + c_postal::float8 * $11::float8
           + c_unit::float8 * $12::float8 + c_type::float8 * $13::float8
           + c_direction::float8 * $14::float8 + c_city::float8 * $15::float8
         )::numeric, 4))) AS total_score
  FROM (
    SELECT m.master_id, m.full_address, m.unit, m.street_number, m.street_name, m.street_type,
           m.street_direction, m.city, m.province_state, m.postal_code,
           CASE WHEN $1 <> '' AND m.street_number = $1 THEN 1 ELSE 0 END AS c_number,
           CASE WHEN $2 = '' THEN 0
                ELSE similarity(immutable_unaccent(m.street_name), immutable_unaccent($2)) END AS c_name,
           CASE
             WHEN $3 = '' OR m.postal_code IS NULL THEN ${POSTAL_MISSING_SCORE}
             WHEN m.postal_code = $3 THEN 1
             WHEN length($3) = 3 AND m.postal_code LIKE $3 || '%' THEN ${POSTAL_PREFIX_ONLY_SCORE}
             WHEN length($3) = 5 AND left(m.postal_code, 5) = $3 AND length(m.postal_code) > 5 THEN ${POSTAL_PREFIX_ONLY_SCORE}
             WHEN length($3) >= 3 AND length(coalesce(m.postal_code, '')) >= 3
                  AND left($3, 3) = left(m.postal_code, 3) THEN ${POSTAL_SAME_FSA_SCORE}
             ELSE 0
           END AS c_postal,
           CASE
             WHEN $4 = '' AND coalesce(m.unit, '') = '' THEN 1
             WHEN $4 <> '' AND coalesce(m.unit, '') = $4 THEN 1
             WHEN $4 = '' OR coalesce(m.unit, '') = '' THEN 0.3
             ELSE 0
           END AS c_unit,
           CASE
             WHEN $5 = '' AND coalesce(m.street_type, '') = '' THEN 1
             WHEN $5 <> '' AND coalesce(m.street_type, '') = $5 THEN 1
             WHEN $5 <> '' AND coalesce(m.street_type, '') <> '' AND (
               ($5 = 'ST' AND m.street_type = 'RUE') OR ($5 = 'RUE' AND m.street_type = 'ST') OR
               ($5 = 'AVE' AND m.street_type = 'AV') OR ($5 = 'AV' AND m.street_type = 'AVE') OR
               ($5 = 'BLVD' AND m.street_type = 'BOUL') OR ($5 = 'BOUL' AND m.street_type = 'BLVD')
             ) THEN 1
             WHEN $5 = '' OR coalesce(m.street_type, '') = '' THEN 0.5
             ELSE 0
           END AS c_type,
           CASE
             WHEN $6 = '' AND coalesce(m.street_direction, '') = '' THEN 1
             WHEN $6 <> '' AND coalesce(m.street_direction, '') = $6 THEN 1
             WHEN $6 = '' OR coalesce(m.street_direction, '') = '' THEN 0.5
             ELSE 0
           END AS c_direction,
           CASE
             WHEN $7 <> '' AND m.city = $7 THEN 1
             WHEN $8 <> '' AND immutable_unaccent(m.city) = immutable_unaccent($8) THEN 1
             WHEN $8 <> '' AND immutable_unaccent(coalesce(m.municipality_raw, '')) = immutable_unaccent($8) THEN 1
             WHEN $8 = '' THEN 0.5
             ELSE similarity(immutable_unaccent(m.city), immutable_unaccent($8))
           END AS c_city
    FROM master_address m
    WHERE m.status = 'active' AND `;

const ORDER_LIMIT = `
  ) scored
  ORDER BY total_score DESC, (coalesce(unit, '') = $4) DESC, master_id
  LIMIT 40`;

export async function blockCandidates(
  client: PoolClient,
  parsed: ParsedAddress,
  weights: MatchWeights,
): Promise<{ layer: BlockingLayer; candidates: MatchCandidateView[] }> {
  const base = baseParams(parsed, weights);

  if (parsed.postal_code) {
    const postal = await run(client, `${SELECT_SCORED} m.postal_code = $16 ${ORDER_LIMIT}`, [...base, parsed.postal_code], 'postal');
    if (postal.length > 0) return { layer: 'postal', candidates: postal };
    if (parsed.country === 'CA' && parsed.postal_code.length >= 3) {
      const fsa = parsed.postal_code.slice(0, 3);
      const loosened = await run(client, `${SELECT_SCORED} m.postal_area = $16 ${ORDER_LIMIT}`, [...base, fsa], 'fsa');
      if (loosened.length > 0) return { layer: 'fsa', candidates: loosened };
    }
  }

  if (parsed.city) {
    const city = await run(
      client,
      `${SELECT_SCORED} m.city = $16 AND ($17 = '' OR m.country = $17) ${ORDER_LIMIT}`,
      [...base, parsed.city, parsed.country ?? ''],
      'city_alias',
    );
    if (city.length > 0) return { layer: 'city_alias', candidates: city };
  }

  if (parsed.province_state && parsed.street_number && parsed.street_name) {
    const key = `${parsed.street_number} ${parsed.street_name}`;
    const fallback = await run(
      client,
      `${SELECT_SCORED} m.province_state = $16 AND m.street_number = $17 AND (m.street_key % immutable_unaccent($18)) ${ORDER_LIMIT}`,
      [...base, parsed.province_state, parsed.street_number, key],
      'province_fallback',
    );
    if (fallback.length > 0) return { layer: 'province_fallback', candidates: fallback };
  }

  return { layer: 'none', candidates: [] };
}

function baseParams(parsed: ParsedAddress, weights: MatchWeights): unknown[] {
  return [
    parsed.street_number ?? '',
    parsed.street_name ?? '',
    parsed.postal_code ?? '',
    parsed.unit ?? '',
    parsed.street_type ?? '',
    parsed.street_direction ?? '',
    parsed.city ?? '',
    parsed.city_input ?? parsed.city ?? '',
    weights.street_number,
    weights.street_name,
    weights.postal_code,
    weights.unit,
    weights.street_type,
    weights.direction,
    weights.city,
  ];
}

async function run(
  client: PoolClient,
  sql: string,
  params: unknown[],
  layer: BlockingLayer,
): Promise<MatchCandidateView[]> {
  const result = await client.query<ScoreRow>(sql, params);
  return result.rows.map((row, index) => toCandidate(row, index + 1, layer));
}

function toCandidate(row: ScoreRow, rank: number, layer: BlockingLayer): MatchCandidateView {
  const component_scores: ComponentScores = {
    street_number: round4(row.c_number),
    street_name: round4(row.c_name),
    postal_code: round4(row.c_postal),
    unit: round4(row.c_unit),
    street_type: round4(row.c_type),
    direction: round4(row.c_direction),
    city: round4(row.c_city),
  };
  return {
    rank,
    master_id: row.master_id,
    full_address: row.full_address,
    unit: row.unit,
    street_number: row.street_number,
    street_name: row.street_name,
    street_type: row.street_type,
    street_direction: row.street_direction,
    city: row.city,
    province_state: row.province_state,
    postal_code: row.postal_code,
    total_score: round4(row.total_score),
    blocking_layer: layer,
    component_scores,
  };
}

export { round4 };

export async function distinctUnits(
  client: Pick<PoolClient, 'query'>,
  candidate: MatchCandidateView,
): Promise<number> {
  const result = await client.query<{ units: number }>(
    `SELECT count(DISTINCT coalesce(unit, ''))::int AS units
     FROM master_address
     WHERE status = 'active'
       AND city = $1
       AND province_state = $2
       AND street_number = $3
       AND immutable_unaccent(street_name) = immutable_unaccent($4)`,
    [candidate.city, candidate.province_state, candidate.street_number, candidate.street_name],
  );
  return result.rows[0]?.units ?? 1;
}

export function decideBand(
  inputUnit: string | null,
  top: Pick<MatchCandidateView, 'total_score' | 'unit'> | undefined,
  siblingUnits: number,
  thresholds: Pick<MatchConfig, 'strongThreshold' | 'middleThreshold'> = matchConfig(),
): {
  band: Band;
  guard: UnitGuard;
} {
  const { strongThreshold, middleThreshold } = thresholds;
  if (!top) return { band: 'low', guard: null };
  let band: Band =
    top.total_score >= strongThreshold ? 'strong' : top.total_score >= middleThreshold ? 'middle' : 'low';
  if (band !== 'strong') return { band, guard: null };
  const left = inputUnit ?? '';
  const right = top.unit ?? '';
  if (left !== '' && right !== '' && left !== right) return { band: 'middle', guard: 'unit_conflict' };
  if (left === '' && (right !== '' || siblingUnits > 1)) return { band: 'middle', guard: 'unit_missing' };
  return { band, guard: null };
}
