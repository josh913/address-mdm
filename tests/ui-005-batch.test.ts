import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '../src/app/api/batch/route';
import { BatchUpload } from '../src/components/batch-upload';
import { Header } from '../src/components/header';
import { signSession } from '../src/lib/auth';
import { BATCH_ROW_LIMIT, parseAddressCsv } from '../src/lib/batch';
import { query } from '../src/lib/db';

const STRONG = '57 Belvedere Circle, Westmount, QC H3Y 1G7';

function quotedColumn(rows: string[]): string {
  return rows.map((row) => `"${row.replaceAll('"', '""')}"`).join('\n');
}

async function postCsv(csv: string, token?: string) {
  return POST(
    new NextRequest('http://localhost/api/batch', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { cookie: `mdm_session=${token}` } : {}),
      },
      body: JSON.stringify({ csv, filename: 'upload.csv' }),
    }),
  );
}

describe('UI-005 batch CSV upload', () => {
  it('rejects more than 500 addresses and accepts a 500-row file', () => {
    expect(BATCH_ROW_LIMIT).toBe(500);
    expect(() => parseAddressCsv(Array.from({ length: 600 }, () => STRONG).join('\n'))).toThrow(/500/);
    expect(() => parseAddressCsv(Array.from({ length: 600 }, () => STRONG).join('\n'))).toThrow(/600/);
    expect(parseAddressCsv(Array.from({ length: 500 }, () => STRONG).join('\n'))).toHaveLength(500);
    expect(parseAddressCsv(['address', ...Array.from({ length: 500 }, () => STRONG)].join('\n'))).toHaveLength(500);
    expect(() => parseAddressCsv('address\n')).toThrow(/no addresses/i);
  });

  it('rejects a 600-row upload before matching and returns a decision for each accepted row', async () => {
    const form = renderToStaticMarkup(createElement(BatchUpload));
    expect(form).toContain('batch-file');
    expect(form).toContain('Upload');
    expect(form).toContain('500');
    const header = renderToStaticMarkup(createElement(Header, { signedIn: true }));
    expect(header).toContain('href="/batch"');

    const refused = await postCsv('1 Main St\n');
    expect(refused.status).toBe(401);

    const token = await signSession('test-password');
    const before = await query<{ n: number }>(`SELECT count(*)::int AS n FROM source_address`);
    const tooBig = await postCsv(Array.from({ length: 600 }, () => STRONG).join('\n'), token);
    expect(tooBig.status).toBe(400);
    const tooBigBody = (await tooBig.json()) as { error: string };
    expect(tooBigBody.error).toContain('500');
    expect(tooBigBody.error).toContain('600');
    const afterReject = await query<{ n: number }>(`SELECT count(*)::int AS n FROM source_address`);
    expect(afterReject.rows[0]?.n).toBe(before.rows[0]?.n);

    const accepted = await postCsv(quotedColumn(Array.from({ length: 500 }, () => STRONG)), token);
    expect(accepted.status).toBe(200);
    const body = (await accepted.json()) as {
      count: number;
      results: Array<{ decision: string; raw_input: string }>;
      csv: string;
    };
    expect(body.count).toBe(500);
    expect(body.results).toHaveLength(500);
    expect(body.results.every((row) => row.decision.length > 0 && row.raw_input === STRONG)).toBe(true);
    expect(body.csv.split('\n')[0]).toContain('decision');
    expect(body.csv).toContain(STRONG);
  });
});