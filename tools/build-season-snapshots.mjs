#!/usr/bin/env node
/**
 * Builds bundled season snapshots for completed seasons (2021-2025) so the
 * dashboard never depends on runtime Jolpica rate limits/latency for archive
 * seasons. Each snapshot is a complete SeasonBundle (calendar, final driver +
 * constructor standings, race + sprint results, fastest laps) plus a compact
 * qualifying classification, written to public/data/seasons/<year>.json and
 * lazy-loaded by src/lib/seasonData.ts only when that season is selected.
 *
 * Points progression is derived in-app from results, so no per-round
 * standings progression is stored.
 *
 * The bundle is produced with the app's own normalizers
 * (src/lib/jolpicaNormalize.ts + circuitSlug from src/lib/trackPaths.ts), so a
 * snapshot has exactly the shape the runtime Jolpica path would have built.
 * That requires Node >= 22.18 (built-in TypeScript type stripping).
 *
 * Usage:
 *   node tools/build-season-snapshots.mjs            # all of 2021-2025
 *   node tools/build-season-snapshots.mjs 2023 2025  # subset
 *   JOLPICA_BASE_URL=https://api.jolpi.ca/ergast/f1 node tools/build-season-snapshots.mjs
 *
 * Requests are strictly sequential and paced, with bounded retry/backoff on
 * 429/5xx/network errors (Retry-After honoured). A season whose data does not
 * validate against the known champions below is NOT written and the script
 * exits non-zero.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'public', 'data', 'seasons');
const BASE = (process.env.JOLPICA_BASE_URL ?? 'https://api.jolpi.ca/ergast/f1').replace(/\/$/, '');

const ALL_SEASONS = [2021, 2022, 2023, 2024, 2025];

/** Known final champions; the script fails loudly if upstream disagrees. */
const EXPECTED = {
  2021: { driverCode: 'VER', driverPoints: 395.5, constructor: 'Mercedes', constructorPoints: 613.5 },
  2022: { driverCode: 'VER', driverPoints: 454, constructor: 'Red Bull', constructorPoints: 759 },
  2023: { driverCode: 'VER', driverPoints: 575, constructor: 'Red Bull', constructorPoints: 860 },
  2024: { driverCode: 'VER', driverPoints: 437, constructor: 'McLaren', constructorPoints: 666 },
  2025: { driverCode: 'NOR', driverPoints: 423, constructor: 'McLaren', constructorPoints: 833 },
};

const MIN_GAP_MS = 650; // pace gently: Jolpica 429s under sustained bursts even below its nominal cap
const REQUEST_TIMEOUT_MS = 30_000;
const MAX_RETRIES = 5;

let lastRequestAt = 0;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchJson(pathAndQuery) {
  const url = `${BASE}${pathAndQuery}`;
  let lastError;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    const wait = lastRequestAt + MIN_GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequestAt = Date.now();
    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': 'f1-dashboard snapshot builder (one-off, paced)' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (res.ok) return await res.json();
      const retryable = res.status === 429 || res.status >= 500;
      lastError = new Error(`GET ${url} -> HTTP ${res.status}`);
      if (!retryable) throw lastError;
      const retryAfter = Number.parseInt(res.headers.get('retry-after') ?? '', 10);
      const backoff = Number.isFinite(retryAfter)
        ? Math.min(retryAfter * 1000, 30_000)
        : Math.min(1000 * 2 ** attempt, 16_000);
      console.warn(`  retry ${attempt + 1}/${MAX_RETRIES} after ${backoff}ms: ${lastError.message}`);
      await sleep(backoff);
    } catch (err) {
      if (err === lastError) throw err; // non-retryable HTTP error
      lastError = err;
      if (attempt === MAX_RETRIES) break;
      const backoff = Math.min(1000 * 2 ** attempt, 16_000);
      console.warn(`  retry ${attempt + 1}/${MAX_RETRIES} after ${backoff}ms: GET ${url} failed (${err.message})`);
      await sleep(backoff);
    }
  }
  throw new Error(`Giving up on ${url}: ${lastError?.message ?? 'unknown error'}`);
}

