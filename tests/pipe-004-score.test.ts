import { describe, expect, it } from 'vitest';
import { DEFAULT_WEIGHTS } from '../src/lib/match/config';
import { matchAddress } from '../src/lib/match/pipeline';
import { query } from '../src/lib/db';

describe('PIPE-004 weighted score', () => {
  it('stores each component score and the weighted total on the top candidate', async () => {
    expect(Object.values(DEFAULT_WEIGHTS).reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(1, 5);

    const result = await matchAddress('101-1730 EGLINTON AVE E, NORTH YORK, ON M4A 2X9', 'api');
    const top = result.candidates[0];
    expect(top).toBeTruthy();
    expect(top?.component_scores).toMatchObject({
      street_number: 1,
      street_name: 1,
      postal_code: 1,
      unit: 1,
      street_type: 1,
      direction: 1,
      city: 1,
    });
    expect(top?.total_score).toBe(1);
    expect(result.score).toBe(top?.total_score);

    const stored = await query<{ component_scores: Record<string, number>; total_score: string }>(
      `SELECT component_scores, total_score FROM match_candidate WHERE source_id = $1 AND rank = 1`,
      [result.source_id],
    );
    expect(stored.rows[0]?.component_scores.street_name).toBe(1);
    expect(Number(stored.rows[0]?.total_score)).toBe(1);
  });
});
