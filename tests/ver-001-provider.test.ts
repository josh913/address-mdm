import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import MatchPage from '../src/app/match/page';
import { Footer } from '../src/components/footer';
import { MatchResult } from '../src/components/match-result';
import { matchAddress } from '../src/lib/match/pipeline';
import { registeredProviders } from '../src/lib/verify/providers';
import { LIVE_ENV, withEnv } from './env';
import { geoapifyResult, mockFetch } from './fetch-mock';
import type { MatchResponse } from '../src/lib/match/types';

const NOVEL = '88 Verification Crescent, Toronto, ON M5C 1A1';
const KEY = 'test-key-do-not-leak';

describe('VER-001 Geoapify is the v0.1 provider', () => {
  it('uses Geoapify when the provider is unset, and keeps the key off the page and the response', async () => {
    expect(registeredProviders()).toEqual(['geoapify']);
    await withEnv(LIVE_ENV, async () => {
      const mock = mockFetch(() =>
        geoapifyResult({ match_type: 'match_by_street', confidence_building_level: 0 }),
      );
      try {
        const result = await matchAddress(NOVEL, 'api');
        expect(result.verification_status).toBe('not_found');
        expect(result.master_id).toBeNull();
        expect(JSON.stringify(result)).not.toContain(KEY);
        expect(mock.calls).toHaveLength(1);
        const url = mock.calls[0];
        expect(url?.origin + url?.pathname).toBe('https://api.geoapify.com/v1/geocode/search');
        expect(url?.searchParams.get('housenumber')).toBe('88');
        expect(url?.searchParams.get('street')).toContain('VERIFICATION');
        expect(url?.searchParams.get('city')).toBe('TORONTO');
        expect(url?.searchParams.get('format')).toBe('json');
        expect(url?.searchParams.get('limit')).toBe('1');
        expect(url?.searchParams.get('apiKey')).toBe(KEY);

        const footer = renderToStaticMarkup(createElement(Footer));
        const page = renderToStaticMarkup(await MatchPage());
        const resultHtml = renderToStaticMarkup(createElement(MatchResult, { result: result as MatchResponse }));
        expect(footer).not.toContain(KEY);
        expect(page).not.toContain(KEY);
        expect(resultHtml).not.toContain(KEY);
        expect(readFileSync('src/app/layout.tsx', 'utf8')).toContain('<Footer />');
      } finally {
        mock.restore();
      }
    });
  });

  it('stays on the stub path when live mode has no key, and refuses an unmocked live call', async () => {
    await withEnv({ ...LIVE_ENV, GEOAPIFY_API_KEY: '' }, async () => {
      const mock = mockFetch(() => geoapifyResult());
      try {
        const result = await matchAddress('99999 Imaginary Lane, Toronto, ON M5C 2G5', 'api');
        expect(result.verification_status).toBe('stub');
        expect(mock.calls).toEqual([]);
      } finally {
        mock.restore();
      }
    });

    await withEnv(LIVE_ENV, async () => {
      await expect(matchAddress('99999 Imaginary Lane, Toronto, ON M5C 2G5', 'api')).rejects.toThrow(/Mock fetch/);
    });
  });
});
