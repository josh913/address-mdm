import { describe, expect, it } from 'vitest';
import { streetTypesEquivalent } from '../src/lib/match/config';
import { loadLexicon } from '../src/lib/match/lexicon';
import { tokenize } from '../src/lib/match/tokenize';

describe('PIPE-001 normalize', () => {
  it('maps Avenue and East to AVE and E, and only the three French type pairs are equivalents', async () => {
    const parsed = tokenize('1730 Eglinton Avenue East', await loadLexicon());
    expect(parsed.street_type).toBe('AVE');
    expect(parsed.street_direction).toBe('E');
    expect(parsed.street_number).toBe('1730');
    expect(parsed.street_name).toBe('EGLINTON');
    expect(parsed.normalized_text).toBe('1730 EGLINTON AVE E');

    expect(streetTypesEquivalent('ST', 'RUE')).toBe(true);
    expect(streetTypesEquivalent('AVE', 'AV')).toBe(true);
    expect(streetTypesEquivalent('BLVD', 'BOUL')).toBe(true);
    expect(streetTypesEquivalent('CRT', 'CT')).toBe(false);
    expect(streetTypesEquivalent('LANE', 'LN')).toBe(false);
  });
});
