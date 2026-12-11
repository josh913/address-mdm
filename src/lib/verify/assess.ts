import { fold } from '@/lib/match/text';
import type { Assessment } from '@/lib/verify/types';

const STRICT_BUILDING_MATCH_TYPES = new Set(['full_match', 'match_by_building']);

/**
 * inner_part is building level only at or above this confidence (D-020).
 * full_match and match_by_building still require confidence_building_level = 1.
 */
export const INNER_PART_BUILDING_CONFIDENCE = 0.9;

export function houseNumbersAgree(returned: string | null, input: string | null): boolean {
  if (!returned || !input) return false;
  const left = fold(returned).replace(/ /g, '');
  const right = fold(input).replace(/ /g, '');
  return left.length > 0 && left === right;
}

/**
 * VER-002. A strict building match is match_type full_match or match_by_building
 * with confidence_building_level exactly 1. inner_part also counts when the
 * house numbers agree and building confidence is at least 0.9 (D-020). A street
 * or house-number disagreement is not found, even when the rank looks strong.
 */
export function assessBuildingLevel(input: {
  matchType: string | null;
  confidenceBuildingLevel: number | null;
  /** rank.confidence. Used for inner_part only when confidence_building_level is missing. */
  confidence?: number | null;
  returnedHouseNumber: string | null;
  inputHouseNumber: string | null;
  streetSimilarity: number | null;
  streetThreshold: number;
}): Assessment {
  const strict =
    input.matchType != null &&
    STRICT_BUILDING_MATCH_TYPES.has(input.matchType) &&
    input.confidenceBuildingLevel === 1;
  if (!strict && !innerPartAtBuilding(input)) {
    return { outcome: 'not_found', reason: 'below_building' };
  }
  if (!houseNumbersAgree(input.returnedHouseNumber, input.inputHouseNumber)) {
    return { outcome: 'not_found', reason: 'house_number' };
  }
  if (input.streetSimilarity == null || input.streetSimilarity < input.streetThreshold) {
    return { outcome: 'not_found', reason: 'street' };
  }
  return { outcome: 'verified' };
}

/**
 * inner_part stays below building level unless the house number matches and
 * building confidence is high. A missing confidence_building_level falls back
 * to rank.confidence. A present value below 0.9 does not.
 */
function innerPartAtBuilding(input: {
  matchType: string | null;
  confidenceBuildingLevel: number | null;
  confidence?: number | null;
  returnedHouseNumber: string | null;
  inputHouseNumber: string | null;
}): boolean {
  if (input.matchType !== 'inner_part') return false;
  if (!houseNumbersAgree(input.returnedHouseNumber, input.inputHouseNumber)) return false;
  const building = input.confidenceBuildingLevel;
  const confidence = building == null ? (input.confidence ?? null) : building;
  return confidence != null && confidence >= INNER_PART_BUILDING_CONFIDENCE;
}
