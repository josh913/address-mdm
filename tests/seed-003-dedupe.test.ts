import { describe, expect, it } from 'vitest';
import { readAbbreviations } from '../src/lib/seed/sample';
import { prepareDrafts } from '../src/lib/seed/standardize';
import { query } from '../src/lib/db';
import type { SampleRow } from '../src/lib/seed/types';

describe('SEED-003 deduped masters', () => {
  it('stores 87,476 masters from 89,513 sample rows and drops a blank street', async () => {
    const counts = await query<{ masters: number; areas: number }>(
      `SELECT count(*)::int AS masters, count(DISTINCT postal_area)::int AS areas
       FROM master_address WHERE origin = 'seed'`,
    );
    expect(counts.rows[0]).toEqual({ masters: 87476, areas: 13 });

    const abbreviations = await readAbbreviations('data/seed/abbreviation.csv');
    const blank: SampleRow = {
      src_id: 'blank-1',
      unit: '',
      civic_no: '',
      street_name: 'MAIN',
      street_type: 'ST',
      street_dir: '',
      mun: 'TORONTO',
      prov: 'ON',
      postal: 'M5C1A1',
      city_label: 'Toronto',
      country: 'CA',
      seed_source: 'statcan_nar_2026_06',
    };
    const outside: SampleRow = { ...blank, src_id: 'out-1', civic_no: '10', postal: 'M5V1A1' };
    const prepared = prepareDrafts([blank, outside], abbreviations);
    expect(prepared.rowsRead).toBe(2);
    expect(prepared.droppedMissingStreet).toBe(1);
    expect(prepared.droppedOutsideAreas).toBe(1);
    expect(prepared.drafts).toHaveLength(0);
  });
});
