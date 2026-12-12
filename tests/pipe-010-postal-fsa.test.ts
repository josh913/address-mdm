import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { query, getPool } from '../src/lib/db';
import {
  DEFAULT_WEIGHTS,
  POSTAL_MISSING_SCORE,
  POSTAL_PREFIX_ONLY_SCORE,
  POSTAL_SAME_FSA_SCORE,
} from '../src/lib/match/config';
import { round4 } from '../src/lib/match/breakdown';
import { loadLexicon } from '../src/lib/match/lexicon';
import { matchAddress } from '../src/lib/match/pipeline';
import { blockCandidates } from '../src/lib/match/score';
import { tokenize } from '../src/lib/match/tokenize';
import type { ParsedAddress } from '../src/lib/match/types';

const CORRECT = '200 St Patrick St, Toronto, ON M5T 1V4';
const SAME_FSA = '200 St Patrick St, Toronto, ON M5T 1K4';
const OTHER_FSA = '200 St Patrick St, Toronto, ON Z9Z 9Z9';
const NO_POSTAL = '200 St Patrick St, Toronto, ON';
const US_MASTER = '99 Zzqflex Ave, Flushing, NY 10001';
const US_SAME_PREFIX = '99 Zzqflex Ave, Flushing, NY 10002';
const US_OTHER_PREFIX = '99 Zzqflex Ave, Flushing, NY 20002';

const masterIds: string[] = [];
const sourceIds: string[] = [];

async function insertMaster(parsed: ParsedAddress, postal: string, fullAddress: string): Promise<string> {
  const area = parsed.country === 'US' ? postal.slice(0, 5) : postal.slice(0, 3);
  const inserted = await query<{ master_id: string }>(
    `INSERT INTO master_address (
       country, unit, street_number, street_name, street_type, street_direction,
       city, municipality_raw, province_state, postal_code, postal_area,
       full_address, street_key, match_key, origin
     ) VALUES (
       $1::text, $2::text, $3::text, $4::text, $5::text, $6::text,
       $7::text, $8::text, $9::text, $10::text, $11::text,
       $12::text, immutable_unaccent($3::text || ' ' || $4::text),
       immutable_unaccent(concat_ws(' ', $3::text, $4::text, $5::text, $6::text, $8::text, $9::text, $10::text)),
       'verification'
     )
     RETURNING master_id::text`,
    [
      parsed.country,
      parsed.unit,
      parsed.street_number,
      parsed.street_name,
      parsed.street_type,
      parsed.street_direction,
      parsed.city,
      parsed.city_input ?? parsed.city,
      parsed.province_state,
      postal,
      area,
      fullAddress,
    ],
  );
  const masterId = inserted.rows[0]?.master_id ?? '';
  masterIds.push(masterId);
  return masterId;
}

