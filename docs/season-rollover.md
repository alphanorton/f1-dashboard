# Season rollover checklist

What to update when a new Formula 1 season starts (e.g. 2027). Items marked
**automatic** already follow the calendar year or the bundled calendar and
need no edit; everything else is a manual step. Do not invent data for the
new season: anything not yet published stays absent/provisional and labelled
as such.

## Automatic (no edit needed)

- **Tyre Strategy season list** (`src/lib/tyreStrategyApi.ts`): `YEARS` runs
  from the current calendar year down to 2023 (OpenF1 history start).
- **Lap Telemetry season list** (`src/components/telemetry/telemetryHelpers.ts`):
  same derivation; if the new season has no finished sessions yet, the page
  steps back a year on its own.
- **OpenF1 snapshots** (`tools/build-openf1-snapshots.mjs`,
  `.github/workflows/sync-openf1.yml`): `--current` reads the season from
  `public/data/calendar.json`, so once the new calendar lands, post-race
  syncs build `public/data/openf1/<season>/` incrementally. A first build
  for a new season is just the weekends held so far.
- **Pit-stop snapshots** (`tools/build-pitstop-snapshots.mjs`): seasons are
  derived from the bundled calendars the same way.
- **Team colours fallback** (`src/lib/teamColors.ts`): `getTeamColor(team,
  2027)` uses the most recent earlier palette until a 2027 palette is added,
  so the new season renders in last year's colours rather than grey.
- **Race start times fallback** (`src/lib/raceStartTimes.ts`):
  `getRaceStartTime(race, 2027)` uses the most recent earlier table and
  marks the result `provisional`; the dashboard labels it
  "provisional, based on \<year\>".
- **Detailed per-race datasets** (`audit-data.cjs`): pairs named
  `results_<season>_r<officialRound>.json` +
  `tyre_stints_<season>_r<officialRound>.json` are discovered and audited
  automatically. Historical files keep their names (e.g. `*_2026_r16.*`);
  do not rename them.
- **Tyre presets** (`public/data/tyres/index.json`): presets are discovered
  from the index; add new files with `node tyre-preset.cjs` (see its
  `--help`). Hand-verified presets take precedence over OpenF1 snapshots.

## Manual steps for the new season

1. **Calendar**: archive the finished season to
   `public/data/seasons/<year>.json`, then put the new season in
   `public/data/calendar.json` (`season`, races, sprint flags, cancelled
   slots with `officialRound` mapping where needed). This drives the
   snapshot syncs above.
2. **Supported seasons**: add the year to `SUPPORTED_SEASONS` and move
   `DEFAULT_SEASON` in `src/lib/jolpicaNormalize.ts`. Check the places that
   still treat the current season specially (search for the old year):
   `src/lib/seasonData.ts` (current-season bundle), `src/lib/seo.ts`
   (`CURRENT_SEASON`, season-range copy), `tools/prerender-seo.mjs` (titles),
   `src/pages/Settings.tsx` and profile pages (season-range copy),
   `src/lib/raceWeekend.ts` / page links that omit `?season=` for the
   current season.
3. **Team colours**: add the new palette to `TEAM_COLORS_BY_SEASON` (and
   text overrides if a livery colour is too dark for text) in
   `src/lib/teamColors.ts`, then bump `CURRENT_TEAM_COLOR_SEASON`. Add
   renamed/new teams to the palette; keep old names in
   `HISTORICAL_TEAM_COLORS` so archive seasons still colour correctly.
4. **Race start times**: when the FIA publishes lights-out times, add the
   table to `RACE_START_TIMES_BY_SEASON` in `src/lib/raceStartTimes.ts`.
   Until then the provisional fallback above applies. Watch for races held
   at a substitute circuit (match on circuit/locality, not just GP name —
   see the Sepang entry).
5. **Tyre allocations**: Pirelli nominations are bundled per season
   (`src/lib/tyreAllocations2026.ts` is 2026-only). Add the new season's
   file/data and update the gating in `src/pages/TireStrategy.tsx` and
   `src/components/tyres/TyreAllocationsDrawer.tsx`; until then the new
   season correctly shows no allocation card.
6. **Reference data**: refresh `public/data/drivers.json`,
   `public/data/constructors.json`, `public/data/standings.json`,
   `public/data/results.json` for the new grid, and create
   `public/data/fastest_laps_<season>.json` (the audit reads it by calendar
   season). Driver numbers: extend `DRIVER_NUMBERS_BY_SEASON` /
   `CURRENT_NUMBER_SEASON` in `src/lib/points.ts` if numbers change.
7. **Images**: new driver headshots (`public/headshots/`, licence notes in
   `src/lib/driverHeadshots.ts` — the 2026-kit portraits are only shown for
   2026), team logos (`public/logos/teams/`), champion images
   (`src/lib/championImages.ts`, only once champions are decided), circuit
   photos (`src/lib/circuitPhotos.ts`, keyed by round for 2026), and
   `public/data/world-tour-locations-<season>.json` plus its callers.
8. **Corner telemetry**: `tools/sync-corner-telemetry.mjs` and
   `public/data/corner_telemetry_2026.json` are season-specific; regenerate
   for the new season once qualifying sessions exist.
9. **Audit expectations**: `audit-data.cjs` derives the detailed-dataset
   pairs and fastest-laps file from the calendar season, but grid-size
   assertions (drivers/constructors counts) follow the bundled reference
   data — update them if the grid size changes.
10. **Verify**: `npm run typecheck && npm run lint && npm test && npm run build`,
    then check the live deploy (season selector, Tyres, Telemetry, next-race
    countdown) before calling the rollover done.

## Notes

- Free data only: OpenF1 historical (2023+), Jolpica, Open-Meteo/MET Norway.
  No paid API is required for any step above.
- Static-first: bundle as much as possible in `public/data/` and let the
  scheduled sync workflows append new results after races; runtime API calls
  are refresh/fallback only.
