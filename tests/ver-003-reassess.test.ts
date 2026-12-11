import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '../src/app/api/verify/reassess/route';
import { StatsPanel } from '../src/components/stats-panel';
import { getPool, query } from '../src/lib/db';
import { loadLexicon } from '../src/lib/match/lexicon';
import { tokenize } from '../src/lib/match/tokenize';
import { signSession } from '../src/lib/auth';
import { loadStats } from '../src/lib/stats';
import { featureFromStored } from '../src/lib/verify/geoapify';
import { reassessStoredNotFoundOn } from '../src/lib/verify/reassess';
import { geoapifyCallsToday, verifyParsed } from '../src/lib/verify/run';
import { LIVE_ENV, withEnv } from './env';
import oneYonge from './fixtures/geoapify-1-yonge.json';
import { mockFetch } from './fetch-mock';

const RAW = '1 Yonge St, Toronto, ON M5E 1E5';

type StoredBody = {
  match_type?: string | null;
  housenumber?: string;
  name?: string;
  query?: unknown;
  results?: Array<{ housenumber?: string; name?: string }>;
};

function blockNetwork() {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    throw new Error('reassess must not call Geoapify');
  }) as typeof fetch;
  return {
    calls: () => calls,
    restore() {
      globalThis.fetch = original;
    },
  };
}

async function insertNotFound(response: unknown, ageSeconds = 0): Promise<string> {
  const lexicon = await loadLexicon();
  const parsed = tokenize(RAW, lexicon);
  const inserted = await query<{ source_id: string }>(
    `INSERT INTO source_address (
       raw_input, input_channel, normalized_text,
       p_unit, p_street_number, p_street_number_suffix, p_street_name, p_street_type,
       p_street_direction, p_city, p_province_state, p_postal_code, p_country,
       parser_notes, band, decision, match_method,
       verification_provider, verification_status, verification_response, created_at, decided_at
     ) VALUES (
       $1, 'api', $2,
       $3, $4, $5, $6, $7,
       $8, $9, $10, $11, $12,
       $13::jsonb, 'low', 'unresolved', 'verification_failed',
       'geoapify', 'not_found', $14::jsonb, now() - make_interval(secs => $15), now()
     )
     RETURNING source_id`,
    [
      RAW,
      parsed.normalized_text,
      parsed.unit,
      parsed.street_number,
      parsed.street_number_suffix,
      parsed.street_name,
      parsed.street_type,
      parsed.street_direction,
      parsed.city,
      parsed.province_state,
      parsed.postal_code,
      parsed.country,
      JSON.stringify({ city_input: parsed.city_input, noise: parsed.noise }),
      JSON.stringify(response),
      ageSeconds,
    ],
  );
  const sourceId = inserted.rows[0]?.source_id;
  if (!sourceId) throw new Error('stored not-found row was not inserted');
  return sourceId;
}

