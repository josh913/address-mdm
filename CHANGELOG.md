# Changelog

One section per version, newest first. Dates are the merge time in ET from the repo host. Every PR adds its entry and cites the requirement IDs it adds, changes or retires (same rule as the Research Desk CHANGELOG).

## v0.1.5 (evaluation harness and postal credit)

December 12, 2026 (ET).

Adds: EVAL-001, EVAL-002, EVAL-003, EVAL-004, PIPE-010, APP-007.
Changes: PIPE-004, UI-003, EVAL-003.

Decisions D-022, D-023, D-024, D-025. The official Neon baseline of the v0.1.4 matcher (seed 20261210, batch `dirty_v1`, evaluation run `c2eda767-72b9-4bc6-b69c-3fcd77189ab5`) is committed as `docs/eval/baseline-v0.1.4.md` and `docs/eval/baseline-v0.1.4.json`. The official Neon after-scorecard for partial postal credit (same seed and batch, evaluation run `ba8216cf-54ce-4f6d-a6b6-123ddc41ec3d`) is committed as `docs/eval/v0.1.5-pr2.md` and `docs/eval/v0.1.5-pr2.json`. Ship call: SHIP. Correct auto-links 500 to 540, wrong auto-links stayed 4, review-band rate 38.3% to 34.5%, missed matches 109 to 107, and `wrong_postal_same_fsa` strong recall 1.4% to 58.6% with 0 wrong. Partial postal credit and the review-card cost landed in the same release. Thresholds and the other weights are unchanged. No new environment variable. Migration `002_finished_evaluation_runs.sql` replaces `v_evaluation_metrics` so an abandoned run is excluded.

- `scripts/generate_dirty.ts` builds a seeded, repeatable dirty batch from the seeded masters: 500 to 2,000 records (default 1,000), default seed 20261210, 16 mutation types including same-FSA postal errors, transposed numbers, missing and wrong units, and fabricated addresses that must never link. It writes `dirty_batch`, `dirty_record`, `dirty_sources.csv`, `dirty_ground_truth.csv` and `dirty_manifest.json` (EVAL-001, EVAL-002).
- `scripts/evaluate.ts` runs each dirty record through the real match path in stub mode and writes `<label>.json` and `<label>.md`: precision and recall per band and per mutation type, correct auto-links, wrong auto-links (false merges), review-band rate, missed matches, new masters from unverified input (must be 0), match latency p50 and p95, and pass or fail against the EVAL acceptance lines (EVAL-003).
- The report holds the 11 by 21 threshold grid (strong 0.85 to 0.95, middle 0.60 to 0.80) and the recommended pair (EVAL-004).
- Evaluation records use the `evaluation` input channel: no review rows, and they are left out of the stats page and master source counts (D-022). The script pins stub mode, drops the Geoapify key from its process and blocks `fetch`.
- `docs/eval/README.md` documents the commands and the baseline protocol. `npm run generate:dirty` and `npm run evaluate` are the script entry points.
- A postal code that shares the first three characters with the master but is not the same full code scores 0.5, the same neutral value as a missing postal. An input that is only an FSA or only a ZIP5 and agrees with the master still scores 0.6. A different first three characters still scores 0. The postal weight stays 0.15 (PIPE-010, PIPE-004, D-025). `200 St Patrick St, Toronto, ON M5T 1K4` against `200 ST PATRICK ST, TORONTO, ON M5T 1V4` scores 0.925 and can auto-link when the rest of the address matches.
- The review card shows each part below 1.00 in red with its cost, weight × (1 − score), for example `Postal 0.00 (-0.15)`. Parts at 1.00 stay plain. The figures are the matcher's component scores and the §5.3 weights (APP-007, UI-003).
- Evaluation reports and `v_evaluation_metrics` ignore `evaluation_run` rows with `finished_at` null. A failed connection can leave such a row; it is not part of the scorecard (EVAL-003).
- Footer and package version are v0.1.5 (APP-003).

## v0.1.4 (protected health endpoint)

December 11, 2026 (ET).

Adds: APP-005, APP-006.

Decision D-021. No schema change. No new environment variable. No new migration.

- `GET /api/health` sits behind the shared-password session. Scripts can send `Authorization: Bearer` with the same `APP_PASSWORD`, compared in constant time. A request with neither gets 401 JSON and does not query the database (APP-005).
- An authorized call reports Neon (`SELECT 1` and latency), the `master_address` count, whether the Geoapify key is set, today's verification budget from the VER-005 count, the effective verification mode, and `APP_VERSION`. It does not call Geoapify, and there is no `?deep=1` probe (APP-006).
- Overall status is `ok`, `degraded` (no masters, budget used up, or live mode without a key), or `fail` (database error or timeout). HTTP 200 for ok and degraded, 503 for fail. Responses send `Cache-Control: private, no-store` and never include secret values. Database errors are reduced to a name or code.
- Database checks time out at 5 seconds. The whole call times out at 8 seconds.
- After each deploy, call `/api/health` and check that `app.version` matches the release and the database check is ok.
- Footer and package version are v0.1.4 (APP-003).

## v0.1.3 (inner_part at building level)

December 11, 2026 (ET).

Changes: VER-002, VER-003, VER-005.

Decision D-020. No schema change. No new environment variable. No new migration.