describe('PIPE-010 partial postal credit for a shared FSA', () => {
  let patrickId = '';
  let usId = '';
  let calls = 0;

  beforeAll(async () => {
    const lexicon = await loadLexicon();
    const patrick = tokenize(CORRECT, lexicon);
    expect(patrick).toMatchObject({
      street_number: '200',
      street_name: 'ST PATRICK',
      street_type: 'ST',
      city: 'TORONTO',
      province_state: 'ON',
      postal_code: 'M5T1V4',
      country: 'CA',
      unit: null,
    });
    const taken = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM master_address WHERE postal_code IN ('M5T1K4', 'M5T1V4')`,
    );
    expect(taken.rows[0]?.n).toBe(0);
    patrickId = await insertMaster(patrick, 'M5T1V4', '200 ST PATRICK ST, TORONTO, ON M5T 1V4');

    const flushing = tokenize(US_MASTER, lexicon);
    expect(flushing.postal_code).toBe('10001');
    expect(flushing.city).toBe('NEW YORK CITY');
    usId = await insertMaster(flushing, '10001', '99 ZZQFLEX AVE, FLUSHING, NY 10001');

    const original = globalThis.fetch;
    globalThis.fetch = (async () => {
      calls += 1;
      throw new Error('Geoapify must not be called');
    }) as typeof fetch;
    (globalThis as { __postalFetch?: typeof fetch }).__postalFetch = original;
  });

  afterAll(async () => {
    const saved = (globalThis as { __postalFetch?: typeof fetch }).__postalFetch;
    if (saved) globalThis.fetch = saved;
    if (sourceIds.length > 0) {
      await query(`DELETE FROM review_queue WHERE source_id = ANY($1::uuid[])`, [sourceIds]);
      await query(`DELETE FROM match_candidate WHERE source_id = ANY($1::uuid[])`, [sourceIds]);
      await query(`DELETE FROM source_address WHERE source_id = ANY($1::uuid[])`, [sourceIds]);
    }
    if (masterIds.length > 0) {
      await query(`DELETE FROM master_address WHERE master_id = ANY($1::uuid[])`, [masterIds]);
    }
  });

  it('scores 200 St Patrick St M5T 1K4 against M5T 1V4 at 0.5 and 0.925', async () => {
    const result = await matchAddress(SAME_FSA, 'api');
    sourceIds.push(result.source_id);
    const top = result.candidates[0];
    expect(top?.master_id).toBe(patrickId);
    expect(result.blocking_layer).toBe('fsa');
    expect(top?.component_scores).toMatchObject({
      street_number: 1,
      street_name: 1,
      postal_code: POSTAL_SAME_FSA_SCORE,
      unit: 1,
      street_type: 1,
      direction: 1,
      city: 1,
    });
    const total = round4(
      DEFAULT_WEIGHTS.street_number +
        DEFAULT_WEIGHTS.street_name +
        POSTAL_SAME_FSA_SCORE * DEFAULT_WEIGHTS.postal_code +
        DEFAULT_WEIGHTS.unit +
        DEFAULT_WEIGHTS.street_type +
        DEFAULT_WEIGHTS.direction +
        DEFAULT_WEIGHTS.city,
    );
    expect(total).toBe(0.925);
    expect(top?.total_score).toBe(0.925);
    expect(result.score).toBe(0.925);
    expect(result.band).toBe('strong');
    expect(result.master_id).toBe(patrickId);
    expect(calls).toBe(0);
  });

  it('scores a different FSA as 0, a missing postal as 0.5, and an FSA-only input as 0.6', async () => {
    const lexicon = await loadLexicon();
    const client = await getPool().connect();
    try {
      const other = await blockCandidates(client, tokenize(OTHER_FSA, lexicon), DEFAULT_WEIGHTS);
      const otherHit = other.candidates.find((candidate) => candidate.master_id === patrickId);
      expect(other.layer === 'postal' || other.layer === 'fsa').toBe(false);
      expect(otherHit?.component_scores.postal_code).toBe(0);

      const missing = await matchAddress(NO_POSTAL, 'api');
      sourceIds.push(missing.source_id);
      expect(missing.candidates[0]?.master_id).toBe(patrickId);
      expect(missing.parsed.postal_code).toBeNull();
      expect(missing.candidates[0]?.component_scores.postal_code).toBe(POSTAL_MISSING_SCORE);

      const prefix = tokenize(CORRECT, lexicon);
      prefix.postal_code = 'M5T';
      const fsaOnly = await blockCandidates(client, prefix, DEFAULT_WEIGHTS);
      const prefixHit = fsaOnly.candidates.find((candidate) => candidate.master_id === patrickId);
      expect(prefixHit?.component_scores.postal_code).toBe(POSTAL_PREFIX_ONLY_SCORE);
    } finally {
      client.release();
    }
    expect(calls).toBe(0);
  });

  it('gives the same 0.5 to a US ZIP whose first three digits match', async () => {
    const lexicon = await loadLexicon();
    const client = await getPool().connect();
    try {
      const same = await blockCandidates(client, tokenize(US_SAME_PREFIX, lexicon), DEFAULT_WEIGHTS);
      expect(same.candidates.find((candidate) => candidate.master_id === usId)?.component_scores.postal_code).toBe(
        POSTAL_SAME_FSA_SCORE,
      );
      const other = await blockCandidates(client, tokenize(US_OTHER_PREFIX, lexicon), DEFAULT_WEIGHTS);
      expect(other.candidates.find((candidate) => candidate.master_id === usId)?.component_scores.postal_code).toBe(0);
    } finally {
      client.release();
    }
    expect(calls).toBe(0);
  });
});
