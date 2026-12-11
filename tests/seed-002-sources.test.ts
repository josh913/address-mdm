import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SEED_SOURCES } from '../src/lib/seed/areas';
import { query } from '../src/lib/db';

describe('SEED-002 sources and attribution', () => {
  it('stores only the four approved seed sources and attributes them in the README', async () => {
    const sources = await query<{ seed_source: string }>(
      `SELECT DISTINCT seed_source FROM master_address WHERE origin = 'seed' ORDER BY seed_source`,
    );
    expect(sources.rows.map((row) => row.seed_source)).toEqual([...SEED_SOURCES].sort());
    const readme = readFileSync('README.md', 'utf8');
    expect(readme).toContain('statcan_nar_2026_06');
    expect(readme).toContain('Statistics Canada Open Licence');
    expect(readme).toContain('nyc_addresspoint');
    expect(readme).toContain('lacounty_cams');
    expect(readme).toContain('cook_county_address_points');
  });
});
