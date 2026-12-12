# Address MDM

A master address register for 13 approved postal areas in Canada and the United States. Version 0.1.5 adds the evaluation harness: a seeded dirty-data generator and `scripts/evaluate.ts`, which scores the matcher in stub mode (see `docs/eval/README.md`). Version 0.1.4 added a protected `GET /api/health` check for the database, master count, Geoapify key, and today's verification budget. Version 0.1.3 accepts a Geoapify `inner_part` result as building level when the house number matches, and can re-check stored not-found responses without a new Geoapify call. Version 0.1.2 added the review queue, Geoapify verification, batch CSV upload, and a stats page.

## Requirements

- Node.js 22 or newer
- A Postgres 16+ database for local work. On Vercel, Josh adds Neon from the Marketplace (see below).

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

`npm run seed` is the seed command. It reads `data/seed/all_sample.csv`, drops rows with no street number or street name, dedupes on `(unit, match_key)`, loads with `COPY`, then loads `city_alias` and `abbreviation`. Running it again does not change the master count.

To rebuild the sample from the raw sources instead of the committed file:

```bash
npm run seed -- --from-raw
```

That downloads the StatCan National Address Register (June 2026), NYC AddressPoint, LA County CAMS, and Cook County address points, filters them to the 13 postal areas, writes `.seed/all_sample.from-raw.csv`, and loads that file. It runs on your machine, not on Vercel. The NAR zip is about 1.67 GB.

Start the app:

```bash
npm run dev
```

Open the site, enter `APP_PASSWORD`, and search the master list or open Match to try one address. Review holds middle-band matches. Batch uploads a CSV of up to 500 addresses. Stats shows the register, today's verification calls, and a re-check for stored not-found results. The footer shows the release, plus "Powered by Geoapify" and "© OpenStreetMap contributors".

Verification stays stubbed unless `VERIFICATION_MODE=live` and `GEOAPIFY_API_KEY` are both set. A live check creates a master only when Geoapify confirms the building. The daily cap defaults to 2,000 calls. Past that cap, the address is marked "verification skipped (budget)" and waits in the review queue.

`GET /api/health` answers whether that setup is working. Send the session cookie, or `Authorization: Bearer` with `APP_PASSWORD`. The JSON reports the database, the master count, whether the Geoapify key is set (never the key itself), today's budget, the verification mode, and the app version. It does not call Geoapify.

Evaluation (run by the Chief of Staff, stub mode only, no Geoapify): `npm run generate:dirty` and `npm run evaluate`. The exact commands and the baseline protocol are in `docs/eval/README.md`.

Other checks:

```bash
npm test
npm run build
```

## Environment variables

Names only. Values stay out of the repo, the logs, and the pages.

| Name | Who sets it | Used for |
|---|---|---|
| `DATABASE_URL` | Neon Marketplace integration (pooled) | App queries |
| `DATABASE_URL_UNPOOLED` | Neon Marketplace integration (direct) | Migrations and the seed `COPY` |
| `APP_PASSWORD` | Josh | Shared password for every page and API route |
| `GEOAPIFY_API_KEY` | Josh, in Vercel | Geoapify key. Server-side only. Never commit it |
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

## What Josh does

1. Add Neon from the Vercel Marketplace on a new Vercel project. That injects `DATABASE_URL` and `DATABASE_URL_UNPOOLED`.
2. Connect that Vercel project to this Origin repo.
3. Set `APP_PASSWORD` on the Vercel project.
4. For live verification, create a free Geoapify key and set `GEOAPIFY_API_KEY`, then set `VERIFICATION_MODE=live`. Leave the mode unset to stay on the stub.
5. Merge each pull request.

v0.1.5 does not add a database migration. `npm run migrate` still applies `db/migrations/001_schema.sql` only.

The seed is not part of the Vercel deploy. After Neon is connected, run `npm run migrate` and `npm run seed` from a machine that has `DATABASE_URL_UNPOOLED`.

## Source attribution

Seed rows record `seed_source` as one of:

- `statcan_nar_2026_06` — Statistics Canada, National Address Register, June 2026. [Statistics Canada Open Licence](https://www.statcan.gc.ca/en/terms-conditions/open-licence). Attribution is required.
- `nyc_addresspoint` — NYC Open Data, AddressPoint. NYC Admin Code § 23-502: no licence requirement or restrictions on use.
- `lacounty_cams` — LA County CAMS address points. The OpenAddresses source record lists LA County terms that allow copy, adapt, and commercial use.
- `cook_county_address_points` — Cook County address points. Public download. An explicit licence is not stated on the dataset page.

The committed sample is `data/seed/all_sample.csv` (89,513 rows). City aliases and street abbreviations are the curated files `data/seed/city_alias.csv` and `data/seed/abbreviation.csv` (Canada Post addressing guidelines, section 5, and USPS Publication 28 Appendices C1 and C2). Where those two lists abbreviate one English word differently, the table stores the Canada Post form and the seed uses the USPS form for US rows (D-018).

## Docs

- `docs/SPEC.md` — requirements and release plan
- `docs/SCHEMA.md` — Postgres DDL
- `docs/decisions.md` — decision log
- `docs/eval/README.md` — dirty-data generator, evaluation commands and baseline protocol
- `docs/requirements.yaml` — requirement index
- `AGENTS.md` — builder rules
- `CHANGELOG.md` — releases
