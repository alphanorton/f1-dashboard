# F1 Dashboard 2026

[![Live dashboard](https://img.shields.io/badge/Live%20dashboard-Open-DC0000?style=for-the-badge)](https://f1-dashboard-taupe.vercel.app/)
[![Dashboard CI](https://github.com/alphanorton/f1-dashboard/actions/workflows/ci.yml/badge.svg)](https://github.com/alphanorton/f1-dashboard/actions/workflows/ci.yml)

![F1 Dashboard preview](public/og-image.png)

A Formula 1 season dashboard for race weekends, championship standings, driver and team comparisons, circuit maps, fastest laps, and tyre strategy.

## Features

- Season overview and Grand Prix calendar
- Driver and constructor standings, teammate battles, driver comparisons, and team comparisons
- Circuit maps and a dedicated Singapore 2026 page
- Fastest lap records and tyre stint analysis
- Bundled season data with automated result synchronization

## Run locally

**Requirements:** Node.js 22 or newer and npm. An internet connection is needed to install packages and retrieve live API data.

### Windows

1. Download the project with **Code → Download ZIP** and extract the full folder.
2. Double-click `start.bat`.
3. Keep the terminal window open while using the dashboard. It builds the app and opens the local site, normally at `http://127.0.0.1:3001`.

### Any supported operating system

```bash
npm ci
npm run dev
```

Open the address Vite prints in the terminal. The default is `http://127.0.0.1:3132`.

To run a production build locally:

```bash
npm run build
npm run preview -- --host 127.0.0.1 --port 3001
```

## Pages

| Route | What it contains |
| --- | --- |
| `/` | Season overview, key standings, and recent results |
| `/grand-prix` | Race calendar and weekend information |
| `/standings` | Drivers, constructors, teammate battles, Driver Comparison, and Team Comparison |
| `/track-map` | Circuit maps |
| `/tyres` | Tyre stint and strategy analysis |
| `/fastest-laps` | Fastest lap records |
| `/singapore-2026` | Singapore Grand Prix analysis |
| `/settings` | Dashboard preferences |

## Data and updates

- Season snapshots are stored in `public/data/`, so the app can show its bundled data without a live results API.
- The tyre strategy page uses OpenF1 data for session and stint details. Live API information needs an internet connection.
- The scheduled GitHub Actions workflow checks Jolpica for new race results. A separate workflow can add a race submitted through `inbox/race.txt`.
- Both result workflows validate incoming data before committing updates. See [the race update guide](inbox/README.md) for the manual submission steps and [the result sync workflow](.github/workflows/sync-results.yml).

## Project checks

These checks run automatically for pushes to `main` and pull requests:

```bash
npm run typecheck
npm test
npm run build
```

The data consistency check can also be run on its own:

```bash
npm run audit
```

## Data sources

- [OpenF1](https://openf1.org/) for live session and tyre stint data
- [Jolpica](https://github.com/jolpica/jolpica-f1) for scheduled result synchronization
- Bundled JSON files in `public/data/` for season snapshots
- F1 media assets and local circuit resources for track maps
