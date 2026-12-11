import type { PoolClient } from 'pg';
import { query } from '@/lib/db';
import { liveModeMissingKey, verificationSettings } from '@/lib/verify/config';
import { geoapifyCallsToday } from '@/lib/verify/run';
import { APP_VERSION } from '@/lib/version';

/** Database checks (SELECT 1, masters count, today's budget) share this deadline. */
export const DATABASE_CHECK_TIMEOUT_MS = 5_000;

/** The whole health call, including the database checks, stops here. */
export const HEALTH_CALL_TIMEOUT_MS = 8_000;

export const PROBLEM_NO_MASTERS = 'No masters: seed missing';
export const PROBLEM_BUDGET_USED_UP = 'Daily verification budget used up';
export const PROBLEM_LIVE_WITHOUT_KEY = 'Live verification mode without a Geoapify key';

const SELECT_ONE_SQL = 'SELECT 1';
const MASTERS_COUNT_SQL = 'SELECT count(*)::int AS n FROM master_address';

/** Error name or code only. Rejects messages, which can carry host or credential text. */
const SAFE_REASON = /^[A-Za-z0-9_]{1,32}$/;

export type HealthStatus = 'ok' | 'degraded' | 'fail';

export type HealthReport = {
  status: HealthStatus;
  checkedAt: string;
  app: {
    version: string;
    deploymentId: string | null;
    environment: string | null;
  };
  checks: {
    database: { status: 'ok' | 'fail'; latencyMs: number | null; reason: string | null };
    masters: { status: 'ok' | 'degraded' | 'fail'; count: number | null };
    geoapify: { keyConfigured: boolean; mode: 'stub' | 'live' };
    budget: {
      status: 'ok' | 'degraded' | 'fail';
      dayUtc: string;
      used: number | null;
      left: number | null;
      limit: number;
    };
  };
  problems: string[];
};

export type HealthFacts = {
  now: Date;
  version: string;
  deploymentId: string | null;
  environment: string | null;
  database: { ok: true; latencyMs: number } | { ok: false; latencyMs: number | null; errorName: string };
  mastersCount: number | null;
  keyConfigured: boolean;
  mode: 'stub' | 'live';
  liveIntendedWithoutKey: boolean;
  dayUtc: string;
  budgetUsed: number | null;
  budgetLimit: number;
};

export type HealthQuery = (text: string, values?: unknown[]) => Promise<{ rows: ReadonlyArray<Record<string, unknown>> }>;

export type HealthCheckOptions = {
  now?: Date;
  databaseTimeoutMs?: number;
  callTimeoutMs?: number;
  queryFn?: HealthQuery;
};

type DbOutcome =
  | { kind: 'ok'; latencyMs: number; masters: number; used: number }
  | { kind: 'error'; latencyMs: number | null; error: unknown }
  | { kind: 'timeout' };

export function healthHttpStatus(status: HealthStatus): 200 | 503 {
  return status === 'fail' ? 503 : 200;
}

export function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

export function databaseErrorLabel(error: unknown): string {
  if (!error || typeof error !== 'object') return 'Error';
  const code = 'code' in error && typeof error.code === 'string' ? error.code : '';
  if (isPublicReason(code)) return code;
  const name = 'name' in error && typeof error.name === 'string' ? error.name : '';
  if (name !== 'Error' && isPublicReason(name)) return name;
  return 'Error';
}

export function problemDatabase(reason: string): string {
  return `Database unreachable: ${publicReason(reason)}`;
}

/**
 * Pure status rollup (APP-006). Fail wins over degraded.
 * Database failure or timeout is fail. Zero masters, a used-up budget, or
 * live mode without a key is degraded. Otherwise ok.
 */
export function rollupHealth(facts: HealthFacts): HealthReport {
  const problems: string[] = [];
  let status: HealthStatus = 'ok';

  const databaseReason = facts.database.ok ? null : publicReason(facts.database.errorName);
  if (!facts.database.ok) {
    status = 'fail';
    problems.push(problemDatabase(facts.database.errorName));
  }

  let mastersStatus: HealthReport['checks']['masters']['status'] = 'ok';
  if (facts.mastersCount === null) {
    mastersStatus = 'fail';
  } else if (facts.mastersCount === 0) {
    mastersStatus = 'degraded';
    problems.push(PROBLEM_NO_MASTERS);
    if (status !== 'fail') status = 'degraded';
  }

  let budgetStatus: HealthReport['checks']['budget']['status'] = 'ok';
  let used: number | null = null;
  let left: number | null = null;
  if (facts.budgetUsed === null) {
    budgetStatus = 'fail';
  } else {
    used = facts.budgetUsed;
    left = Math.max(0, facts.budgetLimit - used);
    if (used >= facts.budgetLimit) {
      budgetStatus = 'degraded';
      problems.push(PROBLEM_BUDGET_USED_UP);
      if (status !== 'fail') status = 'degraded';
    }
  }

  if (facts.liveIntendedWithoutKey) {
    problems.push(PROBLEM_LIVE_WITHOUT_KEY);
    if (status !== 'fail') status = 'degraded';
  }

  return {
    status,
    checkedAt: facts.now.toISOString(),
    app: {
      version: facts.version,
      deploymentId: facts.deploymentId,
      environment: facts.environment,
    },
    checks: {
      database: {
        status: facts.database.ok ? 'ok' : 'fail',
        latencyMs: facts.database.latencyMs,
        reason: databaseReason,
      },
      masters: { status: mastersStatus, count: facts.mastersCount },
      geoapify: { keyConfigured: facts.keyConfigured, mode: facts.mode },
      budget: {
        status: budgetStatus,
        dayUtc: facts.dayUtc,
        used,
        left,
        limit: facts.budgetLimit,
      },
    },
    problems,
  };
}

