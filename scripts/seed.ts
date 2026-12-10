import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { redactSecrets, unpooledUrl } from '../src/lib/pg-client';
import { loadSeed } from '../src/lib/seed/load';
import { readAbbreviations, readCityAliases, readSampleCsv, sampleToCsv } from '../src/lib/seed/sample';
import { prepareDrafts } from '../src/lib/seed/standardize';
import type { SampleRow, SeedReport } from '../src/lib/seed/types';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export type SeedOptions = {
  fromRaw?: boolean;
  samplePath?: string;
  mastersCsvPath?: string;
  connectionString?: string;
};

export async function runSeed(options: SeedOptions = {}): Promise<SeedReport> {
  if (process.env.VERCEL) {
    throw new Error('The seed load runs on the bot computer, not on Vercel.');
  }
  const connectionString = options.connectionString ?? unpooledUrl();
  const samplePath = path.resolve(root, options.samplePath ?? 'data/seed/all_sample.csv');
  const mastersCsvPath = path.resolve(root, options.mastersCsvPath ?? '.seed/masters.csv');
  const abbreviations = await readAbbreviations(path.join(root, 'data/seed/abbreviation.csv'));
  const aliases = await readCityAliases(path.join(root, 'data/seed/city_alias.csv'));

  let rows: SampleRow[];
  if (options.fromRaw) {
    const { fetchRawSample } = await import('./fetch-sources');
    rows = await fetchRawSample(path.join(root, '.seed'));
    const rawCsv = path.join(root, '.seed', 'all_sample.from-raw.csv');
    await mkdir(path.dirname(rawCsv), { recursive: true });
    await writeFile(rawCsv, sampleToCsv(rows));
    console.log(`Wrote filtered sample ${rawCsv}`);
  } else {
    rows = await readSampleCsv(samplePath);
  }

  const prepared = prepareDrafts(rows, abbreviations);
  const report = await loadSeed({
    connectionString,
    drafts: prepared.drafts,
    rowsRead: prepared.rowsRead,
    droppedMissingStreet: prepared.droppedMissingStreet,
    droppedOutsideAreas: prepared.droppedOutsideAreas,
    abbreviations,
    aliases,
    mastersCsvPath,
  });
  logReport(report, mastersCsvPath);
  return report;
}

function logReport(report: SeedReport, mastersCsvPath: string): void {
  console.log(`rows read: ${report.rowsRead}`);
  console.log(`dropped missing street number or name: ${report.droppedMissingStreet}`);
  console.log(`dropped outside the 13 postal areas: ${report.droppedOutsideAreas}`);
  console.log(`duplicate rows dropped on (unit, match_key): ${report.duplicateRows}`);
  console.log(`masters stored: ${report.mastersStored}`);
  for (const area of report.perArea) {
    console.log(`  ${area.postal_area} ${area.city}: staged ${area.staged}, masters ${area.masters}`);
  }
  console.log(`city_alias rows: ${report.aliasRows}`);
  console.log(`abbreviation rows: ${report.abbreviationRows}`);
  console.log(`seed sources: ${report.sources.join(', ')}`);
  console.log(`master_address size bytes: ${report.masterBytes}`);
  console.log(`database size bytes: ${report.databaseBytes}`);
  console.log(`wrote ${mastersCsvPath}`);
}

if (process.argv[1]?.endsWith('seed.ts')) {
  const fromRaw = process.argv.includes('--from-raw');
  const sampleFlag = process.argv.indexOf('--sample');
  const samplePath = sampleFlag >= 0 ? process.argv[sampleFlag + 1] : undefined;
  runSeed({ fromRaw, samplePath })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : 'Seed failed';
      console.error(redactSecrets(message));
      process.exit(1);
    });
}
