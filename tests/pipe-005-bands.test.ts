import { describe, expect, it } from 'vitest';
import { query } from '../src/lib/db';
import { matchAddress } from '../src/lib/match/pipeline';

describe('PIPE-005 bands and unit-conflict guard', () => {
  it('caps a conflicting unit at middle and opens a review row', async () => {
    const conflict = await matchAddress('Unit 999, 1730 Eglinton Ave E, North York ON M4A 2X9', 'api');
    expect(conflict.score).toBeGreaterThanOrEqual(0.9);
    expect(conflict.band).toBe('middle');
    expect(conflict.decision).toBe('in_review');
    expect(conflict.guard).toBe('unit_conflict');
    expect(conflict.master_id).toBeNull();
    expect(conflict.candidates[0]?.street_number).toBe('1730');

    const reviews = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM review_queue WHERE source_id = $1`,
      [conflict.source_id],
    );
    expect(reviews.rows[0]?.n).toBe(1);

    const missing = await matchAddress('1730 Eglinton Ave E, Toronto, ON M4A 2X9', 'api');
    expect(missing.band).toBe('middle');
    expect(missing.guard).toBe('unit_missing');
    expect(missing.decision).toBe('in_review');
    expect(missing.master_id).toBeNull();
    const missingReviews = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM review_queue WHERE source_id = $1 AND status = 'pending'`,
      [missing.source_id],
    );
    expect(missingReviews.rows[0]?.n).toBe(1);
  });
});
