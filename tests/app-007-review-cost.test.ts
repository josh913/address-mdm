import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, it } from 'vitest';
import { ReviewQueue } from '../src/components/review-queue';
import { query } from '../src/lib/db';
import { DEFAULT_WEIGHTS, matchConfig } from '../src/lib/match/config';
import { formatScorePart, partCost, scoreParts } from '../src/lib/match/breakdown';
import { loadLexicon } from '../src/lib/match/lexicon';
import { matchAddress } from '../src/lib/match/pipeline';
import { tokenize } from '../src/lib/match/tokenize';
import type { ComponentScores } from '../src/lib/match/types';
import { listPendingReviews, type ReviewItem } from '../src/lib/review';

const FULL: ComponentScores = {
  street_number: 1,
  street_name: 1,
  postal_code: 0,
  unit: 1,
  street_type: 1,
  direction: 1,
  city: 1,
};

function item(scores: ComponentScores, score: number): ReviewItem {
  return {
    review_id: 'review-1',
    source_id: 'source-1',
    raw_input: '200 St Patrick St, Toronto, ON Z9Z 9Z9',
    score,
    suggested_master_id: 'master-1',
    suggested_address: '200 ST PATRICK ST, TORONTO, ON M5T 1V4',
    component_scores: scores,
  };
}

function line(html: string, key: string): string {
  const match = new RegExp(`<li data-score-part="${key}"[^>]*>[^<]*</li>`).exec(html);
  expect(match, key).toBeTruthy();
  return match?.[0] ?? '';
}

describe('APP-007 review card cost', () => {
  const masterIds: string[] = [];
  const sourceIds: string[] = [];

  afterAll(async () => {
    if (sourceIds.length > 0) {
      await query(`DELETE FROM review_queue WHERE source_id = ANY($1::uuid[])`, [sourceIds]);
      await query(`DELETE FROM match_candidate WHERE source_id = ANY($1::uuid[])`, [sourceIds]);
      await query(`DELETE FROM source_address WHERE source_id = ANY($1::uuid[])`, [sourceIds]);
    }
    if (masterIds.length > 0) await query(`DELETE FROM master_address WHERE master_id = ANY($1::uuid[])`, [masterIds]);
  });

  it('shows Postal 0.00 (-0.15) in red and leaves a full-credit part plain', () => {
    expect(partCost(DEFAULT_WEIGHTS.postal_code, 0)).toBe(0.15);
    expect(partCost(DEFAULT_WEIGHTS.postal_code, 0.5)).toBe(0.075);
    expect(formatScorePart(scoreParts(FULL)[2] as NonNullable<ReturnType<typeof scoreParts>[number]>)).toBe(
      'Postal 0.00 (-0.15)',
    );

    const html = renderToStaticMarkup(
      createElement(ReviewQueue, { initialItems: [item(FULL, 0.85)], weights: DEFAULT_WEIGHTS }),
    );
    const postal = line(html, 'postal_code');
    expect(postal).toContain('class="code score-short"');
    expect(postal).toContain('Postal 0.00 (-0.15)');
    const number = line(html, 'street_number');
    expect(number).not.toContain('score-short');
    expect(number).toContain('Number 1.00');
    expect(number).not.toContain('(-');

    const fuzzy: ComponentScores = { ...FULL, street_name: 0.8634, postal_code: 1 };
    const street = scoreParts(fuzzy).find((part) => part.key === 'street_name');
    expect(street?.cost).toBe(0.041);
    expect(street?.cost).toBe(partCost(0.3, 0.8634));
    expect(formatScorePart(street as NonNullable<typeof street>)).toBe('Street 0.8634 (-0.041)');
  });

  it('uses the matcher scores and weights for a real review row', async () => {
    const lexicon = await loadLexicon();
    const parsed = tokenize('200 St Patrick St, Toronto, ON M5T 1V4', lexicon);
    const inserted = await query<{ master_id: string }>(
      `INSERT INTO master_address (
         country, street_number, street_name, street_type, city, municipality_raw, province_state,
         postal_code, postal_area, full_address, street_key, match_key, origin
       ) VALUES (
         'CA', $1::text, $2::text, $3::text, $4::text, $4::text, $5::text,
         'M5T1V4', 'M5T', '200 ST PATRICK ST, TORONTO, ON M5T 1V4',
         immutable_unaccent($1::text || ' ' || $2::text),
         immutable_unaccent(concat_ws(' ', $1::text, $2::text, $3::text, $4::text, $5::text, 'M5T1V4')),
         'verification'
       ) RETURNING master_id::text`,
      [parsed.street_number, parsed.street_name, parsed.street_type, parsed.city, parsed.province_state],
    );
    const masterId = inserted.rows[0]?.master_id ?? '';
    masterIds.push(masterId);

    const calls: string[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      calls.push(String(input));
      throw new Error('Geoapify must not be called');
    }) as typeof fetch;
    try {
      const matched = await matchAddress('200 St Patrick St, Toronto, ON Z9Z 9Z9', 'ui');
      sourceIds.push(matched.source_id);
      expect(calls).toEqual([]);
      const pending = await listPendingReviews();
      const review = pending.find((row) => row.source_id === matched.source_id);
      expect(review?.suggested_master_id).toBe(masterId);
      expect(review?.component_scores?.postal_code).toBe(0);
      const weights = matchConfig().weights;
      expect(weights).toEqual(DEFAULT_WEIGHTS);
      const parts = scoreParts(review?.component_scores as ComponentScores, weights);
      const postal = parts.find((part) => part.key === 'postal_code');
      expect(formatScorePart(postal as NonNullable<typeof postal>)).toBe('Postal 0.00 (-0.15)');
      expect(postal?.cost).toBe(partCost(weights.postal_code, 0));

      const weighted = parts.reduce((sum, part) => sum + part.weight * part.score, 0);
      expect(Math.round(weighted * 10000) / 10000).toBe(review?.score);

      const html = renderToStaticMarkup(createElement(ReviewQueue, { initialItems: [review as ReviewItem], weights }));
      for (const part of parts) {
        const row = line(html, part.key);
        expect(row).toContain(formatScorePart(part));
        if (part.fullCredit) expect(row).not.toContain('score-short');
        else expect(row).toContain('score-short');
      }
    } finally {
      globalThis.fetch = original;
    }
  });
});
