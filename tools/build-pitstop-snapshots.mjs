#!/usr/bin/env node
/**
 * Builds bundled pit-stop snapshots so /pit-stops never depends on the live
 * Jolpica API for races that have already been held. One compact file per
 * season is written to public/data/pitstops/<season>.json and lazy-loaded by
 * src/lib/pitStops.ts (bundled first; the API is only a refresh/fallback for
 * missing or newer rounds).
 *
 * Data source (free, no key): Jolpica F1 API (Ergast mirror)
 *   GET /{season}/{officialRound}/pitstops.json?limit=100   (paginated)
 *   GET /{season}/results.json?limit=100&offset=N           (paginated)
 * The season-wide results pages supply driver name/code/team, finishing
 * position and laps completed for enrichment, so each round costs one
 * pit-stops request instead of the two (pitstops + results) the runtime
 * fallback makes. Which rounds are "held" (and the project-round ->
 * official-round mapping for cancelled races, e.g. 2026) comes from the
 * bundled calendars already in this repo: public/data/calendar.json for the
 * current season, public/data/seasons/<year>.json for completed seasons.
 *
 * Snapshot format (tuples keep the files small; see `format` in the JSON):
 *   rounds[]: { round, officialRound, raceName, date, drivers, stops }
 *   drivers:  [driverId, name, code, team, position|null, totalLaps|null]
 *             (only drivers who actually stopped, sorted by position)
 *   stops:    [driverIndex, stop, lap, durationRaw, time]
 *             (driverIndex indexes into that round's drivers array)
 * durationRaw is Jolpica's verbatim string ("23.456" or "1:05.123" for
 * red-flag holds); the app parses it, so outliers survive the round-trip.
 *
 * Politeness / rate limits: Jolpica's documented unauthenticated limits are
 * 4 requests/second burst and 500 requests/hour sustained (per IP, and due
 * to decrease), but a 429 was still observed well below that from a shared
 * egress IP, so requests here are strictly sequential with a minimum gap
 * (default 700ms, ~85/min), bounded retry with exponential backoff on
 * 429/5xx/network errors (Retry-After honoured), and successful responses are
 * cached on disk (default: $TMPDIR/f1-pitstop-snapshots, 12h TTL) so a
 * re-run or a resume after a failure does not re-hit the API. Do not lower
 * the gap or parallelise this script. A full 2021-2026 rebuild is ~170
 * requests and takes a few minutes; prefer rebuilding only the season that
 * changed.
 *
 * Usage:
 *   node tools/build-pitstop-snapshots.mjs              # all bundled seasons
 *   node tools/build-pitstop-snapshots.mjs 2026         # one season
 *   node tools/build-pitstop-snapshots.mjs --current    # calendar.json season only
 *   node tools/build-pitstop-snapshots.mjs 2026 --force # ignore cache + skip check
 *
 * Automation (.github/workflows/sync-pitstops.yml) runs `--current` on a
 * schedule after race weekends. Two guards keep that cheap and safe:
 *   - Skip-if-current: when the existing snapshot already covers every held
 *     round and the latest race was over 48h ago (corrections window), the
 *     script exits without any network request. `--force` bypasses this.
 *   - Unchanged-no-write: if the rebuilt data is identical to the existing
 *     file (ignoring `generatedAt`), the file is left untouched, so the
 *     workflow only commits when pit-stop data actually changed. A failed
 *     fetch/validation exits non-zero before writing, so nothing is committed
 *     and the deployed site keeps serving the previous snapshot.
 *   node tools/build-pitstop-snapshots.mjs --delay-ms=1000 --cache-dir=/tmp/x
 *   JOLPICA_BASE_URL=https://api.jolpi.ca/ergast/f1 node tools/build-pitstop-snapshots.mjs 2026
 */
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'public', 'data', 'pitstops');
const BASE = (process.env.JOLPICA_BASE_URL ?? 'https://api.jolpi.ca/ergast/f1').replace(/\/$/, '');

// Seasons are derived from the bundled calendars (public/data/calendar.json
// for the current season, public/data/seasons/<year>.json for archives), so
// a new season needs no edit here once its calendar lands in the repo.
const REQUEST_TIMEOUT_MS = 30_000;
const MAX_RETRIES = 5;
const PAGE_LIMIT = 100; // Jolpica caps `limit` at 100 regardless of what is asked.

