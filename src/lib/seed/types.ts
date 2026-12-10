import type { SeedSource } from '@/lib/seed/areas';

export type SampleRow = {
  src_id: string;
  unit: string;
  civic_no: string;
  civic_no_suffix?: string;
  street_name: string;
  street_type: string;
  street_dir: string;
  mun: string;
  prov: string;
  postal: string;
  city_label: string;
  country: string;
  seed_source: string;
  latitude?: string;
  longitude?: string;
};

export type MasterDraft = {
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
  postal_code: string;
  postal_area: string;
  full_address: string;
  latitude: number | null;
  longitude: number | null;
  origin: 'seed';
  seed_source: SeedSource;
  seed_source_id: string;
};

export type Abbreviation = {
  category: string;
  variant: string;
  canonical: string;
  language: string;
  standard: string;
  position_hint: string | null;
};

export type AreaCount = {
  postal_area: string;
  city: string;
  staged: number;
  masters: number;
};

export type SeedReport = {
  rowsRead: number;
  droppedMissingStreet: number;
  droppedOutsideAreas: number;
  duplicateRows: number;
  mastersStored: number;
  perArea: AreaCount[];
  aliasRows: number;
  abbreviationRows: number;
  sources: string[];
  databaseBytes: number;
  masterBytes: number;
};
