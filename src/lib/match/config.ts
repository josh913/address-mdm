/**
 * Starting weights and bands from SPEC §5.3 and §5.4.
 * Optional env vars override them; invalid values keep the default.
 * Verification mode, provider, and the daily budget live in src/lib/verify/config.ts.
 */

export type MatchWeights = {
  street_number: number;
  street_name: number;
  postal_code: number;
  unit: number;
  street_type: number;
  direction: number;
  city: number;
};

export const DEFAULT_WEIGHTS: MatchWeights = {
  street_number: 0.3,
  street_name: 0.3,
  postal_code: 0.15,
  unit: 0.1,
  street_type: 0.05,
  direction: 0.05,
  city: 0.05,
};

/**
 * Postal component scores (D-025). The weight stays `DEFAULT_WEIGHTS.postal_code`.
 * A missing postal is neutral. A shared first three characters with a different full
 * code is the same neutral value: the FSA agrees and the rest disagrees, so neither
 * side wins. 0.6 is only for an input that is itself just the prefix and does not
 * contradict the master.
 */
export const POSTAL_MISSING_SCORE = 0.5;
export const POSTAL_SAME_FSA_SCORE = 0.5;
export const POSTAL_PREFIX_ONLY_SCORE = 0.6;

/** English/French street-type pairs. PIPE-001: only these three. */
export const STREET_TYPE_EQUIVALENTS: ReadonlyArray<readonly [string, string]> = [
  ['ST', 'RUE'],
  ['AVE', 'AV'],
  ['BLVD', 'BOUL'],
];

export type MatchConfig = {
  weights: MatchWeights;
  strongThreshold: number;
  middleThreshold: number;
};

function readUnit(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw || !raw.trim()) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 1) return fallback;
  return value;
}

export function matchConfig(): MatchConfig {
  const strongThreshold = readUnit('MATCH_STRONG_THRESHOLD', 0.9);
  let middleThreshold = readUnit('MATCH_MIDDLE_THRESHOLD', 0.7);
  if (middleThreshold > strongThreshold) middleThreshold = strongThreshold;
  return {
    weights: {
      street_number: readUnit('MATCH_WEIGHT_STREET_NUMBER', DEFAULT_WEIGHTS.street_number),
      street_name: readUnit('MATCH_WEIGHT_STREET_NAME', DEFAULT_WEIGHTS.street_name),
      postal_code: readUnit('MATCH_WEIGHT_POSTAL_CODE', DEFAULT_WEIGHTS.postal_code),
      unit: readUnit('MATCH_WEIGHT_UNIT', DEFAULT_WEIGHTS.unit),
      street_type: readUnit('MATCH_WEIGHT_STREET_TYPE', DEFAULT_WEIGHTS.street_type),
      direction: readUnit('MATCH_WEIGHT_DIRECTION', DEFAULT_WEIGHTS.direction),
      city: readUnit('MATCH_WEIGHT_CITY', DEFAULT_WEIGHTS.city),
    },
    strongThreshold,
    middleThreshold,
  };
}

export function streetTypesEquivalent(left: string, right: string): boolean {
  if (left === right) return true;
  return STREET_TYPE_EQUIVALENTS.some(([a, b]) => (left === a && right === b) || (left === b && right === a));
}