function parseArgs(argv) {
  const options = {
    seasons: [],
    current: false,
    force: false,
    delayMs: 700,
    cacheDir: path.join(os.tmpdir(), 'f1-pitstop-snapshots'),
    cacheTtlMs: 12 * 60 * 60 * 1000,
  };
  for (const arg of argv) {
    if (arg === '--force') options.force = true;
    else if (arg === '--current') options.current = true;
    else if (arg === '--no-cache') options.cacheTtlMs = 0;
    else if (arg.startsWith('--delay-ms=')) options.delayMs = Number.parseInt(arg.slice(11), 10);
    else if (arg.startsWith('--cache-dir=')) options.cacheDir = arg.slice(12);
    else if (/^\d{4}$/.test(arg)) options.seasons.push(Number.parseInt(arg, 10));
    else throw new Error(`Unknown argument: ${arg} (see header for usage)`);
  }
  if (!Number.isFinite(options.delayMs) || options.delayMs < 0) {
    throw new Error('--delay-ms must be a non-negative integer');
  }
  return options;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let lastRequestAt = 0;
let networkRequests = 0;
let cacheHits = 0;

function cacheFileFor(options, pathAndQuery) {
  const key = pathAndQuery.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return path.join(options.cacheDir, `${key}.json`);
}

async function readCache(options, pathAndQuery) {
  if (options.force || options.cacheTtlMs <= 0) return null;
  try {
    const parsed = JSON.parse(await readFile(cacheFileFor(options, pathAndQuery), 'utf8'));
    if (typeof parsed?.fetchedAt !== 'number' || !parsed.body) return null;
    if (Date.now() - parsed.fetchedAt > options.cacheTtlMs) return null;
    cacheHits += 1;
    return parsed.body;
  } catch {
    return null;
  }
}

async function writeCache(options, pathAndQuery, body) {
  try {
    await mkdir(options.cacheDir, { recursive: true });
    await writeFile(
      cacheFileFor(options, pathAndQuery),
      JSON.stringify({ fetchedAt: Date.now(), url: `${BASE}${pathAndQuery}`, body }),
    );
  } catch {
    // A cache write failure must never fail the snapshot build.
  }
}

async function fetchJson(options, pathAndQuery) {
  const cached = await readCache(options, pathAndQuery);
  if (cached) return cached;

  const url = `${BASE}${pathAndQuery}`;
  let lastError;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    const wait = lastRequestAt + options.delayMs - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequestAt = Date.now();
    networkRequests += 1;
    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': 'f1-dashboard pit-stop snapshot builder (paced, cached)' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (res.ok) {
        const body = await res.json();
        if (!body || typeof body !== 'object' || !body.MRData) {
          throw new Error(`GET ${url} returned a non-MRData payload`);
        }
        await writeCache(options, pathAndQuery, body);
        return body;
      }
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

/**
 * Fetches every page of a race-table endpoint, stepping by the limit the
 * server actually applied. Rows of a race split across pages (results and
 * pit stops both paginate by row) are merged back together by round.
 */
async function fetchAllRaces(options, basePath, rowKey) {
  const racesByRound = new Map();
  let total = Infinity;
  let offset = 0;
  while (offset < total) {
    const page = await fetchJson(options, `${basePath}?limit=${PAGE_LIMIT}&offset=${offset}`);
    const mr = page.MRData;
    total = Number.parseInt(mr.total ?? '0', 10);
    const applied = Number.parseInt(mr.limit ?? '', 10);
    const step = Number.isFinite(applied) && applied > 0 ? applied : PAGE_LIMIT;
    const races = mr.RaceTable?.Races ?? [];
    if (races.length === 0) break;
    for (const race of races) {
      const existing = racesByRound.get(race.round);
      if (!existing) {
        racesByRound.set(race.round, { ...race, [rowKey]: [...(race[rowKey] ?? [])] });
      } else {
        existing[rowKey].push(...(race[rowKey] ?? []));
      }
    }
    offset += step;
  }
  return [...racesByRound.values()].sort((a, b) => Number(a.round) - Number(b.round));
}

/** Season of the bundled current calendar (public/data/calendar.json). */
async function currentSeason() {
  const calendar = JSON.parse(
    await readFile(path.join(ROOT, 'public', 'data', 'calendar.json'), 'utf8'),
  );
  if (!Number.isFinite(calendar.season)) {
    throw new Error('public/data/calendar.json has no numeric season');
  }
  return calendar.season;
}

/** Every season with a bundled calendar: archives plus the current season. */
async function supportedSeasons() {
  const seasons = new Set([await currentSeason()]);
  try {
    for (const file of await readdir(path.join(ROOT, 'public', 'data', 'seasons'))) {
      const match = /^(\d{4})\.json$/.exec(file);
      if (match) seasons.add(Number.parseInt(match[1], 10));
    }
  } catch {
    // No archive directory: current season only.
  }
  return [...seasons].sort((a, b) => a - b);
}

/** Held rounds for a season from the bundled calendars (project + official round). */
async function heldRounds(season) {
  const candidates = [
    path.join(ROOT, 'public', 'data', 'calendar.json'),
    path.join(ROOT, 'public', 'data', 'seasons', `${season}.json`),
  ];
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    const parsed = JSON.parse(await readFile(file, 'utf8'));
    const calendar = parsed.calendar ?? parsed;
    if (calendar.season !== season || !Array.isArray(calendar.races)) continue;
    const races = calendar.races;
    return races
      .filter((race) => race.status === 'completed')
      .map((race) => {
        // Same rule as heldRaceNumber() in src/lib/points.ts.
        const officialRound =
          typeof race.officialRound === 'number'
            ? race.officialRound
            : races.filter((r) => r.round < race.round && r.status !== 'cancelled').length + 1;
        return { round: race.round, officialRound, raceName: race.name, date: race.date };
      })
      .sort((a, b) => a.round - b.round);
  }
  throw new Error(
    `No bundled calendar for ${season} (looked in ${candidates.join(', ')}); ` +
      'add the season calendar first so held/official rounds are known.',
  );
}

