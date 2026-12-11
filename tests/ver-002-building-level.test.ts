import { describe, expect, it } from 'vitest';
import { assessBuildingLevel, houseNumbersAgree } from '../src/lib/verify/assess';

const building = {
  matchType: 'full_match',
  confidenceBuildingLevel: 1,
  returnedHouseNumber: '123',
  inputHouseNumber: '123',
  streetSimilarity: 0.9,
  streetThreshold: 0.6,
};

describe('VER-002 building-level check', () => {
  it('accepts a building-level result whose house number and street agree', () => {
    expect(assessBuildingLevel(building)).toEqual({ outcome: 'verified' });
    expect(assessBuildingLevel({ ...building, matchType: 'match_by_building' }).outcome).toBe('verified');
    expect(houseNumbersAgree('146-27', '146-27')).toBe(true);
  });

  it('rejects street-level, city-level, and partial building confidence', () => {
    expect(assessBuildingLevel({ ...building, matchType: 'match_by_street' })).toEqual({
      outcome: 'not_found',
      reason: 'below_building',
    });
    expect(assessBuildingLevel({ ...building, matchType: 'match_by_city_or_disrict' })).toEqual({
      outcome: 'not_found',
      reason: 'below_building',
    });
    expect(assessBuildingLevel({ ...building, confidenceBuildingLevel: 0 })).toEqual({
      outcome: 'not_found',
      reason: 'below_building',
    });
    expect(assessBuildingLevel({ ...building, confidenceBuildingLevel: 0.99 })).toEqual({
      outcome: 'not_found',
      reason: 'below_building',
    });
    expect(assessBuildingLevel({ ...building, matchType: null, confidenceBuildingLevel: null })).toEqual({
      outcome: 'not_found',
      reason: 'below_building',
    });
  });

  it('rejects a house-number or street mismatch', () => {
    expect(assessBuildingLevel({ ...building, returnedHouseNumber: '124' })).toEqual({
      outcome: 'not_found',
      reason: 'house_number',
    });
    expect(assessBuildingLevel({ ...building, returnedHouseNumber: null })).toEqual({
      outcome: 'not_found',
      reason: 'house_number',
    });
    expect(assessBuildingLevel({ ...building, streetSimilarity: 0.59 })).toEqual({
      outcome: 'not_found',
      reason: 'street',
    });
    expect(assessBuildingLevel({ ...building, streetSimilarity: null })).toEqual({
      outcome: 'not_found',
      reason: 'street',
    });
    expect(assessBuildingLevel({ ...building, streetSimilarity: 0.6 }).outcome).toBe('verified');
  });
});
