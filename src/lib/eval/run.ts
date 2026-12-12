import { performance } from 'node:perf_hooks';
import type { Client } from 'pg';
import { closePool } from '@/lib/db';
import { GENERATOR_VERSION, MAX_VOLUME, MIN_VOLUME } from '@/lib/eval/catalog';
import {
  generateRecords,
  loadCleanMasters,
  mastersFingerprint,
  type DirtyRecord,
} from '@/lib/eval/generate';
import {
  bandRows,
  computeMetrics,
  isCorrect,
  latencySummary,
  mutationRows,
  predictedMaster,
  thresholdGrid,
  type BandRow,
  type EvalOutcome,
  type Grid,
  type Latency,
  type Metrics,
  type MutationRow,
} from '@/lib/eval/metrics';
import { summarizeFinishedRuns } from '@/lib/eval/summary';
import { matchConfig, type MatchWeights } from '@/lib/match/config';
import { matchAddress } from '@/lib/match/pipeline';
import { distinctUnits } from '@/lib/match/score';
import { createClient, isLocalConnection } from '@/lib/pg-client';
import { APP_VERSION } from '@/lib/version';

export type AcceptanceCheck = {
  id: string;
  check: string;
  status: 'pass' | 'fail' | 'info';
  /** A failed critical check means the harness itself cannot be trusted, and the script exits non-zero. */
  critical: boolean;
  detail: string;
};

export type EvaluationReport = {
  schema_version: 1;
  label: string;
  app_version: string;
  generated_at: string;
  database: {
    kind: 'local' | 'remote';
    label: string;
    masters_count_before: number;
    masters_count_after: number;
    seeded_masters: number;
    masters_fingerprint: string;
  };
  batch: {
    name: string;
    seed: string;
    volume: number;
    generator_version: string;
    mix: Record<string, number>;
    records: number;
    real: number;
    fake: number;
  };
  run: {
    evaluation_run_id: string;
    strong_threshold: number;
    middle_threshold: number;
    weights: MatchWeights;
    verification_mode: 'stub';
    provider_requests: number;
  };
  headline: {
    correct_auto_links: number;
    wrong_auto_links: number;
    wrong_auto_links_real: number;
    wrong_auto_links_fake: number;
    review_band_rate: number | null;
    review_band_records: number;
    missed_matches: number;
    new_masters_from_unverified_input: number;
    latency: Latency;
  };
  metrics: Metrics;
  bands: BandRow[];
  mutations: MutationRow[];
  grid: Grid;
  acceptance: AcceptanceCheck[];
  harness_ok: boolean;
};

export type EvaluateOptions = {
  batchName: string;
  strong: number;
  middle: number;
  label: string;
  dbLabel: string;
  now?: () => Date;
};

type DirtyRow = {
  dirty_record_id: string;
  seq: number;
  dirty_text: string;
  expected_master_id: string | null;
  is_fake: boolean;
  mutation_types: string[];
  expected_outcome: string;
};

/**
 * Pins the process to the stub path for the length of one run: verification mode stub, no Geoapify key,
 * and a fetch that refuses every call (and counts them).
 */
function pinStub(strong: number, middle: number): { restore: () => void; calls: () => number } {
  const names = ['VERIFICATION_MODE', 'GEOAPIFY_API_KEY', 'MATCH_STRONG_THRESHOLD', 'MATCH_MIDDLE_THRESHOLD'] as const;
  const saved = new Map<string, string | undefined>(names.map((name) => [name, process.env[name]]));
  const savedFetch = globalThis.fetch;
  let calls = 0;
  process.env.VERIFICATION_MODE = 'stub';
  delete process.env.GEOAPIFY_API_KEY;
  process.env.MATCH_STRONG_THRESHOLD = String(strong);
  process.env.MATCH_MIDDLE_THRESHOLD = String(middle);
  globalThis.fetch = (async () => {
    calls += 1;
    throw new Error('Evaluation never makes provider requests (PIPE-008)');
  }) as typeof fetch;
  return {
    calls: () => calls,
    restore: () => {
      for (const [name, value] of saved) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
      globalThis.fetch = savedFetch;
    },
  };
}

