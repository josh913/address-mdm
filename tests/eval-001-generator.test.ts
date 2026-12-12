import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { runGenerate } from '../scripts/generate_dirty';
import { parseSeed, parseVolume } from '../src/lib/eval/args';
import { DEFAULT_SEED, MAX_VOLUME, MIN_VOLUME, MUTATION_MIX, MUTATION_TYPES, mixCounts } from '../src/lib/eval/catalog';
import { buildManifest, generateRecords, loadCleanMasters, type GeneratedBatch } from '../src/lib/eval/generate';
import type { CleanMaster } from '../src/lib/eval/mutate';
import { createClient } from '../src/lib/pg-client';

let masters: CleanMaster[] = [];

beforeAll(async () => {
  const client = createClient(process.env.DATABASE_URL as string);
  await client.connect();
  try {
    masters = await loadCleanMasters(client);
  } finally {
    await client.end();
  }
});

const batch = (seed: bigint, volume = 500, batchName = 'test_001'): GeneratedBatch =>
  generateRecords(masters, { seed, volume, batchName });

describe('EVAL-001 seeded dirty data generator', () => {
  it('gives the same records for the same seed and masters, and different ones for another seed', () => {
    const first = batch(DEFAULT_SEED);
    const second = batch(DEFAULT_SEED);
    expect(second.records).toEqual(first.records);
    expect(second.masters_fingerprint).toBe(first.masters_fingerprint);
    const other = batch(DEFAULT_SEED + 1n);
    expect(other.records.map((record) => record.dirty_text)).not.toEqual(first.records.map((record) => record.dirty_text));
  });

  it('does not depend on the order masters are read in', () => {
    const forward = batch(DEFAULT_SEED);
    const reversed = generateRecords(masters.slice().reverse(), {
      seed: DEFAULT_SEED,
      volume: 500,
      batchName: 'test_001',
    });
    expect(reversed.records).toEqual(forward.records);
  });

  it('records the seed, generator version and volume on the batch', () => {
    const generated = batch(DEFAULT_SEED, 600, 'test_001_meta');
    expect(generated.batch.seed).toBe(DEFAULT_SEED.toString());
    expect(generated.batch.target_volume).toBe(600);
    expect(generated.batch.generator_version).toMatch(/^dirty-gen-/);
    expect(generated.records).toHaveLength(600);
    expect(new Set(generated.records.map((record) => record.dirty_record_id)).size).toBe(600);
  });

  it('controls the seed and the volume (500 to 2000) from the command line values', () => {
    expect(parseSeed(undefined, DEFAULT_SEED)).toBe(DEFAULT_SEED);
    expect(parseSeed('42', DEFAULT_SEED)).toBe(42n);
    expect(() => parseSeed('-1', DEFAULT_SEED)).toThrow();
    expect(() => parseSeed('abc', DEFAULT_SEED)).toThrow();
    expect(parseVolume(undefined, 1000, MIN_VOLUME, MAX_VOLUME)).toBe(1000);
    expect(parseVolume('500', 1000, MIN_VOLUME, MAX_VOLUME)).toBe(500);
    expect(parseVolume('2000', 1000, MIN_VOLUME, MAX_VOLUME)).toBe(2000);
    expect(() => parseVolume('499', 1000, MIN_VOLUME, MAX_VOLUME)).toThrow(/between 500 and 2000/);
    expect(() => parseVolume('2001', 1000, MIN_VOLUME, MAX_VOLUME)).toThrow(/between 500 and 2000/);
  });

  it('follows the planned mix and uses every mutation type', () => {
    const total = Object.values(MUTATION_MIX).reduce((sum, share) => sum + share, 0);
    expect(total).toBeCloseTo(1, 10);
    const generated = batch(DEFAULT_SEED, 1000);
    const planned = mixCounts(1000);
    expect(Object.values(planned).reduce((sum, count) => sum + count, 0)).toBe(1000);
    const { manifest } = buildManifest(generated);
    for (const type of MUTATION_TYPES) {
      expect(manifest.mutation_counts[type], type).toBeGreaterThanOrEqual(planned[type]);
    }
    expect(manifest.fake_count).toBe(planned.fake);
  });

  it('makes same-FSA postal errors that keep the first three characters (Canada and US ZIP prefix)', () => {
    const generated = batch(DEFAULT_SEED, 1000);
    const byId = new Map(masters.map((master) => [master.master_id, master]));
    const checked = generated.records.filter(
      (record) =>
        record.mutation_types.includes('wrong_postal_same_fsa') &&
        !record.mutation_types.some((type) => ['typo', 'noise', 'transposed_numbers'].includes(type)),
    );
    expect(checked.length).toBeGreaterThan(5);
    for (const record of checked) {
      const master = byId.get(record.expected_master_id as string) as CleanMaster;
      const pattern = master.country === 'CA' ? /[A-Za-z]\d[A-Za-z]\s*\d[A-Za-z]\d/g : /\b\d{5}\b/g;
      const found = record.dirty_text.match(pattern);
      expect(found, record.dirty_text).not.toBeNull();
      const dirty = (found as RegExpMatchArray).at(-1)?.replace(/\s/g, '').toUpperCase() as string;
      expect(dirty).not.toBe(master.postal_code);
      expect(dirty.slice(0, 3)).toBe((master.postal_code as string).slice(0, 3));
    }
  });

  it('writes identical files for the same seed and records the seed in the manifest', async () => {
    const dirs = [await mkdtemp(path.join(os.tmpdir(), 'eval-001-')), await mkdtemp(path.join(os.tmpdir(), 'eval-001-'))];
    for (const outDir of dirs) {
      await runGenerate({ seed: DEFAULT_SEED, volume: 500, batchName: 'test_001_files', outDir, writeDb: false });
    }
    const names = (await readdir(dirs[0] as string)).sort();
    expect(names).toEqual(['dirty_ground_truth.csv', 'dirty_manifest.json', 'dirty_sources.csv']);
    for (const name of names) {
      const [a, b] = await Promise.all(dirs.map((dir) => readFile(path.join(dir, name), 'utf8')));
      expect(a, name).toBe(b);
    }
    const manifest = JSON.parse(await readFile(path.join(dirs[0] as string, 'dirty_manifest.json'), 'utf8'));
    expect(manifest.seed).toBe('20261210');
    expect(manifest.volume).toBe(500);
    expect(manifest.generator_version).toMatch(/^dirty-gen-/);
    const sources = (await readFile(path.join(dirs[0] as string, 'dirty_sources.csv'), 'utf8')).trim().split('\n');
    expect(sources[0]).toBe('dirty_record_id,seq,dirty_text');
    expect(sources).toHaveLength(501);
  });
});
