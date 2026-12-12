import type { GridCell } from '@/lib/eval/metrics';
import type { EvaluationReport } from '@/lib/eval/run';

export const NUMBERS_PLACEHOLDER = 'numbers from COS run';

const pct = (value: number | null, digits = 1): string => (value === null ? 'n/a' : `${(value * 100).toFixed(digits)}%`);
const num = (value: number | null, digits = 2): string => (value === null ? 'n/a' : value.toFixed(digits));
const cell = (value: string | number | null): string => (value === null ? 'n/a' : String(value));

function table(header: string[], rows: (string | number | null)[][]): string {
  const lines = [`| ${header.join(' | ')} |`, `|${header.map(() => ' --- ').join('|')}|`];
  for (const row of rows) lines.push(`| ${row.map(cell).join(' | ')} |`);
  return lines.join('\n');
}

function pair(cellValue: GridCell | null): string {
  return cellValue ? `strong ${num(cellValue.strong)}, middle ${num(cellValue.middle)}` : 'none';
}

/** The scorecard as markdown. Everything in it comes from the report object, so the JSON and the markdown agree. */
export function renderReport(report: EvaluationReport): string {
  const { headline, metrics, grid, run, batch, database } = report;
  const out: string[] = [];
  out.push(`# Evaluation report: ${report.label}`);
  out.push('');
  out.push(
    `Harness status: **${report.harness_ok ? 'ok' : 'failed'}**. Generated ${report.generated_at} by app ${report.app_version}. Stub mode only (PIPE-008): ${run.provider_requests} provider requests.`,
  );
  out.push('');
  out.push('## Run');
  out.push('');
  out.push(
    table(
      ['Item', 'Value'],
      [
        ['Database', `${database.label} (${database.kind})`],
        ['Masters before / after', `${database.masters_count_before} / ${database.masters_count_after}`],
        ['Seeded masters used', database.seeded_masters],
        ['Masters fingerprint', database.masters_fingerprint.slice(0, 16)],
        ['Batch', batch.name],
        ['Seed', batch.seed],
        ['Volume', `${batch.volume} (${batch.real} real, ${batch.fake} fake)`],
        ['Generator', batch.generator_version],
        ['Strong threshold', num(run.strong_threshold)],
        ['Middle threshold', num(run.middle_threshold)],
        ['Weights', Object.entries(run.weights).map(([key, value]) => `${key} ${value}`).join(', ')],
        ['Evaluation run id', run.evaluation_run_id],
      ],
    ),
  );
  out.push('');
  out.push('## Scorecard');
  out.push('');
  out.push(
    table(
      ['Measure', 'Value'],
      [
        ['Correct auto-links', headline.correct_auto_links],
        [
          'Wrong auto-links (false merges)',
          `${headline.wrong_auto_links} (${headline.wrong_auto_links_real} real records, ${headline.wrong_auto_links_fake} fake records)`,
        ],
        ['Review-band rate', `${pct(headline.review_band_rate)} (${headline.review_band_records} records)`],
        ['Missed matches (real record in the low band)', headline.missed_matches],
        ['New masters created from unverified input', headline.new_masters_from_unverified_input],
        [
          'Match latency p50 / p95 / max',
          `${cell(headline.latency.p50_ms)} ms / ${cell(headline.latency.p95_ms)} ms / ${cell(headline.latency.max_ms)} ms`,
        ],
      ],
    ),
  );
  out.push('');
  out.push('## Acceptance');
  out.push('');
  out.push(
    table(
      ['Requirement', 'Check', 'Result', 'Detail'],
      report.acceptance.map((check) => [check.id, check.check, check.status.toUpperCase(), check.detail]),
    ),
  );
  out.push('');
  out.push('## Precision and recall per band');
  out.push('');
  out.push(
    table(
      ['Band', 'Records', 'Correct', 'Precision', 'Recall'],
      report.bands.map((row) => [row.band, row.records, row.correct, pct(row.precision), pct(row.recall)]),
    ),
  );
  out.push('');
  out.push(
    'Strong: correct means auto-linked to the expected master. Middle: correct means the suggestion is the expected master. Low: correct means a fake record was rejected. Recall is over the real records (strong, middle) or the fake records (low).',
  );
  out.push('');
  out.push('## Per mutation type');
  out.push('');
  out.push(
    table(
      ['Mutation', 'Records', 'Auto-linked correctly', 'Wrong auto-links', 'Strong precision', 'Strong recall', 'Review rate', 'Missed'],
      report.mutations.map((row) => [
        row.mutation_type,
        row.records,
        row.correct_auto_links,
        row.wrong_auto_links,
        pct(row.strong_precision),
        pct(row.strong_recall),
        pct(row.review_rate),
        row.missed_matches,
      ]),
    ),
  );
  out.push('');
  out.push('A record with more than one mutation counts in each of its mutation rows. For fake records the recall columns are not meaningful; read the `fake` row for wrong auto-links.');
  out.push('');
  out.push('## Threshold grid');
  out.push('');
  out.push(
    `Strong ${num(grid.strong_values[0] ?? null)} to ${num(grid.strong_values[grid.strong_values.length - 1] ?? null)}, middle ${num(grid.middle_values[0] ?? null)} to ${num(grid.middle_values[grid.middle_values.length - 1] ?? null)}, step 0.01 (${grid.cells.length} cells in the JSON). Each cell re-bands the stored top candidate with the pipeline's own unit guard.`,
  );
  out.push('');
  out.push(`Recommended pair (strong precision at least ${pct(grid.precision_target, 0)}, then the highest strong recall): **${pair(grid.recommended)}**.`);
  if (!grid.recommended && grid.best_available) {
    out.push('');
    out.push(`No pair reaches the target. Best strong precision is at ${pair(grid.best_available)} (${pct(grid.best_available.strong_precision)}).`);
  }
  out.push('');
  out.push('Strong band by strong threshold (the middle threshold does not change it):');
  out.push('');
  const middleForStrongRows = grid.middle_values[0] ?? run.middle_threshold;
  const strongRows = grid.cells.filter((entry) => entry.middle === middleForStrongRows);
  out.push(
    table(
      ['Strong', 'Strong records', 'Correct', 'Wrong', 'Precision', 'Recall'],
      strongRows.map((entry) => [
        num(entry.strong),
        entry.strong_records,
        entry.correct_auto_links,
        entry.wrong_auto_links,
        pct(entry.strong_precision),
        pct(entry.strong_recall),
      ]),
    ),
  );
  const focus = grid.recommended ?? grid.best_available;
  const focusStrong = focus?.strong ?? run.strong_threshold;
  out.push('');
  out.push(`Review and low bands by middle threshold, at strong ${num(focusStrong)}:`);
  out.push('');
  out.push(
    table(
      ['Middle', 'Review records', 'Review rate', 'Review precision', 'Low records', 'Missed matches'],
      grid.cells
        .filter((entry) => Math.abs(entry.strong - focusStrong) < 1e-9)
        .map((entry) => [
          num(entry.middle),
          entry.review_records,
          pct(entry.review_rate),
          pct(entry.middle_precision),
          entry.low_records,
          entry.missed_matches,
        ]),
    ),
  );
  out.push('');
  return `${out.join('\n')}\n`;
}

