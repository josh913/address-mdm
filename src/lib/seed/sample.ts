import { readFile } from 'node:fs/promises';
import { parse } from 'csv-parse/sync';
import { stringify } from 'csv-stringify/sync';
import type { Abbreviation, SampleRow } from '@/lib/seed/types';

const SAMPLE_COLUMNS = [
  'src_id',
  'unit',
  'civic_no',
  'civic_no_suffix',
  'street_name',
  'street_type',
  'street_dir',
  'mun',
  'prov',
  'postal',
  'city_label',
  'country',
  'seed_source',
  'latitude',
  'longitude',
] as const;

export async function readSampleCsv(filePath: string): Promise<SampleRow[]> {
  const text = await readFile(filePath, 'utf8');
  const records = parse(text, {
    columns: true,
    bom: true,
    skip_empty_lines: true,
    relax_column_count: true,
  }) as Record<string, string>[];
  return records.map((record) => ({
    src_id: record.src_id ?? '',
    unit: record.unit ?? '',
    civic_no: record.civic_no ?? '',
    civic_no_suffix: record.civic_no_suffix ?? '',
    street_name: record.street_name ?? '',
    street_type: record.street_type ?? '',
    street_dir: record.street_dir ?? '',
    mun: record.mun ?? '',
    prov: record.prov ?? '',
    postal: record.postal ?? '',
    city_label: record.city_label ?? '',
    country: record.country ?? '',
    seed_source: record.seed_source ?? '',
    latitude: record.latitude ?? '',
    longitude: record.longitude ?? '',
  }));
}

export function sampleToCsv(rows: readonly SampleRow[]): string {
  return stringify(
    rows.map((row) => ({
      src_id: row.src_id,
      unit: row.unit,
      civic_no: row.civic_no,
      civic_no_suffix: row.civic_no_suffix ?? '',
      street_name: row.street_name,
      street_type: row.street_type,
      street_dir: row.street_dir,
      mun: row.mun,
      prov: row.prov,
      postal: row.postal,
      city_label: row.city_label,
      country: row.country,
      seed_source: row.seed_source,
      latitude: row.latitude ?? '',
      longitude: row.longitude ?? '',
    })),
    { header: true, columns: [...SAMPLE_COLUMNS] },
  );
}

export async function readAbbreviations(filePath: string): Promise<Abbreviation[]> {
  const text = await readFile(filePath, 'utf8');
  const records = parse(text, { columns: true, bom: true, skip_empty_lines: true }) as Record<string, string>[];
  return records.map((record) => ({
    category: record.category,
    variant: record.variant,
    canonical: record.canonical,
    language: record.language,
    standard: record.standard,
    position_hint: record.position_hint || null,
  }));
}

export async function readCityAliases(filePath: string): Promise<Record<string, string>[]> {
  const text = await readFile(filePath, 'utf8');
  return parse(text, { columns: true, bom: true, skip_empty_lines: true }) as Record<string, string>[];
}
