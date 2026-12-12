import { query } from '@/lib/db';

export const MASTER_PAGE_SIZE = 50;

export type MasterHit = {
  master_id: string;
  full_address: string;
  city: string;
  municipality_raw: string | null;
  postal_area: string | null;
  postal_code: string | null;
  province_state: string;
  country: string;
  origin: string;
  source_count: number;
};

export type MasterSearch = {
  rows: MasterHit[];
  total: number;
  page: number;
  pageSize: number;
};

export function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toUpperCase()
    .replace(/[.,#]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function likePattern(value: string): string {
  return `%${value.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
}

const WHERE = `
  ($1 = '' OR city = $1)
  AND ($2 = '' OR postal_area = $2)
  AND ($3 = '' OR origin = $3)
  AND (
    $4 = ''
    OR match_key ILIKE $5 ESCAPE '\\'
    OR postal_area = $4
    OR postal_code LIKE $4 || '%'
    OR ($6::boolean AND match_key % $4)
  )
`;

export async function searchMasters(input: {
  q?: string;
  city?: string;
  postalArea?: string;
  origin?: string;
  page?: number;
}): Promise<MasterSearch> {
  const q = normalizeSearch(input.q ?? '');
  const city = (input.city ?? '').trim();
  const postalArea = (input.postalArea ?? '').trim().toUpperCase();
  const origin = input.origin === 'seed' || input.origin === 'verification' ? input.origin : '';
  const page = Number.isFinite(input.page) ? Math.max(1, Math.floor(input.page ?? 1)) : 1;
  const params: unknown[] = [city, postalArea, origin, q, likePattern(q), q.length >= 4];

  const [data, count] = await Promise.all([
    query<MasterHit>(
      `SELECT master_id, full_address, city, municipality_raw, postal_area, postal_code,
              province_state, country, origin,
              (SELECT count(*)::int FROM source_address s WHERE s.master_id = m.master_id AND s.input_channel <> 'evaluation') AS source_count
       FROM master_address m
       WHERE ${WHERE}
       ORDER BY
         CASE WHEN $4 = '' THEN 0 ELSE similarity(match_key, $4) END DESC,
         city, postal_area, full_address
       LIMIT ${MASTER_PAGE_SIZE} OFFSET $7`,
      [...params, (page - 1) * MASTER_PAGE_SIZE],
    ),
    query<{ total: number }>(`SELECT count(*)::int AS total FROM master_address WHERE ${WHERE}`, params),
  ]);

  return {
    rows: data.rows,
    total: count.rows[0]?.total ?? 0,
    page,
    pageSize: MASTER_PAGE_SIZE,
  };
}

export async function listCities(): Promise<string[]> {
  const result = await query<{ city: string }>('SELECT DISTINCT city FROM master_address ORDER BY city');
  return result.rows.map((row) => row.city);
}

export async function listPostalAreas(): Promise<string[]> {
  const result = await query<{ postal_area: string }>(
    'SELECT DISTINCT postal_area FROM master_address WHERE postal_area IS NOT NULL ORDER BY postal_area',
  );
  return result.rows.map((row) => row.postal_area);
}
