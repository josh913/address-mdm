import { fold } from '@/lib/match/text';
import type { Assessment } from '@/lib/verify/types';

const BUILDING_MATCH_TYPES = new Set(['full_match', 'match_by_building']);

export function houseNumbersAgree(returned: string | null, input: string | null): boolean {
  if (!returned || !input) return false;
  const left = fold(returned).replace(/ /g, '');
  const right = fold(input).replace(/ /g, '');
  return left.length > 0 && left === right;
}

/**
 * VER-002. Building level means match_type is full_match or match_by_building
 * and confidence_building_level is exactly 1. A street or house-number
 * disagreement is not found, even when the rank looks strong.
 */
export function assessBuildingLevel(input: {
  matchType: string | null;
  confidenceBuildingLevel: number | null;
  returnedHouseNumber: string | null;
  inputHouseNumber: string | null;
  streetSimilarity: number | null;
  streetThreshold: number;
}): Assessment {
  const building =
    input.matchType != null &&
    BUILDING_MATCH_TYPES.has(input.matchType) &&
    input.confidenceBuildingLevel === 1;
  if (!building) return { outcome: 'not_found', reason: 'below_building' };
  if (!houseNumbersAgree(input.returnedHouseNumber, input.inputHouseNumber)) {
    return { outcome: 'not_found', reason: 'house_number' };
  }
  if (input.streetSimilarity == null || input.streetSimilarity < input.streetThreshold) {
    return { outcome: 'not_found', reason: 'street' };
  }
  return { outcome: 'verified' };
}
