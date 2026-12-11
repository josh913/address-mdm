import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET as health } from '@/app/api/health/route';
import { SESSION_COOKIE, signSession } from '@/lib/auth';
import { closePool, query } from '@/lib/db';
import { APP_VERSION } from '@/lib/version';
import { proxy } from '@/proxy';
import { withEnv } from './env';

const queryCalls = vi.hoisted(() => ({ n: 0 }));

vi.mock('@/lib/db', async () => {
  const actual = await vi.importActual<typeof import('@/lib/db')>('@/lib/db');
  return {
    ...actual,
    query: async (text: string, values?: unknown[]) => {
      queryCalls.n += 1;
      return actual.query(text, values ?? []);
    },
  };
});

const PASSWORD = 'test-password';

afterEach(() => {
  process.env.APP_PASSWORD = PASSWORD;
});

async function signedRequest(url = 'http://localhost/api/health'): Promise<NextRequest> {
  const token = await signSession(process.env.APP_PASSWORD ?? PASSWORD);
  return new NextRequest(url, { headers: { cookie: `${SESSION_COOKIE}=${token}` } });
}

function bearerRequest(token: string, url = 'http://localhost/api/health'): NextRequest {
  return new NextRequest(url, { headers: { authorization: `Bearer ${token}` } });
}

function dump(response: Response, body: unknown): string {
  const headers = [...response.headers.entries()].map(([key, value]) => `${key}: ${value}`).join('\n');
  return `${JSON.stringify(body)}\n${headers}`;
}

async function rowCounts(): Promise<{ masters: number; sources: number; reviews: number }> {
  const result = await query<{ masters: number; sources: number; reviews: number }>(
    `SELECT
       (SELECT count(*)::int FROM master_address) AS masters,
       (SELECT count(*)::int FROM source_address) AS sources,
       (SELECT count(*)::int FROM review_queue) AS reviews`,
  );
  const row = result.rows[0];
  if (!row) throw new Error('row counts missing');
  return row;
}

describe('APP-005 health endpoint access and safety', () => {
  it('returns 401 and does not query the database when there is no session or bearer', async () => {
    const before = queryCalls.n;
    const viaProxy = await proxy(new NextRequest('http://localhost/api/health'));
    expect(viaProxy.status).toBe(401);
    expect(await viaProxy.json()).toEqual({ error: 'Unauthorized' });
    expect(viaProxy.headers.get('cache-control')).toBe('private, no-store');

    const direct = await health(new NextRequest('http://localhost/api/health'));
    expect(direct.status).toBe(401);
    expect(await direct.json()).toEqual({ error: 'Unauthorized' });
    expect(direct.headers.get('cache-control')).toBe('private, no-store');
    expect(queryCalls.n).toBe(before);
  });

  it('rejects a wrong bearer without echoing it or querying the database', async () => {
    const wrong = 'wrong-bearer-secret-value';
    const before = queryCalls.n;
    const viaProxy = await proxy(bearerRequest(wrong));
    expect(viaProxy.status).toBe(401);
    expect(await viaProxy.json()).toEqual({ error: 'Unauthorized' });

    const direct = await health(bearerRequest(wrong));
    const body = await direct.text();
    expect(direct.status).toBe(401);
    expect(body).toContain('Unauthorized');
    expect(body).not.toContain(wrong);
    expect(body).not.toContain(PASSWORD);
    expect(queryCalls.n).toBe(before);
  });

  it('does not accept the health bearer on other API routes', async () => {
    const response = await proxy(bearerRequest(PASSWORD, 'http://localhost/api/masters'));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'Unauthorized' });
  });

  it('returns the health body for the session cookie or the app-password bearer', async () => {
    const before = queryCalls.n;
    const bySession = await health(await signedRequest());
    expect(queryCalls.n).toBeGreaterThan(before);
    expect(bySession.status).toBe(200);
    expect(bySession.headers.get('cache-control')).toBe('private, no-store');
    const sessionBody = await bySession.json();
    expect(sessionBody.app.version).toBe(APP_VERSION);
    expect(sessionBody.checks.database.status).toBe('ok');

    const byBearer = await health(bearerRequest(PASSWORD));
    expect(byBearer.status).toBe(200);
    expect(byBearer.headers.get('cache-control')).toBe('private, no-store');
    const bearerBody = await byBearer.json();
    expect(bearerBody.status).toBe(sessionBody.status);
    expect(bearerBody.checks.masters.count).toBe(sessionBody.checks.masters.count);

    const viaProxy = await proxy(bearerRequest(PASSWORD));
    expect(viaProxy.status).toBe(200);
    expect(viaProxy.headers.get('cache-control')).toContain('private, no-store');
  });

  it('fails closed when APP_PASSWORD is not set', async () => {
    await withEnv({ APP_PASSWORD: undefined }, async () => {
      const response = await health(new NextRequest('http://localhost/api/health'));
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: 'Access is not configured' });
      expect(response.headers.get('cache-control')).toBe('private, no-store');
    });
  });

  it('does not insert or update master, source, or review rows', async () => {
    const before = await rowCounts();
    const response = await health(await signedRequest());
    expect(response.status).toBe(200);
    expect(await rowCounts()).toEqual(before);
  });

  it('does not put secrets in a successful response or a database failure', async () => {
    const password = 'health-secret-app-password';
    const key = 'health-secret-geoapify-key';
    const databaseUrl = process.env.DATABASE_URL ?? '';
    expect(databaseUrl).toContain('address_mdm_test');

    await withEnv({ APP_PASSWORD: password, GEOAPIFY_API_KEY: key }, async () => {
      const response = await health(bearerRequest(password));
      expect(response.status).toBe(200);
      const text = dump(response, await response.json());
      expect(text).not.toContain(password);
      expect(text).not.toContain(key);
      expect(text).not.toContain(databaseUrl);
    });

    const refused = 'postgresql://health-secret-user:health-secret-db-password@127.0.0.1:1/health-secret-db';
    await closePool();
    try {
      await withEnv(
        { APP_PASSWORD: password, GEOAPIFY_API_KEY: key, DATABASE_URL: refused },
        async () => {
          const response = await health(bearerRequest(password));
          expect(response.status).toBe(503);
          const body = await response.json();
          expect(body.status).toBe('fail');
          expect(body.checks.database.reason).toMatch(/^[A-Za-z0-9_]{1,32}$/);
          expect(body.problems[0]).toBe(`Database unreachable: ${body.checks.database.reason}`);
          const text = dump(response, body);
          expect(text).not.toContain(password);
          expect(text).not.toContain(key);
          expect(text).not.toContain('health-secret-db-password');
          expect(text).not.toContain('health-secret-user');
          expect(text).not.toContain('127.0.0.1');
          expect(text).not.toContain('postgresql://');
          expect(response.headers.get('cache-control')).toBe('private, no-store');
        },
      );
    } finally {
      await closePool();
    }
  });
});
