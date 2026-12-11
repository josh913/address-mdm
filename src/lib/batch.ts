import { parse } from 'csv-parse/sync';
import { stringify } from 'csv-stringify/sync';
import { matchAddress } from '@/lib/match/pipeline';
import { MatchInputError } from '@/lib/match/types';
import { BUDGET_SKIP_NOTE } from '@/lib/verify/attribution';

export const BATCH_ROW_LIMIT = 500;
const HEADER = new Set(['ADDRESS', 'RAW', 'RAW_INPUT', 'RAW INPUT']);

export class BatchInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BatchInputError';
  }
}

export type BatchRow = {
  raw_input: string;
  decision: string;
  band: string;
  score: string;
  verification_status: string;
  master_id: string;
  message: string;
};

export function parseAddressCsv(text: string): string[] {
  if (text.length > 4_500_000) {
    throw new BatchInputError('This file is too large. A batch can include at most 500 addresses.');
  }
  let records: string[][];
  try {
    records = parse(text, {
      bom: true,
      relax_column_count: true,
      skip_empty_lines: true,
      trim: true,
    }) as string[][];
  } catch {
    throw new BatchInputError('The CSV could not be read. Use one address per row.');
  }
  let rows = records.map((record) => (record[0] ?? '').trim()).filter((row) => row.length > 0);
  const first = rows[0]?.toUpperCase();
  if (first && HEADER.has(first)) rows = rows.slice(1);
  if (rows.length === 0) throw new BatchInputError('The CSV has no addresses.');
  if (rows.length > BATCH_ROW_LIMIT) {
    throw new BatchInputError(`A batch can include at most ${BATCH_ROW_LIMIT} addresses. This file has ${rows.length}.`);
  }
  return rows;
}

export async function runBatch(csv: string, filename = 'batch.csv'): Promise<{ count: number; results: BatchRow[]; csv: string }> {
  const addresses = parseAddressCsv(csv);
  const batchRef = filename.trim().slice(0, 200) || 'batch.csv';
  const results: BatchRow[] = [];
  for (const raw of addresses) {
    try {
      const match = await matchAddress(raw, 'batch_csv', { batchRef });
      results.push({
        raw_input: match.raw_input,
        decision: match.decision,
        band: match.band,
        score: match.score == null ? '' : match.score.toFixed(4),
        verification_status: match.verification_status,
        master_id: match.master_id ?? '',
        message: batchMessage(match.decision, match.verification_status, match.verification_note),
      });
    } catch (error) {
      const message = error instanceof MatchInputError ? error.message : 'The address could not be matched';
      results.push({
        raw_input: raw,
        decision: 'unresolved',
        band: '',
        score: '',
        verification_status: '',
        master_id: '',
        message,
      });
    }
  }
  return {
    count: results.length,
    results,
    csv: stringify(results, {
      header: true,
      columns: ['raw_input', 'decision', 'band', 'score', 'verification_status', 'master_id', 'message'],
    }),
  };
}

function batchMessage(decision: string, status: string, note: string | null): string {
  if (note === BUDGET_SKIP_NOTE || status === 'skipped_budget') return BUDGET_SKIP_NOTE;
  if (decision === 'new_master') return 'verified and new master';
  if (status === 'not_found') return 'not found';
  if (decision === 'linked') return 'linked';
  if (decision === 'in_review') return 'in review';
  return 'unresolved';
}
