import { query } from '@/lib/db';
import { lookupAbbreviation } from '@/lib/seed/standardize';
import type { Abbreviation } from '@/lib/seed/types';
import { fold } from '@/lib/match/text';
import type { Country } from '@/lib/match/types';

export type CityEntry = {
  canonical: string;
  province: string;
  country: Country;
};

export type ProvinceEntry = {
  canonical: string;
  country: Country;
};

export type Lexicon = {
  abbreviations: Abbreviation[];
  streetTypes: Set<string>;
  beforeNameTypes: Set<string>;
  directionals: Set<string>;
  unitMarkers: Set<string>;
  provinces: Map<string, ProvinceEntry>;
  cities: Map<string, CityEntry[]>;
};

const UNIT_MARKERS = new Set([
  'APARTMENT',
  'APT',
  'APPT',
  'UNIT',
  'SUITE',
  'STE',
  'APP',
  'APPARTEMENT',
  'UNITE',
  'BUREAU',
  'BASEMENT',
  'BSMT',
  'PENTHOUSE',
  'PH',
  'FLOOR',
  'FL',
  'ROOM',
  'RM',
]);

const STANDALONE_UNITS = new Set(['BSMT', 'PH', 'REAR', 'FRNT', 'LOWR', 'UPPR']);

let cache: Lexicon | null = null;

export function clearLexiconCache(): void {
  cache = null;
}

export async function loadLexicon(): Promise<Lexicon> {
  if (cache) return cache;
  const [abbreviations, cities] = await Promise.all([
    query<Abbreviation & { position_hint: string | null }>(
      `SELECT category, variant, canonical, language, standard, position_hint
       FROM abbreviation`,
    ),
    query<{ alias_name: string; canonical_city: string; province_state: string; country: string }>(
      `SELECT alias_name, canonical_city, province_state, country FROM city_alias`,
    ),
  ]);

  const rows = abbreviations.rows.map((row) => ({
    ...row,
    position_hint: row.position_hint,
  }));
  const streetTypes = new Set<string>();
  const beforeNameTypes = new Set<string>();
  const directionals = new Set<string>();
  const unitMarkers = new Set<string>();
  const provinces = new Map<string, ProvinceEntry>();

  for (const row of rows) {
    const key = fold(row.variant);
    if (!key) continue;
    if (row.category === 'street_type') {
      streetTypes.add(key);
      if (row.position_hint === 'before_name') beforeNameTypes.add(key);
    } else if (row.category === 'directional') {
      directionals.add(key);
    } else if (row.category === 'unit_designator' && UNIT_MARKERS.has(key)) {
      unitMarkers.add(key);
    } else if (row.category === 'province_state') {
      const country: Country = row.standard === 'usps' ? 'US' : 'CA';
      provinces.set(key, { canonical: row.canonical, country });
    }
  }

  const cityMap = new Map<string, CityEntry[]>();
  for (const row of cities.rows) {
    const key = fold(row.alias_name);
    const country: Country = row.country === 'US' ? 'US' : 'CA';
    const entry: CityEntry = {
      canonical: row.canonical_city,
      province: row.province_state,
      country,
    };
    const list = cityMap.get(key) ?? [];
    list.push(entry);
    cityMap.set(key, list);
  }

  cache = {
    abbreviations: rows,
    streetTypes,
    beforeNameTypes,
    directionals,
    unitMarkers,
    provinces,
    cities: cityMap,
  };
  return cache;
}

export function canonicalOf(
  lexicon: Lexicon,
  category: 'street_type' | 'directional' | 'unit_designator',
  token: string,
  country: Country,
  province: string,
): string {
  return lookupAbbreviation(lexicon.abbreviations, category, fold(token), country, province) ?? fold(token);
}

export function standaloneUnit(canonical: string): string | null {
  return STANDALONE_UNITS.has(canonical) ? canonical : null;
}

export function pickCity(entries: CityEntry[] | undefined, province: string | null): CityEntry | null {
  if (!entries || entries.length === 0) return null;
  if (province) {
    const matched = entries.find((entry) => entry.province === province);
    if (matched) return matched;
  }
  return entries[0] ?? null;
}
