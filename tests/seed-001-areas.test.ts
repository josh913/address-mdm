import { describe, expect, it } from 'vitest';
import { APPROVED_AREAS } from '../src/lib/seed/areas';
import { query } from '../src/lib/db';

const STAGED: Record<string, number> = {
  M5C: 3099,
  M4A: 6197,
  M1X: 4288,
  M8X: 5647,
  L4E: 18154,
  H2H: 9603,
  H3Y: 3350,
  V6C: 2806,
  '11354': 5822,
  '11102': 3107,
  '90028': 5792,
  '91401': 9591,
  '60614': 12057,
};

describe('SEED-001 subset seed, 13 approved postal areas', () => {
  it('loads every approved area and no others', async () => {
    const areas = await query<{ postal_area: string; city: string; masters: number }>(
      `SELECT postal_area, city, count(*)::int AS masters
       FROM master_address WHERE origin = 'seed' GROUP BY postal_area, city ORDER BY postal_area`,
    );
    expect(areas.rows.map((row) => row.postal_area).sort()).toEqual(
      APPROVED_AREAS.map((area) => area.postalArea).sort(),
    );
    for (const area of APPROVED_AREAS) {
      const row = areas.rows.find((item) => item.postal_area === area.postalArea);
      expect(row?.city).toBe(area.city);
      expect(row?.masters).toBeGreaterThan(0);
      expect(row?.masters).toBeLessThanOrEqual(STAGED[area.postalArea] ?? 0);
    }
    const outside = await query(
      `SELECT count(*)::int AS n FROM master_address
       WHERE origin = 'seed' AND postal_area <> ALL($1::text[])`,
      [APPROVED_AREAS.map((area) => area.postalArea)],
    );
    expect(outside.rows[0]?.n).toBe(0);
  });
});
