import { redactSecrets } from '@/lib/pg-client';
import type { ProviderFeature, ProviderSearchResult, VerificationProvider, VerificationQuery } from '@/lib/verify/types';

export class LiveCallBlockedError extends Error {
  constructor() {
    super('Refusing to call Geoapify from a test. Mock fetch instead.');
    this.name = 'LiveCallBlockedError';
  }
}

const ENDPOINT = 'https://api.geoapify.com/v1/geocode/search';

export const geoapifyProvider: VerificationProvider = {
  id: 'geoapify',
  search(query, context) {
    return geoapifySearch(query, context.apiKey, context.fetchImpl);
  },
};

export async function geoapifySearch(
  query: VerificationQuery,
  apiKey: string,
  fetchImpl: typeof fetch,
): Promise<ProviderSearchResult> {
  if (process.env.VITEST === 'true' && !(fetchImpl as { __mdmMock?: boolean }).__mdmMock) {
    throw new LiveCallBlockedError();
  }
  const url = new URL(ENDPOINT);
  if (query.housenumber) url.searchParams.set('housenumber', query.housenumber);
  if (query.street) url.searchParams.set('street', query.street);
  if (query.city) url.searchParams.set('city', query.city);
  if (query.state) url.searchParams.set('state', query.state);
  if (query.postcode) url.searchParams.set('postcode', query.postcode);
  if (query.country) url.searchParams.set('country', query.country);
  url.searchParams.set('format', 'json');
  url.searchParams.set('limit', '1');
  url.searchParams.set('apiKey', apiKey);

  try {
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) {
      return { ok: false, httpStatus: response.status, error: 'provider_http_error' };
    }
    const body: unknown = await response.json();
    const feature = readFeature(body);
    return { ok: true, feature, raw: stripSecrets(body) };
  } catch (error) {
    if (error instanceof LiveCallBlockedError) throw error;
    const message = error instanceof Error ? error.message : 'request failed';
    return { ok: false, httpStatus: null, error: redactSecrets(message).slice(0, 300) };
  }
}

/**
 * Read a feature from a Geoapify body (`{ results: [...] }`) or from a single
 * result object. v0.1.2 stored the result object; v0.1.3 stores the full body.
 */
export function featureFromStored(stored: unknown): ProviderFeature | null {
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return null;
  const record = stored as Record<string, unknown>;
  if (Array.isArray(record.results)) return readFeature(record);
  if (record.rank != null || record.housenumber != null || record.street != null) {
    return readFeature({ results: [record] });
  }
  return null;
}

/** Keep the provider payload and record which match_type the rules saw (D-020). */
export function withRecordedMatchType(stored: unknown, matchType: string | null): unknown {
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
    return { match_type: matchType, response: stored ?? null };
  }
  const record = stored as Record<string, unknown>;
  if (record.match_type === matchType) return stored;
  return { ...record, match_type: matchType };
}

function readFeature(body: unknown): ProviderFeature | null {
  if (!body || typeof body !== 'object') return null;
  const results = (body as { results?: unknown }).results;
  if (!Array.isArray(results) || results.length === 0) return null;
  const first = results[0];
  if (!first || typeof first !== 'object') return null;
  const row = first as Record<string, unknown>;
  const rank = row.rank && typeof row.rank === 'object' ? (row.rank as Record<string, unknown>) : {};
  return {
    housenumber: asString(row.housenumber),
    street: asString(row.street),
    unit: asString(row.unit),
    city: asString(row.city),
    state: asString(row.state),
    stateCode: asString(row.state_code),
    postcode: asString(row.postcode),
    countryCode: asString(row.country_code),
    lat: asNumber(row.lat),
    lon: asNumber(row.lon),
    rank: {
      matchType: asString(rank.match_type),
      confidence: asNumber(rank.confidence),
      confidenceCityLevel: asNumber(rank.confidence_city_level),
      confidenceStreetLevel: asNumber(rank.confidence_street_level),
      confidenceBuildingLevel: asNumber(rank.confidence_building_level),
    },
    raw: stripSecrets(row),
  };
}

function asString(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }
  return null;
}

export function stripSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => stripSecrets(item));
  if (value && typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (/api.?key|authorization|password|secret/i.test(key)) continue;
      output[key] = stripSecrets(item);
    }
    return output;
  }
  if (typeof value === 'string') return redactSecrets(value);
  return value;
}