/** Fetches every page of a race-table endpoint, stepping by the applied limit. */
async function fetchAllRaces(basePath, pageSize = 1000) {
  const first = await fetchJson(`${basePath}?limit=${pageSize}&offset=0`);
  const races = [...(first.MRData?.RaceTable?.Races ?? [])];
  const total = Number.parseInt(first.MRData?.total ?? '0', 10);
  const applied = Number.parseInt(first.MRData?.limit ?? '', 10);
  const step = Number.isFinite(applied) && applied > 0 ? applied : pageSize;
  for (let offset = step; offset < total; offset += step) {
    const page = await fetchJson(`${basePath}?limit=${pageSize}&offset=${offset}`);
    races.push(...(page.MRData?.RaceTable?.Races ?? []));
  }
  // Merge paginated rows of the same race (results/qualifying can split a race).
  const byRound = new Map();
  for (const race of races) {
    const existing = byRound.get(race.round);
    if (!existing) {
      byRound.set(race.round, {
        ...race,
        Results: race.Results ? [...race.Results] : undefined,
        SprintResults: race.SprintResults ? [...race.SprintResults] : undefined,
        QualifyingResults: race.QualifyingResults ? [...race.QualifyingResults] : undefined,
      });
    } else {
      for (const key of ['Results', 'SprintResults', 'QualifyingResults']) {
        if (race[key]?.length) existing[key] = [...(existing[key] ?? []), ...race[key]];
      }
    }
  }
  return [...byRound.values()].sort((a, b) => Number(a.round) - Number(b.round));
}

/**
 * Compact qualifying classification (not part of SeasonBundle; consumed by
 * src/lib/snapshotQualifying.ts for the DriverComparison qualifying H2H).
 *
 * This is Grand Prix qualifying only: the Jolpica (Ergast) qualifying
 * endpoint has no sprint qualifying / sprint shootout sessions, so sprint
 * weekends contribute exactly one session (the Grand Prix qualifying).
 * Rows are sorted into classification order because upstream order is
 * occasionally scrambled (Austria and São Paulo 2024); duplicate positions
 * (disqualified drivers kept at their on-track position) order by code.
 */
function compactQualifying(qualifyingRaces, normalizeTeamName) {
  return qualifyingRaces
    .map((race) => ({
      round: Number.parseInt(race.round, 10),
      name: race.raceName,
      results: (race.QualifyingResults ?? [])
        .map((q) => ({
          pos: Number.parseInt(q.position, 10) || null,
          driver: `${q.Driver.givenName} ${q.Driver.familyName}`.trim(),
          code: q.Driver.code || q.Driver.driverId.slice(0, 3).toUpperCase(),
          team: normalizeTeamName(q.Constructor?.name),
          ...(q.Q1 ? { q1: q.Q1 } : {}),
          ...(q.Q2 ? { q2: q.Q2 } : {}),
          ...(q.Q3 ? { q3: q.Q3 } : {}),
        }))
        .sort((a, b) => (a.pos ?? 99) - (b.pos ?? 99) || a.code.localeCompare(b.code)),
    }))
    .sort((a, b) => a.round - b.round);
}

/**
 * Per-round qualifying completeness. Every calendar round must be present
 * exactly once with a plausible full classification (19-20 entries; 19 is a
 * genuine non-entry/withdrawal, anything smaller is truncation), unique
 * driver codes, integer positions in 1..20 and a P1. Duplicate positions
 * are allowed (disqualified drivers retained at their on-track position).
 * Missing Q times are reported, not fatal: no-time entries are classified
 * last after a crash/no-run, and Miami 2025 has positions but no times
 * upstream at all. Returns { errors, warnings }.
 */
function validateQualifying(bundle, qualifying) {
  const errors = [];
  const warnings = [];
  const calendarRounds = bundle.calendar.races.map((r) => r.round);
  const qualifyingRounds = qualifying.map((q) => q.round);
  if (JSON.stringify(qualifyingRounds) !== JSON.stringify([...calendarRounds].sort((a, b) => a - b))) {
    errors.push(
      `qualifying rounds [${qualifyingRounds.join(',')}] do not match calendar rounds [${calendarRounds.join(',')}]`,
    );
  }
  for (const race of qualifying) {
    const label = `qualifying R${race.round} ${race.name}`;
    if (race.results.length < 19 || race.results.length > 20) {
      errors.push(`${label}: ${race.results.length} entries, expected 19-20`);
    }
    const codes = race.results.map((r) => r.code);
    if (new Set(codes).size !== codes.length) errors.push(`${label}: duplicate driver codes`);
    if (race.results.some((r) => !Number.isInteger(r.pos) || r.pos < 1 || r.pos > 20)) {
      errors.push(`${label}: position outside 1..20`);
    }
    if (!race.results.some((r) => r.pos === 1)) errors.push(`${label}: no P1`);
    const positions = race.results.map((r) => r.pos);
    const duplicates = positions.filter((pos, i) => positions.indexOf(pos) !== i);
    if (duplicates.length > 0) {
      warnings.push(`${label}: duplicate position(s) ${[...new Set(duplicates)].join(', ')} (disqualified driver retained)`);
    }
    const noTime = race.results.filter((r) => !r.q1 && !r.q2 && !r.q3);
    if (noTime.length === race.results.length && race.results.length > 0) {
      warnings.push(`${label}: no Q times upstream for the whole session (positions only)`);
    } else if (noTime.length > 0) {
      warnings.push(`${label}: no Q time for ${noTime.map((r) => `${r.code} P${r.pos}`).join(', ')}`);
    }
    if (race.results.length === 19) {
      warnings.push(`${label}: 19 entries (one driver did not enter qualifying)`);
    }
  }
  return { errors, warnings };
}

