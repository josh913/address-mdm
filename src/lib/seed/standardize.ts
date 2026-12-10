import { approvedArea, isSeedSource, postalAreaOf } from '@/lib/seed/areas';
import type { Abbreviation, MasterDraft, SampleRow } from '@/lib/seed/types';

/**
 * Canada Post and USPS disagree on these words, and abbreviation has one
 * canonical per (category, variant, language). The table stores the Canada
 * Post form. US rows use the USPS form (D-018).
 */
export const US_STREET_TYPE_OVERRIDE: Readonly<Record<string, string>> = {
  COURT: 'CT',
  LANE: 'LN',
  TERRACE: 'TER',
  PARKWAY: 'PKWY',
  TRAIL: 'TRL',
  GROVE: 'GRV',
};

export type PrepareResult = {
  drafts: MasterDraft[];
  rowsRead: number;
  droppedMissingStreet: number;
  droppedOutsideAreas: number;
};

export function displayUpper(value: string): string {
  return value.normalize('NFC').toUpperCase().replace(/\s+/g, ' ').trim();
}

export function lookupAbbreviation(
  rows: readonly Abbreviation[],
  category: string,
  variant: string,
  country: 'CA' | 'US',
  province: string,
): string | null {
  const key = displayUpper(variant);
  if (!key) return null;
  if (category === 'street_type' && country === 'US' && US_STREET_TYPE_OVERRIDE[key]) {
    return US_STREET_TYPE_OVERRIDE[key];
  }
  const matches = rows.filter((row) => row.category === category && row.variant === key);
  if (matches.length === 0) return key;
  const preferFrench = country === 'CA' && province === 'QC';
  const wantedStandard = country === 'CA' ? 'canada_post' : 'usps';
  const ranked = matches
    .map((row) => {
      let score = 0;
      if (preferFrench && row.language === 'fr') score += 5;
      if (!preferFrench && (row.language === 'en' || row.language === 'both')) score += 3;
      if (preferFrench && row.language === 'both') score += 1;
      if (row.standard === wantedStandard || row.standard === 'both') score += 2;
      return { row, score };
    })
    .sort((a, b) => b.score - a.score || a.row.canonical.localeCompare(b.row.canonical));
  return ranked[0]?.row.canonical ?? key;
}

export function formatPostal(country: 'CA' | 'US', postalCode: string): string {
  if (country === 'CA' && postalCode.length === 6) {
    return `${postalCode.slice(0, 3)} ${postalCode.slice(3)}`;
  }
  return postalCode;
}

export function formatFullAddress(draft: {
  unit: string | null;
  street_number: string;
  street_name: string;
  street_type: string | null;
  street_direction: string | null;
  municipality_raw: string;
  province_state: string;
  postal_code: string;
  country: 'CA' | 'US';
}): string {
  const number = draft.unit ? `${draft.unit}-${draft.street_number}` : draft.street_number;
  const street =
    draft.country === 'US'
      ? [number, draft.street_direction, draft.street_name, draft.street_type]
      : [number, draft.street_name, draft.street_type, draft.street_direction];
  const line = street.filter((part) => part).join(' ');
  return `${line}, ${draft.municipality_raw}, ${draft.province_state} ${formatPostal(draft.country, draft.postal_code)}`;
}

export function prepareDrafts(rows: readonly SampleRow[], abbreviations: readonly Abbreviation[]): PrepareResult {
  const drafts: MasterDraft[] = [];
  let droppedMissingStreet = 0;
  let droppedOutsideAreas = 0;

  for (const row of rows) {
    const streetNumber = displayUpper(row.civic_no);
    const streetName = displayUpper(row.street_name);
    if (!streetNumber || !streetName) {
      droppedMissingStreet += 1;
      continue;
    }
    const country = displayUpper(row.country);
    if (country !== 'CA' && country !== 'US') {
      droppedOutsideAreas += 1;
      continue;
    }
    const postalCode = displayUpper(row.postal).replace(/\s+/g, '');
    const postalArea = postalAreaOf(country, postalCode);
    const area = approvedArea(postalArea);
    if (!area || area.country !== country) {
      droppedOutsideAreas += 1;
      continue;
    }
    const province = displayUpper(row.prov);
    if (!/^[A-Z]{2}$/.test(province)) {
      throw new Error(`Seed row ${row.src_id || '(missing id)'} has no 2-letter province or state`);
    }
    if (!isSeedSource(row.seed_source)) {
      throw new Error(`Seed row ${row.src_id || '(missing id)'} has an unknown seed_source`);
    }
    if (!row.src_id.trim()) {
      throw new Error('Seed row is missing src_id');
    }

    const streetType = lookupAbbreviation(abbreviations, 'street_type', row.street_type, country, province);
    const streetDirection = lookupAbbreviation(abbreviations, 'directional', row.street_dir, country, province);
    const unit = displayUpper(row.unit) || null;
    const suffix = displayUpper(row.civic_no_suffix ?? '') || null;
    const draft: MasterDraft = {
      country,
      unit,
      street_number: streetNumber,
      street_number_suffix: suffix,
      street_name: streetName,
      street_type: streetType,
      street_direction: streetDirection,
      city: area.city,
      municipality_raw: displayUpper(row.mun),
      province_state: province,
      postal_code: postalCode,
      postal_area: postalArea,
      full_address: '',
      latitude: parseCoordinate(row.latitude),
      longitude: parseCoordinate(row.longitude),
      origin: 'seed',
      seed_source: row.seed_source,
      seed_source_id: row.src_id.trim(),
    };
    draft.full_address = formatFullAddress(draft);
    drafts.push(draft);
  }

  return {
    drafts,
    rowsRead: rows.length,
    droppedMissingStreet,
    droppedOutsideAreas,
  };
}

function parseCoordinate(value: string | undefined): number | null {
  if (!value || !value.trim()) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
