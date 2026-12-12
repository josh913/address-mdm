/** Bump when the mutation catalog, mix or rendering changes, so old and new batches are told apart. */
export const GENERATOR_VERSION = 'dirty-gen-1';

export const DEFAULT_SEED = 20261210n;
export const MIN_VOLUME = 500;
export const MAX_VOLUME = 2000;

/** Canonical order. Reports, CSV lists and tie-breaks all use it. */
export const MUTATION_TYPES = [
  'abbrev_swap',
  'dropped_postal',
  'wrong_postal',
  'wrong_postal_same_fsa',
  'typo',
  'transposed_numbers',
  'alias_city',
  'unit_format',
  'missing_unit',
  'wrong_unit',
  'punctuation_spacing',
  'casing',
  'fr_en_variant',
  'field_order',
  'noise',
  'fake',
] as const;

export type MutationType = (typeof MUTATION_TYPES)[number];

/** Share of records whose primary mutation is this type (SPEC §7). Sums to 1. */
export const MUTATION_MIX: Readonly<Record<MutationType, number>> = {
  abbrev_swap: 0.14,
  dropped_postal: 0.1,
  wrong_postal: 0.03,
  wrong_postal_same_fsa: 0.03,
  typo: 0.1,
  transposed_numbers: 0.04,
  alias_city: 0.1,
  unit_format: 0.08,
  missing_unit: 0.04,
  wrong_unit: 0.03,
  punctuation_spacing: 0.05,
  casing: 0.04,
  fr_en_variant: 0.06,
  field_order: 0.04,
  noise: 0.04,
  fake: 0.08,
};

/** A real record with one of these, or with two or more mutations, is expected `review_or_link`. */
export const HEAVY_MUTATIONS: ReadonlySet<MutationType> = new Set<MutationType>([
  'wrong_postal',
  'wrong_postal_same_fsa',
  'transposed_numbers',
  'missing_unit',
  'wrong_unit',
]);

/** Pairs that make no sense together (a dropped postal cannot also be wrong, and so on). */
export const CONFLICTS: ReadonlyArray<readonly [MutationType, MutationType]> = [
  ['dropped_postal', 'wrong_postal'],
  ['dropped_postal', 'wrong_postal_same_fsa'],
  ['wrong_postal', 'wrong_postal_same_fsa'],
  ['missing_unit', 'wrong_unit'],
  ['missing_unit', 'unit_format'],
  ['abbrev_swap', 'fr_en_variant'],
];

export type ExpectedOutcome = 'link_existing' | 'review_or_link' | 'verification_or_new' | 'no_master';

export function conflicts(left: MutationType, right: MutationType): boolean {
  return CONFLICTS.some(([a, b]) => (a === left && b === right) || (a === right && b === left));
}

/** Largest-remainder rounding, so the counts sum to `volume` and ties break in catalog order. */
export function mixCounts(volume: number): Record<MutationType, number> {
  const exact = MUTATION_TYPES.map((type) => ({ type, exact: MUTATION_MIX[type] * volume }));
  const counts = Object.fromEntries(exact.map((item) => [item.type, Math.floor(item.exact + 1e-9)])) as Record<
    MutationType,
    number
  >;
  let left = volume - MUTATION_TYPES.reduce((sum, type) => sum + counts[type], 0);
  const order = exact
    .map((item, index) => ({ ...item, index, remainder: item.exact - Math.floor(item.exact + 1e-9) }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (const item of order) {
    if (left <= 0) break;
    counts[item.type] += 1;
    left -= 1;
  }
  return counts;
}
