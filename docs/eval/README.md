# Evaluation harness (v0.1.5)

Requirements: EVAL-001 to EVAL-004. Decisions: D-012, D-022, D-023, D-024.

The harness measures the matcher. It does not change it. Everything runs in stub mode: no Geoapify request, no master created.

## What the generator does

`scripts/generate_dirty.ts` reads the seeded masters and writes a dirty batch with ground truth.

| Option | Default | Meaning |
| --- | --- | --- |
| `--seed` | `20261210` | Seed for the pseudo-random generator. Same seed and same masters give the same records. |
| `--volume` | `1000` | Records to make, 500 to 2,000. |
| `--batch-name` | `dirty_v1` | Name of the batch in `dirty_batch`. Letters, digits, `_`, `.`, `-`. |
| `--out-dir` | `.eval/<batch-name>` | Where the CSV files and manifest go (ignored by git). |
| `--no-db` | off | Write files only; do not write `dirty_batch` and `dirty_record`. |

Output files: `dirty_sources.csv`, `dirty_ground_truth.csv`, `dirty_manifest.json` (seed, volume, generator version, mutation counts, masters fingerprint, file hashes). The command prints the seed, volume and fingerprint.

Run it against the database you will evaluate: `expected_master_id` is a database id. Running it again with the same name and the same content changes nothing. The same name with a different seed or volume is refused.

The mutation types and their shares are in `docs/SPEC.md` §7.

## What the evaluation does

`scripts/evaluate.ts` sends every record of a batch through the match path and writes the result.

| Option | Default | Meaning |
| --- | --- | --- |
| `--batch` | `dirty_v1` | Batch to evaluate. |
| `--strong` | `0.90` | Strong threshold for this run. |
| `--middle` | `0.70` | Middle threshold for this run. |
| `--label` | `eval-<batch>` | File name stem for the report. |
| `--out-dir` | `.eval/reports` | Folder for `<label>.json` and `<label>.md`. |
| `--db-label` | `unlabelled` | Text shown in the report, for example `neon-prod`. Never put a connection string here. |

It uses `DATABASE_URL`. It prints no secret. The exit code is 1 if a harness check fails (stub mode, no new master, no review rows, reproducibility, ground-truth integrity); do not use the numbers from such a run.

The script writes rows to `source_address` (channel `evaluation`), `evaluation_run` and `evaluation_result`. It never writes `master_address`. Each run adds one `source_address` row per record; evaluation rows are ignored by the stats page and the master source counts.

The report has: Run, Scorecard, Acceptance, Precision and recall per band, Per mutation type, Threshold grid. The JSON has the same content plus every grid cell.

## Official baseline (run by the Chief of Staff)

The baseline is the v0.1.4 matcher, scored once on Neon with the fixed seed. The official baseline (seed 20261210, batch `dirty_v1`, evaluation run `c2eda767-72b9-4bc6-b69c-3fcd77189ab5`) is committed as `docs/eval/baseline-v0.1.4.md` and `docs/eval/baseline-v0.1.4.json`. Do not edit those two files; to measure again, use a new `--label`.

The commands below are the ones the Chief of Staff ran, kept so the baseline can be reproduced.

Run from a checkout of the v0.1.5 commit, on a machine that has `DATABASE_URL` for Neon (unpooled is fine). The database must already be migrated and seeded.

```bash
npm ci

# 1. Generate the batch. The seed is fixed and is recorded in the output and the manifest.
npm run generate:dirty -- --seed 20261210 --volume 1000 --batch-name dirty_v1 --out-dir .eval/dirty_v1

# 2. Evaluate at the shipped thresholds (strong 0.90, middle 0.70).
npm run evaluate -- --batch dirty_v1 --strong 0.90 --middle 0.70 \
  --label baseline-v0.1.4 --db-label neon-prod --out-dir docs/eval
```

That writes `docs/eval/baseline-v0.1.4.md` and `docs/eval/baseline-v0.1.4.json`. Running it again overwrites the committed baseline, so use another `--label` or `--out-dir` unless the baseline is meant to be replaced. Check that the Acceptance table has no FAIL on a critical row and that `Seed` reads `20261210`.

Notes for a rerun after a matcher change:

- Use the same batch name and seed so runs compare. Use a new label, for example `v0.1.5-pr2`.
- The generator does not read the matcher. A scoring change does not change the records. Do not re-run generate when the seed, volume and seeded masters are unchanged. Run evaluate again.
- A new `--batch-name` is needed if you change `--seed` or `--volume`.
- If the seeded masters change, the manifest fingerprint changes and the Acceptance table reports that the batch no longer regenerates. Make a new batch.
- An `evaluation_run` with `finished_at` null is an abandoned connection. The report's stored count, `summarizeFinishedRuns` and `v_evaluation_metrics` ignore it. Apply `002_finished_evaluation_runs.sql` (`npm run migrate`) so the view on an existing database matches.
- The run takes a few minutes on Neon because each record is a full match.
