import type { PoolClient } from 'pg';
import { postalAreaOf } from '@/lib/seed/areas';
import { displayUpper, formatFullAddress } from '@/lib/seed/standardize';
import { fold } from '@/lib/match/text';
import { tokenize } from '@/lib/match/tokenize';
import type { Lexicon } from '@/lib/match/lexicon';
import { LINK_NAME_SIMILARITY } from '@/lib/verify/attribution';
import type { LinkedMaster, ProviderFeature, StandardAddress } from '@/lib/verify/types';

/**
 * Components come from the provider's building fields: housenumber, street,
 * city, state, postcode, and country. The amenity name, formatted line, and
 * address_line1 are not read, so a place name such as "One Yonge Street"
 * does not become the address line (D-020).
 */
export function standardizeFeature(feature: ProviderFeature, lexicon: Lexicon): StandardAddress | null {
  const country = feature.countryCode?.toLowerCase() === 'us' ? 'US' : feature.countryCode?.toLowerCase() === 'ca' ? 'CA' : null;
  if (!country || !feature.housenumber || !feature.street) return null;

  const stateToken = feature.stateCode && /^[A-Za-z]{2}$/.test(feature.stateCode) ? feature.stateCode : (feature.state ?? '');
  const compactPostal = feature.postcode ? feature.postcode.toUpperCase().replace(/\s+/g, '') : '';
  const postalDisplay = country === 'CA' && compactPostal.length === 6
    ? `${compactPostal.slice(0, 3)} ${compactPostal.slice(3)}`
    : compactPostal;
  const unitPrefix = feature.unit ? `Unit ${feature.unit}, ` : '';
  const line = `${unitPrefix}${feature.housenumber} ${feature.street}, ${feature.city ?? ''}, ${stateToken} ${postalDisplay}`
    .replace(/\s+/g, ' ')
    .trim();
  const parsed = tokenize(line, lexicon);
  const streetNumber = fold(feature.housenumber);
  const streetName = parsed.street_name;
  if (!streetNumber || !streetName) return null;

  const province = (parsed.province_state ?? fold(stateToken)).slice(0, 2);
  if (!/^[A-Z]{2}$/.test(province)) return null;
  const city = parsed.city ?? (feature.city ? displayUpper(feature.city) : null);
  if (!city) return null;
  const postalCode = parsed.postal_code ?? (compactPostal || null);

  return {
    country,
    unit: feature.unit ? displayUpper(feature.unit) : null,
    street_number: streetNumber,
    street_number_suffix: parsed.street_number_suffix,
    street_name: streetName,
    street_type: parsed.street_type,
    street_direction: parsed.street_direction,
    city,
    municipality_raw: feature.city ? displayUpper(feature.city) : city,
    province_state: province,
    postal_code: postalCode,
    postal_area: postalCode ? postalAreaOf(country, postalCode) : null,
    latitude: feature.lat,
    longitude: feature.lon,
  };
}

export async function streetSimilarity(
  client: PoolClient,
  returnedStreet: string | null,
  standardizedName: string | null,
  parsedName: string | null,
): Promise<number> {
  if (!parsedName) return 0;
  if (standardizedName && fold(standardizedName) === fold(parsedName)) return 1;
  const left = returnedStreet?.trim() || standardizedName || '';
  const right = standardizedName?.trim() && standardizedName !== left ? standardizedName : left;
  if (!left) return 0;
  const result = await client.query<{ sim: number }>(
    `SELECT GREATEST(
       similarity(immutable_unaccent($1), immutable_unaccent($3)),
       similarity(immutable_unaccent($2), immutable_unaccent($3))
     )::float8 AS sim`,
    [left, right, parsedName],
  );
  return result.rows[0]?.sim ?? 0;
}

/**
 * Link when an active master already has this verified address.
 * Otherwise insert one row with origin = verification. The columns come from
 * the provider result, never from the raw input (DATA-002).
 */
export async function linkOrCreateMaster(
  client: PoolClient,
  address: StandardAddress,
  providerId: string,
): Promise<{ master: LinkedMaster; created: boolean }> {
  const existing = await client.query<{ master_id: string; full_address: string; unit: string | null }>(
    `SELECT master_id, full_address, unit
     FROM master_address
     WHERE status = 'active'
       AND country = $1
       AND province_state = $2
       AND city = $3
       AND street_number = $4
       AND coalesce(unit, '') = coalesce($5::text, '')
       AND (
         immutable_unaccent(street_name) = immutable_unaccent($6)
         OR similarity(immutable_unaccent(street_name), immutable_unaccent($6)) >= $7
       )
       AND ($8 = '' OR postal_code IS NULL OR postal_code = $8 OR postal_area = $9)
     ORDER BY
       (immutable_unaccent(street_name) = immutable_unaccent($6)) DESC,
       similarity(immutable_unaccent(street_name), immutable_unaccent($6)) DESC,
       (coalesce(postal_code, '') = $8) DESC,
       master_id
     LIMIT 1`,
    [
      address.country,
      address.province_state,
      address.city,
      address.street_number,
      address.unit,
      address.street_name,
      LINK_NAME_SIMILARITY,
      address.postal_code ?? '',
      address.postal_area ?? '',
    ],
  );
  const found = existing.rows[0];
  if (found) return { master: found, created: false };

  const fullAddress = formatFullAddress({
    unit: address.unit,
    street_number: address.street_number,
    street_name: address.street_name,
    street_type: address.street_type,
    street_direction: address.street_direction,
    municipality_raw: address.municipality_raw,
    province_state: address.province_state,
    postal_code: address.postal_code ?? '',
    country: address.country,
  }).trim();

  const inserted = await client.query<{ master_id: string; full_address: string; unit: string | null }>(
    `INSERT INTO master_address (
       country, unit, street_number, street_number_suffix, street_name, street_type, street_direction,
       city, municipality_raw, province_state, postal_code, postal_area, full_address,
       street_key, match_key, latitude, longitude, origin, verification_provider
     )
     SELECT
       country, NULLIF(unit, ''), street_number, NULLIF(street_number_suffix, ''),
       street_name, NULLIF(street_type, ''), NULLIF(street_direction, ''),
       city, NULLIF(municipality_raw, ''), province_state::char(2),
       NULLIF(postal_code, ''), NULLIF(postal_area, ''), full_address,
       immutable_unaccent(upper(street_number || ' ' || street_name)),
       immutable_unaccent(upper(concat_ws(' ',
         street_number, street_name, street_type, street_direction,
         municipality_raw, province_state, postal_code
       ))),
       latitude, longitude, 'verification', provider
     FROM (
       SELECT
         $1::text AS country,
         $2::text AS unit,
         $3::text AS street_number,
         $4::text AS street_number_suffix,
         $5::text AS street_name,
         $6::text AS street_type,
         $7::text AS street_direction,
         $8::text AS city,
         $9::text AS municipality_raw,
         $10::text AS province_state,
         $11::text AS postal_code,
         $12::text AS postal_area,
         $13::text AS full_address,
         $14::double precision AS latitude,
         $15::double precision AS longitude,
         $16::text AS provider
     ) AS incoming
     RETURNING master_id, full_address, unit`,
    [
      address.country,
      address.unit,
      address.street_number,
      address.street_number_suffix,
      address.street_name,
      address.street_type,
      address.street_direction,
      address.city,
      address.municipality_raw,
      address.province_state,
      address.postal_code,
      address.postal_area,
      fullAddress,
      address.latitude,
      address.longitude,
      providerId,
    ],
  );
  const master = inserted.rows[0];
  if (!master) throw new Error('Verified master was not stored');
  return { master, created: true };
}