/** The committed baseline file before COS has run it. EVAL-003 baseline protocol (docs/eval/README.md). */
export function renderBaselinePlaceholder(): string {
  return [
    '# Baseline v0.1.4 (matcher as shipped in v0.1.4)',
    '',
    `Status: **pending** (${NUMBERS_PLACEHOLDER}).`,
    '',
    'This file is replaced by the generated report when the Chief of Staff runs the baseline against Neon and the numbers are committed. The raw output goes next to it as `baseline-v0.1.4.json`. The commands are in `docs/eval/README.md`.',
    '',
    '## Scorecard',
    '',
    `| Measure | Value |
| --- | --- |
| Correct auto-links | ${NUMBERS_PLACEHOLDER} |
| Wrong auto-links (false merges) | ${NUMBERS_PLACEHOLDER} |
| Review-band rate | ${NUMBERS_PLACEHOLDER} |
| Missed matches | ${NUMBERS_PLACEHOLDER} |
| New masters created from unverified input | ${NUMBERS_PLACEHOLDER} (must be 0) |
| Match latency p50 / p95 | ${NUMBERS_PLACEHOLDER} |`,
    '',
    'Sections to appear in the generated report: Run, Scorecard, Acceptance, Precision and recall per band, Per mutation type, Threshold grid.',
    '',
  ].join('\n');
}
