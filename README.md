# F1 Dashboard (2021–2026)

[![Production dashboard](https://img.shields.io/badge/Production%20dashboard-Open-DC0000?style=for-the-badge)](https://f1-dashboard-taupe.vercel.app/)
[![Dashboard CI](https://github.com/alphanorton/f1-dashboard/actions/workflows/ci.yml/badge.svg)](https://github.com/alphanorton/f1-dashboard/actions/workflows/ci.yml)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind-3-06B6D4?logo=tailwindcss&logoColor=white)

![F1 Dashboard preview](public/og-image.png)

An interactive **multi-season Formula 1 analytics dashboard** covering **2021–2026**: race calendars, championship standings, head-to-head driver & constructor telemetry, shareable 1080×1350 social cards, circuit maps, fastest laps, and OpenF1 tyre strategy.

## Demo

![F1 Dashboard demo](docs/demo-video.gif)

## Screenshots

| Overview | Standings & Progression | Interactive Track Map |
| --- | --- | --- |
| ![Dashboard Overview](docs/screenshots/dashboard.png) | ![Drivers Standings](docs/screenshots/standings.png) | ![Interactive Circuit Map](docs/screenshots/track-map.png) |
| Pit-Stop Analysis | Session Replay | Race Weekend Hub |
| ![Pit-Stop Analysis](docs/screenshots/pit-stops.png) | ![Session Replay](docs/screenshots/replay.png) | ![Race Weekend Hub](docs/screenshots/race-weekend.png) |

## What's new

- **Session Replay** (`/replay`): replay finished races, sprints, qualifying and practice sessions with a live-style timing tower, adjustable speed and seek. 2023+ sessions use timestamped OpenF1 data; earlier races fall back to lap-by-lap Jolpica data, clearly labelled on the page.
- **Race Weekend Hub** (`/grand-prix/:round`): one page per Grand Prix with the session schedule in your local time and circuit time, circuit weather, track facts and full weekend results.
- **Driver & Team Profiles** (`/drivers/:driverId`, `/teams/:teamId`): season stats, points progression and season-by-season history for every driver and team (2021–2026 dashboard seasons).
- **Pit-Stop Analysis** (`/pit-stops`): fastest stops, team pit-lane pace, stop distribution and time lost per driver and team, with a shareable social card. Durations are Jolpica pit-lane transit times, explained on the page. Every held race (2021–2026) loads instantly from a bundled snapshot — no live API dependency — with the API only as a refresh/fallback for newer rounds.
- **Calendar Subscription**: download the full season or a single weekend as an `.ics` file, or add individual sessions to Google Calendar.
- **CSV Export**: export standings, results, qualifying, fastest laps, pit-stop analysis and profile history to CSV with data-source attribution.

## Key Features

- **Global Multi-Season Switcher (2021–2026)**: Switch between the bundled 2026 season snapshot and historical 2021–2025 archives (cached in `localStorage` and shareable via `?season=YYYY`).
- **Driver & Constructor Analytics**: Bar chart race, championship progression, teammate battles, qualifying/race head-to-head breakdowns, and URL-shareable comparisons (`?d1=ANT&d2=RUS`).
- **1080×1350 Social Share Cards**: Export custom champion cards and driver head-to-head graphics directly to PNG or Web Share.
- **Circuit Maps & World Tour Globe**: Track layouts, DRS/sector highlights, and corner telemetry.
- **OpenF1 Tyre Strategy & Lap Telemetry**: Compound timelines, pit windows, race pace & tyre degradation, and lap/sector comparisons (`2023–2026`, post-session only). Finished sessions load from bundled per-weekend snapshots (`public/data/openf1/`) — stints, laps, and the default pair's best-lap telemetry presets — with the OpenF1 API only as a refresh/fallback for practice sessions, other drivers/laps, or races held since the last sync.
- **Unit & E2E Tests & Automated Sync**: Unit tests with Vitest (`npm test` / `npm run test:unit`), Playwright E2E coverage, plus GitHub Actions workflows that fetch new results/standings and pit stops from Jolpica after a race is held and commit them into the bundled JSON (see Data sources).

## Run locally

**Requirements:** Node.js 22 or newer and npm. An internet connection is needed to install packages and retrieve historical Jolpica / OpenF1 API data. The Live page uses the public Formula 1 timing feed (no account or paid API). OpenF1's free tier is restricted while a session is running, so tyre/telemetry pages are post-session analysis.

```bash
npm install
npm run dev
```

Open the local address printed by Vite in your terminal (port `3000` by default).

To build and preview production output:

```bash
npm run build
npm run preview -- --host 127.0.0.1 --port 3001
```

## Pages & Deep Links

| Route | What it contains |
| --- | --- |
| `/` | Multi-season overview, title fight hero, recent form, and standings preview |
| `/grand-prix` | Race calendar, sprint details, and Grand Prix weekend classifications |
| `/standings` | Drivers, Constructors, Bar Chart Race, Teammates, and Driver/Team Comparison |
| `/track-map` | Interactive circuit maps and World Tour Globe |
| `/tyres` | OpenF1 tyre stint, strategy, race-pace, and degradation analysis (`2023–2026`) |
| `/fastest-laps` | Fastest lap records and constructor benchmarks |
| `/telemetry` | Lap time traces and corner speed comparison (`2023–2026`) |
| `/settings` | Motion preferences, data sources & methodology, image credits, and cache controls |
| `/grand-prix/:round` | Race Weekend Hub: schedule, weather, circuit facts and weekend results |
| `/drivers/:driverId` · `/teams/:teamId` | Driver and team profiles with season history |
| `/pit-stops` | Pit-stop analysis: fastest stops, team pace and time lost |
| `/replay` | Session replay with a live-style timing tower |

## Project checks

```bash
npm run typecheck
npx eslint . --max-warnings=0
npm test
npm run build
npm run audit
```

## Data sources

- [Jolpica F1 API](https://github.com/jolpica/jolpica-f1) for 2021–2026 schedules, race/sprint results, standings, qualifying, fastest laps, and pit stops
- [OpenF1](https://openf1.org/) for historical (post-session) tyre stint, race-pace, and lap telemetry data (`2023–2026`, because its archive starts in 2023; free access is restricted while a session is running)
- [Open-Meteo](https://open-meteo.com/) (primary) and [MET Norway](https://api.met.no/) (fallback) for the circuit weather widget. It shows the **current** forecast at the circuit's location, not the race-weekend forecast. Track temperature and the tyre guidance are **model estimates**, not sensor readings, and MET Norway rain figures are derived from forecast precipitation rather than true probabilities. If both providers fail, the last good forecast (up to 24h old) is shown with an explicit stale label and its age
- Bundled JSON snapshots in `public/data/` are the primary source for held races: the 2026 season, historical 2021–2025 season archives, per-season pit-stop snapshots (`public/data/pitstops/`), per-weekend OpenF1 tyre/telemetry snapshots (`public/data/openf1/<season>/`, lazy-loaded per Grand Prix), and circuit assets. Pages load these first (instant, offline-safe once cached); live APIs are only a refresh/fallback for newer rounds, non-bundled OpenF1 sessions/laps, weather, and live timing

### Automated data refresh

Free GitHub Actions workflows (no secrets; Jolpica and OpenF1 are keyless) keep the bundled data current after a race is held, committing only when data actually changed and leaving the site untouched if the API fails:

- `sync-results.yml` polls Jolpica every 5 minutes on race-week days and applies a complete, validated classification (results, standings, fastest laps, calendar) via `tools/sync-results.py`, with a 24-hour corrections window and rollback on audit failure.
- `sync-pitstops.yml` runs every 6 hours Sun–Tue plus a Wednesday safety check, rebuilding the current season's pit-stop snapshot via `tools/build-pitstop-snapshots.mjs --current` (sequential, paced requests with retry/backoff; it skips the network entirely once the snapshot covers every held round and the latest race is over 48 hours old), validates coverage with the pit-stop tests, and commits only on change.
- `sync-openf1.yml` runs every 6 hours Sun–Tue plus a Wednesday safety check, updating the current season's OpenF1 snapshots via `tools/build-openf1-snapshots.mjs --current` (historical sessions only, sequential paced requests with retry/backoff, unchanged weekends reused so a post-race run fetches only the new weekend), validates with the snapshot/tyre/telemetry tests, and commits only on change.
- Historical season archives (`tools/build-season-snapshots.mjs`) remain manual, one-off rebuilds: completed seasons do not change. Season rollover steps are documented in `docs/season-rollover.md`.
- Driver/champion photos from Wikimedia Commons under their original licences; see `CREDITS.md` for the full per-image attribution list

## License

The source code in this repository is released under the [MIT License](LICENSE).

## Data & assets

The MIT License covers the source code only. It does not grant rights to third-party data, names, logos, photographs, or other assets used by this project.

- Historical race data is provided by the [Jolpica F1 API](https://github.com/jolpica/jolpica-f1). Jolpica data is available for non-commercial use under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/); attribution and share-alike terms apply to redistributed data. For commercial use, contact the Jolpica project.
- Live session, tyre, and telemetry data is provided by [OpenF1](https://openf1.org/). OpenF1 is intended for educational purposes, personal learning projects, research, and non-commercial fan engagement. For other uses, contact OpenF1 about appropriate licensing.
- Weather data is provided by [Open-Meteo](https://open-meteo.com/) and [MET Norway](https://api.met.no/) under their respective terms.
- Team and driver names, logos, photographs, and other Formula 1-related marks and assets (including files under public/logos/ and public/headshots/) belong to their respective owners and are not covered by this repository's MIT License.

If you plan to use this project commercially, obtain the necessary data and asset rights from the relevant providers and owners first.

## Disclaimer

This is an unofficial fan project. It is not associated with, endorsed by, or sponsored by Formula 1, the FIA, or any team or driver. F1, FORMULA ONE, FORMULA 1, FIA FORMULA ONE WORLD CHAMPIONSHIP, GRAND PRIX and related marks are trademarks of Formula One Licensing B.V. Team and driver names, logos, and photos belong to their respective owners.