function validateSeason(season, bundle, qualifying, expectedFastestRounds) {
  const errors = [];
  const expected = EXPECTED[season];
  const champion = bundle.standings.drivers[0];
  const constructorChampion = bundle.standings.constructors[0];
  if (!champion) errors.push('no driver standings');
  else {
    if (champion.code !== expected.driverCode) {
      errors.push(`driver champion code ${champion.code} != expected ${expected.driverCode}`);
    }
    if (champion.points !== expected.driverPoints) {
      errors.push(`driver champion points ${champion.points} != expected ${expected.driverPoints}`);
    }
  }
  if (!constructorChampion) errors.push('no constructor standings');
  else {
    const names = [constructorChampion.name, constructorChampion.shortName].filter(Boolean);
    if (!names.some((n) => n.includes(expected.constructor))) {
      errors.push(`constructor champion "${names.join(' / ')}" does not match expected ${expected.constructor}`);
    }
    if (constructorChampion.points !== expected.constructorPoints) {
      errors.push(
        `constructor champion points ${constructorChampion.points} != expected ${expected.constructorPoints}`,
      );
    }
  }
  const rounds = bundle.calendar.races.length;
  const resultRounds = Object.keys(bundle.results.races).length;
  if (rounds === 0) errors.push('empty calendar');
  if (resultRounds !== rounds) errors.push(`results for ${resultRounds} rounds, calendar has ${rounds}`);
  // Not every race has a recorded fastest lap (e.g. the 2021 Belgian GP ran
  // one lap behind the safety car), so compare against the rounds whose race
  // results actually carry a rank-1 fastest lap.
  if (bundle.fastestLaps.races.length !== expectedFastestRounds) {
    errors.push(
      `fastest laps for ${bundle.fastestLaps.races.length} rounds, results carry fastest laps for ${expectedFastestRounds}`,
    );
  }
  if (bundle.fastestLaps.races.some((r) => r.lap_time == null || !r.driver_code)) {
    errors.push('some fastest-lap entries are missing driver/time');
  }
  const missingWinners = bundle.calendar.races.filter((r) => r.status !== 'completed' || !r.winner);
  if (missingWinners.length > 0) {
    errors.push(`races not completed/without winner: ${missingWinners.map((r) => r.round).join(', ')}`);
  }
  const sprintRounds = Object.values(bundle.results.races).filter((r) => r.sprint?.length).length;
  if (sprintRounds === 0) errors.push('no sprint results found');
  const qualifyingCheck = validateQualifying(bundle, qualifying);
  errors.push(...qualifyingCheck.errors);
  for (const warning of qualifyingCheck.warnings) console.warn(`  warning: ${warning}`);
  if (bundle.standings.drivers.length < 10 || bundle.standings.constructors.length < 5) {
    errors.push('standings look truncated');
  }
  return errors;
}

