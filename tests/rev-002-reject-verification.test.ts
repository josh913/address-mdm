import { describe, expect, it } from 'vitest';
import { query } from '../src/lib/db';
import { matchAddress } from '../src/lib/match/pipeline';
import { actOnReview } from '../src/lib/review';
import { LIVE_ENV, withEnv } from './env';
import { geoapifyResult, mockFetch } from './fetch-mock';

async function pendingReview(input: string): Promise<{ reviewId: string; sourceId: string; masterId: string }> {
  const result = await matchAddress(input, 'api');
  expect(result.band).toBe('middle');
  const review = await query<{ review_id: string }>(
    `SELECT review_id FROM review_queue WHERE source_id = $1 AND status = 'pending'`,
    [result.source_id],
  );
  const reviewId = review.rows[0]?.review_id;
  const masterId = result.candidates[0]?.master_id;
  if (!reviewId || !masterId) throw new Error('missing review');
  return { reviewId, sourceId: result.source_id, masterId };
}

describe('REV-002 reject goes to verification', () => {
  it('links the source to the suggested master when the reviewer approves', async () => {
    const { reviewId, sourceId, masterId } = await pendingReview('1730 Eglinton Ave E, Toronto, ON M4A 2X9');
    const approved = await actOnReview(reviewId, 'approve');
    expect(approved.status).toBe('approved');
    expect(approved.outcome_label).toBe('approved and linked');
    expect(approved.master_id).toBe(masterId);

    const source = await query<{ master_id: string; decision: string; match_method: string }>(
      `SELECT master_id, decision, match_method FROM source_address WHERE source_id = $1`,
      [sourceId],
    );
    expect(source.rows[0]).toMatchObject({
      master_id: masterId,
      decision: 'linked',
      match_method: 'review_approved',
    });
    const queue = await query<{ status: string; resolved_master_id: string }>(
      `SELECT status, resolved_master_id FROM review_queue WHERE review_id = $1`,
      [reviewId],
    );
    expect(queue.rows[0]).toMatchObject({ status: 'approved', resolved_master_id: masterId });
    await expect(actOnReview(reviewId, 'approve')).rejects.toThrow(/already decided/);
  });

  it('runs verification once when the reviewer rejects, and does not mint a master from the input', async () => {
    const before = await query<{ n: number }>(`SELECT count(*)::int AS n FROM master_address`);
    const { reviewId, sourceId } = await pendingReview('Unit 999, 1730 Eglinton Ave E, North York ON M4A 2X9');

    await withEnv(LIVE_ENV, async () => {
      const mock = mockFetch(() =>
        geoapifyResult({
          housenumber: '1730',
          street: 'Mickey Mouse Street',
          match_type: 'match_by_city',
          confidence_building_level: 0,
        }),
      );
      try {
        const rejected = await actOnReview(reviewId, 'reject');
        expect(rejected.status).toBe('rejected_to_verification');
        expect(rejected.outcome_label).toBe('not found');
        expect(rejected.master_id).toBeNull();
        expect(rejected.verification_status).toBe('not_found');
        expect(mock.calls).toHaveLength(1);
        await expect(actOnReview(reviewId, 'reject')).rejects.toThrow(/already decided/);
        expect(mock.calls).toHaveLength(1);
      } finally {
        mock.restore();
      }
    });

    const source = await query<{ decision: string; master_id: string | null; verification_status: string }>(
      `SELECT decision, master_id, verification_status FROM source_address WHERE source_id = $1`,
      [sourceId],
    );
    expect(source.rows[0]).toMatchObject({
      decision: 'unresolved',
      master_id: null,
      verification_status: 'not_found',
    });
    const mickey = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM master_address WHERE street_name ILIKE '%MICKEY%'`,
    );
    expect(mickey.rows[0]?.n).toBe(0);
    const after = await query<{ n: number }>(`SELECT count(*)::int AS n FROM master_address`);
    expect(after.rows[0]?.n).toBe(before.rows[0]?.n);
  });
});
