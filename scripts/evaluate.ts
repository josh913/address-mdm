import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertKnown, parseArgs, parseBatchName, parseThreshold } from '../src/lib/eval/args';
import { renderReport } from '../src/lib/eval/report';
import { runEvaluation, shutdown, type EvaluationReport } from '../src/lib/eval/run';
import { matchConfig } from '../src/lib/match/config';
import { redactSecrets } from '../src/lib/pg-client';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const KNOWN = ['batch', 'strong', 'middle', 'out-dir', 'label', 'db-label'];

export type EvaluateRunOptions = {
  batchName: string;
  strong: number;
  middle: number;
  label: string;
  dbLabel: string;
  outDir: string;
};

/**
 * EVAL-003 and EVAL-004. Always stub mode. Writes `<label>.json` and `<label>.md` to the output folder.
 * The stored result count comes from finished runs only (`finished_at` is set). An abandoned run is ignored.
 */
export async function runEvaluate(options: EvaluateRunOptions): Promise<{ report: EvaluationReport; files: string[] }> {
  const report = await runEvaluation(options);
  await mkdir(options.outDir, { recursive: true });
  const json = path.join(options.outDir, `${options.label}.json`);
  const markdown = path.join(options.outDir, `${options.label}.md`);
  await writeFile(json, `${JSON.stringify(report, null, 2)}\n`);
  await writeFile(markdown, renderReport(report));
  return { report, files: [json, markdown] };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  assertKnown(args, KNOWN);
  const defaults = matchConfig();
  const batchName = parseBatchName(args.get('batch'), 'dirty_v1');
  const strong = parseThreshold(args.get('strong'), defaults.strongThreshold, 'strong');
  const middle = parseThreshold(args.get('middle'), defaults.middleThreshold, 'middle');
  if (middle > strong) throw new Error('--middle cannot be above --strong');
  const label = args.get('label') ?? `eval-${batchName}`;
  if (!/^[A-Za-z0-9._-]+$/.test(label)) throw new Error('--label may use letters, digits, dot, dash and underscore only');
  const outDir = path.resolve(root, args.get('out-dir') ?? path.join('.eval', 'reports'));
  const dbLabel = args.get('db-label') ?? 'unlabelled';

  const { report, files } = await runEvaluate({ batchName, strong, middle, label, dbLabel, outDir });
  const { headline, batch } = report;
  console.log(`batch: ${batch.name} (seed ${batch.seed}, ${batch.records} records, ${batch.fake} fake)`);
  console.log(`thresholds: strong ${report.run.strong_threshold}, middle ${report.run.middle_threshold}; stub mode, ${report.run.provider_requests} provider requests`);
  console.log(`correct auto-links: ${headline.correct_auto_links}`);
  console.log(`wrong auto-links: ${headline.wrong_auto_links} (${headline.wrong_auto_links_fake} fake)`);
  console.log(`review-band rate: ${headline.review_band_rate === null ? 'n/a' : (headline.review_band_rate * 100).toFixed(1)}%`);
  console.log(`missed matches: ${headline.missed_matches}`);
  console.log(`new masters from unverified input: ${headline.new_masters_from_unverified_input}`);
  console.log(`latency p50 ${headline.latency.p50_ms} ms, p95 ${headline.latency.p95_ms} ms`);
  for (const check of report.acceptance) console.log(`${check.status.toUpperCase().padEnd(4)} ${check.id} ${check.check}`);
  for (const file of files) console.log(`wrote ${path.relative(root, file)}`);
  if (!report.harness_ok) {
    console.error('Harness check failed; do not use these numbers.');
    process.exitCode = 1;
  }
}

if (process.argv[1]?.endsWith('evaluate.ts')) {
  main()
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : 'Evaluation failed';
      console.error(redactSecrets(message));
      process.exitCode = 1;
    })
    .finally(() => shutdown());
}
