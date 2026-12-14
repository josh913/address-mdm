# Address MDM

Address MDM is a master address register for 13 postal areas in Canada and the United States. It is a Next.js application on Postgres (Neon), deployed on Vercel. An incoming address is normalized, scored against the register, and either linked, queued for review, or checked with Geoapify before a new master can be created.

The register covers eight Canadian forward sortation areas (Toronto M5C, M4A, M1X, and M8X; Richmond Hill L4E; Montreal H2H and H3Y; Vancouver V6C) and five US ZIP codes (New York City 11354 and 11102; Los Angeles 90028 and 91401; Chicago 60614). Release notes are in `CHANGELOG.md`.

## How it works

The match path is `matchAddress` in `src/lib/match/pipeline.ts`.

1. The raw string is trimmed, uppercased, and split into tokens. Leading noise such as "ATTN" is dropped. A postal code, province or state, and city are taken from the end of the line. Cities are mapped through the `city_alias` table. Street types, directions, and unit markers are mapped through the `abbreviation` table.
2. Active masters are blocked in order: exact postal code, then the Canadian FSA when the full code misses, then the canonical city, then the province or state with the same street number and a trigram match on the street name. Street names use Postgres trigram similarity. Street number, postal code, unit, street type, direction, and city are scored as separate components and combined with weights. The defaults are street number 0.30, street name 0.30, postal code 0.15, unit 0.10, street type 0.05, direction 0.05, and city 0.05. A missing postal code, or a full code that shares only the first three characters, scores 0.5. An input that is only the FSA or ZIP5 and does not contradict the master scores 0.6.
3. The top score falls into a band. At or above 0.90 the address is linked. At least 0.70 and below 0.90 is a middle-band match, and a row is opened on the review queue. Below 0.70 is a no-match. A strong score is pulled into the review queue when both sides have a unit and they differ, or when the input has no unit and the suggested master has a unit or more than one unit is on file for that street.
4. A no-match is the verification path. The default mode is a stub: nothing is sent to Geoapify and no master is created. With `VERIFICATION_MODE=live` and `GEOAPIFY_API_KEY` set, Geoapify is called when today's call count is under the daily cap (default 2,000, counted on the UTC day). A result is linked to an existing master or stored as a new one only when it is building-level: `full_match` or `match_by_building` at building confidence 1, or `inner_part` at building confidence of at least 0.9, and the house number and street agree (street similarity default 0.6). Anything else stays unresolved. At the cap the address is marked "verification skipped (budget)" and waits on the review queue.

```mermaid
flowchart TD
  raw[Raw address] --> parse[Normalize and tokenize]
  parse --> lexicon[Abbreviation and city-alias tables]
  lexicon --> score[Block candidates and score components]
  score --> band{Band}
  band -->|Strong| link[Link to the master]
  band -->|Middle| review[Review queue]
  band -->|Low| verify{Live Geoapify under the daily cap?}
  verify -->|Building confirmed| master[Link or create a master]
  verify -->|Not confirmed| unresolved[Leave unresolved]
  verify -->|Cap reached| review
  verify -->|Stub mode| unresolved
```

After sign-in, the app searches the master list, tries one address, works the review queue, uploads a CSV of up to 500 addresses, and shows register counts plus today's verification calls. Stats can re-check stored not-found responses against the building-level rules without a new Geoapify call. The footer shows the release, plus "Powered by Geoapify" and "© OpenStreetMap contributors".

`GET /api/health` reports the database, the master count, whether the Geoapify key is set (never the key), today's budget, the verification mode, and the app version. Send the session cookie, or `Authorization: Bearer` with `APP_PASSWORD`. It does not call Geoapify.

## Evaluation

The harness builds a repeatable dirty batch from the seeded masters and scores the matcher in stub mode. It does not call Geoapify and it does not create masters. `npm run generate:dirty` writes the batch (default seed `20261210`, default volume 1,000, allowed range 500 to 2,000). `npm run evaluate` runs every record through the match path and writes a JSON report and a Markdown report. Options and the baseline protocol are in `docs/eval/README.md`.

```bash
npm run generate:dirty -- --seed 20261210 --volume 1000 --batch-name dirty_v1
npm run evaluate -- --batch dirty_v1 --strong 0.90 --middle 0.70 --label my-run
```

The committed scorecard for this release is `docs/eval/v0.1.5-pr2.md` (seed `20261210`, batch `dirty_v1`, 1,000 records, strong 0.90, middle 0.70): 540 correct auto-links, 4 wrong auto-links, strong-band precision 99.3%, and a review-band rate of 34.5%. The v0.1.4 matcher on the same batch is `docs/eval/baseline-v0.1.4.md`: 500 correct auto-links, 4 wrong auto-links, strong-band precision 99.2%, and a review-band rate of 38.3%.

## Requirements

- Node.js 22 or newer
- Postgres 16 or newer for local work. Deployment uses Neon Postgres from the Vercel Marketplace.

## Setup

```bash
npm install
```

Copy the env names into a local file. Do not commit values.

```bash
cp .env.example .env.local
```

