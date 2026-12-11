import { describe, expect, it } from 'vitest';
import { query } from '../src/lib/db';
import { matchAddress } from '../src/lib/match/pipeline';

describe('PIPE-006 crosswalk writes', () => {
  it('writes one source_address row and its top candidates', async () => {
    const result = await matchAddress('57 Belvedere Circle, Westmount, QC H3Y 1G7', 'api');
    const source = await query<{
      raw_input: string;
      band: string;
      decision: string;
      blocking_layer: string;
      p_street_name: string;
      p_street_type: string;
      master_id: string;
    }>(
      `SELECT raw_input, band, decision, blocking_layer, p_street_name, p_street_type, master_id
       FROM source_address WHERE source_id = $1`,
      [result.source_id],
    );
    expect(source.rows).toHaveLength(1);
    expect(source.rows[0]).toMatchObject({
      raw_input: '57 Belvedere Circle, Westmount, QC H3Y 1G7',
      band: result.band,
      decision: result.decision,
      blocking_layer: result.blocking_layer,
      p_street_name: 'BELVEDERE',
      p_street_type: 'CIR',
    });
    expect(source.rows[0]?.master_id).toBe(result.master_id);

    const candidates = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM match_candidate WHERE source_id = $1`,
      [result.source_id],
    );
    expect(candidates.rows[0]?.n).toBe(result.candidates.length);
    expect(candidates.rows[0]?.n).toBeGreaterThan(0);
    expect(candidates.rows[0]?.n).toBeLessThanOrEqual(5);
  });
});
