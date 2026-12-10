# Address MDM

A master address register for 13 approved postal areas in Canada and the United States. Version 0.1.0 is the foundation: a Next.js app, a shared-password gate, the Postgres schema, and the one-time seed. Matching, review, verification, and evaluation come in later releases.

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

Open the site, enter `APP_PASSWORD`, and search the master list. The footer shows the release.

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
| `GEOAPIFY_API_KEY` | Josh, in v0.1.2 | Not read in v0.1.0 |
| `VERIFICATION_PROVIDER` | Config, in v0.1.2 | Not read in v0.1.0 |
| `VERIFICATION_DAILY_BUDGET` | Config, in v0.1.2 | Not read in v0.1.0 |

## What Josh does

1. Add Neon from the Vercel Marketplace on a new Vercel project. That injects `DATABASE_URL` and `DATABASE_URL_UNPOOLED`.
2. Connect that Vercel project to this Origin repo.
3. Set `APP_PASSWORD` on the Vercel project.
4. Merge each pull request.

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
- `docs/requirements.yaml` — requirement index
- `AGENTS.md` — builder rules
- `CHANGELOG.md` — releases
