import { approvedArea } from '@/lib/seed/areas';
import type { SampleRow } from '@/lib/seed/types';

const BOROUGH: Record<string, string> = {
  '1': 'MANHATTAN',
  '2': 'BRONX',
  '3': 'BROOKLYN',
  '4': 'QUEENS',
  '5': 'STATEN ISLAND',
};

function text(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value);
}

/** StatCan NAR address row. Mailing fields follow Canada Post; ADDR_GUID is the source id. */
export function mapNarRecord(record: Record<string, string>): SampleRow | null {
  const postal = text(record.MAIL_POSTAL_CODE).toUpperCase().replace(/\s+/g, '');
  const area = approvedArea(postal.slice(0, 3));
  if (!area || area.country !== 'CA') return null;
  return {
    src_id: text(record.ADDR_GUID),
    unit: text(record.APT_NO_LABEL),
    civic_no: text(record.CIVIC_NO),
    civic_no_suffix: text(record.CIVIC_NO_SUFFIX),
    street_name: text(record.MAIL_STREET_NAME || record.OFFICIAL_STREET_NAME),
    street_type: text(record.MAIL_STREET_TYPE || record.OFFICIAL_STREET_TYPE),
    street_dir: text(record.MAIL_STREET_DIR || record.OFFICIAL_STREET_DIR),
    mun: text(record.MAIL_MUN_NAME),
    prov: text(record.MAIL_PROV_ABVN || record.PROV_CODE),
    postal,
    city_label: area.label,
    country: 'CA',
    seed_source: 'statcan_nar_2026_06',
  };
}

/** NYC AddressPoint (Socrata uf93-f8nk). */
export function mapNycRecord(record: Record<string, unknown>): SampleRow | null {
  const postal = text(record.zipcode).trim();
  const area = approvedArea(postal);
  if (!area) return null;
  const geometry = record.the_geom as { coordinates?: unknown } | undefined;
  const coordinates = Array.isArray(geometry?.coordinates) ? geometry.coordinates : [];
  return {
    src_id: `NYC-${text(record.addresspointid)}`,
    unit: '',
    civic_no: text(record.house_number),
    street_name: text(record.street_name),
    street_type: text(record.post_type),
    street_dir: '',
    mun: BOROUGH[text(record.boroughcode)] ?? '',
    prov: 'NY',
    postal,
    city_label: area.label,
    country: 'US',
    seed_source: 'nyc_addresspoint',
    longitude: coordinates[0] !== undefined ? text(coordinates[0]) : '',
    latitude: coordinates[1] !== undefined ? text(coordinates[1]) : '',
  };
}

/** LA County CAMS address point. Direction and street type keep the published full words. */
export function mapLaRecord(attributes: Record<string, unknown>): SampleRow | null {
  const postal = text(attributes.ZipCode).trim();
  if (text(attributes.LegalComm) !== 'Los Angeles') return null;
  const area = approvedArea(postal);
  if (!area) return null;
  const direction = text(attributes.PreDir) || text(attributes.PostDir);
  return {
    src_id: `LA-${text(attributes.OBJECTID)}`,
    unit: text(attributes.UnitName),
    civic_no: text(attributes.Number),
    street_name: text(attributes.StreetName),
    street_type: text(attributes.PostType),
    street_dir: direction,
    mun: 'LOS ANGELES',
    prov: 'CA',
    postal,
    city_label: area.label,
    country: 'US',
    seed_source: 'lacounty_cams',
  };
}

/** Cook County address points. Street type uses the spelled form (st_postyp), matching the sample. */
export function mapCookRecord(record: Record<string, unknown>): SampleRow | null {
  const postal = text(record.post_code).trim();
  if (text(record.inc_muni).trim().toLowerCase() !== 'chicago') return null;
  const area = approvedArea(postal);
  if (!area) return null;
  return {
    src_id: `CHI-${text(record.objectid)}`,
    unit: '',
    civic_no: text(record.add_number),
    street_name: text(record.st_name),
    street_type: text(record.st_postyp || record.lst_type),
    street_dir: text(record.st_predir),
    mun: 'CHICAGO',
    prov: 'IL',
    postal,
    city_label: area.label,
    country: 'US',
    seed_source: 'cook_county_address_points',
    latitude: text(record.lat),
    longitude: text(record.long),
  };
}