export async function runHealthCheck(options: HealthCheckOptions = {}): Promise<HealthReport> {
  const now = options.now ?? new Date();
  const callTimeoutMs = options.callTimeoutMs ?? HEALTH_CALL_TIMEOUT_MS;
  const databaseTimeoutMs = options.databaseTimeoutMs ?? DATABASE_CHECK_TIMEOUT_MS;
  const queryFn = options.queryFn ?? ((text, values) => query(text, values ?? []));
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), callTimeoutMs);
  try {
    const facts = await collectHealth(queryFn, databaseTimeoutMs, now, abort.signal);
    return rollupHealth(facts);
  } catch (error) {
    return rollupHealth(failedFacts(now, databaseErrorLabel(error)));
  } finally {
    clearTimeout(timer);
  }
}

async function collectHealth(
  queryFn: HealthQuery,
  databaseTimeoutMs: number,
  now: Date,
  signal: AbortSignal,
): Promise<HealthFacts> {
  const shared = environmentFacts(now);
  const outcome = await runDatabaseChecks(queryFn, databaseTimeoutMs, signal);
  if (outcome.kind === 'timeout') {
    return { ...shared, database: { ok: false, latencyMs: null, errorName: 'timeout' }, mastersCount: null, budgetUsed: null };
  }
  if (outcome.kind === 'error') {
    return {
      ...shared,
      database: { ok: false, latencyMs: outcome.latencyMs, errorName: databaseErrorLabel(outcome.error) },
      mastersCount: null,
      budgetUsed: null,
    };
  }
  return {
    ...shared,
    database: { ok: true, latencyMs: outcome.latencyMs },
    mastersCount: outcome.masters,
    budgetUsed: outcome.used,
  };
}

function environmentFacts(now: Date): Omit<HealthFacts, 'database' | 'mastersCount' | 'budgetUsed'> {
  const settings = verificationSettings();
  return {
    now,
    version: APP_VERSION,
    deploymentId: blankToNull(process.env.VERCEL_DEPLOYMENT_ID),
    environment: blankToNull(process.env.VERCEL_ENV),
    keyConfigured: settings.apiKey.length > 0,
    mode: settings.mode,
    liveIntendedWithoutKey: liveModeMissingKey(),
    dayUtc: utcDay(now),
    budgetLimit: settings.dailyBudget,
  };
}

function failedFacts(now: Date, errorName: string): HealthFacts {
  return {
    ...environmentFacts(now),
    database: { ok: false, latencyMs: null, errorName },
    mastersCount: null,
    budgetUsed: null,
  };
}

function runDatabaseChecks(queryFn: HealthQuery, timeoutMs: number, signal: AbortSignal): Promise<DbOutcome> {
  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (value: DbOutcome) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(value);
    };

    if (signal.aborted || timeoutMs <= 0) {
      finish({ kind: 'timeout' });
      return;
    }

    timer = setTimeout(() => finish({ kind: 'timeout' }), timeoutMs);
    signal.addEventListener(
      'abort',
      () => finish({ kind: 'timeout' }),
      { once: true },
    );
    if (signal.aborted) finish({ kind: 'timeout' });

    void (async () => {
      const started = performance.now();
      try {
        await queryFn(SELECT_ONE_SQL);
        const latencyMs = Math.max(0, Math.round(performance.now() - started));
        const masters = await queryFn(MASTERS_COUNT_SQL);
        const used = await geoapifyCallsToday(asClient(queryFn));
        finish({ kind: 'ok', latencyMs, masters: readCount(masters.rows[0]?.n), used });
      } catch (error) {
        const latencyMs = Math.max(0, Math.round(performance.now() - started));
        finish({ kind: 'error', latencyMs, error });
      }
    })();
  });
}

function asClient(queryFn: HealthQuery): Pick<PoolClient, 'query'> {
  return {
    query: (async (text: string, values?: unknown[]) => queryFn(text, values)) as PoolClient['query'],
  };
}

function readCount(value: unknown): number {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0) return value;
  if (typeof value === 'string' && /^\d+$/.test(value)) return Number(value);
  throw Object.assign(new Error('count'), { code: 'BAD_COUNT' });
}

function blankToNull(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function publicReason(reason: string): string {
  if (!isPublicReason(reason)) return 'Error';
  const secrets = [
    process.env.APP_PASSWORD,
    process.env.GEOAPIFY_API_KEY,
    process.env.DATABASE_URL,
    process.env.DATABASE_URL_UNPOOLED,
  ];
  if (secrets.some((secret) => secret && secret === reason)) return 'Error';
  return reason;
}

function isPublicReason(reason: string): boolean {
  return SAFE_REASON.test(reason);
}
