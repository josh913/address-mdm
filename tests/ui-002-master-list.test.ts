import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from '../src/app/api/masters/route';
import { MasterList } from '../src/components/master-list';
import { signSession } from '../src/lib/auth';
import { query } from '../src/lib/db';
import { searchMasters } from '../src/lib/masters';

describe('UI-002 master list', () => {
  it('lists Richmond Hill L4E masters for an L4E address search and shows the source count', async () => {
    const byAddress = await searchMasters({ q: '12261 Yonge' });
    expect(byAddress.rows.length).toBeGreaterThan(0);
    expect(byAddress.rows.every((row) => row.city === 'RICHMOND HILL' && row.postal_area === 'L4E')).toBe(true);
    expect(byAddress.rows.some((row) => row.full_address.includes('YONGE'))).toBe(true);

    const byArea = await searchMasters({ q: 'L4E', page: 1 });
    expect(byArea.total).toBeGreaterThan(1000);
    expect(byArea.rows.every((row) => row.city === 'RICHMOND HILL' && row.postal_area === 'L4E')).toBe(true);

    const filtered = await searchMasters({ city: 'RICHMOND HILL', postalArea: 'L4E', origin: 'seed' });
    expect(filtered.total).toBeGreaterThan(1000);
    expect(await searchMasters({ city: 'TORONTO', postalArea: 'L4E' })).toMatchObject({ total: 0 });
    expect(await searchMasters({ origin: 'verification' })).toMatchObject({ total: 0 });

    const master = byAddress.rows[0];
    if (!master) throw new Error('expected an L4E master');
    const before = master.source_count;
    const inserted = await query<{ source_id: string }>(
      `INSERT INTO source_address (raw_input, input_channel, master_id) VALUES ($1, 'api', $2) RETURNING source_id`,
      ['12261 Yonge Street', master.master_id],
    );
    const again = await searchMasters({ q: '12261 Yonge' });
    expect(again.rows.find((row) => row.master_id === master.master_id)?.source_count).toBe(before + 1);
    await query(`DELETE FROM source_address WHERE source_id = $1`, [inserted.rows[0]?.source_id]);

    const html = renderToStaticMarkup(
      MasterList({
        rows: again.rows.slice(0, 1).map((row) => ({ ...row, source_count: 1 })),
        total: 1,
        page: 1,
        pageSize: 50,
        q: 'L4E',
        city: 'RICHMOND HILL',
        postalArea: 'L4E',
        origin: 'seed',
        cities: ['RICHMOND HILL'],
        postalAreas: ['L4E'],
      }),
    );
    expect(html).toContain('RICHMOND HILL');
    expect(html).toContain('L4E');
    expect(html).toContain('Sources');

    const token = await signSession('test-password');
    const response = await GET(
      new NextRequest('http://localhost/api/masters?q=L4E', {
        headers: { cookie: `mdm_session=${token}` },
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { rows: { city: string; postal_area: string }[] };
    expect(body.rows[0]?.city).toBe('RICHMOND HILL');
    expect(body.rows[0]?.postal_area).toBe('L4E');
  });
});
