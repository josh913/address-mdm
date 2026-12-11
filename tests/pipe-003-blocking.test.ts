import { describe, expect, it } from 'vitest';
import { matchAddress } from '../src/lib/match/pipeline';

describe('PIPE-003 layered candidate blocking', () => {
  it('uses the city alias layer for Oak Ridges with no postal code, and stops at the first layer that hits', async () => {
    const alias = await matchAddress('12261 Yonge St, Oak Ridges ON', 'api');
    expect(alias.blocking_layer).toBe('city_alias');
    expect(alias.parsed.city).toBe('RICHMOND HILL');
    expect(alias.candidates.length).toBeGreaterThan(0);

    const postal = await matchAddress('12261 Yonge Street, Oak Ridges, ON L4E 3M7', 'api');
    expect(postal.blocking_layer).toBe('postal');

    const fallback = await matchAddress('12261 Yonge St, ON', 'api');
    expect(fallback.parsed.city).toBeNull();
    expect(fallback.blocking_layer).toBe('province_fallback');
    expect(fallback.candidates[0]?.street_name).toBe('YONGE');
  });
});
