import { describe, expect, it } from 'vitest';
import { runBatch } from '../src/lib/batch';
import { query } from '../src/lib/db';
import { matchAddress } from '../src/lib/match/pipeline';
import { actOnReview } from '../src/lib/review';
import { BUDGET_SKIP_NOTE } from '../src/lib/verify/attribution';
import { verificationDailyBudget } from '../src/lib/verify/config';
import { CALLS_TODAY_SQL } from '../src/lib/verify/run';
import { LIVE_ENV, withEnv } from './env';
import { geoapifyResult, mockFetch } from './fetch-mock';

describe('VER-005 daily budget', () => {
  it('defaults to 2000 and refuses a cap at or above the free tier', async () => {
    expect(verificationDailyBudget('')).toBe(2000);
    expect(verificationDailyBudget('2000')).toBe(2000);
    expect(verificationDailyBudget('500')).toBe(500);
    expect(verificationDailyBudget('0')).toBe(0);
    expect(verificationDailyBudget('2999')).toBe(2999);
    expect(verificationDailyBudget('3000')).toBe(2000);
    expect(verificationDailyBudget('9000')).toBe(2000);
    expect(verificationDailyBudget('1.5')).toBe(2000);
    expect(verificationDailyBudget('-3')).toBe(2000);
    expect(verificationDailyBudget('many')).toBe(2000);
    await withEnv({ VERIFICATION_DAILY_BUDGET: undefined }, async () => {
      expect(verificationDailyBudget()).toBe(2000);
    });
  });

  it('skips the provider and opens a review when the cap is already reached', async () => {
    await withEnv({ ...LIVE_ENV, VERIFICATION_DAILY_BUDGET: '0' }, async () => {
      const mock = mockFetch(() => geoapifyResult());
      try {
        const result = await matchAddress('99999 Imaginary Lane, Toronto, ON M5C 2G5', 'api');
        expect(mock.calls).toEqual([]);
        expect(result.verification_status).toBe('skipped_budget');
        expect(result.verification_note).toBe(BUDGET_SKIP_NOTE);
        expect(result.decision).toBe('in_review');
        expect(result.master_id).toBeNull();
        const review = await query<{ status: string }>(
          `SELECT status FROM review_queue WHERE source_id = $1`,
          [result.source_id],
        );
        expect(review.rows[0]?.status).toBe('pending');

        const batch = await runBatch('Attn: Accounts, 5000 No Such Blvd, Flushing NY 11354\n', 'budget.csv');
        expect(batch.results[0]?.message).toBe(BUDGET_SKIP_NOTE);
        expect(batch.csv).toContain(BUDGET_SKIP_NOTE);
        expect(mock.calls).toEqual([]);
      } finally {
        mock.restore();
      }
    });
  });

  it('allows one call under the cap and sends the next input to review', async () => {
    const used = await query<{ n: number }>(CALLS_TODAY_SQL);
    const budget = String((used.rows[0]?.n ?? 0) + 1);
    await withEnv({ ...LIVE_ENV, VERIFICATION_DAILY_BUDGET: budget }, async () => {
      const mock = mockFetch(() =>
        geoapifyResult({ match_type: 'match_by_street', confidence_building_level: 0 }),
      );
      try {
        const first = await matchAddress('99999 Imaginary Lane, Toronto, ON M5C 2G5', 'api');
        expect(first.verification_status).toBe('not_found');
        expect(mock.calls).toHaveLength(1);
        const second = await matchAddress('Attn: Accounts, 5000 No Such Blvd, Flushing NY 11354', 'api');
        expect(second.verification_status).toBe('skipped_budget');
        expect(second.verification_note).toBe(BUDGET_SKIP_NOTE);
        expect(second.decision).toBe('in_review');
        expect(mock.calls).toHaveLength(1);
        const review = await query<{ status: string }>(
          `SELECT status FROM review_queue WHERE source_id = $1`,
          [second.source_id],
        );
        expect(review.rows[0]?.status).toBe('pending');
      } finally {
        mock.restore();
      }
    });
  });

  it('does not call Geoapify when a reviewer rejects an item after the cap is reached', async () => {
    const pending = await matchAddress('1730 Eglinton Ave E, Toronto, ON M4A 2X9', 'api');
    const review = await query<{ review_id: string }>(
      `SELECT review_id FROM review_queue WHERE source_id = $1 AND status = 'pending'`,
      [pending.source_id],
    );
    await withEnv({ ...LIVE_ENV, VERIFICATION_DAILY_BUDGET: '0' }, async () => {
      const mock = mockFetch(() => geoapifyResult());
      try {
        const rejected = await actOnReview(review.rows[0]?.review_id ?? '', 'reject');
        expect(rejected.status).toBe('rejected_to_verification');
        expect(rejected.outcome_label).toBe(BUDGET_SKIP_NOTE);
        expect(rejected.master_id).toBeNull();
        expect(mock.calls).toEqual([]);
      } finally {
        mock.restore();
      }
    });
    const rows = await query<{ n: number; status: string }>(
      `SELECT count(*)::int AS n, max(status) AS status FROM review_queue WHERE source_id = $1`,
      [pending.source_id],
    );
    expect(rows.rows[0]).toMatchObject({ n: 1, status: 'rejected_to_verification' });
  });
});
