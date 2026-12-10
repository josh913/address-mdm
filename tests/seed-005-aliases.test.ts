import { describe, expect, it } from 'vitest';
import { query } from '../src/lib/db';

describe('SEED-005 alias and abbreviation tables', () => {
  it('maps Oak Ridges and the former Toronto municipalities, and loads street abbreviations', async () => {
    const oak = await query<{ canonical_city: string }>(
      `SELECT canonical_city FROM city_alias WHERE alias_name = 'OAK RIDGES' AND province_state = 'ON'`,
    );
    expect(oak.rows[0]?.canonical_city).toBe('RICHMOND HILL');

    const toronto = await query<{ alias_name: string; canonical_city: string }>(
      `SELECT alias_name, canonical_city FROM city_alias
       WHERE alias_name IN ('NORTH YORK', 'SCARBOROUGH', 'ETOBICOKE', 'YORK', 'EAST YORK')
       ORDER BY alias_name`,
    );
    expect(toronto.rows.map((row) => row.alias_name)).toEqual([
      'EAST YORK',
      'ETOBICOKE',
      'NORTH YORK',
      'SCARBOROUGH',
      'YORK',
    ]);
    expect(toronto.rows.every((row) => row.canonical_city === 'TORONTO')).toBe(true);

    const westmount = await query<{ canonical_city: string }>(
      `SELECT canonical_city FROM city_alias WHERE alias_name = 'WESTMOUNT'`,
    );
    expect(westmount.rows[0]?.canonical_city).toBe('MONTRÉAL');

    const street = await query<{ canonical: string }>(
      `SELECT canonical FROM abbreviation WHERE category = 'street_type' AND variant = 'STREET' AND language = 'en'`,
    );
    expect(street.rows[0]?.canonical).toBe('ST');
    const rue = await query<{ position_hint: string }>(
      `SELECT position_hint FROM abbreviation WHERE category = 'street_type' AND variant = 'RUE'`,
    );
    expect(rue.rows[0]?.position_hint).toBe('before_name');
    const count = await query<{ n: number }>(`SELECT count(*)::int AS n FROM abbreviation`);
    expect(count.rows[0]?.n).toBeGreaterThan(100);
  });
});