- A live Geoapify lookup of `1 Yonge St, Toronto, ON M5E 1E5` in v0.1.2 returned the right building with `match_type` `inner_part`, housenumber `1`, and building confidence 1. VER-002 only treated `full_match` and `match_by_building` as building level, so the row stayed not found and no master was created.
- `inner_part` now counts as building level when the returned housenumber matches the input after normalization and building confidence is at least 0.9 (`confidence_building_level`, or `confidence` when that field is missing). If either fails, `inner_part` stays not found. `full_match` and `match_by_building` still require `confidence_building_level` = 1, and the street check is unchanged (VER-002).
- A master created from `inner_part` is standardized from housenumber, street, city, state, postcode, and country. The amenity name (`One Yonge Street`) is not the address line. The full Geoapify body is stored in `verification_response`, with `match_type` recorded on that JSON (VER-003).
- The stats page can re-check not-found rows that already have a stored response. That path makes no Geoapify call and does not change `decided_at`, so it does not count against the daily budget (VER-005). The existing `1 Yonge St` row can be resolved this way after deploy.
- Footer and package version are v0.1.3 (APP-003).

## v0.1.2 (review, verification, batch, stats)

December 11, 2026 (ET).

Changes: PIPE-005, PIPE-008, PIPE-009. Adds: DATA-002, REV-001, REV-002, VER-001, VER-002, VER-003, VER-004, VER-005, VER-006, UI-003, UI-004, UI-005.

Decisions D-010, D-014, D-015. No schema change: `001_schema.sql` already has `review_queue`, the verification columns, and `origin` limited to `seed` and `verification`. No new migration.

- A middle-band match writes a pending `review_queue` row with the top candidate as the suggestion (REV-001, PIPE-005). The review page lists the input, the suggested master, and the scores. Approve links the source to that master. Reject sends the input through verification and does not create a master from the parsed text (REV-002, DATA-002, UI-003).
- Geoapify is the only registered provider (`VERIFICATION_PROVIDER` defaults to `geoapify`). The key is `GEOAPIFY_API_KEY`, read on the server only (VER-001). A result counts as verified only at building level (`full_match` or `match_by_building`, and `confidence_building_level` = 1) when the house number matches and the street-name similarity is at least 0.6 (VER-002). A verified result links to an existing master or inserts one with `origin = verification`. Anything else stays unresolved with no master (VER-003). Low-band matches and rejected reviews use that same path (VER-004).
- `VERIFICATION_MODE` still defaults to `stub`. `live` calls Geoapify only when the key is set (PIPE-008). The daily cap defaults to 2,000 (`VERIFICATION_DAILY_BUDGET`). A value of 3,000 or more, or an invalid value, falls back to 2,000. When the cap is reached, Geoapify is not called, the row is marked "verification skipped (budget)", and a low-band input opens a review row (VER-005).
- The footer of every page, and each verification result, shows "Powered by Geoapify" and "© OpenStreetMap contributors". Google Address Validation stays a documented future option (VER-006).
- Batch CSV upload accepts one address column, at most 500 rows, and the results CSV downloads with a decision on each row (UI-005). The stats page shows masters by city and source, source records by band and decision, the review backlog, today's Geoapify calls against the budget, and the source and Geoapify credits (UI-004).
- Footer and package version are v0.1.2 (APP-003).

## v0.1.1 (matching pipeline and tester)

December 11, 2026 (ET).

Adds: PIPE-001, PIPE-002, PIPE-003, PIPE-004, PIPE-005, PIPE-006, PIPE-007, PIPE-008, PIPE-009, UI-001.

Decision D-003. No schema change: `001_schema.sql` is unchanged and no new migration is required on production.

- Normalize and a rule-based tokenizer for English and French order, Queens hyphen numbers, and Canadian unit-hyphens (PIPE-001, PIPE-002).
- Three-layer blocking, weighted scoring with the §5.3 weights kept as config, and strong / middle / low bands (PIPE-003, PIPE-004, PIPE-005).
- A unit conflict, or a missing unit on a building that has unit records, caps a strong score at middle. Middle sets `decision = in_review` and does not write `review_queue` (that row is REV-001 in v0.1.2).
- Every match writes `source_address` and the top candidates to `match_candidate` (PIPE-006). `POST /api/match` and the match tester page sit behind the shared password (PIPE-007, UI-001).
- Low-band inputs use verification stub mode: `verification_status = stub`, `decision = unresolved`, no Geoapify call, no new master (PIPE-008). Cases 29 and 30 stay stubbed until v0.1.2.
- The 31 hand-written cases run against the seeded database (PIPE-009). Case 31's table says middle; the starting weights score the basement master at 0.925, so it links as strong.
- Footer and package version are v0.1.1 (APP-003).

## v0.1.0 (foundation and seed)

December 10, 2026 (ET).

Adds: APP-001, APP-002, APP-003, APP-004, DATA-001, SEED-001, SEED-002, SEED-003, SEED-004, SEED-005, UI-002.

Decisions D-001, D-002, D-004 to D-009, D-011, D-016 to D-019.

- Next.js (App Router) app and shared-password gate. `APP_PASSWORD` is checked on the server and kept in a signed httpOnly session cookie (APP-001, APP-002).
- Footer shows `APP_VERSION` v0.1.0 (APP-003).
- Spec, requirements, decisions, and changelog updated in this change (APP-004).
- DDL migration from `docs/SCHEMA.md`, including `pg_trgm`, `unaccent`, `fuzzystrmatch`, and the trigram GIN indexes (DATA-001).
- Seed script for the 13 approved postal areas. The committed sample reads 89,513 rows, drops 2,037 duplicates on `(unit, match_key)`, and stores 87,476 masters. `--from-raw` can filter the source files again (SEED-001 to SEED-004).
- `city_alias` and `abbreviation` loaded from curated repo files (SEED-005, D-018).
- Master list page with trigram search and filters for city group, postal area, and origin (UI-002).
- Josh connects Vercel and adds Neon (D-019).