async function buildSeason(season, normalize) {
  console.log(`\n${season}: fetching from ${BASE} (paced, sequential)`);
  const schedule = await fetchJson(`/${season}.json?limit=100`);
  const driverStandingsRes = await fetchJson(`/${season}/driverStandings.json?limit=100`);
  const constructorStandingsRes = await fetchJson(`/${season}/constructorStandings.json?limit=100`);
  const resultRaces = await fetchAllRaces(`/${season}/results.json`);
  const sprintRaces = await fetchAllRaces(`/${season}/sprint.json`);
  const fastestRes = await fetchJson(`/${season}/fastest/1/results.json?limit=100`);
  const qualifyingRaces = await fetchAllRaces(`/${season}/qualifying.json`);

  const scheduleRaces = schedule.MRData?.RaceTable?.Races ?? [];
  const driverStandings = driverStandingsRes.MRData?.StandingsTable?.StandingsLists?.[0]?.DriverStandings ?? [];
  const constructorStandings =
    constructorStandingsRes.MRData?.StandingsTable?.StandingsLists?.[0]?.ConstructorStandings ?? [];
  const fastestRaces = fastestRes.MRData?.RaceTable?.Races ?? [];

  // Same normalization order as loadHistoricalBundle in src/lib/seasonData.ts.
  const results = normalize.normalizeJolpicaResults(season, resultRaces, sprintRaces);
  const calendar = normalize.normalizeJolpicaCalendar(season, scheduleRaces, results);
  const standings = normalize.normalizeJolpicaStandings(season, driverStandings, constructorStandings, calendar, results);
  const fastestLaps = normalize.normalizeJolpicaFastestLaps(
    season,
    fastestRaces.length > 0 ? fastestRaces : resultRaces,
    calendar,
    normalize.circuitSlug,
  );
  const qualifying = compactQualifying(qualifyingRaces, normalize.normalizeTeamName);

  const bundle = { season, calendar, standings, results, fastestLaps, partial: false };
  const expectedFastestRounds = resultRaces.filter((race) =>
    (race.Results ?? []).some((r) => r.FastestLap?.rank === '1'),
  ).length;
  const errors = validateSeason(season, bundle, qualifying, expectedFastestRounds);
  if (errors.length > 0) {
    throw new Error(`${season} snapshot validation FAILED:\n  - ${errors.join('\n  - ')}`);
  }

  const snapshot = {
    ...bundle,
    qualifying,
    snapshot: {
      generatedAt: new Date().toISOString(),
      source: 'Jolpica F1 API (Ergast) via tools/build-season-snapshots.mjs',
    },
  };
  const json = `${JSON.stringify(snapshot)}\n`;
  const file = path.join(OUT_DIR, `${season}.json`);
  await writeFile(file, json);
  const bytes = Buffer.byteLength(json);
  const gz = gzipSync(json).length;
  const champion = standings.drivers[0];
  const constructorChampion = standings.constructors[0];
  console.log(
    `${season}: OK ${calendar.totalRounds} rounds, qualifying ${qualifying.length} rounds/` +
      `${qualifying.reduce((sum, q) => sum + q.results.length, 0)} entries, ` +
      `champion ${champion.code} ${champion.points}pts, ` +
      `constructors ${constructorChampion.shortName} ${constructorChampion.points}pts -> ` +
      `public/data/seasons/${season}.json ${(bytes / 1024).toFixed(1)} KiB (${(gz / 1024).toFixed(1)} KiB gzip)`,
  );
  return { season, bytes, gz };
}

async function main() {
  const args = process.argv.slice(2).map((a) => Number.parseInt(a, 10));
  const seasons = args.length > 0 ? args : ALL_SEASONS;
  for (const season of seasons) {
    if (!EXPECTED[season]) {
      console.error(`Refusing to snapshot ${season}: only completed seasons ${ALL_SEASONS.join('-')} are supported.`);
      process.exit(1);
    }
  }

  let normalize;
  try {
    const [normalizeModule, trackPaths] = await Promise.all([
      import(path.join(ROOT, 'src', 'lib', 'jolpicaNormalize.ts')),
      import(path.join(ROOT, 'src', 'lib', 'trackPaths.ts')),
    ]);
    normalize = { ...normalizeModule, circuitSlug: trackPaths.circuitSlug };
  } catch (err) {
    console.error(
      `Could not import the app normalizers (src/lib/jolpicaNormalize.ts). ` +
        `This script needs Node >= 22.18 for TypeScript type stripping; you have ${process.version}.\n${err.message}`,
    );
    process.exit(1);
  }

  await mkdir(OUT_DIR, { recursive: true });
  const written = [];
  const failures = [];
  for (const season of seasons) {
    try {
      written.push(await buildSeason(season, normalize));
    } catch (err) {
      failures.push(err.message);
      console.error(`\n${err.message}`);
    }
  }
  const total = written.reduce((sum, w) => sum + w.bytes, 0);
  const totalGz = written.reduce((sum, w) => sum + w.gz, 0);
  console.log(
    `\nWrote ${written.length}/${seasons.length} snapshots, total ${(total / 1024).toFixed(1)} KiB ` +
      `(${(totalGz / 1024).toFixed(1)} KiB gzip).`,
  );
  if (failures.length > 0) {
    console.error(`FAILED seasons: ${failures.length}. No file was written for a failing season.`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