async function readExistingSnapshot(season) {
  try {
    const parsed = JSON.parse(
      await readFile(path.join(OUT_DIR, `${season}.json`), 'utf8'),
    );
    return parsed?.season === season && Array.isArray(parsed.rounds) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * True when the existing snapshot already covers every held round and the
 * latest race is outside the 48h corrections window, so a scheduled run can
 * skip the network entirely. A zero-stop round only counts as covered once
 * the race is over a week old (before that, timing may still be published).
 */
function snapshotIsCurrent(existing, rounds, now = Date.now()) {
  if (!existing || rounds.length === 0) return false;
  const byRound = new Map(existing.rounds.map((round) => [round.round, round]));
  for (const round of rounds) {
    const entry = byRound.get(round.round);
    if (!entry || entry.officialRound !== round.officialRound) return false;
    if (!Array.isArray(entry.stops) || !Array.isArray(entry.drivers)) return false;
    if (entry.stops.length === 0) {
      const raceMs = round.date ? Date.parse(`${round.date}T23:59:59Z`) : NaN;
      if (!Number.isFinite(raceMs) || now - raceMs <= 7 * 24 * 60 * 60 * 1000) return false;
    }
  }
  const latestMs = Math.max(
    ...rounds.map((round) => (round.date ? Date.parse(`${round.date}T23:59:59Z`) : NaN)),
  );
  return Number.isFinite(latestMs) && now - latestMs > 48 * 60 * 60 * 1000;
}

/** Structural validation; throws (and nothing is written) on any problem. */
function validateSnapshot(snapshot, rounds) {
  const errors = [];
  if (snapshot.rounds.length !== rounds.length) {
    errors.push(`snapshot has ${snapshot.rounds.length} rounds, calendar has ${rounds.length} held`);
  }
  const seenStops = new Set();
  for (const [index, round] of snapshot.rounds.entries()) {
    const expected = rounds[index];
    if (expected && (round.round !== expected.round || round.officialRound !== expected.officialRound)) {
      errors.push(`round order mismatch at index ${index}: got R${round.round}/official ${round.officialRound}`);
    }
    for (const [driverIndex, stop, lap, durationRaw] of round.stops) {
      if (driverIndex < 0 || driverIndex >= round.drivers.length) {
        errors.push(`R${round.round}: stop references missing driver index ${driverIndex}`);
        continue;
      }
      if (!Number.isFinite(stop) || !Number.isFinite(lap)) {
        errors.push(`R${round.round}: non-numeric stop/lap`);
      }
      if (typeof durationRaw !== 'string') {
        errors.push(`R${round.round}: duration is not a string`);
      }
      const key = `${round.officialRound}:${round.drivers[driverIndex][0]}:${stop}`;
      if (seenStops.has(key)) errors.push(`duplicate stop ${key}`);
      seenStops.add(key);
    }
  }
  if (errors.length > 0) {
    throw new Error(`Snapshot validation FAILED:\n  - ${errors.join('\n  - ')}`);
  }
}

function fallbackDriverMeta(driverId) {
  return {
    name: driverId.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
    code: driverId.slice(0, 3).toUpperCase(),
    team: 'Constructor classification pending',
    position: null,
    totalLaps: null,
  };
}

async function buildSeason(options, season) {
  const rounds = await heldRounds(season);
  if (rounds.length === 0) throw new Error(`${season}: bundled calendar has no completed rounds`);
  const existing = await readExistingSnapshot(season);
  if (!options.force && snapshotIsCurrent(existing, rounds)) {
    const stops = existing.rounds.reduce((sum, round) => sum + round.stops.length, 0);
    console.log(
      `\n${season}: snapshot already covers all ${rounds.length} held rounds ` +
        `(${stops} stops) and the latest race is outside the corrections window; ` +
        'skipping network fetch (use --force to rebuild).',
    );
    const bytes = Buffer.byteLength(`${JSON.stringify(existing)}\n`);
    return { season, rounds: rounds.length, stops, bytes, gz: gzipSync(JSON.stringify(existing)).length, skipped: true };
  }
  console.log(`\n${season}: ${rounds.length} held rounds (official ${rounds[0].officialRound}-${rounds[rounds.length - 1].officialRound})`);

  // One paginated season-results sweep for driver enrichment.
  const resultRaces = await fetchAllRaces(options, `/${season}/results.json`, 'Results');
  const metaByRound = new Map();
  for (const race of resultRaces) {
    const byDriver = new Map();
    for (const row of race.Results ?? []) {
      const driverId = row.Driver?.driverId;
      if (!driverId) continue;
      const position = Number.parseInt(row.position ?? '', 10);
      const laps = Number.parseInt(row.laps ?? '', 10);
      byDriver.set(driverId, {
        name: `${row.Driver.givenName ?? ''} ${row.Driver.familyName ?? ''}`.trim() || driverId,
        code: row.Driver.code || driverId.slice(0, 3).toUpperCase(),
        team: row.Constructor?.name || 'Constructor classification pending',
        position: Number.isFinite(position) ? position : null,
        totalLaps: Number.isFinite(laps) && laps > 0 ? laps : null,
      });
    }
    metaByRound.set(Number.parseInt(race.round, 10), byDriver);
  }

  const warnings = [];
  const snapshotRounds = [];
  let totalStops = 0;

  for (const round of rounds) {
    const pitRaces = await fetchAllRaces(
      options,
      `/${season}/${round.officialRound}/pitstops.json`,
      'PitStops',
    );
    const pitRace = pitRaces.find((r) => Number.parseInt(r.round, 10) === round.officialRound) ?? pitRaces[0];
    const rawStops = pitRace?.PitStops ?? [];
    const meta = metaByRound.get(round.officialRound);
    if (!meta) {
      warnings.push(`R${round.round} (official ${round.officialRound}): no Jolpica results yet, driver metadata is fallback-only`);
    }
    if (rawStops.length === 0) {
      warnings.push(`R${round.round} ${round.raceName}: Jolpica returned 0 pit stops (round kept empty; app will try the API for it)`);
    }

    const driverIndex = new Map();
    const drivers = [];
    const stops = [];
    for (const stop of rawStops) {
      if (!stop.driverId) continue;
      if (!driverIndex.has(stop.driverId)) {
        const m = meta?.get(stop.driverId);
        if (!m && meta) {
          warnings.push(`R${round.round}: driver ${stop.driverId} stopped but is missing from results; using fallback metadata`);
        }
        const entry = m ?? fallbackDriverMeta(stop.driverId);
        driverIndex.set(stop.driverId, drivers.length);
        drivers.push([stop.driverId, entry.name, entry.code, entry.team, entry.position, entry.totalLaps]);
      }
      const stopNum = Number.parseInt(stop.stop, 10);
      const lapNum = Number.parseInt(stop.lap, 10);
      stops.push([
        driverIndex.get(stop.driverId),
        Number.isFinite(stopNum) ? stopNum : stops.length + 1,
        Number.isFinite(lapNum) ? lapNum : 0,
        String(stop.duration ?? ''),
        String(stop.time ?? ''),
      ]);
    }

    // Drivers sorted by finishing position; remap stop driver indexes.
    const order = drivers
      .map((driver, index) => ({ driver, index }))
      .sort((a, b) => (a.driver[4] ?? 999) - (b.driver[4] ?? 999) || a.driver[2].localeCompare(b.driver[2]));
    const remap = new Map(order.map(({ index }, newIndex) => [index, newIndex]));
    const sortedDrivers = order.map(({ driver }) => driver);
    const sortedStops = stops.map(([driverIdx, ...rest]) => [remap.get(driverIdx), ...rest]);

    totalStops += sortedStops.length;
    snapshotRounds.push({
      round: round.round,
      officialRound: round.officialRound,
      raceName: pitRace?.raceName || round.raceName,
      date: pitRace?.date || round.date,
      drivers: sortedDrivers,
      stops: sortedStops,
    });
    console.log(`  R${round.round} (official ${round.officialRound}) ${round.raceName}: ${sortedStops.length} stops, ${sortedDrivers.length} drivers`);
  }

  if (totalStops === 0) {
    throw new Error(`${season}: Jolpica returned no pit stops for any held round; refusing to write an empty snapshot`);
  }
  for (const warning of warnings) console.warn(`  warning: ${warning}`);

  const snapshot = {
    season,
    source: 'Jolpica F1 API (Ergast) via tools/build-pitstop-snapshots.mjs',
    generatedAt: new Date().toISOString(),
    format: {
      drivers: '[driverId, name, code, team, position|null, totalLaps|null]',
      stops: '[driverIndex, stop, lap, durationRaw, time]',
    },
    rounds: snapshotRounds,
  };
  validateSnapshot(snapshot, rounds);
  const stripGeneratedAt = (value) => {
    const { generatedAt: _generatedAt, ...rest } = value;
    return JSON.stringify(rest);
  };
  if (existing && stripGeneratedAt(existing) === stripGeneratedAt(snapshot)) {
    const bytes = Buffer.byteLength(`${JSON.stringify(existing)}\n`);
    console.log(
      `${season}: rebuilt data is identical to the existing snapshot; file left untouched.`,
    );
    return {
      season,
      rounds: snapshotRounds.length,
      stops: totalStops,
      bytes,
      gz: gzipSync(JSON.stringify(existing)).length,
      unchanged: true,
    };
  }
  const json = `${JSON.stringify(snapshot)}\n`;
  await mkdir(OUT_DIR, { recursive: true });
  const file = path.join(OUT_DIR, `${season}.json`);
  await writeFile(file, json);
  const bytes = Buffer.byteLength(json);
  const gz = gzipSync(json).length;
  console.log(
    `${season}: OK ${snapshotRounds.length} rounds, ${totalStops} stops -> ` +
      `public/data/pitstops/${season}.json ${(bytes / 1024).toFixed(1)} KiB (${(gz / 1024).toFixed(1)} KiB gzip)`,
  );
  return { season, rounds: snapshotRounds.length, stops: totalStops, bytes, gz };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const supported = await supportedSeasons();
  if (options.current) options.seasons = [await currentSeason()];
  else if (options.seasons.length === 0) options.seasons = supported;
  for (const season of options.seasons) {
    if (!supported.includes(season)) {
      console.error(
        `Refusing to snapshot ${season}: no bundled calendar for it (supported: ${supported.join(', ')}).`,
      );
      process.exit(1);
    }
  }
  const written = [];
  const failures = [];
  for (const season of options.seasons) {
    try {
      written.push(await buildSeason(options, season));
    } catch (err) {
      failures.push(err.message);
      console.error(`\n${err.message}`);
    }
  }
  const totalBytes = written.reduce((sum, w) => sum + w.bytes, 0);
  const totalGz = written.reduce((sum, w) => sum + w.gz, 0);
  console.log(
    `\nProcessed ${written.length}/${options.seasons.length} snapshots ` +
      `(${written.reduce((sum, w) => sum + w.rounds, 0)} rounds, ${written.reduce((sum, w) => sum + w.stops, 0)} stops), ` +
      `total ${(totalBytes / 1024).toFixed(1)} KiB (${(totalGz / 1024).toFixed(1)} KiB gzip). ` +
      `Network requests: ${networkRequests}, cache hits: ${cacheHits}.`,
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
