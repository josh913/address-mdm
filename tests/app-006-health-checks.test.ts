import { NextRequest } from 'next/server';
import type { PoolClient } from 'pg';
import { describe, expect, it } from 'vitest';
import { GET as health } from '../src/app/api/health/route';
import { SESSION_COOKIE, signSession } from '../src/lib/auth';
import { query } from '../src/lib/db';
import {
  DATABASE_CHECK_TIMEOUT_MS,
  HEALTH_CALL_TIMEOUT_MS,
  PROBLEM_BUDGET_USED_UP,
  PROBLEM_LIVE_WITHOUT_KEY,
  PROBLEM_NO_MASTERS,
  databaseErrorLabel,
  healthHttpStatus,
  rollupHealth,
  runHealthCheck,
  utcDay,
  type HealthFacts,
  type HealthQuery,
} from '../src/lib/health';
import { loadStats } from '../src/lib/stats';
import { verificationDailyBudget } from '../src/lib/verify/config';
import { CALLS_TODAY_SQL, geoapifyCallsToday } from '../src/lib/verify/run';
import { APP_VERSION } from '../src/lib/version';
import { LIVE_ENV, withEnv } from './env';
import { geoapifyResult, mockFetch } from './fetch-mock';

function facts(overrides: Partial<HealthFacts> = {}): HealthFacts {
  return {
    now: new Date('2026-12-15T16:00:00.000Z'),
    version: 'v0.1.4',
    deploymentId: 'dpl_example',
    environment: 'production',
    database: { ok: true, latencyMs: 23 },
    mastersCount: 87476,
    keyConfigured: true,
    mode: 'live',
    liveIntendedWithoutKey: false,
    dayUtc: '2026-12-15',
    budgetUsed: 1,
    budgetLimit: 2000,
    ...overrides,
  };
}

function scripted(masters: number, used: number): HealthQuery {
  return async (text) => {
    if (text === 'SELECT 1') return { rows: [{}] };
    if (text.includes('FROM master_address')) return { rows: [{ n: masters }] };
    if (text.includes('source_address')) return { rows: [{ n: used }] };
    throw new Error(`unexpected sql: ${text}`);
  };
}

async function signedRequest(url = 'http://localhost/api/health'): Promise<NextRequest> {
  const token = await signSession(process.env.APP_PASSWORD ?? '');
  return new NextRequest(url, { headers: { cookie: `${SESSION_COOKIE}=${token}` } });
}

