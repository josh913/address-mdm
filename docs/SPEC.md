# Address MDM learning app: master spec

- Status: v0.1.5 is live (December 12, 2026): the evaluation harness, partial postal credit when the first three characters match, and review-card costs (D-025). The official Neon baseline for the v0.1.4 matcher is committed in `docs/eval/` (D-024). The official Neon after-scorecard for partial postal credit (evaluation run `ba8216cf-54ce-4f6d-a6b6-123ddc41ec3d`, ship call SHIP) is committed as `docs/eval/v0.1.5-pr2.md` and `docs/eval/v0.1.5-pr2.json` (D-025). v0.1.4 shipped December 11, 2026. v0.1.3 shipped December 11, 2026. v0.1.2 shipped December 11, 2026. v0.1.1 shipped December 11, 2026. v0.1.0 shipped December 10, 2026. This is v0.1, and changes are expected (D-013).
- Repo location: `docs/SPEC.md`. Companion files: `docs/SCHEMA.md` (DDL and data dictionary), `docs/decisions.md` (decision log), `CHANGELOG.md`, `AGENTS.md` (builder rules) and `docs/requirements.yaml` (machine index).
- Conventions: this spec follows the Research Desk spec conventions (source: `josh-sheriff/research-desk`, `docs/spec/`, `docs/decisions.md`, `CHANGELOG.md`, `AGENTS.md`; local copy `/workspace/research-desk-specs/docs-pr-pack/`).
- Purpose: a slimmed-down rebuild of the address master data management (MDM) service Josh built at Altus Group, to test agentic coding (D-001).

---

## 1. How to read this spec

### 1.1 Files

