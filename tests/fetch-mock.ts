export function mockFetch(bodyFor: (url: URL) => unknown): { calls: URL[]; restore: () => void } {
  const calls: URL[] = [];
  const original = globalThis.fetch;
  const mocked = (async (input: RequestInfo | URL) => {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(href);
    calls.push(url);
    const body = bodyFor(url);
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch & { __mdmMock?: boolean };
  mocked.__mdmMock = true;
  globalThis.fetch = mocked;
  return {
    calls,
    restore() {
      globalThis.fetch = original;
    },
  };
}

export function geoapifyResult(partial: {
  housenumber?: string;
  street?: string;
  city?: string;
  postcode?: string;
  match_type?: string;
  confidence_building_level?: number;
} = {}): { results: unknown[] } {
  return {
    results: [
      {
        housenumber: partial.housenumber ?? '88',
        street: partial.street ?? 'Verification Crescent',
        city: partial.city ?? 'Toronto',
        state: 'Ontario',
        state_code: 'ON',
        postcode: partial.postcode ?? 'M5C 1A1',
        country_code: 'ca',
        lat: 43.65,
        lon: -79.37,
        rank: {
          confidence: 1,
          confidence_city_level: 1,
          confidence_street_level: 1,
          confidence_building_level: partial.confidence_building_level ?? 1,
          match_type: partial.match_type ?? 'full_match',
        },
      },
    ],
  };
}
