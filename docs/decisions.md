# Address MDM learning app: decision log

Each entry records what was decided, when, and which requirements it governs. Dates are ET. The ID scheme mirrors the Research Desk decision log (`docs/decisions.md` in josh-sheriff/research-desk): `D-NNN` for a decision and `R-NN` for a removal. IDs are never reused. Removals are **not** requirements.

## Decisions

| ID | Decision | When | Governs |
|---|---|---|---|
| D-001 | Learning app: a slimmed-down rebuild of the address MDM service Josh built at Altus Group, to test agentic coding. Own repo and Vercel project, separate from the Research Desk. | Dec 10, 2026, Josh | APP-001 |
| D-002 | Stack: Next.js front end and API routes on Vercel (Josh is on Vercel Pro). Database: Neon Postgres via the Vercel Marketplace with `pg_trgm` (plus `unaccent` and `fuzzystrmatch`). Not Vercel Blob. | Dec 10, 2026 | APP-001, DATA-001 |
| D-003 | Pipeline: normalize (Canada Post and USPS abbreviation lookups) → rule-based TypeScript tokenizer, no libpostal → layered candidate blocking (postal code / FSA, city alias, province-wide fallback) → weighted component score with city weighted low → three bands (strong link, middle review, low verification). | Dec 10, 2026 | PIPE-001 to PIPE-008 |
| D-004 | Countries: Canada and US. Cities: Toronto, Montreal, Vancouver, New York City, Los Angeles, Chicago, plus a small Richmond Hill, ON slice for the Oak Ridges alias test. | Dec 10, 2026, Josh | SEED-001 |
| D-005 | Seed a subset of each city, not whole cities. This is a testing exercise. | Dec 10, 2026, Josh | SEED-001 |
| D-006 | The 13 postal areas in SPEC §6.2 are approved (Toronto M5C, North York M4A, Scarborough M1X, Etobicoke M8X, Richmond Hill L4E, Montréal H2H, Westmount H3Y, Vancouver V6C, Queens 11354 and 11102, Los Angeles 90028 and 91401, Chicago 60614). | Dec 10, 2026, Josh | SEED-001, SEED-003 |
| D-007 | US seed sources are NYC Open Data AddressPoint, LA County CAMS and Cook County Address Points, not the USDOT NAD (one 8.48 GB Deflate64 national file; LA coverage unverified). Chief of Staff recommendation in the draft spec; not yet separately confirmed by Josh. | Dec 10, 2026 | SEED-002 |
| D-008 | Seed load runs as a one-time script on the bot computer that loads Neon with `COPY`, not in a Vercel Function. | Dec 10, 2026 | SEED-004 |
| D-009 | Neon Free plan for the sample (about 69 MB of a 1 GB limit). | Dec 10, 2026 | DATA-001 |
| D-010 | A rejected review goes to verification, not straight to a new master, because inputs can be fabricated (for example "123 Mickey Mouse St"). | Dec 10, 2026, Josh | REV-002, VER-004 |
| D-011 | One shared password for app access, like the Research Desk. | Dec 10, 2026, Josh | APP-002 |
| D-012 | A generated, repeatable dirty test data set with ground truth, plus an evaluation that reports precision and recall per band and per mutation type. | Dec 10, 2026, Josh | EVAL-001 to EVAL-004 |
| D-013 | This is v0.1, and changes are expected. Releases are numbered v0.1.0 to v0.1.3. | Dec 10, 2026, Josh | CHANGELOG.md |
| D-014 | Verification vendor for v0.1 is **Geoapify** (`VERIFICATION_PROVIDER=geoapify`). Free plan: 3,000 credits a day. Results below building-level confidence, or with a street or house-number mismatch, count as not found. Geoapify attribution is shown in the UI. Stay under 3,000 requests a day. v0.1.2 sets `VERIFICATION_DAILY_BUDGET` default to 2,000 (a setting of 3,000 or more falls back to 2,000). When that cap is reached, Geoapify is not called; a low-band input is marked "verification skipped (budget)" and placed in the review queue. The provider adapter stays so another provider can be added. The building-level reading was checked and widened in D-020. | Dec 10, 2026, Josh; budget default set in v0.1.2 | VER-001 to VER-006 |
| D-015 | Google Address Validation is a documented future option only, not built in v0.1. It needs billing enabled on a Google Cloud project. | Dec 10, 2026 | VER-006 |
| D-016 | Spec conventions follow the Research Desk: numbered requirement IDs with owner and given/when/then acceptance, a numbered decision log, version-numbered releases, and the builder updates the master spec and CHANGELOG in the same PR. | Dec 10, 2026 | APP-004 |
| D-017 | Ownership: Chief of Staff owns product, UI, data architecture, vendors, security and QA. Cloud-agent builders do the engineering. Josh merges PRs and pastes secrets. | Dec 10, 2026 (desk ownership rules) | All |
| D-018 | Where Canada Post and USPS abbreviate the same English word differently (COURT is CRT vs CT, LANE is LANE vs LN, TERRACE is TERR vs TER, PARKWAY is PKY vs PKWY, TRAIL is TRAIL vs TRL, GROVE is GROVE vs GRV), `abbreviation` stores one canonical because of UNIQUE (category, variant, language). The table stores the Canada Post canonical. The seed applies the USPS form when the row's country is US. | Dec 10, 2026 | SEED-005 |
| D-019 | v0.1.0 ships the Origin repo and the app. Josh creates the Vercel project, connects it to this repo, adds Neon from the Vercel Marketplace, and sets `APP_PASSWORD`. | Dec 10, 2026 | APP-001 |
| D-020 | The v0.1.2 proposed building-level reading was checked against a live Geoapify response for `1 Yonge St, Toronto, ON M5E 1E5` on December 11, 2026. Geoapify returned the right building with `match_type` `inner_part`, housenumber `1`, and building confidence 1, and v0.1.2 marked it not found. `inner_part` also counts as building level when the returned housenumber matches the input after normalization and building confidence is at least 0.9 (`rank.confidence_building_level`, or `rank.confidence` when that field is missing). If either fails, `inner_part` stays not found. `full_match` and `match_by_building` stay at `confidence_building_level` = 1. A master created from `inner_part` uses housenumber, street, city, state, postcode, and country, not the amenity name. `match_type` is recorded on the stored response. Not-found rows that already have a stored response can be re-assessed with these rules and no new Geoapify call, and that re-assess does not count against the daily budget. | Dec 11, 2026, Josh | VER-002, VER-003, VER-005 |
| D-021 | Add a protected `GET /api/health` for Address MDM that proves the app works by a positive read-back: Neon reachable with latency, masters count, Geoapify key configured, today's budget used and left, verification mode, and app version. It sits behind the app login or a bearer of the same APP_PASSWORD, makes no Geoapify call, and has no `?deep=1` option in v0.1.4. Status is ok, degraded or fail with HTTP 200 or 503. Shipped in v0.1.4. | Dec 11, 2026, Josh asked for the spec | APP-005, APP-006, APP-002, VER-005 |

## Removed (not requirements)

| ID | Removed | When |
|---|---|---|
| R-01 | Creating a new master directly from a rejected review item without verification (replaced by D-010). | Dec 10, 2026, Josh |
| R-02 | Google Address Validation as the v0.1 verification vendor (now a future option, D-015). | Dec 10, 2026, Josh |
