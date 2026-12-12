import { query } from '@/lib/db';
import { verificationSettings } from '@/lib/verify/config';
import { CALLS_TODAY_SQL } from '@/lib/verify/run';

export type StatsSnapshot = {
  mastersByCity: { city: string; masters: number }[];
  mastersBySource: { source: string; origin: string; masters: number }[];
  sourcesByBand: { band: string; records: number }[];
  sourcesByDecision: { decision: string; records: number }[];
  reviewBacklog: number;
  verificationCallsToday: number;
  verificationBudget: number;
};

export const SOURCE_CREDITS: ReadonlyArray<{ id: string; name: string; detail: string }> = [
  {
    id: 'statcan_nar_2026_06',
    name: 'Statistics Canada, National Address Register, June 2026',
    detail: 'Statistics Canada Open Licence. Attribution is required.',
  },
  {
    id: 'nyc_addresspoint',
    name: 'NYC Open Data, AddressPoint',
    detail: 'NYC Admin Code § 23-502. No licence requirement or restrictions on use.',
  },
  {
    id: 'lacounty_cams',
    name: 'LA County CAMS address points',
    detail: 'LA County terms allow copy, adapt, and commercial use.',
  },
  {
    id: 'cook_county_address_points',
    name: 'Cook County address points',
    detail: 'Public download. An explicit licence is not stated on the dataset page.',
  },
];

export async function loadStats(): Promise<StatsSnapshot> {
  const [cities, sources, bands, decisions, backlog, calls] = await Promise.all([
    query<{ city: string; masters: number }>(
      `SELECT city, count(*)::int AS masters
       FROM master_address WHERE status = 'active'
       GROUP BY city ORDER BY masters DESC, city`,
    ),
    query<{ source: string; origin: string; masters: number }>(
      `SELECT coalesce(seed_source, origin) AS source, origin, count(*)::int AS masters
       FROM master_address WHERE status = 'active'
       GROUP BY 1, 2 ORDER BY masters DESC, source`,
    ),
    query<{ band: string; records: number }>(
      `SELECT coalesce(band, 'none') AS band, count(*)::int AS records
       FROM source_address WHERE input_channel <> 'evaluation' GROUP BY 1 ORDER BY 1`,
    ),
    query<{ decision: string; records: number }>(
      `SELECT decision, count(*)::int AS records
       FROM source_address WHERE input_channel <> 'evaluation' GROUP BY 1 ORDER BY records DESC, decision`,
    ),
    query<{ n: number }>(`SELECT count(*)::int AS n FROM review_queue WHERE status = 'pending'`),
    query<{ n: number }>(CALLS_TODAY_SQL),
  ]);
  return {
    mastersByCity: cities.rows,
    mastersBySource: sources.rows,
    sourcesByBand: bands.rows,
    sourcesByDecision: decisions.rows,
    reviewBacklog: backlog.rows[0]?.n ?? 0,
    verificationCallsToday: calls.rows[0]?.n ?? 0,
    verificationBudget: verificationSettings().dailyBudget,
  };
}