async function countMasters(client: Pick<Client, 'query'>): Promise<number> {
  const result = await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM master_address`);
  return result.rows[0]?.n ?? 0;
}

async function loadBatch(client: Pick<Client, 'query'>, name: string) {
  const batch = await client.query<{
    dirty_batch_id: string;
    name: string;
    seed: string;
    target_volume: number;
    mix: Record<string, number>;
    generator_version: string;
  }>(
    `SELECT dirty_batch_id, name, seed::text AS seed, target_volume, mix, generator_version
     FROM dirty_batch WHERE name = $1`,
    [name],
  );
  if (batch.rows.length === 0) {
    throw new Error(`No dirty batch named "${name}". Run scripts/generate_dirty.ts first.`);
  }
  if (batch.rows.length > 1) throw new Error(`More than one dirty batch is named "${name}".`);
  const head = batch.rows[0] as NonNullable<(typeof batch.rows)[number]>;
  const records = await client.query<DirtyRow>(
    `SELECT dirty_record_id, seq, dirty_text, expected_master_id, is_fake, mutation_types, expected_outcome
     FROM dirty_record WHERE dirty_batch_id = $1 ORDER BY seq`,
    [head.dirty_batch_id],
  );
  return { batch: head, records: records.rows };
}

function sameRecord(stored: DirtyRow, regenerated: DirtyRecord | undefined): boolean {
  return (
    regenerated !== undefined &&
    stored.dirty_text === regenerated.dirty_text &&
    stored.expected_master_id === regenerated.expected_master_id &&
    stored.is_fake === regenerated.is_fake &&
    stored.mutation_types.join(';') === regenerated.mutation_types.join(';') &&
    stored.expected_outcome === regenerated.expected_outcome
  );
}

/**
 * EVAL-003. Sends every dirty record through the real match path in stub mode and scores the result.
 * It writes `source_address` (channel `evaluation`), `evaluation_run` and `evaluation_result`; it never writes a master.
 */
export async function runEvaluation(options: EvaluateOptions): Promise<EvaluationReport> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not set');
  const now = options.now ?? (() => new Date());
  const pin = pinStub(options.strong, options.middle);
  const client = createClient(connectionString);
  await client.connect();
  try {
    const { batch, records } = await loadBatch(client, options.batchName);
    if (records.length === 0) throw new Error(`Dirty batch "${options.batchName}" has no records`);
    const config = matchConfig();
    const mastersBefore = await countMasters(client);

    const run = await client.query<{ evaluation_run_id: string }>(
      `INSERT INTO evaluation_run (dirty_batch_id, strong_threshold, middle_threshold, weights, verification_mode)
       VALUES ($1, $2, $3, $4::jsonb, 'stub') RETURNING evaluation_run_id`,
      [batch.dirty_batch_id, config.strongThreshold, config.middleThreshold, JSON.stringify(config.weights)],
    );
    const runId = (run.rows[0] as { evaluation_run_id: string }).evaluation_run_id;

    const outcomes: EvalOutcome[] = [];
    for (const record of records) {
      const started = performance.now();
      const response = await matchAddress(record.dirty_text, 'evaluation', {
        batchRef: batch.name,
        evaluation: { dirtyRecordId: record.dirty_record_id },
      });
      const latency = performance.now() - started;
      const top = response.candidates[0];
      const parsedUnit = response.parsed.unit;
      const siblings = top && !parsedUnit ? await distinctUnits(client, top) : 1;
      outcomes.push({
        dirty_record_id: record.dirty_record_id,
        source_id: response.source_id,
        seq: record.seq,
        is_fake: record.is_fake,
        expected_master_id: record.expected_master_id,
        mutation_types: record.mutation_types,
        expected_outcome: record.expected_outcome,
        band: response.band,
        decision: response.decision,
        linked_master_id: response.master_id,
        top_master_id: top?.master_id ?? null,
        top_score: top ? top.total_score : null,
        top_unit: top?.unit ?? null,
        parsed_unit: parsedUnit,
        siblings,
        latency_ms: latency,
      });
    }

    await client.query('BEGIN');
    try {
      const chunk = 200;
      for (let start = 0; start < outcomes.length; start += chunk) {
        const slice = outcomes.slice(start, start + chunk);
        const values: unknown[] = [];
        const rows = slice.map((outcome, index) => {
          const base = index * 8;
          values.push(
            runId,
            outcome.dirty_record_id,
            outcome.source_id,
            outcome.band,
            outcome.decision,
            predictedMaster(outcome),
            outcome.expected_master_id,
            isCorrect(outcome),
          );
          return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8})`;
        });
        await client.query(
          `INSERT INTO evaluation_result (
             evaluation_run_id, dirty_record_id, source_id, predicted_band, predicted_decision,
             predicted_master_id, expected_master_id, is_correct
           ) VALUES ${rows.join(', ')}`,
          values,
        );
      }
      await client.query(`UPDATE evaluation_run SET finished_at = now() WHERE evaluation_run_id = $1`, [runId]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }

    const mastersAfter = await countMasters(client);
    const newMasterDecisions = outcomes.filter((outcome) => outcome.decision === 'new_master').length;
    const newMasters = Math.max(mastersAfter - mastersBefore, 0) + newMasterDecisions;
    const reviewRows = await client.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM review_queue rq
       JOIN source_address sa ON sa.source_id = rq.source_id
       WHERE sa.input_channel = 'evaluation' AND sa.batch_ref = $1`,
      [batch.name],
    );

    const masters = await loadCleanMasters(client);
    const regenerated =
      batch.generator_version === GENERATOR_VERSION
        ? generateRecords(masters, { seed: BigInt(batch.seed), volume: batch.target_volume, batchName: batch.name })
        : null;
    const mismatches = regenerated
      ? records.filter((record, index) => !sameRecord(record, regenerated.records[index])).length +
        Math.abs(records.length - regenerated.records.length)
      : null;

    const truth = await client.query<{ bad_fake: number; bad_real: number; missing_master: number }>(
      `SELECT
         count(*) FILTER (WHERE is_fake AND (expected_master_id IS NOT NULL))::int AS bad_fake,
         count(*) FILTER (WHERE NOT is_fake AND expected_master_id IS NULL)::int AS bad_real,
         count(*) FILTER (WHERE NOT is_fake AND expected_master_id IS NOT NULL
                          AND NOT EXISTS (SELECT 1 FROM master_address m WHERE m.master_id = expected_master_id))::int AS missing_master
       FROM dirty_record WHERE dirty_batch_id = $1`,
      [batch.dirty_batch_id],
    );

    const finished = await summarizeFinishedRuns(client, batch.name);
    const storedRun = finished.find((row) => row.evaluation_run_id === runId);
    const metrics = computeMetrics(outcomes);
    const bands = bandRows(outcomes);
    const mutations = mutationRows(outcomes);
    const grid = thresholdGrid(outcomes);
    const latency = latencySummary(outcomes.map((outcome) => outcome.latency_ms));
    const providerRequests = pin.calls();

    const acceptance = buildAcceptance({
      batch,
      records,
      metrics,
      newMasters,
      providerRequests,
      reviewRows: reviewRows.rows[0]?.n ?? 0,
      mismatches,
      truth: truth.rows[0] ?? { bad_fake: 0, bad_real: 0, missing_master: 0 },
      grid,
      bandCount: bands.length,
      mutationCount: mutations.length,
      writtenResults: storedRun?.records ?? 0,
    });

    return {
      schema_version: 1,
      label: options.label,
      app_version: APP_VERSION,
      generated_at: now().toISOString(),
      database: {
        kind: isLocalConnection(connectionString) ? 'local' : 'remote',
        label: options.dbLabel,
        masters_count_before: mastersBefore,
        masters_count_after: mastersAfter,
        seeded_masters: masters.length,
        masters_fingerprint: mastersFingerprint(masters),
      },
      batch: {
        name: batch.name,
        seed: batch.seed,
        volume: batch.target_volume,
        generator_version: batch.generator_version,
        mix: batch.mix,
        records: records.length,
        real: metrics.real,
        fake: metrics.fake,
      },
      run: {
        evaluation_run_id: runId,
        strong_threshold: config.strongThreshold,
        middle_threshold: config.middleThreshold,
        weights: config.weights,
        verification_mode: 'stub',
        provider_requests: providerRequests,
      },
      headline: {
        correct_auto_links: metrics.correct_auto_links,
        wrong_auto_links: metrics.wrong_auto_links,
        wrong_auto_links_real: metrics.wrong_auto_links_real,
        wrong_auto_links_fake: metrics.wrong_auto_links_fake,
        review_band_rate: metrics.review_rate,
        review_band_records: metrics.review_records,
        missed_matches: metrics.missed_matches,
        new_masters_from_unverified_input: newMasters,
        latency,
      },
      metrics,
      bands,
      mutations,
      grid,
      acceptance,
      harness_ok: acceptance.every((check) => !(check.critical && check.status === 'fail')),
    };
  } finally {
    pin.restore();
    await client.end();
  }
}

export async function shutdown(): Promise<void> {
  await closePool();
}

function buildAcceptance(input: {
  batch: { name: string; target_volume: number; generator_version: string };
  records: DirtyRow[];
  metrics: Metrics;
  newMasters: number;
  providerRequests: number;
  reviewRows: number;
  mismatches: number | null;
  truth: { bad_fake: number; bad_real: number; missing_master: number };
  grid: Grid;
  bandCount: number;
  mutationCount: number;
  writtenResults: number;
}): AcceptanceCheck[] {
  const { metrics, truth } = input;
  const checks: AcceptanceCheck[] = [];
  const add = (
    id: string,
    check: string,
    ok: boolean,
    detail: string,
    critical = false,
    info = false,
  ): void => {
    checks.push({ id, check, status: info ? 'info' : ok ? 'pass' : 'fail', critical, detail });
  };

  if (input.mismatches === null) {
    add(
      'EVAL-001',
      'Same seed and masters give the same records',
      true,
      `Batch used generator ${input.batch.generator_version}; this build is ${GENERATOR_VERSION}, so the rebuild was skipped.`,
      false,
      true,
    );
  } else {
    add(
      'EVAL-001',
      'Same seed and masters give the same records',
      input.mismatches === 0,
      input.mismatches === 0
        ? `Regenerated ${input.records.length} records from the batch seed; all match the stored rows.`
        : `${input.mismatches} stored records differ from a regeneration (masters or generator changed since the batch was made).`,
      true,
    );
  }
  const inRange = input.batch.target_volume >= MIN_VOLUME && input.batch.target_volume <= MAX_VOLUME;
  add(
    'EVAL-001',
    `Volume is ${MIN_VOLUME} to ${MAX_VOLUME}`,
    inRange,
    `Batch volume is ${input.batch.target_volume}.`,
  );
  add(
    'EVAL-002',
    'Fake records have no expected master and is_fake true; real records have an existing expected master',
    truth.bad_fake === 0 && truth.bad_real === 0 && truth.missing_master === 0,
    `${truth.bad_fake} fake with a master, ${truth.bad_real} real without one, ${truth.missing_master} pointing at a missing master.`,
    true,
  );
  add(
    'EVAL-003',
    'Report has a row per band and a row per mutation type',
    input.bandCount === 3 && input.mutationCount === 16 && input.writtenResults === input.records.length,
    `${input.bandCount} band rows, ${input.mutationCount} mutation rows, ${input.writtenResults} evaluation_result rows written.`,
  );
  add(
    'EVAL-004',
    'Report has the threshold grid and a recommended pair',
    input.grid.cells.length === 11 * 21,
    input.grid.recommended
      ? `${input.grid.cells.length} grid cells; recommended strong ${input.grid.recommended.strong.toFixed(2)}, middle ${input.grid.recommended.middle.toFixed(2)}.`
      : `${input.grid.cells.length} grid cells; no pair reaches strong precision ${input.grid.precision_target}, so no pair is recommended.`,
  );
  add(
    'PIPE-008',
    'Stub mode: no provider request',
    input.providerRequests === 0,
    `${input.providerRequests} provider requests.`,
    true,
  );
  add(
    'EVAL-003',
    'No master created from unverified input',
    input.newMasters === 0,
    `${input.newMasters} new masters during the run.`,
    true,
  );
  add(
    'EVAL-003',
    'Evaluation opens no review rows',
    input.reviewRows === 0,
    `${input.reviewRows} review_queue rows for this batch's evaluation sources.`,
    true,
  );
  add(
    'SCORECARD',
    'No fake record is auto-linked',
    metrics.wrong_auto_links_fake === 0,
    `${metrics.wrong_auto_links_fake} of ${metrics.fake} fake records were auto-linked to a real master.`,
  );
  add(
    'SCORECARD',
    `Strong band precision at least ${input.grid.precision_target}`,
    metrics.strong_precision !== null && metrics.strong_precision >= input.grid.precision_target,
    metrics.strong_precision === null
      ? 'No strong-band records.'
      : `Strong band precision is ${(metrics.strong_precision * 100).toFixed(1)}% (target is a proposal, SPEC EVAL-004).`,
  );
  return checks;
}
