import { describe, expect, it } from 'vitest';
import { query } from '../src/lib/db';
import { matchAddress } from '../src/lib/match/pipeline';
import { actOnReview } from '../src/lib/review';
import { LIVE_ENV, withEnv } from './env';
import { geoapifyResult, mockFetch } from './fetch-mock';

describe('VER-004 one verification path', () => {
  it('treats a rejected fabricated address and a low-band input with the same not-found rule', async () => {
    const before = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM master_address WHERE street_name ILIKE '%MICKEY%' OR street_name ILIKE '%IMAGINARY%'`,
    );
    const middle = await matchAddress('113 Church Street, Toronto', 'api');
    expect(middle.band).toBe('middle');
    const review = await query<{ review_id: string }>(
      `SELECT review_id FROM review_queue WHERE source_id = $1`,
      [middle.source_id],
    );

    await withEnv(LIVE_ENV, async () => {
      const mock = mockFetch((url) => {
        const street = url.searchParams.get('street') ?? '';
        if (street.includes('CHURCH')) {
          return geoapifyResult({
            housenumber: '10',
            street: 'Mickey Mouse Street',
            match_type: 'match_by_city',
            confidence_building_level: 0,
          });
        }
        return geoapifyResult({
          housenumber: '99999',
          street: 'Imaginary Lane',
          match_type: 'match_by_street',
          confidence_building_level: 0,
        });
      });
      try {
        const rejected = await actOnReview(review.rows[0]?.review_id ?? '', 'reject');
        const low = await matchAddress('99999 Imaginary Lane, Toronto, ON M5C 2G5', 'api');
        expect(rejected.verification_status).toBe('not_found');
        expect(rejected.master_id).toBeNull();
        expect(low.verification_status).toBe('not_found');
        expect(low.master_id).toBeNull();
        expect(low.match_method).toBe('verification_failed');
        expect(rejected.outcome_label).toBe('not found');
        expect(mock.calls).toHaveLength(2);
      } finally {
        mock.restore();
      }
    });

    const after = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM master_address WHERE street_name ILIKE '%MICKEY%' OR street_name ILIKE '%IMAGINARY%'`,
    );
    expect(after.rows[0]?.n).toBe(before.rows[0]?.n);
    const source = await query<{ match_method: string }>(
      `SELECT match_method FROM source_address WHERE raw_input = '99999 Imaginary Lane, Toronto, ON M5C 2G5' AND verification_status = 'not_found' ORDER BY created_at DESC LIMIT 1`,
    );
    expect(source.rows[0]?.match_method).toBe('verification_failed');
  });
});