describe('VER-003 re-assess stored Geoapify responses', () => {
  afterAll(async () => {
    await query(
      `DELETE FROM source_address
       WHERE raw_input = $1
          OR master_id IN (
            SELECT master_id FROM master_address
            WHERE origin = 'verification' AND street_number = '1' AND street_name = 'YONGE' AND postal_code = 'M5E1E5'
          )`,
      [RAW],
    );
    await query(
      `DELETE FROM master_address
       WHERE origin = 'verification' AND street_number = '1' AND street_name = 'YONGE' AND postal_code = 'M5E1E5'`,
    );
  });

  it('stores the full Geoapify body and builds the address from building fields, not the amenity name', async () => {
    await withEnv(LIVE_ENV, async () => {
      const mock = mockFetch(() => oneYonge);
      const client = await getPool().connect();
      try {
        await client.query('BEGIN');
        const lexicon = await loadLexicon();
        const parsed = tokenize(RAW, lexicon);
        const settlement = await verifyParsed(client, { raw: RAW, parsed, lexicon });
        expect(settlement.verificationStatus).toBe('verified');
        expect(settlement.decision).toBe('new_master');
        expect(settlement.matchMethod).toBe('verification_new');
        const address = settlement.linkedMaster?.full_address ?? '';
        expect(address).toBe('1 YONGE ST, TORONTO, ON M5E 1E5');
        expect(address).not.toMatch(/\bONE\b/);
        const response = settlement.response as StoredBody;
        expect(response.match_type).toBe('inner_part');
        expect(response.results?.[0]?.housenumber).toBe('1');
        expect(response.results?.[0]?.name).toBe('One Yonge Street');
        expect(response.query).toBeTruthy();
        expect(JSON.stringify(response)).not.toContain('test-key-do-not-leak');
        expect(mock.calls).toHaveLength(1);
      } finally {
        await client.query('ROLLBACK');
        client.release();
        mock.restore();
      }
    });
  });

  it('re-assesses a stored inner_part result without a Geoapify call or a new budget count', async () => {
    const bareId = await insertNotFound(oneYonge.results[0], 2);
    const envelopeId = await insertNotFound(oneYonge, 1);
    const mismatchId = await insertNotFound({
      ...oneYonge.results[0],
      housenumber: '9',
      formatted: 'Other Place, 9 Yonge Street, Toronto, ON M5E 1E5, Canada',
    });
    const network = blockNetwork();
    const client = await getPool().connect();
    try {
      await client.query('BEGIN');
      const before = await geoapifyCallsToday(client);
      const decided = await client.query<{ decided_at: Date }>(
        `SELECT decided_at FROM source_address WHERE source_id = $1`,
        [bareId],
      );
      const report = await reassessStoredNotFoundOn(client);
      const after = await geoapifyCallsToday(client);
      expect(after).toBe(before);
      expect(network.calls()).toBe(0);
      expect(report.verified).toBeGreaterThanOrEqual(2);
      expect(report.created).toBeGreaterThanOrEqual(1);
      expect(report.linked).toBeGreaterThanOrEqual(1);

      const bare = await client.query<{
        verification_status: string;
        decision: string;
        match_method: string;
        master_id: string;
        decided_at: Date;
        verification_response: StoredBody;
        full_address: string;
        street_number: string;
        street_name: string;
        origin: string;
      }>(
        `SELECT s.verification_status, s.decision, s.match_method, s.master_id, s.decided_at,
                s.verification_response, m.full_address, m.street_number, m.street_name, m.origin
         FROM source_address s
         JOIN master_address m ON m.master_id = s.master_id
         WHERE s.source_id = $1`,
        [bareId],
      );
      expect(bare.rows[0]).toMatchObject({
        verification_status: 'verified',
        decision: 'new_master',
        match_method: 'verification_new',
        street_number: '1',
        street_name: 'YONGE',
        origin: 'verification',
      });
      expect(bare.rows[0]?.full_address).toBe('1 YONGE ST, TORONTO, ON M5E 1E5');
      expect(bare.rows[0]?.full_address).not.toMatch(/\bONE\b/);
      expect(bare.rows[0]?.verification_response.match_type).toBe('inner_part');
      expect(bare.rows[0]?.verification_response.housenumber).toBe('1');
      expect(bare.rows[0]?.verification_response.name).toBe('One Yonge Street');
      expect(bare.rows[0]?.decided_at.toISOString()).toBe(decided.rows[0]?.decided_at.toISOString());

      const envelope = await client.query<{ match_method: string; master_id: string; verification_response: StoredBody }>(
        `SELECT match_method, master_id, verification_response FROM source_address WHERE source_id = $1`,
        [envelopeId],
      );
      expect(envelope.rows[0]?.match_method).toBe('verification_linked');
      expect(envelope.rows[0]?.master_id).toBe(bare.rows[0]?.master_id);
      expect(envelope.rows[0]?.verification_response.match_type).toBe('inner_part');
      expect(envelope.rows[0]?.verification_response.results?.[0]?.housenumber).toBe('1');

      const mismatch = await client.query<{ verification_status: string; master_id: string | null; decision: string }>(
        `SELECT verification_status, master_id, decision FROM source_address WHERE source_id = $1`,
        [mismatchId],
      );
      expect(mismatch.rows[0]).toEqual({
        verification_status: 'not_found',
        master_id: null,
        decision: 'unresolved',
      });

      const again = await reassessStoredNotFoundOn(client);
      expect(again.verified).toBe(0);
      expect(featureFromStored(oneYonge)?.rank.matchType).toBe('inner_part');
      expect(featureFromStored(oneYonge.results[0])?.housenumber).toBe('1');
    } finally {
      await client.query('ROLLBACK');
      client.release();
      network.restore();
    }
  });

  it('keeps the re-check route behind the app login and shows the button on stats', async () => {
    const refused = await POST(new NextRequest('http://localhost/api/verify/reassess', { method: 'POST' }));
    expect(refused.status).toBe(401);

    const html = renderToStaticMarkup(createElement(StatsPanel, { stats: await loadStats() }));
    expect(html).toContain('Re-check stored results');
    expect(html).toContain('does not call Geoapify');
    expect(html).toContain('data-reassess-button');

    const sourceId = await insertNotFound(oneYonge.results[0]);
    const network = blockNetwork();
    try {
      const token = await signSession('test-password');
      const response = await POST(
        new NextRequest('http://localhost/api/verify/reassess', {
          method: 'POST',
          headers: { cookie: `mdm_session=${token}` },
        }),
      );
      expect(response.status).toBe(200);
      const body = (await response.json()) as { verified: number; created: number; error?: string };
      expect(body.verified).toBeGreaterThanOrEqual(1);
      expect(body.created).toBeGreaterThanOrEqual(1);
      expect(network.calls()).toBe(0);
      const linked = await query<{ master_id: string; full_address: string }>(
        `SELECT s.master_id, m.full_address
         FROM source_address s
         JOIN master_address m ON m.master_id = s.master_id
         WHERE s.source_id = $1`,
        [sourceId],
      );
      expect(linked.rows[0]?.full_address).toBe('1 YONGE ST, TORONTO, ON M5E 1E5');
    } finally {
      network.restore();
    }
  });
});