describe('APP-006 health checks and status rollup', () => {
  it('rolls up to ok and HTTP 200 when every check passes', () => {
    const report = rollupHealth(facts());
    expect(report.status).toBe('ok');
    expect(healthHttpStatus(report.status)).toBe(200);
    expect(report.checkedAt).toBe('2026-12-15T16:00:00.000Z');
    expect(report.checks.database).toEqual({ status: 'ok', latencyMs: 23, reason: null });
    expect(report.checks.masters).toEqual({ status: 'ok', count: 87476 });
    expect(report.checks.geoapify).toEqual({ keyConfigured: true, mode: 'live' });
    expect(report.checks.budget).toEqual({
      status: 'ok',
      dayUtc: '2026-12-15',
      used: 1,
      left: 1999,
      limit: 2000,
    });
    expect(report.problems).toEqual([]);
  });

  it('rolls up to degraded and HTTP 200 for zero masters, a used-up budget, or live without a key', () => {
    const noMasters = rollupHealth(facts({ mastersCount: 0 }));
    expect(noMasters.status).toBe('degraded');
    expect(healthHttpStatus(noMasters.status)).toBe(200);
    expect(noMasters.checks.masters).toEqual({ status: 'degraded', count: 0 });
    expect(noMasters.problems).toEqual([PROBLEM_NO_MASTERS]);

    const usedUp = rollupHealth(facts({ budgetUsed: 2000 }));
    expect(usedUp.status).toBe('degraded');
    expect(healthHttpStatus(usedUp.status)).toBe(200);
    expect(usedUp.checks.budget).toMatchObject({ status: 'degraded', used: 2000, left: 0, limit: 2000 });
    expect(usedUp.problems).toEqual([PROBLEM_BUDGET_USED_UP]);

    const over = rollupHealth(facts({ budgetUsed: 2001 }));
    expect(over.checks.budget.left).toBe(0);
    expect(over.status).toBe('degraded');

    const missingKey = rollupHealth(
      facts({ keyConfigured: false, mode: 'stub', liveIntendedWithoutKey: true }),
    );
    expect(missingKey.status).toBe('degraded');
    expect(healthHttpStatus(missingKey.status)).toBe(200);
    expect(missingKey.checks.geoapify).toEqual({ keyConfigured: false, mode: 'stub' });
    expect(missingKey.problems).toEqual([PROBLEM_LIVE_WITHOUT_KEY]);

    const all = rollupHealth(
      facts({
        mastersCount: 0,
        budgetUsed: 2000,
        keyConfigured: false,
        mode: 'stub',
        liveIntendedWithoutKey: true,
      }),
    );
    expect(all.status).toBe('degraded');
    expect(healthHttpStatus(all.status)).toBe(200);
    expect(all.problems).toEqual([PROBLEM_NO_MASTERS, PROBLEM_BUDGET_USED_UP, PROBLEM_LIVE_WITHOUT_KEY]);
  });

  it('rolls up to fail and HTTP 503 when the database errors or times out', () => {
    const refused = rollupHealth(
      facts({
        database: { ok: false, latencyMs: 12, errorName: 'ECONNREFUSED' },
        mastersCount: null,
        budgetUsed: null,
      }),
    );
    expect(refused.status).toBe('fail');
    expect(healthHttpStatus(refused.status)).toBe(503);
    expect(refused.checks.database).toEqual({ status: 'fail', latencyMs: 12, reason: 'ECONNREFUSED' });
    expect(refused.checks.masters).toEqual({ status: 'fail', count: null });
    expect(refused.checks.budget.status).toBe('fail');
    expect(refused.checks.budget.used).toBeNull();
    expect(refused.problems).toContain('Database unreachable: ECONNREFUSED');

    const timedOut = rollupHealth(
      facts({
        database: { ok: false, latencyMs: null, errorName: 'timeout' },
        mastersCount: null,
        budgetUsed: null,
      }),
    );
    expect(timedOut.status).toBe('fail');
    expect(healthHttpStatus(timedOut.status)).toBe(503);
    expect(timedOut.checks.database.reason).toBe('timeout');
    expect(timedOut.problems).toContain('Database unreachable: timeout');

    const leaked = rollupHealth(
      facts({
        database: {
          ok: false,
          latencyMs: 4,
          errorName: 'connect ECONNREFUSED postgresql://user:health-secret-db-password@db.internal/postgres',
        },
        mastersCount: null,
        budgetUsed: null,
      }),
    );
    expect(leaked.checks.database.reason).toBe('Error');
    expect(JSON.stringify(leaked)).not.toContain('health-secret-db-password');
    expect(JSON.stringify(leaked)).not.toContain('db.internal');
  });

  it('keeps only an error name or code from a thrown database error', () => {
    expect(DATABASE_CHECK_TIMEOUT_MS).toBe(5_000);
    expect(HEALTH_CALL_TIMEOUT_MS).toBe(8_000);
    expect(
      databaseErrorLabel(
        Object.assign(new Error('password authentication failed for user "health-secret-user"'), { code: '28P01' }),
      ),
    ).toBe('28P01');
    expect(databaseErrorLabel(new Error('health-secret-db-password in the message'))).toBe('Error');
    expect(databaseErrorLabel(Object.assign(new Error('slow'), { name: 'TimeoutError' }))).toBe('TimeoutError');
  });

  it('fails the database checks on timeout without waiting for the full deadline of the other timer', async () => {
    const databaseStarted = Date.now();
    const databaseTimeout = await runHealthCheck({
      now: new Date('2026-12-15T16:00:00.000Z'),
      databaseTimeoutMs: 30,
      callTimeoutMs: 2_000,
      queryFn: () => new Promise(() => {}),
    });
    expect(Date.now() - databaseStarted).toBeLessThan(500);
    expect(databaseTimeout.status).toBe('fail');
    expect(healthHttpStatus(databaseTimeout.status)).toBe(503);
    expect(databaseTimeout.checks.database.reason).toBe('timeout');

    const callStarted = Date.now();
    const callTimeout = await runHealthCheck({
      now: new Date('2026-12-15T16:00:00.000Z'),
      databaseTimeoutMs: 10_000,
      callTimeoutMs: 30,
      queryFn: () => new Promise(() => {}),
    });
    expect(Date.now() - callStarted).toBeLessThan(500);
    expect(callTimeout.status).toBe('fail');
    expect(callTimeout.checks.database.reason).toBe('timeout');
    expect(callTimeout.problems).toContain('Database unreachable: timeout');
  });

  it('uses the masters count and the VER-005 budget count in the rollup', async () => {
    const noMasters = await runHealthCheck({
      now: new Date('2026-12-15T16:00:00.000Z'),
      queryFn: scripted(0, 1),
    });
    expect(noMasters.status).toBe('degraded');
    expect(healthHttpStatus(noMasters.status)).toBe(200);
    expect(noMasters.checks.masters).toEqual({ status: 'degraded', count: 0 });
    expect(noMasters.problems).toContain(PROBLEM_NO_MASTERS);

    const usedUp = await runHealthCheck({
      now: new Date('2026-12-15T16:00:00.000Z'),
      queryFn: scripted(10, 2000),
    });
    expect(usedUp.status).toBe('degraded');
    expect(usedUp.checks.budget).toMatchObject({ status: 'degraded', used: 2000, left: 0, limit: 2000 });

    const secret = 'health-secret-db-password';
    const failed = await runHealthCheck({
      queryFn: async () => {
        throw Object.assign(new Error(`connect ${secret} postgresql://health-secret-user:${secret}@db.internal/postgres`), {
          code: 'ECONNREFUSED',
        });
      },
    });
    expect(failed.status).toBe('fail');
    expect(healthHttpStatus(failed.status)).toBe(503);
    expect(failed.checks.database.reason).toBe('ECONNREFUSED');
    expect(JSON.stringify(failed)).not.toContain(secret);
    expect(JSON.stringify(failed)).not.toContain('db.internal');
  });

  it('matches the masters count and today\'s budget on a signed-in call, and does not call Geoapify', async () => {
    await withEnv({ VERCEL_DEPLOYMENT_ID: 'dpl_health_test', VERCEL_ENV: 'preview' }, async () => {
      const mock = mockFetch(() => geoapifyResult());
      try {
        const response = await health(await signedRequest());
        expect(response.status).toBe(200);
        expect(response.headers.get('cache-control')).toBe('private, no-store');
        const body = await response.json();
        const masters = await query<{ n: number }>('SELECT count(*)::int AS n FROM master_address');
        const stats = await loadStats();
        const used = await geoapifyCallsToday({
          query: ((text: string) => query(text)) as PoolClient['query'],
        });
        const counted = await query<{ n: number }>(CALLS_TODAY_SQL);
        const limit = verificationDailyBudget();
        expect(body.status).toBe('ok');
        expect(body.app).toEqual({
          version: APP_VERSION,
          deploymentId: 'dpl_health_test',
          environment: 'preview',
        });
        expect(body.checks.database.status).toBe('ok');
        expect(typeof body.checks.database.latencyMs).toBe('number');
        expect(body.checks.masters).toEqual({ status: 'ok', count: masters.rows[0]?.n });
        expect(body.checks.masters.count).toBeGreaterThan(0);
        expect(body.checks.budget).toEqual({
          status: 'ok',
          dayUtc: utcDay(new Date()),
          used,
          left: limit - used,
          limit,
        });
        expect(body.checks.budget.used).toBe(stats.verificationCallsToday);
        expect(body.checks.budget.used).toBe(counted.rows[0]?.n);
        expect(body.checks.geoapify).toEqual({ keyConfigured: false, mode: 'stub' });
        expect(body.problems).toEqual([]);
        expect(mock.calls).toEqual([]);
      } finally {
        mock.restore();
      }
    });
  });

  it('returns degraded HTTP 200 when the daily budget is used up', async () => {
    await withEnv({ VERIFICATION_DAILY_BUDGET: '0' }, async () => {
      const response = await health(await signedRequest());
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.status).toBe('degraded');
      expect(body.checks.budget.status).toBe('degraded');
      expect(body.checks.budget.limit).toBe(0);
      expect(body.checks.budget.left).toBe(0);
      expect(body.problems).toContain(PROBLEM_BUDGET_USED_UP);
    });
  });

  it('returns degraded HTTP 200 when live mode is set without a key, and never calls Geoapify for ?deep=1', async () => {
    await withEnv({ VERIFICATION_MODE: 'live', GEOAPIFY_API_KEY: '' }, async () => {
      const response = await health(await signedRequest());
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.status).toBe('degraded');
      expect(body.checks.geoapify).toEqual({ keyConfigured: false, mode: 'stub' });
      expect(body.problems).toContain(PROBLEM_LIVE_WITHOUT_KEY);
    });

    await withEnv(LIVE_ENV, async () => {
      const mock = mockFetch(() => geoapifyResult());
      try {
        const plain = await health(await signedRequest());
        const deep = await health(await signedRequest('http://localhost/api/health?deep=1'));
        expect(plain.status).toBe(200);
        expect(deep.status).toBe(200);
        expect(mock.calls).toEqual([]);
        const body = await deep.json();
        expect(body.checks.geoapify).toEqual({ keyConfigured: true, mode: 'live' });
        expect(JSON.stringify(body)).not.toContain('test-key-do-not-leak');
        expect(body.status).toBe('ok');
      } finally {
        mock.restore();
      }
    });
  });
});
