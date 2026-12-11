import { describe, expect, it } from 'vitest';
import { loadLexicon } from '../src/lib/match/lexicon';
import { tokenize } from '../src/lib/match/tokenize';

describe('PIPE-002 rule-based tokenizer', () => {
  it('parses French type-before-name, a Queens hyphen, and the other orderings in §5.1', async () => {
    const lexicon = await loadLexicon();

    const masson = tokenize('1810 Rue Masson, app. 3, Montréal QC H2H 2P1', lexicon);
    expect(masson.unit).toBe('3');
    expect(masson.street_number).toBe('1810');
    expect(masson.street_type).toBe('RUE');
    expect(masson.street_name).toBe('MASSON');
    expect(masson.city).toBe('MONTRÉAL');
    expect(masson.province_state).toBe('QC');
    expect(masson.postal_code).toBe('H2H2P1');
    expect(masson.country).toBe('CA');

    const reversed = tokenize('1810 Masson Rue, Montreal QC', lexicon);
    expect(reversed.street_number).toBe('1810');
    expect(reversed.street_type).toBe('RUE');
    expect(reversed.street_name).toBe('MASSON');

    const queens = tokenize('146-27 25th Road, Flushing, NY 11354', lexicon);
    expect(queens.street_number).toBe('146-27');
    expect(queens.unit).toBeNull();
    expect(queens.street_name).toBe('25');
    expect(queens.street_type).toBe('RD');
    expect(queens.city).toBe('NEW YORK CITY');
    expect(queens.postal_code).toBe('11354');

    const queensExample = tokenize('21-13 27 RD, Flushing NY', lexicon);
    expect(queensExample.street_number).toBe('21-13');
    expect(queensExample.unit).toBeNull();

    const canadianUnit = tokenize('5-123 Main St, Toronto ON', lexicon);
    expect(canadianUnit.unit).toBe('5');
    expect(canadianUnit.street_number).toBe('123');
    expect(canadianUnit.street_name).toBe('MAIN');
  });
});
