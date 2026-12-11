# Address MDM: health-check endpoint spec and backlog entry (v0.1.4)

- Status: **built in v0.1.4** (December 11, 2026). Spec drafted Fri Dec 11, 2026 (ET) after Josh asked for a health endpoint spec in the backlog ("Spec that out and include in backlog").
- Owner: Chief of Staff.
- IDs used: **APP-005** and **APP-006**, decision **D-021**. Confirmed on `main` after v0.1.3 (D-020): the highest IDs before this release were APP-004, UI-005, VER-006, EVAL-004 and D-020.
- Slot: **v0.1.4**, after v0.1.3. See "Backlog" below.
- Why: the Dec 11 v0.1.2 live test needed several manual steps (login, lookup, stats before and after, database reads) to learn whether Neon, the Geoapify key and the budget were working. A health endpoint answers that in one call, the same positive read-back lesson as the Research Desk Blob outage.
- Local copy note: `/workspace/address-mdm` is an early seed-script folder, not a clone, and `/workspace/mdm-app/docs` is a Dec 10 draft. This file was written against the repo's `main` docs. The v0.1.4 builder carried it into the repo (see the end).

## Backlog

The repo has no separate backlog file; the backlog is the release plan in `docs/SPEC.md` §2 plus the "Planned" sections at the top of `CHANGELOG.md`. Order as built:

| Release | Scope | IDs |
|---|---|---|
| v0.1.3 | Accept Geoapify `inner_part` at building level when the house number matches and building confidence is high; store and re-assess stored not-found responses without a new Geoapify call | VER-002 (changed), VER-003, VER-005, D-020 |
| **v0.1.4** | **Health-check endpoint `GET /api/health`** | **APP-005, APP-006, D-021** |
| v0.1.5 (planned) | Dirty-data generator and evaluation, first planned as v0.1.3 (D-012) | EVAL-001 to EVAL-004 |

v0.1.3 was taken by the `inner_part` fix, so the dirty-data generator and evaluation (EVAL-001 to EVAL-004) moved to v0.1.5. Chief of Staff owns the order.

## Requirements (in `docs/SPEC.md` §4.1, after APP-004)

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

- `problems` lists short reasons, e.g. `"Database unreachable: ECONNREFUSED"`, `"No masters: seed missing"`, `"Daily verification budget used up"`.

## Monitoring

- MDM has no scheduled routine today. No routine is added for this. Chief of Staff calls `/api/health` by hand after each MDM deploy, as the positive read-back, and checks that `app.version` matches the release and the database check is ok.
- A fail is reported to Josh in plain words with the failing check named.

## Tests (added in v0.1.4)

| Test | Checks |
|---|---|
| Rollup: all ok | `ok`, HTTP 200 |
| Rollup: zero masters, budget used up, or live without key | `degraded`, HTTP 200 |
| Rollup: database error or timeout | `fail`, HTTP 503 |
| Access | no session or bearer → 401 JSON; session → health body; bearer with APP_PASSWORD → health body; wrong bearer → 401 |
| Budget | used and left match the VER-005 count for the UTC day; the stats page shows the same used count |
| No Geoapify call | the fetch mock sees zero Geoapify requests during a health call |
| Read-only | row counts in `master_address`, `source_address` and `review_queue` are unchanged after a health call |
| No secrets | with dummy APP_PASSWORD, GEOAPIFY_API_KEY and DATABASE_URL values set, no response body or header contains any of them, including when the database check fails |
| No caching | response carries `private, no-store` |

Tests mock Geoapify and never call the live API.

## Decision (in `docs/decisions.md`)

| ID | Decision | When | Governs |
|---|---|---|---|
| D-021 | Add a protected `GET /api/health` for Address MDM that proves the app works by a positive read-back: Neon reachable with latency, masters count, Geoapify key configured, today's budget used and left, verification mode, and app version. It sits behind the app login or a bearer of the same APP_PASSWORD, makes no Geoapify call, and has no `?deep=1` option in v0.1.4. Status is ok, degraded or fail with HTTP 200 or 503. Shipped in v0.1.4. | Dec 11, 2026, Josh asked for the spec | APP-005, APP-006, APP-002, VER-005 |

## requirements.yaml entries (shipped in v0.1.4)

```yaml
- id: APP-005
  title: Health endpoint access and safety
  area: APP
  owner: Chief of Staff
  since_version: v0.1.4
  status: live
  priority: normal
  tests:
    - tests/app-005-health-access.test.ts
  decision: D-021
- id: APP-006
  title: Health checks and status rollup
  area: APP
  owner: Chief of Staff
  since_version: v0.1.4
  status: live
  priority: normal
  tests:
    - tests/app-006-health-checks.test.ts
    - tests/app-005-health-access.test.ts
  decision: D-021
```

The repo's shipped status is `live` (there is no `done` status).

## Carried into the repo

- APP-005 and APP-006 are in `docs/SPEC.md` §4.1, with a v0.1.4 row in the §2 release plan. EVAL-001 to EVAL-004 are planned for v0.1.5.
- The two entries are in `docs/requirements.yaml`. D-021 is in `docs/decisions.md`. v0.1.4 is in `CHANGELOG.md`.
- This file is `docs/builds/v0.1.4/health-endpoint-spec.md`.

## Out of scope

- External uptime services and dashboards.
- A health page or tile in the UI.
- A deep Geoapify check (`?deep=1`).
