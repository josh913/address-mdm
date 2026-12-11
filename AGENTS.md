# Address MDM learning app: builder rules

These rules apply to every cloud agent and every person who changes this repo. The spec is the source of truth for what the app does. Mirrors the Research Desk `AGENTS.md`.

## Before you write code

1. Read `docs/SPEC.md` and the part of `docs/SCHEMA.md` your change touches. Check `docs/decisions.md` so you don't bring back something that was removed (R-NN entries are not requirements).
2. Find the requirement IDs your change touches (for example `VER-002`). If none fit, you are adding a requirement.

## In every PR

- Cite the IDs the PR adds, changes or retires, in the title or the first lines of the description, e.g. `Changes: REV-002 · Adds: VER-002`.
- Update, in the same PR:
  - `docs/SPEC.md` (requirement text and acceptance line);
  - `docs/requirements.yaml` (`since_version` for new ones, `status`, `tests`, `decision`);
  - `docs/SCHEMA.md` if tables or columns change;
  - `docs/decisions.md` for any new decision or removal;
  - `CHANGELOG.md` under the release version;
  - `APP_VERSION` in `src/lib/version.ts`.
- Add or update automated tests for every new or changed requirement, and list them in `tests:`. A requirement that can only be checked by hand says so (e.g. `manual: screenshot`).
- A reported bug always gets a check: a failing test first (or a manual check with a screenshot), then the fix.
- Retire a requirement by setting `status: retired` with the version, never by deleting it. Add the removal to `docs/decisions.md`.

## Fixed decisions for v0.1

- Verification provider is Geoapify (`VERIFICATION_PROVIDER=geoapify`, D-014). Results below building-level confidence, or with a street or house-number mismatch, count as not found. `inner_part` counts as building level when the house number matches and building confidence is at least 0.9 (D-020). Show "Powered by Geoapify" and "© OpenStreetMap contributors" in the UI. Stay under 3,000 requests a day (`VERIFICATION_DAILY_BUDGET`, default 2,000; a setting of 3,000 or more falls back to 2,000). When the cap is reached, do not call Geoapify; mark the input "verification skipped (budget)" and open a review row. Re-checking a stored response does not call Geoapify and does not count against the budget.
- A rejected review goes to verification, never straight to a new master (D-010).
- One shared password (`APP_PASSWORD`, D-011).
- Never print secrets. Josh pastes `GEOAPIFY_API_KEY` and `APP_PASSWORD` into Vercel himself. Josh merges PRs.
