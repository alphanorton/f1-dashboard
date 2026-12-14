# Canva redesign implementation log

This log tracks implementation of the 12-page Canva reference design in the isolated `F1dashlab` repository.

## Guardrails
- Work only on `feature/canva-design-system` in `alphanorton/F1dashlab`.
- Do not change the original `f1-dashboard` repository or its Vercel production project.
- Preserve routes, live season data, API behaviour, calculations, charts, existing useful motion and accessibility.
- Treat Canva sample names, dates, lap times and numbers as placeholders; never copy them into live UI.
- No public manual race-results editor, no heavy UI/3D dependencies, and no stock/copyright-uncleared F1 imagery.

## Completed

### Phase 01 — Liquid Glass foundation
Commit: `dd754680bfa8d1580bead59b6c0de72877602fd9`
- Added shared glass edge, hover, focus and motion tokens.
- Shortened existing glass/panel entrance animations.
- Added restrained hover and keyboard-focus treatments.
- Added reduced-motion handling.

### Phase 02 — Shared page surfaces
- Standardized the carbon canvas and graphite panel tokens.
- Applied consistent border, elevation and surface treatment to existing Home, Grand Prix and Standings cards.
- Refined race-calendar cards and standings surfaces without changing their data or table structure.
- Unified tab/filter/select focus treatment and mobile card radii.
- Kept transitions short and disabled the new transitions under reduced-motion preferences.

## Remaining implementation sequence
1. Home & season overview: responsive information hierarchy, next-race and recent-results presentation.
2. Grand Prix weekend: race hero, session navigation and classification presentation.
3. Standings & title fight: driver/constructor views, comparison and progression.
4. Strategy & performance: tyre stints, fastest laps and telemetry.
5. Circuits & exploration: globe, GP markers and circuit explorer.
6. Share, settings and access: export cards, settings and responsive/accessibility checks.

Each phase must be reviewed and committed separately. A successful Vercel preview is not, by itself, proof that every interaction or visual detail has been verified.


## Phase 03 — Strategy, telemetry, circuit and utility pages
- Added page-scoped visual treatments for Tyre Strategy, Lap Telemetry, Circuit Maps, Fastest Laps and Settings.
- Refined selector surfaces, data panels, table hover states, circuit corner rows, and focus visibility using the existing dark graphite / restrained racing-red / cool-glass palette.
- Added responsive radius adjustments and reduced-motion handling.
- Added semantic page wrapper classes only; no API calls, data models, route definitions, calculations, chart series, filters, settings behavior, or user-facing editing capabilities were changed.
- Validation for this phase: pending Vercel preview build.


## Completion pass — Home, Grand Prix, Standings, sharing and navigation
- Added page-scoped visual refinements to Home / Season Overview, Grand Prix, and Championship Standings while retaining existing data flows, race calculations, chart components, filters, and comparison tabs.
- Refined hero image scrims, championship tab surfaces, mobile navigation glass treatment, and desktop sidebar active-state treatment.
- Added a Share & Access section in Settings. It shares the current dashboard URL (including the selected route/season context) through the native share sheet where supported, otherwise copies the URL; it does not grant editing or account access.
- Kept race and championship visitor data read-only. No manual result-entry UI or write path was introduced.
- Final validation: pending Vercel preview build and browser review.
