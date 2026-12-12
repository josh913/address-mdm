import { MUTATION_TYPES, type MutationType } from '@/lib/eval/catalog';
import { decideBand } from '@/lib/match/score';
import type { Band, MatchDecision } from '@/lib/match/types';

/** What one dirty record did in the match path, plus what the grid needs to re-band it. */
export type EvalOutcome = {
  dirty_record_id: string;
  source_id: string | null;
  seq: number;
  is_fake: boolean;
  expected_master_id: string | null;
  mutation_types: string[];
  expected_outcome: string;
  band: Band;
  decision: MatchDecision;
  /** `source_address.master_id`: set only when the record was auto-linked. */
  linked_master_id: string | null;
  top_master_id: string | null;
  top_score: number | null;
  top_unit: string | null;
  parsed_unit: string | null;
  /** Distinct units on file for the top candidate's street number and name. */
  siblings: number;
  latency_ms: number;
};

export const ratio = (numerator: number, denominator: number): number | null =>
  denominator === 0 ? null : numerator / denominator;

/** The master the record points at after matching: the link for strong, the suggestion for middle. */
export function predictedMaster(outcome: Pick<EvalOutcome, 'band' | 'linked_master_id' | 'top_master_id'>): string | null {
  if (outcome.band === 'strong') return outcome.linked_master_id;
  if (outcome.band === 'middle') return outcome.top_master_id;
  return null;
}

/**
 * `evaluation_result.is_correct` (SPEC §8): strong and middle are correct when the master they point at is the
 * ground truth. Low is correct for a fake record and a miss for a real one.
 */
export function isCorrect(outcome: EvalOutcome): boolean {
  if (outcome.band === 'low') return outcome.is_fake;
  if (outcome.is_fake) return false;
  return predictedMaster(outcome) === outcome.expected_master_id;
}

export type Metrics = {
  records: number;
  real: number;
  fake: number;
  strong_records: number;
  correct_auto_links: number;
  wrong_auto_links: number;
  wrong_auto_links_real: number;
  wrong_auto_links_fake: number;
  strong_precision: number | null;
  strong_recall: number | null;
  review_records: number;
  review_rate: number | null;
  review_correct_suggestions: number;
  review_fake: number;
  middle_precision: number | null;
  middle_recall: number | null;
  low_records: number;
  missed_matches: number;
  missed_match_rate: number | null;
  fake_rejected: number;
  low_precision: number | null;
  low_recall: number | null;
};

export function computeMetrics(outcomes: readonly EvalOutcome[]): Metrics {
  const real = outcomes.filter((outcome) => !outcome.is_fake);
  const fake = outcomes.length - real.length;
  const strong = outcomes.filter((outcome) => outcome.band === 'strong');
  const middle = outcomes.filter((outcome) => outcome.band === 'middle');
  const low = outcomes.filter((outcome) => outcome.band === 'low');
  const correctAuto = strong.filter((outcome) => !outcome.is_fake && outcome.linked_master_id === outcome.expected_master_id);
  const wrongAuto = strong.length - correctAuto.length;
  const wrongAutoFake = strong.filter((outcome) => outcome.is_fake).length;
  const reviewCorrect = middle.filter((outcome) => !outcome.is_fake && outcome.top_master_id === outcome.expected_master_id);
  const missed = low.filter((outcome) => !outcome.is_fake).length;
  const fakeRejected = low.length - missed;
  return {
    records: outcomes.length,
    real: real.length,
    fake,
    strong_records: strong.length,
    correct_auto_links: correctAuto.length,
    wrong_auto_links: wrongAuto,
    wrong_auto_links_real: wrongAuto - wrongAutoFake,
    wrong_auto_links_fake: wrongAutoFake,
    strong_precision: ratio(correctAuto.length, strong.length),
    strong_recall: ratio(correctAuto.length, real.length),
    review_records: middle.length,
    review_rate: ratio(middle.length, outcomes.length),
    review_correct_suggestions: reviewCorrect.length,
    review_fake: middle.filter((outcome) => outcome.is_fake).length,
    middle_precision: ratio(reviewCorrect.length, middle.length),
    middle_recall: ratio(reviewCorrect.length, real.length),
    low_records: low.length,
    missed_matches: missed,
    missed_match_rate: ratio(missed, real.length),
    fake_rejected: fakeRejected,
    low_precision: ratio(fakeRejected, low.length),
    low_recall: ratio(fakeRejected, fake),
  };
}

export type BandRow = {
  band: Band;
  records: number;
  correct: number;
  precision: number | null;
  recall: number | null;
};

/** One row per band. Definitions are in SPEC §8; `correct` follows `isCorrect`. */
export function bandRows(outcomes: readonly EvalOutcome[]): BandRow[] {
  const metrics = computeMetrics(outcomes);
  return [
    {
      band: 'strong',
      records: metrics.strong_records,
      correct: metrics.correct_auto_links,
      precision: metrics.strong_precision,
      recall: metrics.strong_recall,
    },
    {
      band: 'middle',
      records: metrics.review_records,
      correct: metrics.review_correct_suggestions,
      precision: metrics.middle_precision,
      recall: metrics.middle_recall,
    },
    {
      band: 'low',
      records: metrics.low_records,
      correct: metrics.fake_rejected,
      precision: metrics.low_precision,
      recall: metrics.low_recall,
    },
  ];
}

