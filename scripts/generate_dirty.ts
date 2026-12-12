import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertKnown, parseArgs, parseBatchName, parseSeed, parseVolume } from '../src/lib/eval/args';
import { DEFAULT_SEED, MAX_VOLUME, MIN_VOLUME } from '../src/lib/eval/catalog';
import {
  buildManifest,
  generateRecords,
  loadCleanMasters,
  storeBatch,
  writeBatchFiles,
  type GeneratedBatch,
} from '../src/lib/eval/generate';
import { createClient, redactSecrets } from '../src/lib/pg-client';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export type GenerateRunOptions = {
  seed: bigint;
  volume: number;
  batchName: string;
  outDir: string;
  writeDb: boolean;
  connectionString?: string;
};

export type GenerateRunResult = {
  generated: GeneratedBatch;
  files: string[];
  db: 'created' | 'already_present' | 'skipped';
};

/** EVAL-001 and EVAL-002. Reads seeded masters, writes CSV files and, unless told not to, the dirty tables. */
export async function runGenerate(options: GenerateRunOptions): Promise<GenerateRunResult> {
  const connectionString = options.connectionString ?? process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not set');
  const client = createClient(connectionString);
  await client.connect();
  try {
    const masters = await loadCleanMasters(client);
    const generated = generateRecords(masters, {
      seed: options.seed,
      volume: options.volume,
      batchName: options.batchName,
    });
    let db: GenerateRunResult['db'] = 'skipped';
    if (options.writeDb) db = (await storeBatch(client, generated)).status;
    const files = await writeBatchFiles(generated, options.outDir);
    return { generated, files, db };
  } finally {
    await client.end();
  }
}

const KNOWN = ['seed', 'volume', 'batch-name', 'out-dir', 'no-db'];

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2), new Set(['no-db']));
  assertKnown(args, KNOWN);
  const seed = parseSeed(args.get('seed'), DEFAULT_SEED);
  const volume = parseVolume(args.get('volume'), 1000, MIN_VOLUME, MAX_VOLUME);
  const batchName = parseBatchName(args.get('batch-name'), 'dirty_v1');
  const outDir = path.resolve(root, args.get('out-dir') ?? path.join('.eval', batchName));
  const result = await runGenerate({ seed, volume, batchName, outDir, writeDb: !args.has('no-db') });
  const { manifest } = buildManifest(result.generated);

  console.log(`batch: ${manifest.batch_name}`);
  console.log(`seed: ${manifest.seed}`);
  console.log(`volume: ${manifest.volume} (${manifest.fake_count} fake)`);
  console.log(`generator version: ${manifest.generator_version}`);
  console.log(`masters read: ${manifest.masters_count} (fingerprint ${manifest.masters_fingerprint.slice(0, 16)})`);
  for (const [type, count] of Object.entries(manifest.mutation_counts)) console.log(`  ${type}: ${count}`);
  for (const file of result.files) console.log(`wrote ${path.relative(root, file)}`);
  console.log(`dirty_batch and dirty_record: ${result.db}`);
}

if (process.argv[1]?.endsWith('generate_dirty.ts')) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'Generator failed';
    console.error(redactSecrets(message));
    process.exit(1);
  });
}
