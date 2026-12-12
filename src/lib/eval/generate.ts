import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Client } from 'pg';
import { stringify } from 'csv-stringify/sync';
import {
  GENERATOR_VERSION,
  HEAVY_MUTATIONS,
  MUTATION_MIX,
  MUTATION_TYPES,
  conflicts,
  mixCounts,
  type ExpectedOutcome,
  type MutationType,
} from '@/lib/eval/catalog';
import {
  applyMutations,
  applyTextOps,
  buildContext,
  fabricate,
  mutationApplies,
  pristineState,
  renderText,
  type CleanMaster,
} from '@/lib/eval/mutate';
import { rngFor, stableUuid } from '@/lib/eval/rng';

export type DirtyRecord = {
  dirty_record_id: string;
  seq: number;
  dirty_text: string;
  expected_master_id: string | null;
  is_fake: boolean;
  mutation_types: MutationType[];
  expected_outcome: ExpectedOutcome;
  notes: string | null;
};

export type DirtyBatchMeta = {
  dirty_batch_id: string;
  name: string;
  seed: string;
  target_volume: number;
  mix: Record<string, number>;
  generator_version: string;
};

export type GeneratedBatch = {
  batch: DirtyBatchMeta;
  records: DirtyRecord[];
  masters_count: number;
  masters_fingerprint: string;
};

export type GenerateOptions = {
  seed: bigint;
  volume: number;
  batchName: string;
};

function compareCodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function sortMasters(masters: readonly CleanMaster[]): CleanMaster[] {
  return masters
    .slice()
    .sort(
      (a, b) =>
        compareCodeUnits(a.seed_source, b.seed_source) || compareCodeUnits(a.seed_source_id, b.seed_source_id),
    );
}

/** Hash of the master identities (source and source id), independent of database-assigned uuids. */
export function mastersFingerprint(masters: readonly CleanMaster[]): string {
  const hash = createHash('sha256');
  for (const master of sortMasters(masters)) hash.update(`${master.seed_source}|${master.seed_source_id}\n`);
  return hash.digest('hex');
}

function expectedOutcome(types: readonly MutationType[]): ExpectedOutcome {
  if (types.includes('fake')) return 'no_master';
  if (types.length === 1 && !HEAVY_MUTATIONS.has(types[0] as MutationType)) return 'link_existing';
  return 'review_or_link';
}

function mutationCount(roll: number): number {
  if (roll < 0.6) return 1;
  if (roll < 0.9) return 2;
  return 3;
}

/**
 * Pure and deterministic: the same masters, seed, volume and batch name always give the same records.
 * Nothing reads the clock, Math.random, or database ordering.
 */
