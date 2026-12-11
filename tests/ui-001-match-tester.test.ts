import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MatchResult } from '../src/components/match-result';
import { MatchTester } from '../src/components/match-tester';
import { Header } from '../src/components/header';
import type { MatchResponse } from '../src/lib/match/types';

const sample: MatchResponse = {
  source_id: 'src-1',
  raw_input: '12261 Yonge St, Richmond Hill',
  normalized_text: '12261 YONGE ST RICHMOND HILL',
  parsed: {
    unit: null,
    street_number: '12261',
    street_number_suffix: null,
    street_name: 'YONGE',
    street_type: 'ST',
    street_direction: null,
    city: 'RICHMOND HILL',
    city_input: 'RICHMOND HILL',
    province_state: 'ON',
    postal_code: null,
    country: 'CA',
  },
  blocking_layer: 'city_alias',
  score: 0.925,
  band: 'strong',
  decision: 'linked',
  match_method: 'auto_strong',
  master_id: 'master-1',
  linked_master: { master_id: 'master-1', full_address: '12261 YONGE ST, RICHMOND HILL, ON L4E 3M7', unit: null },
  verification_status: 'not_called',
  verification_note: null,
  guard: null,
  candidates: [
    {
      rank: 1,
      master_id: 'master-1',
      full_address: '12261 YONGE ST, RICHMOND HILL, ON L4E 3M7',
      unit: null,
      street_number: '12261',
      street_name: 'YONGE',
      street_type: 'ST',
      street_direction: null,
      city: 'RICHMOND HILL',
      province_state: 'ON',
      postal_code: 'L4E3M7',
      total_score: 0.925,
      blocking_layer: 'city_alias',
      component_scores: {
        street_number: 1,
        street_name: 1,
        postal_code: 0.5,
        unit: 1,
        street_type: 1,
        direction: 1,
        city: 1,
      },
    },
  ],
};

describe('UI-001 match tester page', () => {
  it('shows parsed components, blocking layer, candidate scores, band, decision, and the linked master', () => {
    const html = renderToStaticMarkup(createElement(MatchResult, { result: sample }));
    expect(html).toContain('12261');
    expect(html).toContain('YONGE');
    expect(html).toContain('ST');
    expect(html).toContain('RICHMOND HILL');
    expect(html).toContain('City alias');
    expect(html).toContain('0.9250');
    expect(html).toContain('Strong link');
    expect(html).toContain('Linked');
    expect(html).toContain('master-1');
    expect(html).toContain('Top candidates');
    expect(html).toContain('Number');
    expect(html).toContain('Street');

    const form = renderToStaticMarkup(createElement(MatchTester));
    expect(form).toContain('match-input');
    expect(form).toContain('12261 Yonge St, Richmond Hill');
    expect(form).toContain('1810 rue masson app 3 montreal');
    expect(form).toContain('Match');

    const header = renderToStaticMarkup(createElement(Header, { signedIn: true }));
    expect(header).toContain('href="/match"');
    expect(header).toContain('Match');
  });
});
