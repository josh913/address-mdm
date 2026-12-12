import { mkdtemp, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { runEvaluate } from '../scripts/evaluate';
import { runGenerate } from '../scripts/generate_dirty';
import { query } from '../src/lib/db';
import { DEFAULT_SEED, MUTATION_TYPES } from '../src/lib/eval/catalog';
import {
  computeMetrics,
  isCorrect,
  latencySummary,
  percentile,
  predictedMaster,
  type EvalOutcome,
} from '../src/lib/eval/metrics';
import { runEvaluation, type EvaluationReport } from '../src/lib/eval/run';
import { matchAddress } from '../src/lib/match/pipeline';
import { MatchInputError } from '../src/lib/match/types';
import { loadStats } from '../src/lib/stats';
import { LIVE_ENV, withEnv } from './env';

const BATCH = 'test_003';
let report: EvaluationReport;
let outDir: string;
let mastersBefore = 0;
let fetchCalls: string[] = [];
let files: string[] = [];

beforeAll(async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'eval-003-'));
  outDir = path.join(dir, 'reports');
  await runGenerate({ seed: DEFAULT_SEED, volume: 500, batchName: BATCH, outDir: path.join(dir, 'gen'), writeDb: true });
  mastersBefore = (await query<{ n: number }>(`SELECT count(*)::int AS n FROM master_address`)).rows[0]?.n ?? 0;
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    fetchCalls.push(String(input));
    throw new Error('network disabled');
  }) as typeof fetch;
  try {
    // A live-looking environment must still run the evaluation in stub mode.
    await withEnv(LIVE_ENV, async () => {
      const result = await runEvaluate({
        batchName: BATCH,
        strong: 0.9,
        middle: 0.7,
        label: 'test-run',
        dbLabel: 'local-test',
        outDir,
      });
      report = result.report;
      files = result.files;
    });
  } finally {
    globalThis.fetch = original;
  }
});

describe('EVAL-003 evaluate script', () => {
  it('runs in stub mode: no provider request, no new master, no review row', async () => {
    expect(fetchCalls).toEqual([]);
    expect(report.run.verification_mode).toBe('stub');
    expect(report.run.provider_requests).toBe(0);
    expect(report.headline.new_masters_from_unverified_input).toBe(0);
    expect(report.database.masters_count_before).toBe(mastersBefore);
    expect(report.database.masters_count_after).toBe(mastersBefore);
    const reviews = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM review_queue rq JOIN source_address sa USING (source_id) WHERE sa.input_channel = 'evaluation'`,
    );
    expect(reviews.rows[0]?.n).toBe(0);
    const created = await query<{ n: number }>(`SELECT count(*)::int AS n FROM master_address WHERE origin <> 'seed'`);
    expect(created.rows[0]?.n).toBe(0);
    expect(report.harness_ok).toBe(true);
  });

  it('stores one evaluation_result per dirty record, tied to a dirty record and an evaluation source', async () => {
    const run = await query<{ verification_mode: string; finished: boolean; n: number }>(
      `SELECT r.verification_mode, r.finished_at IS NOT NULL AS finished,
              (SELECT count(*)::int FROM evaluation_result e WHERE e.evaluation_run_id = r.evaluation_run_id) AS n
       FROM evaluation_run r WHERE r.evaluation_run_id = $1`,
      [report.run.evaluation_run_id],
    );
    expect(run.rows[0]).toEqual({ verification_mode: 'stub', finished: true, n: 500 });
    const sources = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM source_address WHERE input_channel = 'evaluation' AND dirty_record_id IS NOT NULL AND batch_ref = $1`,
      [BATCH],
    );
    expect(sources.rows[0]?.n).toBe(500);
  });

  it('reports every band, every mutation type, the scorecard counts and latency', () => {
    expect(report.bands.map((row) => row.band)).toEqual(['strong', 'middle', 'low']);
    expect(report.mutations.map((row) => row.mutation_type)).toEqual([...MUTATION_TYPES]);
    const { metrics, headline, batch } = report;
    expect(batch.seed).toBe('20261210');
    expect(metrics.records).toBe(500);
    expect(metrics.strong_records + metrics.review_records + metrics.low_records).toBe(500);
    expect(headline.correct_auto_links + headline.wrong_auto_links).toBe(metrics.strong_records);
    expect(headline.review_band_rate).toBeCloseTo(metrics.review_records / 500, 10);
    expect(headline.missed_matches).toBe(metrics.low_records - metrics.fake_rejected);
    expect(headline.latency.count).toBe(500);
    expect(headline.latency.p50_ms as number).toBeLessThanOrEqual(headline.latency.p95_ms as number);
    expect(report.acceptance.filter((check) => check.critical).every((check) => check.status === 'pass')).toBe(true);
    expect(report.acceptance.find((check) => check.check.startsWith('Report has a row'))?.detail).toContain(
      '500 evaluation_result',
    );
    for (const id of ['EVAL-001', 'EVAL-002', 'EVAL-003', 'EVAL-004', 'PIPE-008']) {
      expect(report.acceptance.some((check) => check.id === id), id).toBe(true);
    }
  });

  it('keeps evaluation rows out of the stats page and the master source counts', async () => {
    const stats = await loadStats();
    const others = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM source_address WHERE input_channel <> 'evaluation'`,
    );
    const evaluation = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM source_address WHERE input_channel = 'evaluation'`,
    );
    expect(evaluation.rows[0]?.n).toBeGreaterThanOrEqual(500);
    expect(stats.sourcesByBand.reduce((sum, row) => sum + row.records, 0)).toBe(others.rows[0]?.n);
    expect(stats.sourcesByDecision.reduce((sum, row) => sum + row.records, 0)).toBe(others.rows[0]?.n);
  });

  it('writes the json and markdown report', async () => {
    expect(files.map((file) => path.basename(file))).toEqual(['test-run.json', 'test-run.md']);
    const json = JSON.parse(await readFile(files[0] as string, 'utf8')) as EvaluationReport;
    expect(json.run.evaluation_run_id).toBe(report.run.evaluation_run_id);
    expect(json.grid.cells).toHaveLength(231);
    const markdown = await readFile(files[1] as string, 'utf8');
    for (const heading of [
      '## Scorecard',
      '## Acceptance',
      '## Precision and recall per band',
      '## Per mutation type',
      '## Threshold grid',
    ]) {
      expect(markdown).toContain(heading);
    }
    expect(markdown).toContain('Seed | 20261210');
    expect(markdown).toContain('Correct auto-links');
    expect(markdown).toContain('Wrong auto-links (false merges)');
  });

  it('refuses live mode for an evaluation record and an unknown batch', async () => {
    await withEnv(LIVE_ENV, async () => {
      await expect(
        matchAddress('1 Test St, Toronto, ON', 'evaluation', {
          evaluation: { dirtyRecordId: '00000000-0000-4000-8000-000000000000' },
        }),
      ).rejects.toBeInstanceOf(MatchInputError);
    });
    await expect(
      runEvaluation({ batchName: 'no_such_batch', strong: 0.9, middle: 0.7, label: 'x', dbLabel: 'x' }),
    ).rejects.toThrow(/No dirty batch named/);
  });

  it('commits the official Neon baseline as markdown and json for the same run', async () => {
    const dir = path.resolve(__dirname, '../docs/eval');
    const markdown = await readFile(path.join(dir, 'baseline-v0.1.4.md'), 'utf8');
    const json = JSON.parse(await readFile(path.join(dir, 'baseline-v0.1.4.json'), 'utf8')) as EvaluationReport;
    expect(json.label).toBe('baseline-v0.1.4');
    expect(json.batch).toMatchObject({ name: 'dirty_v1', seed: '20261210' });
    expect(json.harness_ok).toBe(true);
    expect(json.run.verification_mode).toBe('stub');
    expect(json.run.provider_requests).toBe(0);
    expect(json.headline.new_masters_from_unverified_input).toBe(0);
    expect(markdown).toContain(json.run.evaluation_run_id);
    expect(markdown).toContain('Seed | 20261210');
  });
});