export function generateRecords(input: readonly CleanMaster[], options: GenerateOptions): GeneratedBatch {
  const masters = sortMasters(input);
  const { seed, volume, batchName } = options;
  if (!Number.isInteger(volume) || volume < 1) throw new Error('Volume must be a positive whole number');
  if (volume > masters.length) throw new Error(`Volume ${volume} is more than the ${masters.length} masters available`);
  const context = buildContext(masters);

  const counts = mixCounts(volume);
  const slots: MutationType[] = [];
  for (const type of MUTATION_TYPES) for (let index = 0; index < counts[type]; index += 1) slots.push(type);
  const ordered = rngFor(seed, 'slots').shuffle(slots);
  const pool = rngFor(seed, 'pool').shuffle(masters);
  const pointers = new Map<MutationType, number>();
  const used = new Set<string>();

  const takeMaster = (type: MutationType): CleanMaster => {
    let pointer = pointers.get(type) ?? 0;
    while (pointer < pool.length) {
      const candidate = pool[pointer] as CleanMaster;
      pointer += 1;
      if (used.has(candidate.master_id)) continue;
      if (type !== 'fake' && !mutationApplies(type, pristineState(candidate), context)) continue;
      used.add(candidate.master_id);
      pointers.set(type, pointer);
      return candidate;
    }
    throw new Error(`Not enough masters for mutation type ${type}`);
  };

  const records: DirtyRecord[] = [];
  ordered.forEach((primary, index) => {
    const seq = index + 1;
    const rng = rngFor(seed, 'record', seq);
    const master = takeMaster(primary);
    const id = stableUuid('dirty_record', batchName, seed, seq);

    if (primary === 'fake') {
      const fake = fabricate(master, rng, context);
      records.push({
        dirty_record_id: id,
        seq,
        dirty_text: fake.text,
        expected_master_id: null,
        is_fake: true,
        mutation_types: ['fake'],
        expected_outcome: 'no_master',
        notes: `fake:${fake.variant}`,
      });
      return;
    }

    const chosen = new Set<MutationType>([primary]);
    const wanted = mutationCount(rng.next());
    const extras = rng
      .shuffle(MUTATION_TYPES.filter((type) => type !== 'fake' && type !== primary))
      .filter((type) => mutationApplies(type, pristineState(master), context));
    for (const type of extras) {
      if (chosen.size >= wanted) break;
      if ([...chosen].some((other) => conflicts(type, other))) continue;
      chosen.add(type);
    }

    const state = pristineState(master);
    const applied = applyMutations(chosen, state, rng, context);
    const text = applyTextOps(renderText(state), state.textOps, rng);
    records.push({
      dirty_record_id: id,
      seq,
      dirty_text: text,
      expected_master_id: master.master_id,
      is_fake: false,
      mutation_types: applied,
      expected_outcome: expectedOutcome(applied),
      notes: null,
    });
  });

  return {
    batch: {
      dirty_batch_id: stableUuid('dirty_batch', batchName, seed),
      name: batchName,
      seed: seed.toString(),
      target_volume: volume,
      mix: { ...MUTATION_MIX },
      generator_version: GENERATOR_VERSION,
    },
    records,
    masters_count: masters.length,
    masters_fingerprint: mastersFingerprint(masters),
  };
}

export function sourcesCsv(records: readonly DirtyRecord[]): string {
  return stringify(
    records.map((record) => [record.dirty_record_id, record.seq, record.dirty_text]),
    { header: true, columns: ['dirty_record_id', 'seq', 'dirty_text'], record_delimiter: '\n' },
  );
}