export type MutationRow = { mutation_type: MutationType } & Metrics;

/** A record with several mutations counts in each of its slices. Types with no records still get a row. */
export function mutationRows(outcomes: readonly EvalOutcome[]): MutationRow[] {
  return MUTATION_TYPES.map((type) => ({
    mutation_type: type,
    ...computeMetrics(outcomes.filter((outcome) => outcome.mutation_types.includes(type))),
  }));
}

export type Latency = { count: number; p50_ms: number | null; p95_ms: number | null; max_ms: number | null };

/** Nearest-rank percentile. */
export function percentile(sorted: readonly number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[Math.min(rank, sorted.length) - 1] ?? null;
}

export function latencySummary(values: readonly number[]): Latency {
  const sorted = values.slice().sort((a, b) => a - b);
  const round = (value: number | null) => (value === null ? null : Math.round(value * 100) / 100);
  return {
    count: sorted.length,
    p50_ms: round(percentile(sorted, 50)),
    p95_ms: round(percentile(sorted, 95)),
    max_ms: round(sorted.length ? (sorted[sorted.length - 1] ?? null) : null),
  };
}

export type GridCell = {
  strong: number;
  middle: number;
  strong_records: number;
  correct_auto_links: number;
  wrong_auto_links: number;
  strong_precision: number | null;
  strong_recall: number | null;
  review_records: number;
  review_rate: number | null;
  middle_precision: number | null;
  low_records: number;
  missed_matches: number;
};

export const GRID_STRONG = range(85, 95);
export const GRID_MIDDLE = range(60, 80);
export const PRECISION_TARGET = 0.98;

function range(from: number, to: number): number[] {
  const out: number[] = [];
  for (let value = from; value <= to; value += 1) out.push(value);
  return out;
}

/** Re-bands the stored top candidate with the real `decideBand`, so the unit guard behaves as in the pipeline. */
export function rebandOutcome(outcome: EvalOutcome, strong: number, middle: number): EvalOutcome {
  const top =
    outcome.top_score === null ? undefined : { total_score: outcome.top_score, unit: outcome.top_unit };
  const { band } = decideBand(outcome.parsed_unit, top, outcome.siblings, {
    strongThreshold: strong / 100,
    middleThreshold: middle / 100,
  });
  const decision: MatchDecision = band === 'strong' ? 'linked' : band === 'middle' ? 'in_review' : 'unresolved';
  return {
    ...outcome,
    band,
    decision,
    linked_master_id: band === 'strong' ? outcome.top_master_id : null,
  };
}

export function gridCell(outcomes: readonly EvalOutcome[], strong: number, middle: number): GridCell {
  const metrics = computeMetrics(outcomes.map((outcome) => rebandOutcome(outcome, strong, middle)));
  return {
    strong: strong / 100,
    middle: middle / 100,
    strong_records: metrics.strong_records,
    correct_auto_links: metrics.correct_auto_links,
    wrong_auto_links: metrics.wrong_auto_links,
    strong_precision: metrics.strong_precision,
    strong_recall: metrics.strong_recall,
    review_records: metrics.review_records,
    review_rate: metrics.review_rate,
    middle_precision: metrics.middle_precision,
    low_records: metrics.low_records,
    missed_matches: metrics.missed_matches,
  };
}

export type Grid = {
  strong_values: number[];
  middle_values: number[];
  precision_target: number;
  cells: GridCell[];
  recommended: GridCell | null;
  /** Set only when no cell reaches the precision target: the cell with the best strong precision. */
  best_available: GridCell | null;
};

/**
 * Strong thresholds 0.85 to 0.95 and middle thresholds 0.60 to 0.80, step 0.01 (EVAL-004).
 * Recommended: strong precision at or above the target, then the highest strong recall.
 * Ties go to the higher strong threshold, then fewer missed matches, then the higher middle threshold.
 */
export function thresholdGrid(outcomes: readonly EvalOutcome[]): Grid {
  const cells: GridCell[] = [];
  for (const strong of GRID_STRONG) for (const middle of GRID_MIDDLE) cells.push(gridCell(outcomes, strong, middle));

  const meets = cells.filter((cell) => cell.strong_precision !== null && cell.strong_precision >= PRECISION_TARGET);
  const better = (a: GridCell, b: GridCell): number =>
    (b.strong_recall ?? 0) - (a.strong_recall ?? 0) ||
    b.strong - a.strong ||
    a.missed_matches - b.missed_matches ||
    b.middle - a.middle;
  const recommended = meets.slice().sort(better)[0] ?? null;
  const withLinks = cells.filter((cell) => cell.strong_precision !== null);
  const best = withLinks
    .slice()
    .sort(
      (a, b) =>
        (b.strong_precision ?? 0) - (a.strong_precision ?? 0) ||
        (b.strong_recall ?? 0) - (a.strong_recall ?? 0) ||
        b.strong - a.strong ||
        b.middle - a.middle,
    )[0];
  return {
    strong_values: GRID_STRONG.map((value) => value / 100),
    middle_values: GRID_MIDDLE.map((value) => value / 100),
    precision_target: PRECISION_TARGET,
    cells,
    recommended,
    best_available: recommended ? null : (best ?? null),
  };
}
