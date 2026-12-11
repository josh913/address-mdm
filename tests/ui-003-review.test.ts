import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '../src/app/api/review/route';
import { Header } from '../src/components/header';
import { ReviewOutcome, ReviewQueue } from '../src/components/review-queue';
import { signSession } from '../src/lib/auth';
import { query } from '../src/lib/db';
import { matchAddress } from '../src/lib/match/pipeline';
import { listPendingReviews } from '../src/lib/review';
import { LIVE_ENV, withEnv } from './env';
import { geoapifyResult, mockFetch } from './fetch-mock';

describe('UI-003 review queue page', () => {
  it('shows the input, the suggested master, the score, and approve or reject', async () => {
    const matched = await matchAddress('113 Church Street, Toronto', 'ui');
    const pending = await listPendingReviews();
    const item = pending.find((row) => row.source_id === matched.source_id);
    expect(item?.raw_input).toBe('113 Church Street, Toronto');
    expect(item?.suggested_address).toBeTruthy();
    expect(item?.score).toBeTypeOf('number');

    const html = renderToStaticMarkup(createElement(ReviewQueue, { initialItems: item ? [item] : [] }));
    expect(html).toContain('113 Church Street, Toronto');
    expect(html).toContain(item?.suggested_address ?? '');
    expect(html).toContain('Approve');
    expect(html).toContain('Reject');
    expect(html).toContain('Suggested master');

    const header = renderToStaticMarkup(createElement(Header, { signedIn: true }));
    expect(header).toContain('href="/review"');

    for (const label of ['verified and linked', 'verified and new master', 'not found']) {
      const outcome = renderToStaticMarkup(createElement(ReviewOutcome, { label, fullAddress: null }));
      expect(outcome).toContain(`data-review-outcome="${label}"`);
      expect(outcome).toContain(label);
    }
  });

  it('returns the verification outcome when the reviewer rejects', async () => {
    const matched = await matchAddress('1730 Eglinton Ave E, Toronto, ON M4A 2X9', 'ui');
    const review = await query<{ review_id: string }>(
      `SELECT review_id FROM review_queue WHERE source_id = $1 AND status = 'pending'`,
      [matched.source_id],
    );
    const reviewId = review.rows[0]?.review_id ?? '';
    const refused = await POST(
      new NextRequest('http://localhost/api/review', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ review_id: reviewId, action: 'reject' }),
      }),
    );
    expect(refused.status).toBe(401);

    await withEnv(LIVE_ENV, async () => {
      const mock = mockFetch(() =>
        geoapifyResult({
          housenumber: '1730',
          street: 'Eglinton Avenue East',
          postcode: 'M4A 2X9',
          match_type: 'match_by_street',
          confidence_building_level: 0,
        }),
      );
      try {
        const token = await signSession('test-password');
        const response = await POST(
          new NextRequest('http://localhost/api/review', {
            method: 'POST',
            headers: { cookie: `mdm_session=${token}`, 'content-type': 'application/json' },
            body: JSON.stringify({ review_id: reviewId, action: 'reject' }),
          }),
        );
        expect(response.status).toBe(200);
        const body = (await response.json()) as { outcome_label: string; master_id: string | null; status: string };
        expect(body.status).toBe('rejected_to_verification');
        expect(body.outcome_label).toBe('not found');
        expect(body.master_id).toBeNull();
        expect(JSON.stringify(body)).not.toContain('test-key-do-not-leak');
      } finally {
        mock.restore();
      }
    });
  });
});
