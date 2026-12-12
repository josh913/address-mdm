import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_SEED, mixCounts } from '../src/lib/eval/catalog';
import {
  buildManifest,
  generateRecords,
  loadCleanMasters,
  storeBatch,
  type GeneratedBatch,
} from '../src/lib/eval/generate';
import type { CleanMaster } from '../src/lib/eval/mutate';
import { query } from '../src/lib/db';
import { createClient } from '../src/lib/pg-client';

let masters: CleanMaster[] = [];
let generated: GeneratedBatch;

beforeAll(async () => {
  const client = createClient(process.env.DATABASE_URL as string);
  await client.connect();
  try {
    masters = await loadCleanMasters(client);
  } finally {
    await client.end();
  }
  generated = generateRecords(masters, { seed: DEFAULT_SEED, volume: 500, batchName: 'test_002' });
});

describe('EVAL-002 ground truth', () => {
  it('gives every real record its master and no fake record one', () => {
    const ids = new Set(masters.map((master) => master.master_id));
    const fakes = generated.records.filter((record) => record.is_fake);
    const real = generated.records.filter((record) => !record.is_fake);
    expect(fakes).toHaveLength(mixCounts(500).fake);
    for (const record of fakes) {
      expect(record.expected_master_id).toBeNull();
      expect(record.mutation_types).toEqual(['fake']);
      expect(record.expected_outcome).toBe('no_master');
    }
    for (const record of real) {
      expect(ids.has(record.expected_master_id as string)).toBe(true);
      expect(record.mutation_types.length).toBeGreaterThan(0);
      expect(record.mutation_types).not.toContain('fake');
    }
    expect(new Set(real.map((record) => record.expected_master_id)).size).toBe(real.length);
  });

  it('fabricates addresses that are not in the master list', async () => {
    const fakes = generated.records.filter((record) => record.is_fake).map((record) => record.dirty_text.toLowerCase());
    const found = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM master_address WHERE lower(full_address) = ANY($1::text[])`,
      [fakes],
    );
    expect(found.rows[0]?.n).toBe(0);
  });

  it('writes the ground truth csv with the expected columns', () => {
    const { truth } = buildManifest(generated);
    const lines = truth.trim().split('\n');
    expect(lines[0]).toBe('dirty_record_id,expected_master_id,is_fake,mutation_types,expected_outcome');
    expect(lines).toHaveLength(501);
  });

  it('stores the batch once and refuses a different batch under the same name', async () => {
    const client = createClient(process.env.DATABASE_URL as string);
    await client.connect();
    try {
      expect((await storeBatch(client, generated)).status).toBe('created');
      expect((await storeBatch(client, generated)).status).toBe('already_present');
      const stored = await client.query<{ n: number; fakes: number; bad: number }>(
        `SELECT count(*)::int AS n,
                count(*) FILTER (WHERE is_fake)::int AS fakes,
                count(*) FILTER (WHERE is_fake = (expected_master_id IS NOT NULL))::int AS bad
         FROM dirty_record r JOIN dirty_batch b USING (dirty_batch_id) WHERE b.name = 'test_002'`,
      );
      expect(stored.rows[0]).toEqual({ n: 500, fakes: mixCounts(500).fake, bad: 0 });
      const batch = await client.query<{ seed: string; generator_version: string }>(
        `SELECT seed::text AS seed, generator_version FROM dirty_batch WHERE name = 'test_002'`,
      );
      expect(batch.rows[0]?.seed).toBe('20261210');
      const other = generateRecords(masters, { seed: DEFAULT_SEED + 1n, volume: 500, batchName: 'test_002' });
      await expect(storeBatch(client, other)).rejects.toThrow(/already exists with different content/);
    } finally {
      await client.end();
    }
  });
});