Set the variables in `.env.local` for local development, or in the Vercel project for deployment. The app reads `DATABASE_URL`. Migrations and the seed read `DATABASE_URL_UNPOOLED`. For a local database, set both names to the same URL.

Apply the schema, then load the sample:

```bash
npm run migrate
npm run seed
```

`npm run migrate` applies the SQL files in `db/migrations` in order. `npm run seed` reads `data/seed/all_sample.csv` (89,513 data rows), skips rows with no street number or street name, drops duplicates on `(unit, match_key)`, and stores 87,476 unit-level masters (`docs/SPEC.md`). It loads with `COPY`, then loads `city_alias` and `abbreviation`. A later run upserts those rows.

To rebuild the sample from the raw sources instead of the committed file:

```bash
npm run seed -- --from-raw
```

That downloads the StatCan National Address Register (June 2026), NYC AddressPoint, LA County CAMS, and Cook County address points, filters them to the 13 postal areas, writes `.seed/all_sample.from-raw.csv`, and loads that file. It runs on a local machine, not on Vercel. The NAR zip is about 1.67 GB.

Start the app:

```bash
npm run dev
```

Open the site and sign in with `APP_PASSWORD`. Verification stays stubbed unless `VERIFICATION_MODE=live` and `GEOAPIFY_API_KEY` are both set.

Other checks:

```bash
npm test
npm run build
```

## Environment variables

Names only. Values stay out of the repo, the logs, and the pages.

| Name | Source | Used for |
|---|---|---|
| `DATABASE_URL` | Neon Marketplace integration (pooled) | App queries |
| `DATABASE_URL_UNPOOLED` | Neon Marketplace integration (direct) | Migrations and the seed `COPY` |
| `APP_PASSWORD` | Project setting | Shared password for every page and API route |
| `GEOAPIFY_API_KEY` | Project setting | Geoapify key. Server-side only. Never commit it |
| `VERIFICATION_PROVIDER` | Config | Default `geoapify`. Other names are not called in v0.1 |
| `VERIFICATION_DAILY_BUDGET` | Config | Default `2000`. `3000` or more falls back to `2000` |
| `VERIFICATION_STREET_THRESHOLD` | Optional | Default `0.6` |
| `MATCH_STRONG_THRESHOLD` | Optional | Default `0.90` |
| `MATCH_MIDDLE_THRESHOLD` | Optional | Default `0.70` |
| `MATCH_WEIGHT_STREET_NUMBER` | Optional | Default `0.30` |
| `MATCH_WEIGHT_STREET_NAME` | Optional | Default `0.30` |
| `MATCH_WEIGHT_POSTAL_CODE` | Optional | Default `0.15` |
| `MATCH_WEIGHT_UNIT` | Optional | Default `0.10` |
| `MATCH_WEIGHT_STREET_TYPE` | Optional | Default `0.05` |
| `MATCH_WEIGHT_DIRECTION` | Optional | Default `0.05` |
| `MATCH_WEIGHT_CITY` | Optional | Default `0.05` |
| `VERIFICATION_MODE` | Optional | Default `stub`. `live` calls Geoapify only when the key is set |

## Deploying

1. Connect a Vercel project to this repository.
2. Add Neon from the Vercel Marketplace. That injects `DATABASE_URL` and `DATABASE_URL_UNPOOLED`.
3. Set `APP_PASSWORD` on the Vercel project. For live verification, set `GEOAPIFY_API_KEY` and `VERIFICATION_MODE=live`. Leave the mode unset to stay on the stub.
4. From a machine that has `DATABASE_URL_UNPOOLED`, run `npm run migrate` and `npm run seed`. The seed is not part of the Vercel deploy.

## Source attribution

Seed rows record `seed_source` as one of:

- `statcan_nar_2026_06` — Statistics Canada, National Address Register, June 2026. [Statistics Canada Open Licence](https://www.statcan.gc.ca/en/terms-conditions/open-licence). Attribution is required.
- `nyc_addresspoint` — NYC Open Data, AddressPoint. NYC Admin Code § 23-502: no licence requirement or restrictions on use.
- `lacounty_cams` — LA County CAMS address points. The OpenAddresses source record lists LA County terms that allow copy, adapt, and commercial use.
- `cook_county_address_points` — Cook County address points. Public download. An explicit licence is not stated on the dataset page.

The committed sample is `data/seed/all_sample.csv` (89,513 data rows). City aliases and street abbreviations are the curated files `data/seed/city_alias.csv` and `data/seed/abbreviation.csv` (Canada Post addressing guidelines, section 5, and USPS Publication 28 Appendices C1 and C2). Where those two lists abbreviate one English word differently, the table stores the Canada Post form and the seed uses the USPS form for US rows.

## Docs

- `docs/SPEC.md` — requirements and release plan
- `docs/SCHEMA.md` — Postgres DDL
- `docs/decisions.md` — decision log
- `docs/eval/README.md` — dirty-data generator, evaluation commands, and baseline protocol
- `docs/requirements.yaml` — requirement index
- `AGENTS.md` — contributor rules
- `CHANGELOG.md` — releases