| File | Holds |
|---|---|
| `docs/SPEC.md` | This master spec: release plan, requirements with acceptance checks, pipeline, seed, generator, evaluation, env vars |
| `docs/SCHEMA.md` | Postgres DDL, per-table data dictionary, ER diagram, data-flow diagram |
| `docs/decisions.md` | Decisions `D-NNN` and removals `R-NN` (removals are not requirements) |
| `CHANGELOG.md` | One section per version, newest first, planned versions at the top |
| `docs/requirements.yaml` | Index of every requirement: id, title, area, owner, since_version, status, priority, tests, decision |
| `AGENTS.md` | Rules every cloud-agent builder follows, including the same-PR spec update |
| `docs/builds/v0.1.x/` | Per-release builder brief and launch prompt, if used (same as the desk's `docs/spec/builds/`) |

**Naming note.** The desk keeps its master spec at `docs/spec/README.md` and splits requirements into area files under `docs/spec/`. Josh asked for `docs/SPEC.md` here, so this app keeps one master spec file. Everything else uses the desk's file names, including lowercase `docs/decisions.md` rather than `docs/DECISIONS.md`.

### 1.2 Requirement IDs

Same scheme as the desk: `<AREA>-<NNN>`, three digits, never reused. A retired requirement keeps its ID with `status: retired`.

| Prefix | Area |
|---|---|
| `APP` | App shell, access, versioning and the spec process |
| `DATA` | Database, schema and data architecture |
| `SEED` | Seed data load |
| `PIPE` | Matching pipeline (normalize, tokenize, block, score, band) |
| `UI` | Pages and API routes |
| `REV` | Review queue |
| `VER` | Address verification (Geoapify) |
| `EVAL` | Dirty-data generator and evaluation |

### 1.3 Statuses and owners

- Statuses: `live`, `known-bug`, `planned`, `retired` (the desk's four). Every requirement below is `planned` until its release merges.
- Requirement owner: Chief of Staff (product, UI, data architecture, vendors, security, QA). Engineering: the cloud-agent builders. Josh merges PRs and pastes secrets (D-017).

### 1.4 Requirement format

```
### <AREA>-<NNN> · <Title>
- Owner: Chief of Staff · Since: v0.1.x · Status: planned · Priority: normal · Decision: D-NNN
- Requirement: …
- Acceptance: Given … when … then …
```

### 1.5 Change process (same-PR rule)

Same rule as the desk's `AGENTS.md`:

- Every PR cites the requirement IDs it adds, changes or retires, in the title or first lines of the description, e.g. `Changes: REV-002 · Adds: VER-002`.
- The builder updates, **in the same PR**: this master spec (requirement text and acceptance line), `docs/requirements.yaml`, `docs/decisions.md` for any new decision or removal, `CHANGELOG.md` under the new version, and `APP_VERSION` in `src/lib/version.ts`.
- Add or update an automated test for every new or changed requirement and list it in `tests:` in `requirements.yaml`. A requirement that can only be checked by hand says `manual: …`.
- A reported bug always gets a check: a failing test first (or a manual check with a screenshot), then the fix.
- Retire a requirement by setting `status: retired` with the version, never by deleting it, and add the removal to `docs/decisions.md`.
- Josh merges each PR.

---

## 2. Release plan (v0.1)

Each release is one PR. Chief of Staff owns the order. v0.1.0 through v0.1.5 are live.

| Release | PR | Scope | Requirement IDs |
|---|---|---|---|
| v0.1.0 | 1 | Foundation and seed: Next.js scaffold, shared-password gate, DDL migrations, seed script for the 13 postal areas, alias and abbreviation files, master list | APP-001 to APP-004, DATA-001, SEED-001 to SEED-005, UI-002 |
| v0.1.1 | 2 | Matching pipeline and tester | PIPE-001 to PIPE-009, UI-001 |
| v0.1.2 | 3 | Review, Geoapify verification, batch, stats | DATA-002, REV-001, REV-002, VER-001 to VER-006, UI-003 to UI-005 |
| v0.1.3 | 4 | Accept Geoapify `inner_part` at building level when the house number matches, and re-assess stored not-found responses | VER-002, VER-003, VER-005 |
| v0.1.4 | 5 | Protected health-check endpoint `GET /api/health` | APP-005, APP-006 |
| v0.1.5 | 6 | Dirty-data generator, evaluation harness, partial postal credit, review-card costs | EVAL-001 to EVAL-004, PIPE-010, APP-007 |

Evaluation (EVAL-001 to EVAL-004) was the original scope of release v0.1.3. v0.1.3 shipped the building-level correction instead (D-020), and v0.1.4 shipped the health endpoint (D-021), so evaluation moved to v0.1.5. The harness shipped first. Partial postal credit and the review-card cost display are the same release (D-025). Thresholds and the other weights are unchanged.

---

## 3. What it does

It keeps a master list of standardized addresses. A new address comes in as free text. The app normalizes it, splits it into components, finds candidate masters with fuzzy matching, and then decides:
- **Strong match:** link the input to the existing master ID.
- **Middle score:** put it in a review queue for a person to approve or reject.
- **Low score:** call the verification API (Geoapify, v0.1). If Geoapify confirms the address at building level, its standardized result becomes a new master record, or links to an existing master that matches. If it does not, the input stays unresolved and no master is created.

A rejected review item follows the same verification path as a low-score input (D-010).

---

## 4. Requirements

### 4.1 App shell and process (APP)

### APP-001 · Separate project and stack
- Owner: Chief of Staff · Since: v0.1.0 · Status: live · Priority: normal · Decision: D-001, D-002, D-019
- Requirement: The app lives in its own repo and its own Vercel project, separate from the Research Desk. Next.js (App Router) with the front end and API routes on Vercel Functions; TypeScript throughout; Neon Postgres through the Vercel Marketplace; no Blob store. Josh connects the Vercel project and adds Neon (D-019).
- Acceptance: Given the repo, when it is opened, then it is a Next.js (App Router) TypeScript app, separate from josh-sheriff/research-desk, with no Blob store, and the README tells Josh to link a Vercel project and add Neon from the Marketplace.

### APP-002 · Shared-password gate
- Owner: Chief of Staff · Since: v0.1.0 · Status: live · Priority: normal · Decision: D-011
- Requirement: One shared password (`APP_PASSWORD`) protects every page and API route, the same approach as the Research Desk gate (desk SEC-001/SEC-002): the password is checked server-side and a signed session cookie keeps the user signed in.
- Acceptance: Given no session cookie, when any page or `/api/*` route is requested, then the password page is shown or the API returns 401. Given the correct `APP_PASSWORD`, when the user signs in, then a signed session cookie is set and the pages load. Given a wrong password, then access is refused.

### APP-003 · Version label
- Owner: Chief of Staff · Since: v0.1.0 · Status: live · Priority: low · Decision: D-013
- Requirement: The footer shows `APP_VERSION` from `src/lib/version.ts` (starting at v0.1.0), so each release is visible in the UI.
- Acceptance: Given a merged release, when any page is opened, then the footer shows that release's version.

### APP-004 · Same-PR spec and changelog update
- Owner: Chief of Staff · Since: v0.1.0 · Status: live · Priority: normal · Decision: D-016
- Requirement: Every PR updates this spec, `docs/requirements.yaml`, `docs/decisions.md` (if a decision changed) and `CHANGELOG.md` in the same PR, and cites its requirement IDs (see §1.5).
- Acceptance: Given a PR that changes behaviour, when it is opened, then the diff includes the spec and `CHANGELOG.md` entries for the IDs it cites. Given a PR without them, then it is not ready for Josh to merge.

### APP-005 · Health endpoint access and safety
- Owner: Chief of Staff · Since: v0.1.4 · Status: live · Priority: normal · Decision: D-021
- Requirement: `GET /api/health` sits behind the app login (APP-002). The signed session cookie is accepted. For scripts, `Authorization: Bearer <APP_PASSWORD>` is also accepted, compared in constant time, so no new secret or env var is needed. A request with neither gets 401 JSON (`{"error":"Unauthorized"}`), the same as the other API routes. It works on preview and production. The response never contains `APP_PASSWORD`, `GEOAPIFY_API_KEY`, any `DATABASE_URL*` value, a connection string or a header or env dump; it says only whether the Geoapify key is configured. Database error text is reduced to the error name or code (for example `ECONNREFUSED`), never the full message, which can carry host or credential details. The route is read-only: it never inserts or updates rows, never calls `/api/match`, review or batch, and by default never calls Geoapify. Every response sends `Cache-Control: private, no-store`.
- Acceptance: Given no session and no bearer, when `/api/health` is requested, then 401 JSON and the database is not queried. Given the session cookie or the bearer, then the health JSON is returned. Given any response, then it contains none of the configured secret values.

### APP-006 · Health checks: database, masters, Geoapify key, budget, mode, version
- Owner: Chief of Staff · Since: v0.1.4 · Status: live · Priority: normal · Decision: D-021
- Requirement: Each authorized call reports:
  1. **Database**: Neon reachable, proven by a trivial query (`SELECT 1`) with its latency in ms. A failure or timeout is a **fail**.
  2. **Masters count**: `SELECT count(*) FROM master_address`. Zero masters is a **degraded** result (the seed is missing), not ok.
  3. **Geoapify key configured**: true or false, from whether `GEOAPIFY_API_KEY` is set and non-empty. Never the value.
  4. **Today's call budget**: used, left and the limit, using the same count and limit rules as VER-005 (calls per UTC day, `VERIFICATION_DAILY_BUDGET`, default 2,000). The check reads the count from the database and **does not spend a Geoapify call**. Budget used up is **degraded**.
  5. **Verification mode**: the effective mode, `stub` or `live` (PIPE-008: `live` only when `VERIFICATION_MODE=live` and the key is set). If live is intended but the key is missing, the result is **degraded**.
  6. **App version and deployment**: `APP_VERSION` from `src/lib/version.ts`, deployment id (`VERCEL_DEPLOYMENT_ID`, or null) and `VERCEL_ENV`.
  Timeouts: 5 seconds for the database checks and 8 seconds for the whole call. A timeout is a fail, never ok.
  Overall `status` is `fail` if the database check fails or times out; otherwise `degraded` if masters are zero, the budget is used up, or live mode is set without a key; otherwise `ok`. HTTP status is 200 for `ok` and `degraded`, and 503 for `fail`. The rollup is a pure function for unit tests.
  **No `?deep=1` option in v0.1.4.** A live Geoapify validation call would spend a credit from the daily budget and add a counted call, and it only proves the key works at that moment. The key-configured flag plus the stored results of real lookups are enough for a learning app. It can be added later if a revoked key ever goes unnoticed.
- Acceptance: Given a reachable Neon database with seeded masters, a configured key and budget left, when `/api/health` is called with the session, then status `ok`, HTTP 200, the masters count matches `SELECT count(*) FROM master_address`, and the budget used matches the stats page. Given the database is unreachable, then status `fail` and HTTP 503. Given zero masters, or the budget used up, then status `degraded` and HTTP 200. Given any call without `?deep=1` (that is, every call), then no Geoapify request is made.

### APP-007 · Review card shows the cost of a short part
- Owner: Chief of Staff · Since: v0.1.5 · Status: live · Priority: normal · Decision: D-025
- Requirement: On each review card, an address part whose matcher score is below 1.00 is shown in red with its cost. The line looks like `Postal 0.00 (-0.15)`. Cost is that part's §5.3 weight times (1 − score), rounded to four decimal places the same way as the matcher's total. The scores are the `component_scores` the matcher stored, and the weights are the matcher's weights. A part at 1.00 stays plain, with no cost.
- Acceptance: Given a review item whose postal score is 0, when the card renders, then it shows `Postal 0.00 (-0.15)` in red. Given a part scored 1.00, then that part is not red and has no cost.

Response shape (example values, not a live reading):

```json
{
  "status": "ok",
  "checkedAt": "2026-12-15T16:00:00.000Z",
  "app": { "version": "v0.1.4", "deploymentId": "dpl_xxxxxxxxxxxxxxxxxxxxxxxx", "environment": "production" },
  "checks": {
    "database": { "status": "ok", "latencyMs": 23, "reason": null },
    "masters": { "status": "ok", "count": 87476 },
    "geoapify": { "keyConfigured": true, "mode": "live" },
    "budget": { "status": "ok", "dayUtc": "2026-12-15", "used": 1, "left": 1999, "limit": 2000 }
  },
  "problems": []
}
```

`problems` lists short reasons, for example `Database unreachable: ECONNREFUSED`, `No masters: seed missing`, `Daily verification budget used up`.

### 4.2 Data (DATA)

### DATA-001 · Schema as in docs/SCHEMA.md
- Owner: Chief of Staff · Since: v0.1.0 · Status: live · Priority: normal · Decision: D-002, D-009
- Requirement: Migrations create the tables in `docs/SCHEMA.md`: `master_address`, `source_address`, `match_candidate`, `review_queue`, `city_alias`, `abbreviation`, `dirty_batch`, `dirty_record`, `evaluation_run`, `evaluation_result` and the `v_evaluation_metrics` view, with the trigram GIN indexes. Extensions: `pg_trgm`, `unaccent`, `fuzzystrmatch`. Neon Free.
- Acceptance: Given an empty Neon database, when the migrations run, then all tables, the view and the indexes exist, and the DDL matches `docs/SCHEMA.md`.

### DATA-002 · No master from parsed input alone
- Owner: Chief of Staff · Since: v0.1.2 · Status: live · Priority: normal · Decision: D-010
- Requirement: No code path creates a `master_address` row directly from parsed user input. New masters come only from the seed (`origin = seed`) or from a verified Geoapify result (`origin = verification`).
- Acceptance: Given any input, including a review item the user rejects, when it is processed, then no master is inserted unless verification confirms the address (VER-003).

### 4.3 Seed (SEED)

### SEED-001 · Subset seed, 13 approved postal areas
- Owner: Chief of Staff · Since: v0.1.0 · Status: live · Priority: normal · Decision: D-004, D-005, D-006
- Requirement: Seed only the 13 approved postal areas in §6.2 (a subset per city), chosen to cover former-municipality, community, enclave, French, neighbourhood and postal-city aliases.
- Acceptance: Given the seed script, when it finishes, then `master_address` has rows for each of the 13 postal areas, the count per area is reported, and no rows from other areas are loaded.

### SEED-002 · Sources and attribution
- Owner: Chief of Staff · Since: v0.1.0 · Status: live · Priority: normal · Decision: D-007
- Requirement: Canadian rows come from the StatCan National Address Register (June 2026). US rows come from NYC AddressPoint, LA County CAMS and Cook County Address Points, not NAD. Each source's attribution is recorded in the README and shown on the stats page.
- Acceptance: Given the seeded database, when a master's `seed_source` is read, then it is one of `statcan_nar_2026_06`, `nyc_addresspoint`, `lacounty_cams`, `cook_county_address_points`.

### SEED-003 · Deduped masters
- Owner: Chief of Staff · Since: v0.1.0 · Status: live · Priority: normal · Decision: D-005
- Requirement: Rows with no street number or street name are dropped. The committed sample `data/seed/all_sample.csv` is the extract after that drop (the 81 empty rows were removed when the sample was built, so this file has 89,513 data rows). Duplicates are removed on `(unit, match_key)`. There is no unique constraint on the address itself, because Cook County repeats addresses.
- Acceptance: Given the committed sample, when it is loaded, then 89,513 rows are read, 2,037 duplicate rows are dropped on `(unit, match_key)`, and 87,476 distinct unit-level masters are stored.

### SEED-004 · Load runs on the bot computer
- Owner: Chief of Staff · Since: v0.1.0 · Status: live · Priority: normal · Decision: D-008
- Requirement: The seed load is a one-time script on the bot computer, not a Vercel Function. It downloads, filters, standardizes, dedupes, writes a CSV and loads Neon with `COPY` over `DATABASE_URL_UNPOOLED`. It is idempotent (upsert on `(seed_source, seed_source_id)`).
- Acceptance: Given the script run twice, when the second run finishes, then the master count is unchanged.

### SEED-005 · Alias and abbreviation tables
- Owner: Chief of Staff · Since: v0.1.0 · Status: live · Priority: normal · Decision: D-003, D-018
- Requirement: `city_alias` is loaded from a curated repo file, for example NORTH YORK, SCARBOROUGH, ETOBICOKE, YORK, EAST YORK → TORONTO; OAK RIDGES → RICHMOND HILL; WESTMOUNT → MONTRÉAL; FLUSHING, ASTORIA, QUEENS → NEW YORK CITY; HOLLYWOOD, VAN NUYS → LOS ANGELES. `abbreviation` is loaded from the Canada Post and USPS lists (§5.1).
- Acceptance: Given the alias file, when it is loaded, then `OAK RIDGES` maps to `RICHMOND HILL` and each former Toronto municipality maps to `TORONTO`.

### 4.4 Pipeline (PIPE)

### PIPE-001 · Normalize
- Owner: Chief of Staff · Since: v0.1.1 · Status: live · Priority: normal · Decision: D-003
- Requirement: Uppercase, strip punctuation, collapse spaces, and map abbreviations to canonical forms from `abbreviation`. Only ST→RUE, AVE→AV and BLVD→BOUL are English/French street-type equivalents.
- Acceptance: Given `1730 Eglinton Avenue East`, when normalized, then the street type is `AVE` and the direction is `E`.

### PIPE-002 · Rule-based tokenizer
- Owner: Chief of Staff · Since: v0.1.1 · Status: live · Priority: normal · Decision: D-003
- Requirement: A TypeScript parser (no libpostal) outputs unit, street number, street number suffix, street name, street type, direction, city, province or state, postal or ZIP code, and country. It handles French order (type before name) and Queens-style hyphenated house numbers.
- Acceptance: Given `1810 Rue Masson, app. 3, Montréal QC H2H 2P1`, when parsed, then unit `3`, number `1810`, type `RUE`, name `MASSON`. Given `146-27 25th Road, Flushing, NY 11354`, then street number `146-27` and no unit.

### PIPE-003 · Layered candidate blocking
- Owner: Chief of Staff · Since: v0.1.1 · Status: live · Priority: normal · Decision: D-003
- Requirement: Stop at the first layer that returns candidates: (1) same postal code, loosened to the FSA for CA; (2) no postal code: the `city_alias` canonical city group; (3) fallback: same province or state, same street number, trigram match on street name.
- Acceptance: Given an input with no postal code and city `OAK RIDGES`, when blocking runs, then the city_alias layer is used and recorded in `blocking_layer`.

### PIPE-004 · Weighted score
- Owner: Chief of Staff · Since: v0.1.1 · Status: live · Priority: normal · Decision: D-003, D-025
- Requirement: Weighted sum of per-component similarities with the starting weights in §5.3 (city weighted low). Weights are config values. Postal similarity, including partial credit when the first three characters match, is §5.3 and PIPE-010. Thresholds and the other weights are unchanged in this change.
- Acceptance: Given a candidate, when scored, then `component_scores` in `match_candidate` holds each component and the total.

### PIPE-005 · Bands and unit-conflict guard
- Owner: Chief of Staff · Since: v0.1.1 · Status: live · Priority: normal · Decision: D-003
- Requirement: Strong ≥ 0.90 links to the master (`decision = linked`); middle 0.70 to < 0.90 is `decision = in_review`; low < 0.70 goes to verification in stub mode (PIPE-008). Starting thresholds, tuned in v0.1.3. Two guards cap a strong score at middle: both sides have a unit and they differ, or the input has no unit and the best candidate has a unit or the same street number and name has more than one unit on file. A middle band writes a pending `review_queue` row (REV-001).
- Acceptance: Given the same building with a different unit on each side and a score that would otherwise be strong, when banded, then the band is middle and `decision = in_review`, and a pending `review_queue` row is inserted. Given `1730 Eglinton Ave E, Toronto, ON M4A 2X9`, when banded, then the band is middle because those masters are unit-level.

### PIPE-006 · Crosswalk writes
- Owner: Chief of Staff · Since: v0.1.1 · Status: live · Priority: normal · Decision: D-003
- Requirement: Every input writes a `source_address` row with raw text, parsed components, score, band, blocking layer, decision and match method; the top candidates go to `match_candidate`.
- Acceptance: Given any match request, when it returns, then one `source_address` row exists for it with its band and decision.

### PIPE-007 · Match API
- Owner: Chief of Staff · Since: v0.1.1 · Status: live · Priority: normal · Decision: D-003
- Requirement: `POST /api/match` runs the pipeline for one address and returns parsed components, blocking layer, top 5 candidates with component scores, band and decision.
- Acceptance: Given a valid address, when posted, then the JSON has all of those fields.

### PIPE-008 · Verification stub mode
- Owner: Chief of Staff · Since: v0.1.1 · Status: live · Priority: normal · Decision: D-012
- Requirement: The match path has a stub mode that skips the verification call, so evaluation and tests never create masters or spend Geoapify credits. `VERIFICATION_MODE` defaults to `stub`. `live` calls Geoapify only when `GEOAPIFY_API_KEY` is set; otherwise the path stays stubbed.
- Acceptance: Given stub mode, when a fake record lands in the low band, then no Geoapify request is made and no master is inserted.

### PIPE-009 · Hand-written test set
- Owner: Chief of Staff · Since: v0.1.1 · Status: live · Priority: normal · Decision: D-003
- Requirement: The 31 cases in §9 run as automated tests against the seeded database. Cases 29 and 30 stay on the stub path in this set so the suite does not call Geoapify; live not-found behaviour is VER-002. Case 31's table says middle; the §5.3 weights score that basement master at 0.925, so the test expects a strong link.
- Acceptance: Given the test run, when it finishes, then each case's band and linked master are reported against its expected result.

### PIPE-010 · Partial postal credit for a shared FSA
- Owner: Chief of Staff · Since: v0.1.5 · Status: live · Priority: normal · Decision: D-025
- Requirement: When both postal codes are present and differ, but the first three characters match, the postal component scores 0.5. A missing postal stays 0.5. An input that is only the FSA, or only a ZIP5, and agrees with the master stays 0.6. A different first three characters scores 0. The postal weight stays 0.15. The other weights and the band thresholds stay as in §5.3 and §5.4.
- Acceptance: Given input `200 St Patrick St, Toronto, ON M5T 1K4` and master `200 ST PATRICK ST, TORONTO, ON M5T 1V4`, when scored, then the postal component is 0.5 and the total is 0.925. Given a different first three characters, the postal component is 0. Given no postal, the postal component is 0.5. No Geoapify request is made.

### 4.5 UI (UI)

### UI-001 · Match tester page
- Owner: Chief of Staff · Since: v0.1.1 · Status: live · Priority: normal · Decision: D-003
- Requirement: Paste one address; shows parsed components, blocking layer, top 5 candidates with per-component scores, total score, band, decision and linked master ID.
- Acceptance: Given an address pasted into the tester, when submitted, then all of those are shown.

### UI-002 · Master list
- Owner: Chief of Staff · Since: v0.1.0 · Status: live · Priority: normal · Decision: D-005
- Requirement: Search (trigram on `match_key`) and filter by city group, postal area and origin; shows the linked source count per master.
- Acceptance: Given the seeded database, when an L4E address is searched, then Richmond Hill L4E masters are listed.

### UI-003 · Review queue page
- Owner: Chief of Staff · Since: v0.1.2 · Status: live · Priority: normal · Decision: D-010, D-025
- Requirement: Pending middle-band cases with the input, suggested master and scores. A part below 1.00 is shown in red with its cost (APP-007). Two actions: **Approve** (link to the suggested master) and **Reject** (send to verification).
- Acceptance: Given a pending item, when the user clicks Reject, then the item leaves pending and the verification outcome is shown (verified and linked, verified and new master, or not found).

### UI-004 · Stats page
- Owner: Chief of Staff · Since: v0.1.2 · Status: live · Priority: low · Decision: D-014
- Requirement: Masters by city group and source, source records by band and decision, review backlog, verification calls today against the daily budget, and source and Geoapify attribution.
- Acceptance: Given verification calls today, when the stats page opens, then it shows today's count against `VERIFICATION_DAILY_BUDGET`.

### UI-005 · Batch CSV upload
- Owner: Chief of Staff · Since: v0.1.2 · Status: live · Priority: normal · Decision: D-014
- Requirement: CSV of raw addresses (one column), capped at 500 rows (Vercel request bodies are limited to 4.5 MB). A header row named address is not counted. Each row runs the same pipeline. Verification calls from a batch count toward the daily budget; rows over the budget are marked "verification skipped (budget)" and a pending review row is opened. Results downloadable with decisions.
- Acceptance: Given a 600-row CSV, when uploaded, then it is rejected with a message. Given a 500-row CSV, then each row shows a decision and the results CSV downloads.

### 4.6 Review (REV)

### REV-001 · Middle band to review
- Owner: Chief of Staff · Since: v0.1.2 · Status: live · Priority: normal · Decision: D-003
- Requirement: A middle-band input creates a `review_queue` row (`status = pending`) with the top candidate as the suggestion.
- Acceptance: Given a middle-band input, when the match returns, then a pending review row exists for it.

### REV-002 · Reject goes to verification
- Owner: Chief of Staff · Since: v0.1.2 · Status: live · Priority: normal · Decision: D-010 (replaces R-01)
- Requirement: Rejecting a review item sends the input to verification instead of creating a master from the parsed input, because inputs can be fabricated (for example "123 Mickey Mouse St"). Approve links to the suggested master.
- Acceptance: Given a pending review item, when the user rejects it, then `review_queue.status = rejected_to_verification` and verification runs once on the input (unless the daily budget is used up). Given the user approves, then `status = approved` and the source links to the suggested master.

### 4.7 Verification (VER)

### VER-001 · Geoapify is the v0.1 provider
- Owner: Chief of Staff · Since: v0.1.2 · Status: live · Priority: normal · Decision: D-014
- Requirement: The provider adapter is selected by `VERIFICATION_PROVIDER`, default `geoapify`. The adapter reads `GEOAPIFY_API_KEY` server-side only and calls the Geoapify Geocoding API (`https://api.geoapify.com/v1/geocode/search`) with structured parameters.
- Acceptance: Given `VERIFICATION_PROVIDER` unset, when verification runs, then Geoapify is used. Given the rendered pages and browser network traffic, then the key does not appear.

### VER-002 · Building-level check
- Owner: Chief of Staff · Since: v0.1.2 · Status: live · Priority: normal · Decision: D-014, D-020
- Requirement: A Geoapify result counts as **verified** only if it is at building level and its street and house number agree with the input. Anything below building-level confidence, or with a street or house-number mismatch, counts as **not found**.
  - Building level: `rank.match_type` is `full_match` or `match_by_building`, and `rank.confidence_building_level` = 1. Geoapify describes `match_type` as the address level that matched and `confidence_building_level` as whether the building is correct ([Geoapify forward geocoding](https://apidocs.geoapify.com/docs/geocoding/forward-geocoding/)). That proposed reading was checked against a live response in v0.1.2 on December 11, 2026 and widened (D-020): `match_type` `inner_part` also counts as building level when both of the following hold.
    1. The returned `housenumber` matches the input house number after normalization (the same comparison as the house-number rule; for example `1` and `1`).
    2. Building confidence is high: `rank.confidence_building_level` >= 0.9. When that field is missing, `rank.confidence` >= 0.9 is used instead. A present value below 0.9 does not fall back.
    If either condition fails, `inner_part` stays not found. `full_match` and `match_by_building` are unchanged.
  - Mismatch: after normalization (PIPE-001), the returned `housenumber` differs from the parsed input street number, or the returned `street` has trigram similarity below a config threshold to the parsed input street name (start 0.6, to be tuned). This street check still applies to `inner_part` once it counts as building level.
  - The full Geoapify response is stored in `source_address.verification_response`, and `match_type` is recorded on that JSON payload.
  - A master created from an `inner_part` result is standardized from `housenumber`, `street`, `city`, state or province, `postcode`, and country. The amenity or place name is not the address line.
- Acceptance: Given `123 Mickey Mouse St` and a Geoapify result at street or city level, when checked, then `verification_status = not_found`. Given a result whose house number differs from the input, then `not_found`. Given a building-level result with matching house number and street, then `verified`. Given the December 11, 2026 response for `1 Yonge St, Toronto, ON M5E 1E5` (`inner_part`, housenumber `1`, building confidence 1), then `verified`, and the master address line is built from `1` and `Yonge Street`, not from the place name `One Yonge Street`. Given `inner_part` with a different house number, or with building confidence 0.5, then `not_found`. Given `full_match` with `confidence_building_level` below 1, then `not_found`.

### VER-003 · Result handling
- Owner: Chief of Staff · Since: v0.1.2 · Status: live · Priority: normal · Decision: D-010, D-014, D-020
- Requirement: **Verified:** standardize the Geoapify result into the app's components; if it matches an existing master, link (`verification_linked`); otherwise insert a new master with `origin = verification` and `verification_provider = geoapify` (`verification_new`). For an `inner_part` result the components come from the building fields, not the amenity name (VER-002). **Not found, partial or error:** no master; `decision = unresolved`; shown on the stats page. A signed-in user can re-assess those not-found rows from the stats page when `verification_response` is already stored. Re-assess runs these same rules on the stored response and links or creates the master. It does not call Geoapify.
- Acceptance: Given a verified result that matches an existing master, then no duplicate master is created and the source links to it. Given not found, then `master_id` stays NULL. Given a not-found row whose stored response now passes VER-002, when re-assess runs, then the row links or creates a master from that stored response and no Geoapify request is made.

### VER-004 · One verification path
- Owner: Chief of Staff · Since: v0.1.2 · Status: live · Priority: normal · Decision: D-010
- Requirement: Low-band inputs and rejected review items go through the same verification code path and the same rules (VER-002, VER-003).
- Acceptance: Given a rejected review for a fabricated address, when verification returns not found, then no master exists for it.

### VER-005 · Daily budget well under 3,000 requests
- Owner: Chief of Staff · Since: v0.1.2 · Status: live · Priority: normal · Decision: D-014, D-020
- Requirement: Geoapify Free allows 3,000 credits a day, 1 credit per geocoding request ([Geoapify pricing](https://www.geoapify.com/pricing/)). The app counts its Geoapify calls per UTC day (`verification_provider = geoapify`, status verified, partial, not_found, or error, using `decided_at` as the call time) and stops calling when the count reaches `VERIFICATION_DAILY_BUDGET`. The default is 2,000. A missing value, a value that is not a whole number from 0 up, or a value of 3,000 or more falls back to 2,000 so the cap stays under the free tier. A low-band input past the budget is not sent to Geoapify. It is stored as `decision = in_review`, `verification_status = skipped_budget`, marked "verification skipped (budget)", and a pending `review_queue` row is opened. A reviewer reject past the budget does not call Geoapify either; that item stays `rejected_to_verification` and is marked the same way. Re-assessing a stored response makes no Geoapify request and does not change `decided_at`, so it does not add to the daily count. Evaluation and the default `VERIFICATION_MODE` stay on the stub path (PIPE-008).
- Acceptance: Given the day's call count equals the budget, when another low-band input arrives, then no Geoapify request is made, the input is marked "verification skipped (budget)", and a pending review row exists for it. Given a not-found row with a stored response, when re-assess marks it verified, then the day's Geoapify call count is unchanged.

### VER-006 · Attribution and future providers
- Owner: Chief of Staff · Since: v0.1.2 · Status: live · Priority: normal · Decision: D-014, D-015
- Requirement: The UI shows the attribution Geoapify's free plan requires: "Powered by Geoapify" (linked to https://www.geoapify.com/) and "© OpenStreetMap contributors" (linked to https://www.openstreetmap.org/copyright), in the footer of every page and next to any verification result. The Google Address Validation adapter is a documented future option only and is not built in v0.1.
- Acceptance: Given any page, when it loads, then the footer shows both credits with their links.

### 4.8 Evaluation (EVAL)

### EVAL-001 · Seeded dirty-data generator
- Owner: Chief of Staff · Since: v0.1.5 · Status: live · Priority: normal · Decision: D-012, D-023
- Requirement: `scripts/generate_dirty.ts --seed 20261210 --volume 1000 --batch-name dirty_v1` reads clean masters, applies the mutation mix in §7 and writes `dirty_batch` and `dirty_record`. Volume 500 to 2,000. The seed, volume and generator version are recorded on the batch, in `dirty_manifest.json` and in the command output. The default seed is 20261210; `--seed` and `--volume` change them.
- Acceptance: Given the same seed and the same masters, when the generator runs twice, then the output files are byte-identical.

### EVAL-002 · Ground truth
- Owner: Chief of Staff · Since: v0.1.5 · Status: live · Priority: normal · Decision: D-012, D-023
- Requirement: Output `dirty_sources.csv` and `dirty_ground_truth.csv` (§7). Each dirty record stores its expected master (`expected_master_id`, NULL for fake) and expected outcome.
- Acceptance: Given a fake record, when its ground truth is read, then `expected_master_id` is NULL and `is_fake` is true.

### EVAL-003 · Evaluation metrics
- Owner: Chief of Staff · Since: v0.1.5 · Status: live · Priority: normal · Decision: D-012, D-022, D-024, D-025
- Requirement: `scripts/evaluate.ts --batch dirty_v1 --strong 0.90 --middle 0.70` sends each dirty record through the match path in stub mode (it always runs in stub mode, PIPE-008), writes `evaluation_run` and `evaluation_result`, and reports precision and recall per band and per mutation type (§8). The report also gives correct auto-links, wrong auto-links (false merges), the review-band rate, missed matches, new masters created from unverified input (must be 0), match latency p50 and p95, and pass or fail against the EVAL-001 to EVAL-004 acceptance lines. The script never inserts a master. Evaluation records use the `evaluation` input channel, open no review rows, and are left out of the stats page and master source counts (D-022). It writes `<label>.json` and `<label>.md`. Reports, the finished-run summary, and `v_evaluation_metrics` ignore `evaluation_run` rows whose `finished_at` is null.
- Acceptance: Given a completed evaluation, when the report is produced, then it has a row per band and a row per mutation type. Given an `evaluation_run` with `finished_at` null and result rows, when the summary is read, then those rows are not in the totals.

### EVAL-004 · Threshold grid
- Owner: Chief of Staff · Since: v0.1.5 · Status: live · Priority: low · Decision: D-012, D-024
- Requirement: Grid over strong thresholds 0.85 to 0.95 and middle thresholds 0.60 to 0.80 in steps of 0.01, with a recommended pair (strong-band precision ≥ 0.98 and the highest strong-band recall; the 0.98 target is a proposal). Ties go to the higher strong threshold, then fewer missed matches, then the higher middle threshold. When no pair reaches 0.98, the report says so and shows the best available pair instead. The grid is computed from one stored run by re-banding each record's top candidate with the pipeline's own unit guard, so it makes no extra match calls.
- Acceptance: Given the evaluation report, when opened, then it shows the grid and the recommended pair.

---

## 5. Pipeline details

### 5.1 Normalize and tokenize

- Abbreviation lookups: Canada Post addressing guidelines, section 5 "Symboles et abréviations" ([PDF](https://www.canadapost-postescanada.ca/scp/doc/fr/soutien/directives-dadressage.pdf)); USPS Publication 28 Appendix C1 street suffixes and C2 secondary unit designators ([C1](https://pe.usps.com/TEXT/pub28/pub28apc_002.htm), [C2](https://pe.usps.com/text/pub28/pub28apc_003.htm)).
- French order: a French street type comes before the name unless the name is an ordinal, so both "RUE MASSON" and "MASSON RUE" must parse.
- Queens-style house numbers such as `21-13 27 RD` are one street number. A leading `5-123` in Canada is unit 5, number 123. The parser decides using the country and the token after the hyphen.

### 5.2 Blocking layers

1. Same postal code. If none and the country is CA, loosen to the 3-character FSA.
2. No postal code: look up the city in `city_alias` and block on the canonical city group.
3. Fallback: same province or state, same street number, trigram match on street name (`ma_street_key_trgm`).

### 5.3 Starting weights (to be tuned)

| Component | Weight | Similarity |
| --- | --- | --- |
| Street number | 0.30 | Exact = 1, else 0 |
| Street name | 0.30 | `similarity()` (pg_trgm) on unaccented names |
| Postal code | 0.15 | Full exact = 1. Input is only the FSA or only ZIP5 and it matches the master = 0.6. Full codes differ but the first three characters match = 0.5. Missing = 0.5 (neutral). Any other conflict = 0 |
| Unit | 0.10 | Both empty = 1, exact = 1, one missing = 0.3, conflict = 0 |
| Street type | 0.05 | Exact or equivalent = 1, missing = 0.5 |
| Direction | 0.05 | Same as street type |
| City | 0.05 | Same alias group = 1, else trigram similarity (kept low on purpose) |

### 5.4 Starting bands (to be tuned)

| Band | Score | Action |
| --- | --- | --- |
| Strong | ≥ 0.90 | Link to the existing master (`decision = linked`, `match_method = auto_strong`) |
| Middle | 0.70 to < 0.90 | `decision = in_review` and a pending `review_queue` row (REV-001) |
| Low | < 0.70 | Stub mode (the default): `decision = unresolved`, `verification_status = stub`, no provider call and no new master. Live mode calls Geoapify when `GEOAPIFY_API_KEY` is set (VER-001). A verified building-level result may link or create a master (VER-003). Past the daily cap, the input goes to review and is marked "verification skipped (budget)" (VER-005) |

Guard: if the unit conflicts (both sides have a unit and they differ), cap the band at middle (PIPE-005). Also cap at middle when the input omits the unit and the best candidate has a unit, or the same street number and name has more than one unit on file, so a building-level input is not auto-linked to one unit.

---

## 6. Seed data

### 6.1 Sources

| Area | Source | Download | Format | Licence | Rows in source for the city |
| --- | --- | --- | --- | --- | --- |
| Toronto, Montreal, Vancouver, Richmond Hill | Statistics Canada, National Address Register, June 2026 | https://www150.statcan.gc.ca/n1/pub/46-26-0002/2022001/202606.zip | ZIP of CSV files, one set per province (`Addresses/Address_35…` ON, `_24` QC, `_59` BC) | [Statistics Canada Open Licence](https://www.statcan.gc.ca/en/terms-conditions/open-licence), attribution required | Mailing municipality `TORONTO` 505,016; `NORTH YORK` 296,063; `SCARBOROUGH` 234,568; `ETOBICOKE` 164,966; `YORK` 64,912; `EAST YORK` 49,790; `MONTRÉAL` 658,037; `VANCOUVER` 364,530; `RICHMOND HILL` 77,222 (counted from the file) |
| New York City | NYC Open Data, AddressPoint | https://data.cityofnewyork.us/resource/uf93-f8nk.csv | CSV (Socrata API, filter by `zipcode`) | NYC Open Data: no licence requirement or restrictions on use (NYC Admin Code § 23-502) | 967,871 address points, of which Queens (`boroughcode=4`) 360,356 |
| Los Angeles | LA County CAMS address points | https://arcgis.gis.lacounty.gov/arcgis/rest/services/LACounty_Dynamic/CAMS/MapServer/1/query | ArcGIS REST JSON, paginated (1,000 per page) | OpenAddresses source record lists LA County terms allowing copy, adapt and commercial use ([source](https://github.com/openaddresses/openaddresses/blob/master/sources/us/ca/los_angeles.json)) | 922,263 where `LegalComm = 'Los Angeles'` |
| Chicago | Cook County Address Points | https://datacatalog.cookcountyil.gov/resource/78yw-iddh.csv | CSV (Socrata API) | Public download; explicit licence not stated on the dataset page (unverified) | 582,501 where `inc_muni = 'Chicago'` |
| (Considered) US national | USDOT National Address Database, release 24 | https://data.transportation.gov/dataset/National-Address-Database-NAD-Text-File/fc2s-wawr | TXT.zip, 8.48 GB compressed, 42.1 GB uncompressed, Deflate64 | US federal work, public domain; not for use as a mailing list ([disclaimer](https://www.transportation.gov/mission/open/gis/national-address-database/national-address-database-nad-disclaimer)) | Nationwide 99,226,272 |

**US source decision: use the three city/county sources, not NAD.** Reasons:
- NAD comes as one national file of 8.48 GB compressed, and it uses Deflate64. The standard Python `zipfile`/`zlib` could not decompress it; I needed the `inflate64` package to stream it.
- The streaming read broke partway through (at about 4 GB compressed). Up to that point there were no California rows, and Texas and Virginia had only a few hundred and 11 rows. So I could not confirm NAD coverage for Los Angeles. A third-party measurement puts NAD release 24 at 17% of California addresses ([GitHub issue](https://github.com/sister-software/mailwoman/issues/2968)). Treat LA coverage in NAD as unverified.
- The city sources can be filtered by ZIP through an API, so the seed script downloads only the sample ZIPs.

NAR notes:
- NAR uses the **mailing municipality**, so former Toronto municipalities appear as their own names: `NORTH YORK`, `SCARBOROUGH`, `ETOBICOKE`, `YORK`, `EAST YORK`. That gives the alias test real data.
- In NAR, **Oak Ridges is not a mailing municipality**. Richmond Hill L4E has 18,222 rows, and L4E is the FSA for Oak Ridges ([Wikipedia: Oak Ridges](https://en.wikipedia.org/wiki/Oak_Ridges,_Ontario)). The Oak Ridges alias is therefore a curated `city_alias` row that maps to Richmond Hill.

### 6.2 Sample design (Josh: subset per city)

| City group | Postal area | Why | Rows loaded |
| --- | --- | --- | --- |
| Toronto | M5C (mailing `TORONTO`) | Downtown core, many units | 3,099 |
| Toronto | M4A (`NORTH YORK`) | Former municipality alias | 6,197 |
| Toronto | M1X (`SCARBOROUGH`) | Former municipality alias, basement units | 4,288 |
| Toronto | M8X (`ETOBICOKE`) | Former municipality alias | 5,647 |
| Richmond Hill | L4E | Oak Ridges community alias | 18,154 |
| Montreal | H2H (`MONTRÉAL`) | French street types (RUE, BOUL, AV), accents (DES ÉRABLES) | 9,603 |
| Montreal | H3Y (`WESTMOUNT`) | Former city / enclave alias | 3,350 |
| Vancouver | V6C | West-coast control, many units | 2,806 |
| New York City | 11354 (Queens) | Flushing neighbourhood as city; hyphenated house numbers | 5,822 |
| New York City | 11102 (Queens) | Astoria neighbourhood as city | 3,107 |
| Los Angeles | 90028 | Hollywood postal city | 5,792 |
| Los Angeles | 91401 | Van Nuys postal city | 9,591 |
| Chicago | 60614 | Lincoln Park area | 12,057 |
| **Total** | | | **89,513** (87,476 distinct unit + address) |

Rows loaded are counted from the downloaded files after dropping 81 rows with no street number or street name. The Flushing, Astoria, Hollywood and Van Nuys labels come from secondary ZIP-code listings and are unverified against USPS. They are curated alias rows either way.

### 6.3 Size and Neon plan

Measured by loading this sample into a local Postgres 17 with the full `master_address` DDL from `SCHEMA.md`, including 2 trigram GIN indexes and 6 btree indexes:

| | Rows | master_address incl. indexes | Per row |
| --- | --- | --- | --- |
| Sample (13 postal areas) | 89,513 | 69.0 MB | about 808 B |
| Full six cities + Richmond Hill (extrapolated) | 4,887,739 | about 3.7 GB | same |

- Neon **Free**: 1 GB Postgres storage per project, 100 CU-hours per project per month, scale to zero after 5 minutes. Neon **Launch**: $0.35 per GB-month storage, $0.106 per CU-hour, no minimum fee ([Neon plans](https://neon.com/docs/introduction/plans)).
- The other tables are small at this scale. The dirty batch is 500 to 2,000 rows, and source and candidate rows are a few multiples of that.
- **Recommendation: the sample above on Neon Free, $0/month.** It uses about 7% of the 1 GB. The full six cities would be about 3.7 GB, which is over the Free limit. On Launch that storage would cost about 3.7 × $0.35 ≈ $1.30/month plus compute. No paid plan is needed.

### 6.4 Where the seed load runs

Run it as a **one-time script on the bot computer**, not in a Vercel Function:
- The NAR zip is 1.67 GB and unpacks to about 5.9 GB. It has to be streamed and filtered.
- Vercel Functions on Pro default to 300 s, with a maximum of 800 s (1,800 s extended maximum, beta) ([Vercel limits](https://vercel.com/docs/functions/limitations)). Request bodies are limited to 4.5 MB ([payload error](https://vercel.com/docs/errors/function_payload_too_large)).
- The script downloads, filters to the chosen FSAs/ZIPs, standardizes, dedupes on `(unit, match_key)`, writes a CSV, and loads it into Neon with `COPY` over `DATABASE_URL_UNPOOLED`. Then it loads `city_alias` and `abbreviation` from repo files, and runs `ANALYZE`.
- It is idempotent: it upserts on `(seed_source, seed_source_id)`.

---

## 7. Dirty-data generator (repeatable)

Script: `scripts/generate_dirty.ts`. Inputs: `--seed 20261210 --volume 1000 --batch-name dirty_v1`. It reads clean masters from `master_address`, applies mutations with a seeded pseudo-random generator, and writes `dirty_batch` and `dirty_record` plus two CSV files.

**Target volume:** default 1,000 records, allowed range 500 to 2,000.

| Mutation type | Share | Example (from a real sample row) |
| --- | --- | --- |
| `abbrev_swap` | 14% | `1730 EGLINTON AVENUE EAST` instead of `AVE E` |
| `dropped_postal` | 10% | postal code removed |
| `wrong_postal` | 3% | one of the first three characters of the postal code or ZIP changed, so the FSA or ZIP prefix is wrong |
| `wrong_postal_same_fsa` | 3% | one or two characters after the first three changed, so the FSA or ZIP prefix is still right |
| `typo` | 10% | transposed or substituted letters: `EGLINTN`, `EGLINTNO` |
| `transposed_numbers` | 4% | two digits of the street number swapped: `1730` becomes `1370` |
| `alias_city` | 10% | `NORTH YORK` written as `TORONTO`, `OAK RIDGES` for Richmond Hill L4E, `FLUSHING` for Queens |
| `unit_format` | 8% | `Unit 101`, `#101`, `101-1730`, `Apt 101`, `App. 101` |
| `missing_unit` | 4% | unit removed from a master that has one |
| `wrong_unit` | 3% | a different unit number on a building that has units |
| `punctuation_spacing` | 5% | extra commas, double spaces, periods |
| `casing` | 4% | all lowercase or mixed case |
| `fr_en_variant` | 6% | `4383 AVENUE DES ERABLES`, `RUE MASSON 1810`, accents dropped |
| `field_order` | 4% | city before street, postal code first |
| `noise` | 4% | `ATTN: RECEIVING`, `C/O`, trailing phone-like text |
| `fake` | 8% | street number far outside the real range, or an invented street name in a real postal area |

The shares are the primary mutation of each record and sum to 100% (D-023). A record can also pick up one or two more mutations (below). Combinations that make no sense together (for example `dropped_postal` with `wrong_postal`) are not made.

**Multiple mutations:** 60% of non-fake records get one mutation, 30% get two and 10% get three. `mutation_types` lists all of them.

**Output format:**
- `dirty_sources.csv`: `dirty_record_id, seq, dirty_text`
- `dirty_ground_truth.csv`: `dirty_record_id, expected_master_id, is_fake, mutation_types, expected_outcome`
- `dirty_manifest.json`: the seed, volume, generator version, mutation counts, a fingerprint of the masters read and a hash of each CSV.
- The same rows go into `dirty_record`. The same seed and the same masters give byte-identical files. Record ids are derived from the batch name, seed and sequence, so they are the same on every database. `expected_master_id` is a database id, so a batch is generated on the database it will be evaluated on. The generator reads seeded masters only (`origin = 'seed'`), so masters added later by verification never change a batch.
- A batch with an existing name and the same content is left as is. The same name with different content is refused; use a new `--batch-name`.

**Expected outcomes:**
- Real address with one light mutation: `link_existing`.
- Real address with a heavy mutation (`wrong_postal`, `wrong_postal_same_fsa`, `transposed_numbers`, `missing_unit`, `wrong_unit`) or with two or more mutations: `review_or_link`.
- Fake: `no_master`, which means it should reach the verification step or end unresolved, and must not link to a real master.

---

## 8. Evaluation and threshold tuning

Script: `scripts/evaluate.ts --batch dirty_v1 --strong 0.90 --middle 0.70 --label <name> --out-dir <dir> --db-label <text>`. It sends each dirty record through the match path in stub mode, writes `evaluation_run` and `evaluation_result`, and produces a Markdown report and a raw JSON file with the same content (`<label>.md`, `<label>.json`). It uses `DATABASE_URL` and prints no secret. Commands and the baseline protocol are in `docs/eval/README.md`.

**Scorecard measures** (D-024):
- **Correct auto-link:** a strong-band record linked to its ground-truth master.
- **Wrong auto-link (false merge):** a strong-band record linked to any other master. A fake record that is auto-linked counts here.
- **Review-band rate:** the share of all records decided middle.
- **Missed match:** a real record that lands in the low band.
- **New masters created from unverified input:** masters added during the run plus records decided `new_master`. It must be 0.
- **Latency:** wall-clock time of each match call, p50 and p95 by nearest rank.

Definitions:
- **Strong band precision:** of records decided strong, the share linked to the ground-truth master.
- **Strong band recall:** of real (non-fake) records, the share decided strong and linked correctly.
- **Middle band precision:** of records in review, the share whose suggested master is the ground truth.
- **Low band:** the share of fake records that land in low (good), and the share of real records that land in low (missed).
- **Per mutation type:** the same metrics, sliced by each value in `mutation_types`. A record with several mutations counts in each slice.

Tuning: grid over strong thresholds 0.85 to 0.95 and middle thresholds 0.60 to 0.80, in steps of 0.01 (EVAL-004).

Verification runs in `stub` mode during evaluation, so fake addresses never create masters or spend Geoapify credits (PIPE-008). The script sets stub mode, removes the Geoapify key from its own process and replaces `fetch` with a function that refuses and counts calls; the report states the count (0).

**Evaluation records stay out of the product (D-022):** each record goes through `matchAddress` with input channel `evaluation` and its `dirty_record_id`. No review row is opened. The stats page and the master `source_count` skip `evaluation` rows. A live-mode match with an evaluation record is refused.

**Official baseline (D-024):** the Chief of Staff ran the generator and `evaluate.ts` against Neon with the fixed seed. The official Neon baseline of the v0.1.4 matcher (seed 20261210, batch `dirty_v1`, evaluation run `c2eda767-72b9-4bc6-b69c-3fcd77189ab5`) is committed as `docs/eval/baseline-v0.1.4.md` and `docs/eval/baseline-v0.1.4.json`.

**Official after-scorecard (D-025):** the Chief of Staff ran `evaluate.ts` again on Neon after partial postal credit, same seed and batch. The report (evaluation run `ba8216cf-54ce-4f6d-a6b6-123ddc41ec3d`) is committed as `docs/eval/v0.1.5-pr2.md` and `docs/eval/v0.1.5-pr2.json`. Ship call: SHIP.

**Abandoned runs:** an `evaluation_run` with `finished_at` null is left out of the report's stored result count, `summarizeFinishedRuns`, and `v_evaluation_metrics`. A failed connection can leave such a row. It is not part of the scorecard.

**Rerun after a matcher change:** the generator does not read scores. The same seed, volume and masters regenerate the same batch, so generate does not need to be run again. Run `evaluate.ts` with a new `--label`.

---

## 9. Hand-written test set (31 cases)

Every "expected master" is a real row in the sample. Cases 29 and 30 depend on the Geoapify not-found rule (VER-002).

| # | Input | Case | Expected |
| --- | --- | --- | --- |
| 1 | `101-1730 EGLINTON AVE E, NORTH YORK, ON M4A 2X9` | Clean, Canadian unit-hyphen | Strong → unit 101 master |
| 2 | `Unit 101, 1730 Eglinton Avenue East, Toronto, Ontario` | Abbreviation + alias city + no postal | Strong → same master |
| 3 | `#101 1730 Eglinton Ave E, N York ON M4A2X9` | Unit `#`, alias spelling | Strong or middle |
| 4 | `1730 Eglinton Ave E, Toronto, ON M4A 2X9` | Building-level input, master has units | Middle (unit missing) → review |
| 5 | `12261 Yonge Street, Oak Ridges, ON L4E 3M7` | Oak Ridges alias, Richmond Hill master | Strong → Richmond Hill L4E master |
| 6 | `12261 Yonge St, Oak Ridges ON` | Alias, no postal | Strong or middle via city_alias layer |
| 7 | `22 Baffin Court, Scarborough, ON M1X 1H3` | Court→CRT, former municipality | Strong |
| 8 | `10 Anewen Drive North York Ontario` | No postal, alias | Strong or middle |
| 9 | `2-113 Church St, Toronto ON M5C 2G5` | Unit-hyphen vs building row | Strong → unit 2 master |
| 10 | `113 Church Street, Toronto` | No unit, no postal | Middle → review |
| 11 | `A-2887 Bloor St W, Etobicoke ON M8X 1B3` | Letter unit, former municipality | Strong |
| 12 | `1810 Rue Masson, app. 3, Montréal QC H2H 2P1` | French type before name, French unit designator | Strong |
| 13 | `1810 Masson, Montreal, QC` | Missing type, unaccented city, no postal | Middle → review |
| 14 | `4383 avenue des Érables, Montréal (Québec) H2H 2C7` | French order, accents, parentheses | Strong |
| 15 | `4383 Des Erables Ave, Montreal QC` | Accents dropped, English type | Strong or middle |
| 16 | `1801 Mont-Royal Ave E, Montreal QC H2H 1J2` | Dropped "DU" in street name | Middle or strong (trigram) |
| 17 | `57 Belvedere Circle, Westmount, QC H3Y 1G7` | Westmount as city | Strong |
| 18 | `1901-1077 Cordova Street West, Vancouver BC V6C 2C6` | Unit-hyphen, W | Strong |
| 19 | `1077 Cordova St W Unit 1902, Vancouver` | Unit at end, no postal | Strong or middle |
| 20 | `146-27 25th Road, Flushing, NY 11354` | Queens hyphen number, neighbourhood city | Strong |
| 21 | `146-27 25 Rd, Queens, NY` | Borough as city, no ZIP | Strong or middle |
| 22 | `26-05 24th Avenue, Astoria NY 11102` | Astoria neighbourhood | Strong |
| 23 | `1611 N Cahuenga Blvd, Hollywood, CA 90028` | Direction before street, postal city | Strong |
| 24 | `1611 Cahuenga Boulevard North, Los Angeles CA` | Direction after, no ZIP | Strong or middle |
| 25 | `13755 Victory Blvd, Van Nuys, CA 91401` | Postal city Van Nuys | Strong |
| 26 | `2300 W Armitage Ave, Chicago, IL 60614` | Direction before name | Strong |
| 27 | `2300 West Armitage Avenue Chicago Illinois` | No ZIP | Strong or middle |
| 28 | `1730 Eglintno Ave E, North York ON M4A 2X9` | Typo | Middle → review |
| 29 | `99999 Imaginary Lane, Toronto, ON M5C 2G5` | Fake street | Low → verification → not found → unresolved |
| 30 | `Attn: Accounts, 5000 No Such Blvd, Flushing NY 11354` | Noise + fake | Low → verification → not found → unresolved |
| 31 | `35 Basement, 35 Casemore Rd, Scarborough ON` | Basement unit wording | Middle |

Case 31's row says middle. With the starting weights in §5.3 the basement master scores 0.925, because a missing postal code is neutral (0.5) and the unit `BSMT` matches, so v0.1.1 links it as strong. The automated test expects that strong link and keeps this row as the original note.

---

## 10. Data architecture and flows

Legend: `R` = reads the table, `W` = writes the table. The same diagram is in `docs/SCHEMA.md`. A rejected review now goes to verification (D-010).

```mermaid
flowchart TB
  subgraph SEED["Seed path: one-time script on the bot computer"]
    NAR["StatCan NAR June 2026 zip, 1.67 GB<br/>(external download)"]
    US["NYC AddressPoint, LA County CAMS,<br/>Cook County address points<br/>(external APIs)"]
    SAMP["Sample and standardize<br/>chosen FSAs and ZIPs<br/>(one-time script)"]
    ALIAS["Curated alias and<br/>abbreviation lists (repo files)"]
    NAR --> SAMP
    US --> SAMP
  end

  subgraph NEON["Neon Postgres"]
    MA[("master_address")]
    CA[("city_alias")]
    AB[("abbreviation")]
    SA[("source_address")]
    MC[("match_candidate")]
    RQ[("review_queue")]
    DB[("dirty_batch")]
    DR[("dirty_record")]
    ER[("evaluation_run")]
    ERES[("evaluation_result")]
  end

  SAMP -- "W" --> MA
  ALIAS -- "W" --> CA
  ALIAS -- "W" --> AB

  subgraph GEN["Dirty-data generator: one-time script on the bot computer"]
    DG["Apply seeded mutations<br/>(script)"]
  end
  MA -- "R clean masters" --> DG
  DG -- "W" --> DB
  DG -- "W dirty text + ground truth" --> DR

  subgraph ONLINE["Online match path: Vercel Function (Next.js API route)"]
    UI["Match tester, batch CSV upload,<br/>or POST /api/match"]
    NP["Normalize and tokenize<br/>(reads abbreviation)"]
    BL["Candidate blocking, 3 layers<br/>(reads city_alias)"]
    SC["Weighted component score"]
    BD{"Band decision"}
  end
  UI --> NP --> BL --> SC --> BD
  AB -. "R" .-> NP
  CA -. "R" .-> BL
  MA -. "R candidates" .-> BL
  UI -- "W raw input" --> SA
  SC -- "W top candidates" --> MC
  BD -- "strong: W link" --> SA
  BD -- "middle: W" --> RQ
  BD -- "low" --> VER

  VER["Geoapify Geocoding API (v0.1)<br/>(external API)"]
  VER -- "standardized address: W new master" --> MA
  VER -- "W link and verification result" --> SA

  subgraph REVIEW["Review: Vercel Function"]
    RA["Approve or reject"]
  end
  RQ -- "R pending" --> RA
  RA -- "approve: W link; reject: W status" --> RQ
  RA -- "approve: W master_id" --> SA
  RA -- "reject: send to verification" --> VER

  subgraph EVAL["Evaluation: one-time script on the bot computer"]
    EV["Compare results to ground truth<br/>(script)"]
  end
  DR -- "R dirty text" --> EV
  EV -- "calls match path" --> UI
  DR -- "R ground truth" --> EV
  SA -- "R decision, master_id" --> EV
  EV -- "W" --> ER
  EV -- "W" --> ERES
```

---

## 11. Verification provider

| Provider | Role | Free tier | Notes |
|---|---|---|---|
| **Geoapify Geocoding** | **v0.1 default (`VERIFICATION_PROVIDER=geoapify`)** (D-014) | 3,000 credits/day, 1 credit per request ([pricing](https://www.geoapify.com/pricing/)) | Geocoder, not a postal validator. Returns `rank.confidence`, `rank.confidence_city_level`, `rank.confidence_street_level`, `rank.confidence_building_level` and `rank.match_type`. Attribution required on the free plan |
| Google Address Validation | Documented future option only, not built in v0.1 (D-015) | 5,000 requests/month, then $17.00 per 1,000 ([pricing](https://developers.google.com/maps/billing-and-pricing/pricing)) | Needs billing on a Google Cloud project ([billing](https://developers.google.com/maps/documentation/address-validation/usage-and-billing)) |

Geoapify `rank.match_type` values: `full_match`, `inner_part`, `match_by_building`, `match_by_street`, `match_by_postcode`, `match_by_city_or_disrict`, `match_by_country_or_state`. `rank.confidence_building_level` is 0 to 1 and "evaluates if the building position is correct" ([Geoapify forward geocoding](https://apidocs.geoapify.com/docs/geocoding/forward-geocoding/)). v0.1.3 counts `inner_part` as building level when the house number matches and that confidence is at least 0.9 (D-020).

Other vendors looked at earlier (Geocodio, Smarty, Canada Post AddressComplete) are not part of v0.1. Geocodio returns only the FSA for Canadian addresses unless the input had a full postal code.

---

## 12. Environment variables (names only)

| Name | Set by | Purpose |
|---|---|---|
| `DATABASE_URL` | Neon Marketplace integration (pooled) | App queries |
| `DATABASE_URL_UNPOOLED` | Neon Marketplace integration (direct) | Migrations and seed `COPY` ([Neon Vercel integration](https://neon.com/docs/guides/vercel-managed-integration)) |
| `GEOAPIFY_API_KEY` | Josh, pasted into Vercel | Geoapify Geocoding API. Read only on the server. Never logged or rendered |
| `VERIFICATION_PROVIDER` | Config | `geoapify` when unset. Any other name is not called in v0.1 |
| `VERIFICATION_DAILY_BUDGET` | Config | Daily Geoapify cap. Default `2000`. `3000` or more, or an invalid value, falls back to `2000` |
| `VERIFICATION_STREET_THRESHOLD` | Optional config | Street-name similarity required for a verified result. Default `0.6` |
| `APP_PASSWORD` | Josh | Shared password for the UI (D-011) |
| `MATCH_STRONG_THRESHOLD` | Optional config | Strong band starts at this score. Default `0.90` |
| `MATCH_MIDDLE_THRESHOLD` | Optional config | Middle band starts at this score. Default `0.70` |
| `MATCH_WEIGHT_STREET_NUMBER` | Optional config | Default `0.30` |
| `MATCH_WEIGHT_STREET_NAME` | Optional config | Default `0.30` |
| `MATCH_WEIGHT_POSTAL_CODE` | Optional config | Default `0.15` |
| `MATCH_WEIGHT_UNIT` | Optional config | Default `0.10` |
| `MATCH_WEIGHT_STREET_TYPE` | Optional config | Default `0.05` |
| `MATCH_WEIGHT_DIRECTION` | Optional config | Default `0.05` |
| `MATCH_WEIGHT_CITY` | Optional config | Default `0.05` |
| `VERIFICATION_MODE` | Optional config | Default `stub`. `live` calls Geoapify only when `GEOAPIFY_API_KEY` is set; otherwise the path stays stubbed |

**Josh does himself:**
1. Create the Neon integration from the Vercel Marketplace on the new Vercel project (injects the two database URLs).
2. Create a free Geoapify account and API key, and paste the key into the Vercel project as `GEOAPIFY_API_KEY`. Set `VERIFICATION_MODE=live` when that key should be used. Leave the mode unset to stay on the stub.
3. Choose and paste `APP_PASSWORD`.
4. Merge each PR.

**Agents do everything else:** create the repo and Vercel project, write code and migrations, run the seed, generator and evaluation scripts from the bot computer, and open PRs.

---

## 13. Decisions

Full log: `docs/decisions.md`. Josh's December 10 and 11, 2026 decisions:

| ID | Decision |
|---|---|
| D-005 | Seed a subset of each city, not whole cities |
| D-006 | The 13 postal areas are approved |
| D-010 | A rejected review goes to verification, not straight to a new master |
| D-011 | One shared password for app access |
| D-012 | Generated dirty test data with ground truth and evaluation |
| D-013 | This is v0.1, and changes are expected |
| D-014 | Geoapify is the v0.1 verification provider |
| D-020 | `inner_part` counts as building level when the house number matches and building confidence is at least 0.9 |
| D-021 | Protected `GET /api/health` proves Neon, masters, the Geoapify key, today's budget, mode, and version. No Geoapify call and no `?deep=1` in v0.1.4 |

## 14. Open questions for Josh

1. Confirm the US source choice (D-007: NYC, LA County and Cook County datasets instead of NAD). It is Chief of Staff's recommendation and Josh has not confirmed it.
2. Confirm the repo layout: one `docs/SPEC.md` instead of the desk's `docs/spec/README.md` plus area files.

The building-level reading in VER-002 was checked against a live Geoapify response on December 11, 2026 and widened in D-020. The daily budget default stays 2,000.
