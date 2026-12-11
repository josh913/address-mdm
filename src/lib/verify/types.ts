import type { MatchDecision, MatchMethod, ParsedAddress, VerificationStatus } from '@/lib/match/types';

/** A verification backend. v0.1 registers Geoapify only (D-014, D-015). */
export type VerificationProvider = {
  id: string;
  search(query: VerificationQuery, context: ProviderContext): Promise<ProviderSearchResult>;
};

export type ProviderContext = {
  apiKey: string;
  fetchImpl: typeof fetch;
};

export type VerificationQuery = {
  housenumber: string | null;
  street: string | null;
  city: string | null;
  state: string | null;
  postcode: string | null;
  country: string | null;
};

export type ProviderRank = {
  matchType: string | null;
  confidence: number | null;
  confidenceCityLevel: number | null;
  confidenceStreetLevel: number | null;
  confidenceBuildingLevel: number | null;
};

export type ProviderFeature = {
  housenumber: string | null;
  street: string | null;
  unit: string | null;
  city: string | null;
  state: string | null;
  stateCode: string | null;
  postcode: string | null;
  countryCode: string | null;
  lat: number | null;
  lon: number | null;
  rank: ProviderRank;
  /** The provider result object, with secret-looking fields removed. */
  raw: unknown;
};

export type ProviderSearchResult = {
  ok: true;
  feature: ProviderFeature | null;
  raw: unknown;
} | {
  ok: false;
  httpStatus: number | null;
  error: string;
};

export type StandardAddress = {
  country: 'CA' | 'US';
  unit: string | null;
  street_number: string;
  street_number_suffix: string | null;
  street_name: string;
  street_type: string | null;
  street_direction: string | null;
  city: string;
  municipality_raw: string;
  province_state: string;
  postal_code: string | null;
  postal_area: string | null;
  latitude: number | null;
  longitude: number | null;
};

export type LinkedMaster = {
  master_id: string;
  full_address: string;
  unit: string | null;
};

export type VerificationSettlement = {
  decision: MatchDecision;
  verificationStatus: VerificationStatus;
  matchMethod: MatchMethod | null;
  masterId: string | null;
  linkedMaster: LinkedMaster | null;
  provider: string | null;
  response: unknown;
  note: string | null;
  /** Low-band input that could not be sent because the daily cap was reached. */
  openReview: boolean;
};

export type Assessment =
  | { outcome: 'verified' }
  | { outcome: 'not_found'; reason: 'below_building' | 'house_number' | 'street' | 'incomplete' };

export function queryFromParsed(parsed: ParsedAddress): VerificationQuery {
  const street = [parsed.street_name, parsed.street_type, parsed.street_direction].filter(Boolean).join(' ');
  return {
    housenumber: parsed.street_number,
    street: street || null,
    city: parsed.city ?? parsed.city_input,
    state: parsed.province_state,
    postcode: parsed.postal_code,
    country: parsed.country ? parsed.country.toLowerCase() : null,
  };
}
