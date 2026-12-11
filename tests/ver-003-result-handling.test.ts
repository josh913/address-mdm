import { afterAll, describe, expect, it } from 'vitest';
import { getPool, query } from '../src/lib/db';
import { loadLexicon } from '../src/lib/match/lexicon';
import { matchAddress } from '../src/lib/match/pipeline';
import { linkOrCreateMaster, standardizeFeature } from '../src/lib/verify/masters';
import type { ProviderFeature } from '../src/lib/verify/types';
import { LIVE_ENV, withEnv } from './env';
import { geoapifyResult, mockFetch } from './fetch-mock';

const NOVEL = '88 Verification Crescent, Toronto, ON M5C 1A1';

function feature(): ProviderFeature {
  const body = geoapifyResult();
  const row = body.results[0] as {
    housenumber: string;
    street: string;
    city: string;
    state_code: string;
    postcode: string;
    country_code: string;
    lat: number;
    lon: number;
    rank: { match_type: string; confidence_building_level: number };
  };
  return {
    housenumber: row.housenumber,
    street: row.street,
    unit: null,
    city: row.city,
    state: 'Ontario',
    stateCode: row.state_code,
    postcode: row.postcode,
    countryCode: row.country_code,
    lat: row.lat,
    lon: row.lon,
    rank: {
      matchType: row.rank.match_type,
      confidence: 1,
      confidenceCityLevel: 1,
      confidenceStreetLevel: 1,
      confidenceBuildingLevel: row.rank.confidence_building_level,
    },
    raw: row,
  };
}

describe('VER-003 result handling', () => {
  it('creates one verification master, then links a second confirmed result to it', async () => {
    const before = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM master_address WHERE street_name = 'VERIFICATION'`,
    );
    await withEnv(LIVE_ENV, async () => {
      const mock = mockFetch(() => geoapifyResult());
      try {
        const created = await matchAddress(NOVEL, 'api');
        expect(created.band).toBe('low');
        expect(created.verification_status).toBe('verified');
        expect(created.decision).toBe('new_master');
        expect(created.match_method).toBe('verification_new');
        expect(created.master_id).toBeTruthy();
        expect(created.linked_master?.full_address).toContain('VERIFICATION');
        expect(created.linked_master?.full_address).not.toBe(NOVEL);

        const master = await query<{
          origin: string;
          verification_provider: string;
          street_name: string;
          street_number: string;
          city: string;
          seed_source: string | null;
        }>(
          `SELECT origin, verification_provider, street_name, street_number, city, seed_source
           FROM master_address WHERE master_id = $1`,
          [created.master_id],
        );
        expect(master.rows[0]).toMatchObject({
          origin: 'verification',
          verification_provider: 'geoapify',
          street_name: 'VERIFICATION',
          street_number: '88',
          city: 'TORONTO',
          seed_source: null,
        });

        const stored = await query<{
          verification_response: {
            match_type?: string;
            results?: Array<{ housenumber?: string }>;
          } | null;
        }>(
          `SELECT verification_response FROM source_address WHERE source_id = $1`,
          [created.source_id],
        );
        const response = stored.rows[0]?.verification_response;
        expect(response?.results?.[0]?.housenumber).toBe('88');
        expect(response?.match_type).toBe('full_match');
        expect(JSON.stringify(response)).not.toContain('test-key-do-not-leak');

        const client = await getPool().connect();
        try {
          await client.query('BEGIN');
          const lexicon = await loadLexicon();
          const standard = standardizeFeature(feature(), lexicon);
          expect(standard?.street_name).toBe('VERIFICATION');
          if (!standard) throw new Error('expected a standardized address');
          const again = await linkOrCreateMaster(client, standard, 'geoapify');
          expect(again.created).toBe(false);
          expect(again.master.master_id).toBe(created.master_id);
          await client.query('ROLLBACK');
        } finally {
          client.release();
        }
      } finally {
        mock.restore();
      }
    });

    const after = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM master_address WHERE street_name = 'VERIFICATION' AND street_number = '88'`,
    );
    expect(after.rows[0]?.n).toBe((before.rows[0]?.n ?? 0) + 1);
  });

  afterAll(async () => {
    await query(
      `DELETE FROM match_candidate
       WHERE master_id IN (
         SELECT master_id FROM master_address
         WHERE origin = 'verification' AND street_name = 'VERIFICATION' AND street_number = '88'
       )`,
    );
    await query(
      `DELETE FROM source_address
       WHERE raw_input = $1
          OR master_id IN (
            SELECT master_id FROM master_address
            WHERE origin = 'verification' AND street_name = 'VERIFICATION' AND street_number = '88'
          )`,
      [NOVEL],
    );
    await query(
      `DELETE FROM master_address
       WHERE origin = 'verification' AND street_name = 'VERIFICATION' AND street_number = '88'`,
    );
  });

  it('leaves master_id null when the result is not found', async () => {
    await withEnv(LIVE_ENV, async () => {
      const mock = mockFetch(() =>
        geoapifyResult({
          housenumber: '99999',
          street: 'Imaginary Lane',
          match_type: 'match_by_street',
          confidence_building_level: 0,
        }),
      );
      try {
        const result = await matchAddress('99999 Imaginary Lane, Toronto, ON M5C 2G5', 'api');
        expect(result.verification_status).toBe('not_found');
        expect(result.decision).toBe('unresolved');
        expect(result.master_id).toBeNull();
        expect(result.match_method).toBe('verification_failed');
      } finally {
        mock.restore();
      }
    });
  });
});
