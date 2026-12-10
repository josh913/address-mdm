export const SEED_SOURCES = [
  'statcan_nar_2026_06',
  'nyc_addresspoint',
  'lacounty_cams',
  'cook_county_address_points',
] as const;

export type SeedSource = (typeof SEED_SOURCES)[number];

export type ApprovedArea = {
  postalArea: string;
  city: string;
  country: 'CA' | 'US';
  label: string;
};

/** The 13 postal areas approved in SPEC §6.2. */
export const APPROVED_AREAS: readonly ApprovedArea[] = [
  { postalArea: 'M5C', city: 'TORONTO', country: 'CA', label: 'Toronto' },
  { postalArea: 'M4A', city: 'TORONTO', country: 'CA', label: 'Toronto' },
  { postalArea: 'M1X', city: 'TORONTO', country: 'CA', label: 'Toronto' },
  { postalArea: 'M8X', city: 'TORONTO', country: 'CA', label: 'Toronto' },
  { postalArea: 'L4E', city: 'RICHMOND HILL', country: 'CA', label: 'Richmond Hill' },
  { postalArea: 'H2H', city: 'MONTRÉAL', country: 'CA', label: 'Montreal' },
  { postalArea: 'H3Y', city: 'MONTRÉAL', country: 'CA', label: 'Montreal' },
  { postalArea: 'V6C', city: 'VANCOUVER', country: 'CA', label: 'Vancouver' },
  { postalArea: '11354', city: 'NEW YORK CITY', country: 'US', label: 'New York City' },
  { postalArea: '11102', city: 'NEW YORK CITY', country: 'US', label: 'New York City' },
  { postalArea: '90028', city: 'LOS ANGELES', country: 'US', label: 'Los Angeles' },
  { postalArea: '91401', city: 'LOS ANGELES', country: 'US', label: 'Los Angeles' },
  { postalArea: '60614', city: 'CHICAGO', country: 'US', label: 'Chicago' },
];

const BY_AREA = new Map(APPROVED_AREAS.map((area) => [area.postalArea, area]));

export function approvedArea(postalArea: string): ApprovedArea | undefined {
  return BY_AREA.get(postalArea);
}

export function postalAreaOf(country: string, postalCode: string): string {
  const compact = postalCode.toUpperCase().replace(/\s+/g, '');
  return country === 'CA' ? compact.slice(0, 3) : compact.slice(0, 5);
}

export function isSeedSource(value: string): value is SeedSource {
  return (SEED_SOURCES as readonly string[]).includes(value);
}
