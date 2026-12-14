# Canva redesign — Phase 03: structural visual overhaul

This phase moves beyond the earlier surface polish. It establishes a real type system (Inter UI, Orbitron display, Vazirmatn Persian), a redesigned application chrome, a stronger page-header hierarchy, updated dashboard hero/surfaces/tables/tabs, and responsive spacing.

## Scope and safety
- Repository: private `F1dashlab` only.
- Branch: `feature/full-canva-redesign`.
- Base: `feature/canva-design-system`.
- No production repository, production Vercel project, API contracts, race data, calculation logic, or public result-editing UI changed.
- No new npm dependency. Fonts are loaded from Google Fonts as in the existing app, with Inter added to the existing Orbitron/Vazirmatn request.

## Design rules
- Near-black carbon `#090C12`, graphite/navy surfaces, Racing Red `#E10500`, restrained telemetry turquoise `#00D2BE`.
- Inter for primary UI; Orbitron only for concise motorsport display/numeric accents; Vazirmatn for Persian.
- Liquid Glass is limited to chrome and selected surfaces; charts and data remain high-contrast.
- Mobile navigation, safe-area spacing, reduced motion and existing routes are preserved.

## Verification
Build, typecheck, lint, unit tests and browser-level visual review must be completed on the preview before merging.
