# F1 Dashboard (2020–2026)

[![Live dashboard](https://img.shields.io/badge/Live%20dashboard-Open-DC0000?style=for-the-badge)](https://f1-dashboard-taupe.vercel.app/)
[![Dashboard CI](https://github.com/alphanorton/f1-dashboard/actions/workflows/ci.yml/badge.svg)](https://github.com/alphanorton/f1-dashboard/actions/workflows/ci.yml)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind-3-06B6D4?logo=tailwindcss&logoColor=white)

![F1 Dashboard preview](public/og-image.png)

An interactive **multi-season Formula 1 analytics dashboard** covering **2020–2026**: race calendars, championship standings, **Season vs Season comparisons**, head-to-head driver & constructor telemetry, shareable 1080×1350 social cards, circuit maps, fastest laps, and OpenF1 tyre strategy.

## Key Features

- **Global Multi-Season Switcher (2020–2026)**: Switch between the bundled 2026 season snapshot and historical 2020–2025 archives (cached in `localStorage` and shareable via `?season=YYYY`).
- **Season Comparison Engine**: Compare any two Formula 1 seasons side by side (`/standings?tab=seasons&a=2026&b=2021`) with normalized 0%–100% title-fight trajectories, lead-over-P2 charts, parity metrics, and classic rivalry presets.
- **Driver & Constructor Analytics**: Bar chart race, championship progression, teammate battles, qualifying/race head-to-head breakdowns, and URL-shareable comparisons (`?d1=ANT&d2=RUS`).
- **1080×1350 Social Share Cards**: Export custom champion cards, season-vs-season cards, and driver head-to-head graphics directly to PNG or Web Share.
- **Circuit Maps & World Tour Globe**: Track layouts, DRS/sector highlights, corner telemetry, and Singapore 2026 deep-dive.
- **OpenF1 Tyre Strategy & Lap Telemetry**: Compound timelines, pit windows, and lap/sector comparisons (`2023–2026`).
- **Zero-dependency Unit Tests & Automated Sync**: Built-in Node test suite (`npm test`) plus GitHub Actions workflows for data auditing and Jolpica result synchronization.

## Run locally

**Requirements:** Node.js 22 or newer and npm. An internet connection is needed to install packages and retrieve historical Jolpica / live OpenF1 API data.

```bash
npm ci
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
| `/standings` | Drivers, Constructors, Bar Chart Race, Teammates, Driver/Team Comparison, and **Season Comparison** |
| `/track-map` | Interactive circuit maps and World Tour Globe |
| `/tyres` | OpenF1 tyre stint and strategy analysis (`2023–2026`) |
| `/fastest-laps` | Verified fastest lap records and constructor benchmarks |
| `/telemetry` | Lap time traces and corner speed comparison (`2023–2026`) |
| `/singapore-2026` | Singapore 2026 Grand Prix deep-dive analysis |
| `/settings` | Motion preferences, cached season bundles, and data sync controls |

## Project checks

```bash
npm run typecheck
npm test
npm run build
npm run audit
```

## Data sources

- [Jolpica F1 API](https://github.com/jolpica/jolpica-f1) for historical 2021–2025 schedules, race/sprint results, standings, qualifying, and fastest laps
- [OpenF1](https://openf1.org/) for live session, tyre stint, and lap telemetry data (`2023–2026`)
- Bundled JSON snapshots in `public/data/` for the 2026 season and circuit assets

## GitHub & Community Growth Guide

To maximize discoverability among global Formula 1 fans and open-source developers:

- **Recommended GitHub Repository Topics**:
  `formula1`, `f1`, `motorsport`, `f1-telemetry`, `openf1`, `ergast`, `react`, `typescript`, `tailwindcss`, `recharts`, `data-visualization`, `sports-analytics`
- **Launch & Distribution Channels**:
  1. **Reddit (`r/formula1`, `r/F1Technical`, `r/dataisbeautiful`)**: Share exported `1080×1350` season comparison cards (`2026 vs 2021` or `ANT vs RUS`) with a direct deep link to the interactive dashboard.
  2. **Show HN & Product Hunt**: Highlight the zero-backend architecture combining static 2026 snapshots with live OpenF1 telemetry and paginated Jolpica season archives.
  3. **GitHub Awesome Lists**: Submit PRs to `awesome-f1` / Formula 1 developer resource lists with a concise screenshot and live demo link.