export function groundTruthCsv(records: readonly DirtyRecord[]): string {
  return stringify(
    records.map((record) => [
      record.dirty_record_id,
      record.expected_master_id ?? '',
      record.is_fake ? 'true' : 'false',
      record.mutation_types.join(';'),
      record.expected_outcome,
    ]),
    {
      header: true,
      columns: ['dirty_record_id', 'expected_master_id', 'is_fake', 'mutation_types', 'expected_outcome'],
      record_delimiter: '\n',
    },
  );
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

export type DirtyManifest = {
  generator_version: string;
  batch_name: string;
  seed: string;
  volume: number;
  masters_count: number;
  masters_fingerprint: string;
  mix: Record<string, number>;
  mutation_counts: Record<string, number>;
  fake_count: number;
  files: Record<string, string>;
};

export function buildManifest(generated: GeneratedBatch): { manifest: DirtyManifest; sources: string; truth: string } {
  const sources = sourcesCsv(generated.records);
  const truth = groundTruthCsv(generated.records);
  const mutationCounts: Record<string, number> = {};
  for (const type of MUTATION_TYPES) mutationCounts[type] = 0;
  for (const record of generated.records) for (const type of record.mutation_types) mutationCounts[type] += 1;
  return {
    sources,
    truth,
    manifest: {
      generator_version: generated.batch.generator_version,
      batch_name: generated.batch.name,
      seed: generated.batch.seed,
      volume: generated.batch.target_volume,
      masters_count: generated.masters_count,
      masters_fingerprint: generated.masters_fingerprint,
      mix: generated.batch.mix,
      mutation_counts: mutationCounts,
      fake_count: generated.records.filter((record) => record.is_fake).length,
      files: {
        'dirty_sources.csv': sha256(sources),
        'dirty_ground_truth.csv': sha256(truth),
      },
    },
  };
}

export async function writeBatchFiles(generated: GeneratedBatch, outDir: string): Promise<string[]> {
  const { manifest, sources, truth } = buildManifest(generated);
  await mkdir(outDir, { recursive: true });
  const written = [
    path.join(outDir, 'dirty_sources.csv'),
    path.join(outDir, 'dirty_ground_truth.csv'),
    path.join(outDir, 'dirty_manifest.json'),
  ];
  await writeFile(written[0] as string, sources);
  await writeFile(written[1] as string, truth);
  await writeFile(written[2] as string, `${JSON.stringify(manifest, null, 2)}\n`);
  return written;
}

type MasterRow = {
  master_id: string;
  country: 'CA' | 'US';
  unit: string | null;
  street_number: string;
  street_name: string;
  street_type: string | null;
  street_direction: string | null;
  city: string;
  municipality_raw: string | null;
  province_state: string;
  postal_code: string | null;
  postal_area: string | null;
  seed_source: string;
  seed_source_id: string;
};

/** Only seeded masters: a master created later by verification would change the baseline universe. */
export async function loadCleanMasters(client: Pick<Client, 'query'>): Promise<CleanMaster[]> {
  const result = await client.query<MasterRow>(
    `SELECT master_id, country, unit, street_number, street_name, street_type, street_direction,
            city, municipality_raw, province_state, postal_code, postal_area, seed_source, seed_source_id
     FROM master_address
     WHERE origin = 'seed' AND status = 'active' AND seed_source IS NOT NULL AND seed_source_id IS NOT NULL`,
  );
  return result.rows.map((row) => ({
    ...row,
    municipality_raw: row.municipality_raw ?? row.city,
  }));
}

export type StoreResult = { status: 'created' | 'already_present'; records: number };

/** Writes `dirty_batch` and `dirty_record`. The same batch name with identical content is a no-op. */
export async function storeBatch(client: Client, generated: GeneratedBatch): Promise<StoreResult> {
  const { batch, records } = generated;
  const existing = await client.query<{
    dirty_batch_id: string;
    seed: string;
    target_volume: number;
    generator_version: string;
  }>(`SELECT dirty_batch_id, seed::text AS seed, target_volume, generator_version FROM dirty_batch WHERE name = $1`, [
    batch.name,
  ]);
  if (existing.rows.length > 0) {
    const row = existing.rows[0];
    const count = await client.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM dirty_record WHERE dirty_batch_id = $1`,
      [row?.dirty_batch_id],
    );
    const same =
      existing.rows.length === 1 &&
      row?.seed === batch.seed &&
      row.target_volume === batch.target_volume &&
      row.generator_version === batch.generator_version &&
      count.rows[0]?.n === records.length;
    if (!same) {
      throw new Error(
        `A dirty batch named "${batch.name}" already exists with different content. Use a new --batch-name.`,
      );
    }
    return { status: 'already_present', records: records.length };
  }

  await client.query('BEGIN');
  try {
    await client.query(
      `INSERT INTO dirty_batch (dirty_batch_id, name, seed, target_volume, mix, generator_version)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
      [batch.dirty_batch_id, batch.name, batch.seed, batch.target_volume, JSON.stringify(batch.mix), batch.generator_version],
    );
    const chunk = 100;
    for (let start = 0; start < records.length; start += chunk) {
      const slice = records.slice(start, start + chunk);
      const values: unknown[] = [];
      const rows = slice.map((record, index) => {
        const base = index * 9;
        values.push(
          record.dirty_record_id,
          batch.dirty_batch_id,
          record.seq,
          record.dirty_text,
          record.expected_master_id,
          record.is_fake,
          record.mutation_types,
          record.expected_outcome,
          record.notes,
        );
        return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}::text[], $${base + 8}, $${base + 9})`;
      });
      await client.query(
        `INSERT INTO dirty_record (
           dirty_record_id, dirty_batch_id, seq, dirty_text, expected_master_id,
           is_fake, mutation_types, expected_outcome, notes
         ) VALUES ${rows.join(', ')}`,
        values,
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
  return { status: 'created', records: records.length };
}
