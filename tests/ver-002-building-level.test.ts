import { describe, expect, it } from 'vitest';
import { assessBuildingLevel, houseNumbersAgree } from '../src/lib/verify/assess';
import oneYonge from './fixtures/geoapify-1-yonge.json';

const building = {
  matchType: 'full_match',
  confidenceBuildingLevel: 1,
  confidence: 1,
  returnedHouseNumber: '123',
  inputHouseNumber: '123',
  streetSimilarity: 0.9,
  streetThreshold: 0.6,
};

const yonge = oneYonge.results[0];

function assessYonge(
  partial: Partial<{
    matchType: string | null;
    confidenceBuildingLevel: number | null;
    confidence: number | null;
    returnedHouseNumber: string | null;
    inputHouseNumber: string | null;
    streetSimilarity: number | null;
    streetThreshold: number;
  }> = {},
) {
  return assessBuildingLevel({
    matchType: yonge.rank.match_type,
    confidenceBuildingLevel: yonge.rank.confidence_building_level,
    confidence: yonge.rank.confidence,
    returnedHouseNumber: yonge.housenumber,
    inputHouseNumber: '1',
    streetSimilarity: 1,
    streetThreshold: 0.6,
    ...partial,
  });
}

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

  it('accepts the 1 Yonge St inner_part response when the house number matches and confidence is 1', () => {
    expect(yonge.rank.match_type).toBe('inner_part');
    expect(yonge.housenumber).toBe('1');
    expect(yonge.rank.confidence).toBe(1);
    expect(yonge.rank.confidence_building_level).toBe(1);
    expect(yonge.name).toBe('One Yonge Street');
    expect(assessYonge()).toEqual({ outcome: 'verified' });
    expect(assessYonge({ confidenceBuildingLevel: 0.9 }).outcome).toBe('verified');
  });

  it('rejects inner_part when the house number differs or building confidence is below 0.9', () => {
    expect(assessYonge({ returnedHouseNumber: '2' })).toEqual({
      outcome: 'not_found',
      reason: 'below_building',
    });
    expect(assessYonge({ inputHouseNumber: '9' })).toEqual({
      outcome: 'not_found',
      reason: 'below_building',
    });
    expect(assessYonge({ confidenceBuildingLevel: 0.5, confidence: 1 })).toEqual({
      outcome: 'not_found',
      reason: 'below_building',
    });
    expect(assessYonge({ confidenceBuildingLevel: 0.89 }).outcome).toBe('not_found');
    expect(assessYonge({ confidenceBuildingLevel: null, confidence: 0.5 })).toEqual({
      outcome: 'not_found',
      reason: 'below_building',
    });
  });

  it('uses rank.confidence for inner_part only when building confidence is missing, and still checks the street', () => {
    expect(assessYonge({ confidenceBuildingLevel: null, confidence: 0.9 }).outcome).toBe('verified');
    expect(assessYonge({ confidenceBuildingLevel: null, confidence: null })).toEqual({
      outcome: 'not_found',
      reason: 'below_building',
    });
    expect(assessYonge({ streetSimilarity: 0.59 })).toEqual({
      outcome: 'not_found',
      reason: 'street',
    });
    expect(assessBuildingLevel({ ...building, matchType: 'match_by_building', confidenceBuildingLevel: 0.95 })).toEqual({
      outcome: 'not_found',
      reason: 'below_building',
    });
  });
});
