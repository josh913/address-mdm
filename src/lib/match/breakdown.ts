import { DEFAULT_WEIGHTS, type MatchWeights } from '@/lib/match/config';
import type { ComponentScores } from '@/lib/match/types';

/** Same four-decimal rounding the matcher applies to each component and to the total. */
export function round4(value: number | string | null | undefined): number {
  const number = typeof value === 'number' ? value : Number(value ?? 0);
  if (!Number.isFinite(number)) return 0;
  return Math.round(number * 10000) / 10000;
}

export const SCORE_LABELS: Array<[keyof ComponentScores, string]> = [
  ['street_number', 'Number'],
  ['street_name', 'Street'],
  ['postal_code', 'Postal'],
  ['unit', 'Unit'],
  ['street_type', 'Type'],
  ['direction', 'Direction'],
  ['city', 'City'],
];

export type ScorePart = {
  key: keyof ComponentScores;
  label: string;
  score: number;
  weight: number;
  /** Weight times (1 − score), rounded like the matcher's total. */
  cost: number;
  fullCredit: boolean;
};

/** Cost of one part. Uses the matcher's weight for that part and the matcher's rounding. */
export function partCost(weight: number, score: number): number {
  return round4(weight * (1 - round4(score)));
}

/**
 * One row per address part, in matcher order, from the scores the matcher stored.
 * A part below 1.00 carries its cost. A part at 1.00 does not.
 */
export function scoreParts(scores: ComponentScores, weights: MatchWeights = DEFAULT_WEIGHTS): ScorePart[] {
  return SCORE_LABELS.map(([key, label]) => {
    const score = round4(scores[key]);
    const weight = weights[key];
    const fullCredit = score >= 1;
    return { key, label, score, weight, cost: fullCredit ? 0 : partCost(weight, score), fullCredit };
  });
}

/** At least two decimal places, and more when the rounded value needs them (0.075 stays 0.075). */
export function formatScoreValue(value: number): string {
  const rounded = round4(value);
  const trimmed = rounded.toFixed(4).replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '');
  if (!trimmed.includes('.')) return `${trimmed}.00`;
  const places = trimmed.split('.')[1]?.length ?? 0;
  return places < 2 ? rounded.toFixed(2) : trimmed;
}

/** `Postal 0.00 (-0.15)` when the part is short. `Postal 1.00` when it has full credit. */
export function formatScorePart(part: ScorePart): string {
  const shown = formatScoreValue(part.score);
  if (part.fullCredit) return `${part.label} ${shown}`;
  return `${part.label} ${shown} (-${formatScoreValue(part.cost)})`;
}