const outcome = (partial: Partial<EvalOutcome>): EvalOutcome => ({
  dirty_record_id: 'd',
  source_id: 's',
  seq: 1,
  is_fake: false,
  expected_master_id: 'A',
  mutation_types: ['typo'],
  expected_outcome: 'link_existing',
  band: 'strong',
  decision: 'linked',
  linked_master_id: 'A',
  top_master_id: 'A',
  top_score: 0.95,
  top_unit: null,
  parsed_unit: null,
  siblings: 1,
  latency_ms: 1,
  ...partial,
});

describe('EVAL-003 metric definitions', () => {
  it('counts correct and wrong auto-links, review, misses and fake rejections', () => {
    const outcomes = [
      outcome({}),
      outcome({ linked_master_id: 'B', top_master_id: 'B' }),
      outcome({ is_fake: true, expected_master_id: null, linked_master_id: 'B', top_master_id: 'B' }),
      outcome({ band: 'middle', decision: 'in_review', linked_master_id: null }),
      outcome({ band: 'middle', decision: 'in_review', linked_master_id: null, top_master_id: 'C' }),
      outcome({ band: 'low', decision: 'unresolved', linked_master_id: null, top_master_id: null, top_score: 0.3 }),
      outcome({
        band: 'low',
        decision: 'unresolved',
        is_fake: true,
        expected_master_id: null,
        linked_master_id: null,
        top_master_id: null,
      }),
    ];
    const metrics = computeMetrics(outcomes);
    expect(metrics.correct_auto_links).toBe(1);
    expect(metrics.wrong_auto_links).toBe(2);
    expect(metrics.wrong_auto_links_fake).toBe(1);
    expect(metrics.review_records).toBe(2);
    expect(metrics.review_correct_suggestions).toBe(1);
    expect(metrics.missed_matches).toBe(1);
    expect(metrics.fake_rejected).toBe(1);
    expect(metrics.strong_precision).toBeCloseTo(1 / 3, 10);
    expect(metrics.review_rate).toBeCloseTo(2 / 7, 10);
    expect(outcomes.map(isCorrect)).toEqual([true, false, false, true, false, false, true]);
    expect(predictedMaster(outcomes[3] as EvalOutcome)).toBe('A');
    expect(predictedMaster(outcomes[5] as EvalOutcome)).toBeNull();
  });

  it('uses nearest-rank percentiles', () => {
    expect(percentile([], 50)).toBeNull();
    expect(percentile([1, 2, 3, 4], 50)).toBe(2);
    expect(percentile([1, 2, 3, 4], 95)).toBe(4);
    const summary = latencySummary(Array.from({ length: 100 }, (_, index) => index + 1));
    expect(summary).toEqual({ count: 100, p50_ms: 50, p95_ms: 95, max_ms: 100 });
  });
});
