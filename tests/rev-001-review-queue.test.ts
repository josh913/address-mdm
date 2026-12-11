import { describe, expect, it } from 'vitest';
import { query } from '../src/lib/db';
import { matchAddress } from '../src/lib/match/pipeline';
import { LIVE_ENV, withEnv } from './env';
import { mockFetch } from './fetch-mock';

describe('REV-001 middle band to review', () => {
  it('writes a pending review row with the top candidate as the suggestion', async () => {
    const result = await matchAddress('113 Church Street, Toronto', 'api');
    expect(result.band).toBe('middle');
    expect(result.decision).toBe('in_review');
    const review = await query<{ status: string; suggested_master_id: string; score: string }>(
      `SELECT status, suggested_master_id, score::text AS score
       FROM review_queue WHERE source_id = $1`,
      [result.source_id],
    );
    expect(review.rows).toHaveLength(1);
    expect(review.rows[0]?.status).toBe('pending');
    expect(review.rows[0]?.suggested_master_id).toBe(result.candidates[0]?.master_id);
    expect(Number(review.rows[0]?.score)).toBe(result.score);
  });

  it('does not call the provider for a middle-band input when live mode is on', async () => {
    await withEnv(LIVE_ENV, async () => {
      const mock = mockFetch(() => {
        throw new Error('middle band must not call Geoapify');
      });
      try {
        const result = await matchAddress('1810 Masson, Montreal, QC', 'api');
        expect(result.band).toBe('middle');
        expect(result.verification_status).toBe('not_called');
        expect(mock.calls).toEqual([]);
        const review = await query<{ n: number }>(
          `SELECT count(*)::int AS n FROM review_queue WHERE source_id = $1 AND status = 'pending'`,
          [result.source_id],
        );
        expect(review.rows[0]?.n).toBe(1);
      } finally {
        mock.restore();
      }
    });
  });
});
