import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Header } from '../src/components/header';
import { StatsPanel } from '../src/components/stats-panel';
import { query } from '../src/lib/db';
import { loadStats } from '../src/lib/stats';
import { GEOAPIFY_CREDIT } from '../src/lib/verify/attribution';
import { verificationDailyBudget } from '../src/lib/verify/config';

describe('UI-004 stats page', () => {
  it('shows masters, decisions, the review backlog, and today against the budget', async () => {
    const inserted = await query<{ source_id: string }>(
      `INSERT INTO source_address (
         raw_input, input_channel, decision, verification_provider, verification_status, decided_at
       ) VALUES ('stats-budget-row', 'api', 'unresolved', 'geoapify', 'not_found', now())
       RETURNING source_id`,
    );
    try {
      const stats = await loadStats();
      expect(stats.mastersByCity.some((row) => row.city === 'TORONTO' && row.masters > 0)).toBe(true);
      expect(stats.mastersByCity.some((row) => row.city === 'RICHMOND HILL')).toBe(true);
      expect(stats.mastersBySource.some((row) => row.source === 'statcan_nar_2026_06')).toBe(true);
      expect(stats.verificationCallsToday).toBeGreaterThan(0);
      expect(stats.verificationBudget).toBe(verificationDailyBudget());
      expect(stats.reviewBacklog).toBeGreaterThanOrEqual(0);

      const html = renderToStaticMarkup(createElement(StatsPanel, { stats }));
      expect(html).toContain('TORONTO');
      expect(html).toContain('Masters by city group');
      expect(html).toContain('Masters by source');
      expect(html).toContain('Source records by band');
      expect(html).toContain('Source records by decision');
      expect(html).toContain('Review backlog');
      expect(html).toContain(`${stats.verificationCallsToday}`);
      expect(html).toContain(`${stats.verificationBudget}`);
      expect(html).toContain('statcan_nar_2026_06');
      expect(html).toContain('Statistics Canada, National Address Register, June 2026');
      expect(html).toContain('NYC Open Data, AddressPoint');
      expect(html).toContain('LA County CAMS address points');
      expect(html).toContain('Cook County address points');
      expect(html).toContain(GEOAPIFY_CREDIT.poweredBy.text);
      expect(html).toContain(GEOAPIFY_CREDIT.poweredBy.href);
      expect(html).toContain(GEOAPIFY_CREDIT.osm.text);
      expect(html).toContain(GEOAPIFY_CREDIT.osm.href);
      expect(html).not.toContain('test-key-do-not-leak');

      const header = renderToStaticMarkup(createElement(Header, { signedIn: true }));
      expect(header).toContain('href="/stats"');
    } finally {
      await query(`DELETE FROM source_address WHERE source_id = $1`, [inserted.rows[0]?.source_id]);
    }
  });
});
