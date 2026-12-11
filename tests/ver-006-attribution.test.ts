import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Footer } from '../src/components/footer';
import { MatchResult } from '../src/components/match-result';
import { getPool } from '../src/lib/db';
import { loadLexicon } from '../src/lib/match/lexicon';
import { tokenize } from '../src/lib/match/tokenize';
import type { MatchResponse } from '../src/lib/match/types';
import { GEOAPIFY_CREDIT } from '../src/lib/verify/attribution';
import { matchAddress } from '../src/lib/match/pipeline';
import { registeredProviders } from '../src/lib/verify/providers';
import { verifyParsed } from '../src/lib/verify/run';
import type { VerificationProvider } from '../src/lib/verify/types';
import { LIVE_ENV, withEnv } from './env';
import { mockFetch } from './fetch-mock';

const sample = {
  source_id: 'src',
  raw_input: '88 Verification Crescent',
  normalized_text: '88 VERIFICATION CRES',
  parsed: {
    unit: null,
    street_number: '88',
    street_number_suffix: null,
    street_name: 'VERIFICATION',
    street_type: 'CRES',
    street_direction: null,
    city: 'TORONTO',
    city_input: 'TORONTO',
    province_state: 'ON',
    postal_code: 'M5C1A1',
    country: 'CA' as const,
  },
  blocking_layer: 'none' as const,
  score: null,
  band: 'low' as const,
  decision: 'unresolved' as const,
  match_method: 'verification_failed' as const,
  master_id: null,
  linked_master: null,
  verification_status: 'not_found' as const,
  verification_note: null,
  guard: null,
  candidates: [],
} satisfies MatchResponse;

function expectCredit(html: string) {
  expect(html).toContain(GEOAPIFY_CREDIT.poweredBy.text);
  expect(html).toContain(GEOAPIFY_CREDIT.poweredBy.href);
  expect(html).toContain(GEOAPIFY_CREDIT.osm.text);
  expect(html).toContain(GEOAPIFY_CREDIT.osm.href);
}

describe('VER-006 attribution and future providers', () => {
  it('shows both credits in the footer and beside a verification result', () => {
    expectCredit(renderToStaticMarkup(createElement(Footer)));
    expectCredit(renderToStaticMarkup(createElement(MatchResult, { result: sample })));
    expect(readFileSync('src/app/layout.tsx', 'utf8')).toContain('<Footer />');
    const docs = readFileSync('docs/SPEC.md', 'utf8');
    expect(docs).toContain('Google Address Validation');
    expect(docs).toContain('not built in v0.1');
    expect(registeredProviders()).toEqual(['geoapify']);
    expect(readFileSync('src/lib/verify/providers.ts', 'utf8')).not.toContain('googleapis');
  });

  it('calls a provider through the interface and does not call an unregistered one', async () => {
    const seen: string[] = [];
    const fake: VerificationProvider = {
      id: 'example',
      async search(query) {
        seen.push(query.street ?? '');
        return { ok: true, feature: null, raw: { results: [] } };
      },
    };
    await withEnv(LIVE_ENV, async () => {
      const client = await getPool().connect();
      try {
        await client.query('BEGIN');
        const lexicon = await loadLexicon();
        const parsed = tokenize('123 Mickey Mouse St, Toronto ON M5C 2G5', lexicon);
        const settlement = await verifyParsed(client, {
          raw: '123 Mickey Mouse St, Toronto ON M5C 2G5',
          parsed,
          lexicon,
          provider: fake,
        });
        expect(seen.length).toBe(1);
        expect(settlement.verificationStatus).toBe('not_found');
        expect(settlement.provider).toBe('example');
        expect(settlement.masterId).toBeNull();
        await client.query('ROLLBACK');
      } finally {
        client.release();
      }
    });

    await withEnv({ ...LIVE_ENV, VERIFICATION_PROVIDER: 'google' }, async () => {
      const mock = mockFetch(() => {
        throw new Error('unregistered provider must not call the network');
      });
      try {
        const result = await matchAddress('99999 Imaginary Lane, Toronto, ON M5C 2G5', 'api');
        expect(result.verification_status).toBe('error');
        expect(result.master_id).toBeNull();
        expect(mock.calls).toEqual([]);
        expect(JSON.stringify(result)).not.toContain('test-key-do-not-leak');
      } finally {
        mock.restore();
      }
    });
  });
});
