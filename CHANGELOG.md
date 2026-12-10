# Changelog

One section per version, newest first. Dates are the merge time in ET from the repo host. Every PR adds its entry and cites the requirement IDs it adds, changes or retires (same rule as the Research Desk CHANGELOG).

## Planned: v0.1.3 (dirty-data generator and evaluation)

Decisions D-012, D-013.

- Seeded, repeatable dirty-data generator, 500 to 2,000 records, 12 mutation types (EVAL-001).
- Ground-truth CSV and `dirty_record` rows (EVAL-002).
- Evaluation script: precision and recall per band and per mutation type, threshold grid (EVAL-003, EVAL-004).

## Planned: v0.1.2 (review, verification, batch, stats)

Decisions D-010, D-014, D-015.

- Review queue with approve and reject; reject sends the item to verification (REV-001, REV-002).
- Geoapify verification adapter, building-level check, attribution, daily budget (VER-001 to VER-005). Google adapter documented as a future option (VER-006).
- Batch CSV upload up to 500 rows (UI-005). Stats page (UI-004).

## Planned: v0.1.1 (matching pipeline and tester)

Decision D-003.

- Normalize, tokenize (English and French), 3-layer blocking, weighted scoring, banding (PIPE-001 to PIPE-008).
- Match tester page (UI-001). Hand-written test set of 31 cases (PIPE-009).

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
