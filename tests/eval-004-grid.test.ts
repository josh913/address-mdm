import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runEvaluate } from '../scripts/evaluate';
import { runGenerate } from '../scripts/generate_dirty';
import { DEFAULT_SEED } from '../src/lib/eval/catalog';
import { GRID_MIDDLE, GRID_STRONG, gridCell, rebandOutcome, thresholdGrid, type EvalOutcome } from '../src/lib/eval/metrics';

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

const scored = (score: number, right: boolean, extra: Partial<EvalOutcome> = {}): EvalOutcome =>
  outcome({ top_score: score, top_master_id: right ? 'A' : 'B', linked_master_id: null, band: 'low', ...extra });

describe('EVAL-004 threshold grid', () => {
  it('covers strong 0.85 to 0.95 and middle 0.60 to 0.80 in 0.01 steps', () => {
    const grid = thresholdGrid([scored(0.95, true)]);
    expect(GRID_STRONG[0]).toBe(85);
    expect(GRID_STRONG.at(-1)).toBe(95);
    expect(GRID_MIDDLE[0]).toBe(60);
    expect(GRID_MIDDLE.at(-1)).toBe(80);
    expect(grid.cells).toHaveLength(11 * 21);
    expect(grid.strong_values[1]).toBeCloseTo(0.86, 10);
    expect(grid.middle_values.at(-1)).toBeCloseTo(0.8, 10);
  });

  it('re-bands with the pipeline unit guard: a missing unit never auto-links', () => {
    const guarded = outcome({ top_score: 0.99, top_unit: '12', parsed_unit: null, siblings: 2, band: 'middle' });
    expect(rebandOutcome(guarded, 90, 70).band).toBe('middle');
    const conflict = outcome({ top_score: 0.99, top_unit: '12', parsed_unit: '14', siblings: 1, band: 'middle' });
    expect(rebandOutcome(conflict, 90, 70).band).not.toBe('strong');
    const clean = outcome({ top_score: 0.95, band: 'low' });
    expect(rebandOutcome(clean, 90, 70)).toMatchObject({ band: 'strong', decision: 'linked', linked_master_id: 'A' });
    expect(rebandOutcome(clean, 96 - 1, 70).band).toBe('strong');
  });

  it('recommends the highest strong recall that holds precision, and says so when none does', () => {
    const outcomes = [
      scored(0.95, true),
      scored(0.94, true),
      scored(0.9, true),
      scored(0.88, false),
      scored(0.86, true),
    ];
    const grid = thresholdGrid(outcomes);
    // At 0.88 or lower the wrong link is auto-linked and precision falls under the target; 0.90 is the highest strong threshold keeping all three right links.
    expect(grid.recommended).not.toBeNull();
    expect(grid.recommended?.strong).toBeCloseTo(0.9, 10);
    expect(grid.recommended?.strong_precision).toBe(1);
    expect(grid.recommended?.strong_recall).toBeCloseTo(3 / 5, 10);
    expect(grid.best_available).toBeNull();

    const bad = thresholdGrid([scored(0.95, false), scored(0.94, true), scored(0.93, true)]);
    expect(bad.recommended).toBeNull();
    expect(bad.best_available).not.toBeNull();
    expect(bad.best_available?.strong_precision).toBeCloseTo(2 / 3, 10);
  });

  it('raising the strong threshold never adds auto-links', () => {
    const outcomes = Array.from({ length: 40 }, (_, index) => scored(0.5 + index * 0.0125, index % 7 !== 0));
    const grid = thresholdGrid(outcomes);
    let previous = Number.POSITIVE_INFINITY;
    for (const strong of grid.strong_values) {
      const cell = grid.cells.find((item) => item.strong === strong && item.middle === 0.6) as (typeof grid.cells)[number];
      expect(cell.strong_records).toBeLessThanOrEqual(previous);
      previous = cell.strong_records;
    }
  });

  it('the cell at the run thresholds matches the live run', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'eval-004-'));
    await runGenerate({
      seed: DEFAULT_SEED,
      volume: 500,
      batchName: 'test_004',
      outDir: path.join(dir, 'gen'),
      writeDb: true,
    });
    const { report } = await runEvaluate({
      batchName: 'test_004',
      strong: 0.92,
      middle: 0.75,
      label: 'grid-check',
      dbLabel: 'local-test',
      outDir: path.join(dir, 'out'),
    });
    expect(report.run.strong_threshold).toBeCloseTo(0.92, 10);
    const cell = report.grid.cells.find((item) => Math.abs(item.strong - 0.92) < 1e-9 && Math.abs(item.middle - 0.75) < 1e-9);
    expect(cell).toBeDefined();
    expect(cell).toMatchObject({
      strong_records: report.metrics.strong_records,
      correct_auto_links: report.metrics.correct_auto_links,
      wrong_auto_links: report.metrics.wrong_auto_links,
      review_records: report.metrics.review_records,
      low_records: report.metrics.low_records,
      missed_matches: report.metrics.missed_matches,
    });
    expect(gridCell([], 90, 70).strong_precision).toBeNull();
  });
});
