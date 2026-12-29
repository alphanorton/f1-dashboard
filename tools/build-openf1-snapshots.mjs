#!/usr/bin/env node
/**
 * Builds bundled OpenF1 snapshots so /tyres and /telemetry do not depend on
 * the live OpenF1 API for sessions that have already finished.
 *
 * Layout (lazy-loaded by src/lib/openf1Snapshots.ts):
 *   public/data/openf1/<season>/index.json
 *     Meeting + session metadata for the whole season (small; loaded first).
 *   public/data/openf1/<season>/<meeting_key>.json
 *     One Grand Prix weekend: drivers, tyre stints, classification,
 *     lap-by-lap times, neutralisation race-control messages, and telemetry
 *     presets. Loaded only when that meeting is selected.
 *
 * What is bundled, per finished session:
 *   - Race / Sprint: drivers, stints, classification, all laps (race pace +
 *     telemetry lap picker), safety-car/VSC/red-flag race-control messages.
 *   - Qualifying / Sprint Qualifying: drivers and all laps.
 *   - Practice / testing: metadata only; the app falls back to the API.
 *   - Telemetry presets: downsampled car data (<=181 samples) for the best
 *     lap of the two default comparison drivers in Qualifying (P1/P2 by best
 *     lap) and the Race (classified P1/P2). Any other driver, lap or session
 *     is an API refresh/fallback in the app, never guessed locally.
 *
 * Data source (free, no key): OpenF1 historical API, https://api.openf1.org/v1
 * OpenF1 history starts in 2023 and its free tier is restricted while a
 * session is running, so this builder only fetches sessions whose scheduled
 * end has passed. It never fetches live data and needs no secrets.
 *
 * Politeness / rate limits: OpenF1's free limit is about 30 requests/minute.
 * Request starts are paced with a minimum gap (default 2200ms, ~27/min)
 * with at most two requests in flight, bounded retry with exponential
 * backoff on 429/5xx/network errors
 * (Retry-After honoured), and successful responses are cached on disk
 * (default: $TMPDIR/f1-openf1-snapshots, 12h TTL) so a re-run or a resume
 * after a failure does not re-hit the API. Do not lower the gap or
 * raise the concurrency. A full 2023-2026 first build is ~1,150 requests
 * and takes roughly half an hour; later runs reuse meeting
 * files whose weekend ended over a week ago, so a post-race sync only
 * fetches the new weekend (~13 requests) plus the two index requests.
 *
 * Usage:
 *   node tools/build-openf1-snapshots.mjs              # 2023..current season
 *   node tools/build-openf1-snapshots.mjs 2026         # one season
 *   node tools/build-openf1-snapshots.mjs --current    # calendar.json season
 *   node tools/build-openf1-snapshots.mjs 2026 --force # ignore cache + reuse
 *   node tools/build-openf1-snapshots.mjs 2025 --meeting=1276 --out-dir=/tmp/x
 *
 * Automation (.github/workflows/sync-openf1.yml) runs `--current` after race
 * weekends. Guards:
 *   - Incremental reuse: unchanged old weekends are not re-fetched.
 *   - Unchanged-no-write: identical rebuilt data (ignoring `generatedAt`)
 *     leaves files untouched, so the workflow commits only on real change.
 *   - Any fetch/validation failure exits non-zero before writing that
 *     season, so nothing is committed and the site keeps the old snapshot.
 *   OPENF1_BASE_URL=https://api.openf1.org/v1 node tools/build-openf1-snapshots.mjs 2026
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_OUT_DIR = path.join(ROOT, 'public', 'data', 'openf1');
const BASE = (process.env.OPENF1_BASE_URL ?? 'https://api.openf1.org/v1').replace(/\/$/, '');
const FIRST_OPENF1_SEASON = 2023;
export const SNAPSHOT_VERSION = 1;
const REQUEST_TIMEOUT_MS = 30_000;
const MAX_RETRIES = 5;
const MAX_PRESET_SAMPLES = 181;
const REUSE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

function parseArgs(argv) {
  const options = {
    seasons: [],
    current: false,
    force: false,
    delayMs: 2200,
    cacheDir: path.join(os.tmpdir(), 'f1-openf1-snapshots'),
    cacheTtlMs: 12 * 60 * 60 * 1000,
    meetingKey: null,
    maxMeetings: null,
    outDir: DEFAULT_OUT_DIR,
  };
  for (const arg of argv) {
    if (arg === '--force') options.force = true;
    else if (arg === '--current') options.current = true;
    else if (arg === '--no-cache') options.cacheTtlMs = 0;
    else if (arg.startsWith('--delay-ms=')) options.delayMs = Number.parseInt(arg.slice(11), 10);
    else if (arg.startsWith('--cache-dir=')) options.cacheDir = arg.slice(12);
    else if (arg.startsWith('--out-dir=')) options.outDir = path.resolve(arg.slice(10));
    else if (arg.startsWith('--meeting=')) options.meetingKey = Number.parseInt(arg.slice(10), 10);
    else if (arg.startsWith('--max-meetings=')) options.maxMeetings = Number.parseInt(arg.slice(15), 10);
    else if (/^\d{4}$/.test(arg)) options.seasons.push(Number.parseInt(arg, 10));
    else throw new Error(`Unknown argument: ${arg} (see header for usage)`);
  }
  if (!Number.isFinite(options.delayMs) || options.delayMs < 0) {
    throw new Error('--delay-ms must be a non-negative integer');
  }
  if (options.meetingKey != null && !Number.isFinite(options.meetingKey)) {
    throw new Error('--meeting must be a numeric meeting_key');
  }
  return options;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let nextRequestSlot = 0;
let networkRequests = 0;
let cacheHits = 0;

/** Reserves the next paced request-start slot (shared across workers). */
async function paceRequest(delayMs) {
  const now = Date.now();
  const slot = Math.max(now, nextRequestSlot);
  nextRequestSlot = slot + delayMs;
  if (slot > now) await sleep(slot - now);
}

function cacheFileFor(options, pathAndQuery) {
  const key = `${BASE}${pathAndQuery}`.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return path.join(options.cacheDir, `${key}.json`);
}

async function readCache(options, pathAndQuery) {
  if (options.force || options.cacheTtlMs <= 0) return null;
  try {
    const parsed = JSON.parse(await readFile(cacheFileFor(options, pathAndQuery), 'utf8'));
    if (typeof parsed?.fetchedAt !== 'number' || !Array.isArray(parsed.body)) return null;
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

/** GET an OpenF1 list endpoint. OpenF1 answers 404 {"detail": ...} for "no results". */
async function fetchList(options, pathAndQuery) {
  const cached = await readCache(options, pathAndQuery);
  if (cached) return cached;

  const url = `${BASE}${pathAndQuery}`;
  let lastError;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    await paceRequest(options.delayMs);
    networkRequests += 1;
    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': 'f1-dashboard OpenF1 snapshot builder (paced, cached)' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (res.ok || res.status === 404) {
        const body = await res.json().catch(() => null);
        if (res.status === 404) {
          if (body && typeof body === 'object' && 'detail' in body) {
            await writeCache(options, pathAndQuery, []);
            return [];
          }
          throw new Error(`GET ${url} -> HTTP 404 without an OpenF1 detail payload`);
        }
        if (!Array.isArray(body)) throw new Error(`GET ${url} returned a non-list payload`);
        await writeCache(options, pathAndQuery, body);
        return body;
      }
      const retryable = res.status === 429 || res.status >= 500 || res.status === 401 || res.status === 403;
      lastError = new Error(
        res.status === 401 || res.status === 403
          ? `GET ${url} -> HTTP ${res.status} (OpenF1 free access restricted; a session may be running)`
          : `GET ${url} -> HTTP ${res.status}`,
      );
      if (!retryable) throw lastError;
      if (attempt === MAX_RETRIES) break;
      const retryAfter = Number.parseInt(res.headers.get('retry-after') ?? '', 10);
      const backoff = Number.isFinite(retryAfter)
        ? Math.min(retryAfter * 1000, 60_000)
        : Math.min(2000 * 2 ** attempt, 32_000);
      console.warn(`  retry ${attempt + 1}/${MAX_RETRIES} after ${backoff}ms: ${lastError.message}`);
      await sleep(backoff);
    } catch (err) {
      if (err === lastError) throw err; // non-retryable HTTP error
      lastError = err;
      if (attempt === MAX_RETRIES) break;
      const backoff = Math.min(2000 * 2 ** attempt, 32_000);
      console.warn(`  retry ${attempt + 1}/${MAX_RETRIES} after ${backoff}ms: GET ${url} failed (${err.message})`);
      await sleep(backoff);
    }
  }
  throw new Error(`Giving up on ${url}: ${lastError?.message ?? 'unknown error'}`);
}

async function currentSeason() {
  const calendar = JSON.parse(
    await readFile(path.join(ROOT, 'public', 'data', 'calendar.json'), 'utf8'),
  );
  if (!Number.isFinite(calendar.season)) {
    throw new Error('public/data/calendar.json has no numeric season');
  }
  return calendar.season;
}

const msOrNull = (seconds) =>
  typeof seconds === 'number' && Number.isFinite(seconds) ? Math.round(seconds * 1000) : null;
const epochMsOrNull = (iso) => {
  const ms = typeof iso === 'string' ? Date.parse(iso) : NaN;
  return Number.isFinite(ms) ? ms : null;
};

export function sessionKind(session) {
  const name = `${session.session_name ?? ''}`.toLowerCase();
  const type = `${session.session_type ?? ''}`.toLowerCase();
  if (name === 'race' || name === 'sprint' || type === 'race') return 'race';
  if (name.includes('qualifying') || name.includes('shootout')) return 'qualifying';
  return 'other';
}

function sessionFinished(session, now = Date.now()) {
  if (session.is_cancelled) return false;
  const end = epochMsOrNull(session.date_end) ?? (epochMsOrNull(session.date_start) ?? 0) + 3 * 3600_000;
  return end > 0 && end <= now;
}

function compactDrivers(rows) {
  const seen = new Map();
  for (const d of rows) {
    if (typeof d?.driver_number !== 'number' || seen.has(d.driver_number)) continue;
    seen.set(d.driver_number, [
      d.driver_number,
      d.name_acronym ?? null,
      d.broadcast_name ?? null,
      d.full_name ?? null,
      d.first_name ?? null,
      d.last_name ?? null,
      d.team_name ?? null,
      d.team_colour ?? null,
      d.country_code ?? null,
    ]);
  }
  return [...seen.values()].sort((a, b) => a[0] - b[0]);
}

function compactStints(rows) {
  // OpenF1 includes zero-length stints around red-flag restarts (e.g.
  // Australia 2023: lap_start 1, lap_end 0, then a real stint from lap 1).
  // They cover no laps, so they are dropped rather than bundled as
  // inverted ranges; the following real stint carries the compound.
  return rows
    .filter(
      (s) =>
        typeof s?.driver_number === 'number' &&
        typeof s.lap_start === 'number' &&
        s.lap_start >= 1 &&
        (typeof s.lap_end !== 'number' || s.lap_end >= s.lap_start),
    )
    .map((s) => [
      s.driver_number,
      typeof s.stint_number === 'number' ? s.stint_number : null,
      typeof s.lap_start === 'number' ? s.lap_start : null,
      typeof s.lap_end === 'number' ? s.lap_end : null,
      s.compound ? String(s.compound).toUpperCase() : null,
      typeof s.tyre_age_at_start === 'number' ? s.tyre_age_at_start : null,
    ])
    .sort((a, b) => a[0] - b[0] || (a[1] ?? 0) - (b[1] ?? 0));
}

function compactClassification(rows) {
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    if (typeof row?.driver_number !== 'number' || typeof row?.position !== 'number' || row.position < 1) continue;
    if (seen.has(row.driver_number)) continue;
    seen.add(row.driver_number);
    out.push([row.driver_number, row.position]);
  }
  return out.sort((a, b) => a[1] - b[1]);
}

/** Latest recorded position per driver (fallback when session_result is empty). */
function classificationFromPositions(rows) {
  const latest = new Map();
  for (const row of rows) {
    if (typeof row?.driver_number !== 'number' || typeof row?.position !== 'number' || row.position < 1) continue;
    const ms = epochMsOrNull(row.date) ?? 0;
    const prev = latest.get(row.driver_number);
    if (!prev || ms >= prev.ms) latest.set(row.driver_number, { position: row.position, ms });
  }
  return [...latest.entries()].map(([driver, v]) => [driver, v.position]).sort((a, b) => a[1] - b[1]);
}

function compactLaps(rows, baseMs = 0) {
  return rows
    .filter((l) => typeof l?.driver_number === 'number' && typeof l?.lap_number === 'number')
    .map((l) => [
      l.driver_number,
      l.lap_number,
      msOrNull(l.lap_duration),
      msOrNull(l.duration_sector_1),
      msOrNull(l.duration_sector_2),
      msOrNull(l.duration_sector_3),
      l.is_pit_out_lap ? 1 : 0,
      epochMsOrNull(l.date_start) == null ? null : epochMsOrNull(l.date_start) - baseMs,
    ])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

const NEUTRALISATION_RE = /SAFETY CAR|VIRTUAL SAFETY|RED FLAG|GREEN|RESTART|ENDING|END OF|IN THIS LAP|WITHDRAWN/;

function compactRaceControl(rows) {
  return rows
    .filter((m) => {
      const text = `${m?.category ?? ''} ${m?.flag ?? ''} ${m?.message ?? ''}`.toUpperCase();
      return NEUTRALISATION_RE.test(text) || `${m?.flag ?? ''}`.toUpperCase() === 'RED';
    })
    .map((m) => [
      typeof m.lap_number === 'number' ? m.lap_number : null,
      m.category ?? null,
      m.flag ?? null,
      m.message ?? null,
    ]);
}

/** Best valid timed lap per driver from compact lap tuples (mirrors pickBestLap). */
export function bestLapByDriver(laps) {
  const byDriver = new Map();
  for (const lap of laps) {
    const [driver, , durationMs, , , , , startMs] = lap;
    if (durationMs == null || durationMs <= 10_000 || startMs == null) continue;
    const list = byDriver.get(driver) ?? [];
    list.push(lap);
    byDriver.set(driver, list);
  }
  const best = new Map();
  for (const [driver, list] of byDriver) {
    const clean = list.filter((lap) => !lap[6]);
    const pool = clean.length > 0 ? clean : list;
    best.set(driver, pool.reduce((a, b) => (b[2] < a[2] ? b : a)));
  }
  return best;
}

/** Evenly downsample car samples to at most `max` points, keeping first/last. */
export function downsampleSamples(samples, max = MAX_PRESET_SAMPLES) {
  if (samples.length <= max) return samples;
  const out = [];
  for (let i = 0; i < max; i += 1) {
    out.push(samples[Math.round((i * (samples.length - 1)) / (max - 1))]);
  }
  return out;
}

function compactSamples(rows, lapStartMs) {
  const samples = rows
    .filter((s) => epochMsOrNull(s?.date) != null && typeof s?.speed === 'number')
    .map((s) => [
      epochMsOrNull(s.date) - lapStartMs,
      Math.round(s.speed),
      Math.round(s.throttle ?? 0),
      Math.round(s.brake ?? 0),
      Math.round(s.n_gear ?? 0),
      Math.round(s.rpm ?? 0),
      Math.round(s.drs ?? 0),
    ])
    .sort((a, b) => a[0] - b[0]);
  return downsampleSamples(samples);
}

async function buildSessionData(options, session, warnings) {
  const kind = sessionKind(session);
  if (kind === 'other' || !sessionFinished(session)) return null;
  const key = session.session_key;
  const label = `${session.session_name} (session ${key})`;

  const drivers = compactDrivers(await fetchList(options, `/drivers?session_key=${key}`));
  if (drivers.length === 0) warnings.push(`${label}: OpenF1 returned no drivers`);
  const lapsBaseMs = epochMsOrNull(session.date_start) ?? 0;
  const laps = compactLaps(await fetchList(options, `/laps?session_key=${key}`), lapsBaseMs);
  if (laps.length === 0) warnings.push(`${label}: OpenF1 returned no laps`);

  const data = { drivers, laps, lapsBaseMs };

  if (kind === 'race') {
    const rawStints = await fetchList(options, `/stints?session_key=${key}`);
    data.stints = compactStints(rawStints);
    if (data.stints.length < rawStints.length) {
      warnings.push(
        `${label}: dropped ${rawStints.length - data.stints.length} zero-length/invalid OpenF1 stint(s)`,
      );
    }
    if (data.stints.length === 0) warnings.push(`${label}: OpenF1 returned no stints`);
    data.classification = compactClassification(
      await fetchList(options, `/session_result?session_key=${key}`),
    );
    if (data.classification.length === 0) {
      data.classification = classificationFromPositions(
        await fetchList(options, `/position?session_key=${key}`),
      );
    }
    try {
      data.raceControl = compactRaceControl(
        await fetchList(options, `/race_control?session_key=${key}`),
      );
      data.raceControlAvailable = true;
    } catch (err) {
      // Race control only refines neutralised-lap exclusion; laps/stints are
      // still worth bundling, with the gap recorded honestly.
      warnings.push(`${label}: race control unavailable (${err.message})`);
      data.raceControl = [];
      data.raceControlAvailable = false;
    }
  }

  // Telemetry presets: Qualifying P1/P2 and Race P1/P2 best laps only.
  const isMainQualifying = kind === 'qualifying' && !/sprint/i.test(session.session_name ?? '');
  const isMainRace = kind === 'race' && /race/i.test(session.session_name ?? '');
  if (isMainQualifying || isMainRace) {
    const best = bestLapByDriver(laps);
    let presetDrivers;
    if (isMainRace && data.classification?.length >= 2) {
      presetDrivers = data.classification.slice(0, 2).map(([driver]) => driver);
    } else {
      presetDrivers = [...best.entries()]
        .sort((a, b) => a[1][2] - b[1][2])
        .slice(0, 2)
        .map(([driver]) => driver);
    }
    data.telemetryPresets = {};
    for (const driver of presetDrivers) {
      const lap = best.get(driver);
      if (!lap) {
        warnings.push(`${label}: no valid best lap for preset driver ${driver}`);
        continue;
      }
      const [, lapNumber, durationMs, , , , , startOffsetMs] = lap;
      const startMs = lapsBaseMs + startOffsetMs;
      const startIso = new Date(startMs - 250).toISOString();
      const endIso = new Date(startMs + durationMs + 250).toISOString();
      const rows = await fetchList(
        options,
        `/car_data?session_key=${key}&driver_number=${driver}` +
          `&date>=${encodeURIComponent(startIso)}&date<=${encodeURIComponent(endIso)}`,
      );
      const samples = compactSamples(rows, startMs);
      if (samples.length < 20) {
        warnings.push(`${label}: only ${samples.length} car samples for preset driver ${driver}; preset omitted`);
        continue;
      }
      data.telemetryPresets[String(driver)] = { lapNumber, samples };
    }
  }

  return data;
}

function bundledSummary(sessionData) {
  if (!sessionData) {
    return { drivers: false, stints: false, classification: false, laps: false, raceControl: false, telemetryPresets: [] };
  }
  return {
    drivers: Array.isArray(sessionData.drivers) && sessionData.drivers.length > 0,
    stints: Array.isArray(sessionData.stints) && sessionData.stints.length > 0,
    classification: Array.isArray(sessionData.classification) && sessionData.classification.length > 0,
    laps: Array.isArray(sessionData.laps) && sessionData.laps.length > 0,
    raceControl: sessionData.raceControlAvailable === true,
    telemetryPresets: Object.keys(sessionData.telemetryPresets ?? {}).map(Number).sort((a, b) => a - b),
  };
}

async function readExistingJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

/** True when an existing meeting file can be reused without any fetching. */
function meetingReusable(existing, meeting, sessions, now = Date.now()) {
  if (!existing || existing.snapshotVersion !== SNAPSHOT_VERSION) return false;
  if (existing.meeting_key !== meeting.meeting_key || !existing.sessions) return false;
  const endMs = epochMsOrNull(meeting.date_end) ?? epochMsOrNull(meeting.date_start);
  if (endMs == null || now - endMs <= REUSE_AFTER_MS) return false;
  for (const session of sessions) {
    if (sessionKind(session) === 'other' || !sessionFinished(session, now)) continue;
    const data = existing.sessions[String(session.session_key)];
    if (!data || !Array.isArray(data.drivers) || !Array.isArray(data.laps)) return false;
    if (sessionKind(session) === 'race' && !Array.isArray(data.stints)) return false;
  }
  return true;
}

const stripGeneratedAt = (value) => {
  if (!value || typeof value !== 'object') return JSON.stringify(value);
  const { generatedAt: _generatedAt, ...rest } = value;
  return JSON.stringify(rest);
};

/** Writes only when content (ignoring generatedAt) changed. Returns byte size. */
async function writeIfChanged(file, value) {
  const existing = await readExistingJson(file);
  if (existing && stripGeneratedAt(existing) === stripGeneratedAt(value)) {
    return { bytes: Buffer.byteLength(`${JSON.stringify(existing)}\n`), changed: false };
  }
  const json = `${JSON.stringify(value)}\n`;
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, json);
  return { bytes: Buffer.byteLength(json), changed: true };
}

function validateSeason(season, index, meetingFiles) {
  const errors = [];
  const meetingKeys = new Set();
  const sessionKeys = new Set();
  for (const meeting of index.meetings) {
    if (meetingKeys.has(meeting.meeting_key)) errors.push(`duplicate meeting_key ${meeting.meeting_key}`);
    meetingKeys.add(meeting.meeting_key);
    for (const session of meeting.sessions) {
      if (sessionKeys.has(session.session_key)) errors.push(`duplicate session_key ${session.session_key}`);
      sessionKeys.add(session.session_key);
      if (session.meeting_key !== meeting.meeting_key) {
        errors.push(`session ${session.session_key} filed under wrong meeting`);
      }
    }
    const file = meetingFiles.get(meeting.meeting_key);
    if (file && file.season !== season) errors.push(`meeting ${meeting.meeting_key} file season mismatch`);
    if (file) {
      for (const [sessionKey, data] of Object.entries(file.sessions)) {
        const driverNumbers = new Set((data.drivers ?? []).map((d) => d[0]));
        for (const stint of data.stints ?? []) {
          if (!driverNumbers.has(stint[0])) {
            errors.push(`session ${sessionKey}: stint for unknown driver ${stint[0]}`);
          }
          if (stint[2] != null && stint[3] != null && stint[3] < stint[2]) {
            errors.push(`session ${sessionKey}: stint lap range inverted for driver ${stint[0]}`);
          }
        }
        for (const [driver, preset] of Object.entries(data.telemetryPresets ?? {})) {
          if (!Array.isArray(preset.samples) || preset.samples.length < 20) {
            errors.push(`session ${sessionKey}: telemetry preset for driver ${driver} too small`);
          }
          if (preset.samples.length > MAX_PRESET_SAMPLES) {
            errors.push(`session ${sessionKey}: telemetry preset for driver ${driver} not downsampled`);
          }
        }
      }
    }
  }
  if (errors.length > 0) {
    throw new Error(`${season}: snapshot validation FAILED:\n  - ${errors.join('\n  - ')}`);
  }
}

async function buildSeason(options, season) {
  const seasonDir = path.join(options.outDir, String(season));
  const meetings = (await fetchList(options, `/meetings?year=${season}`))
    .filter((m) => typeof m?.meeting_key === 'number')
    .sort((a, b) => (epochMsOrNull(a.date_start) ?? 0) - (epochMsOrNull(b.date_start) ?? 0));
  const sessions = (await fetchList(options, `/sessions?year=${season}`))
    .filter((s) => typeof s?.session_key === 'number' && typeof s?.meeting_key === 'number')
    .sort((a, b) => (epochMsOrNull(a.date_start) ?? 0) - (epochMsOrNull(b.date_start) ?? 0));
  if (meetings.length === 0) throw new Error(`${season}: OpenF1 returned no meetings`);

  const sessionsByMeeting = new Map();
  for (const session of sessions) {
    const list = sessionsByMeeting.get(session.meeting_key) ?? [];
    list.push(session);
    sessionsByMeeting.set(session.meeting_key, list);
  }

  let selectedMeetings = meetings;
  if (options.meetingKey != null) {
    selectedMeetings = meetings.filter((m) => m.meeting_key === options.meetingKey);
    if (selectedMeetings.length === 0) throw new Error(`${season}: meeting ${options.meetingKey} not found`);
  }
  if (options.maxMeetings != null) selectedMeetings = selectedMeetings.slice(0, options.maxMeetings);

  const warnings = [];
  const meetingFiles = new Map();
  const indexMeetings = new Array(selectedMeetings.length);
  let reused = 0;
  let fetched = 0;

  // Two meeting workers overlap response latency; request starts remain
  // paced by paceRequest(), so the start rate stays under the free limit.
  let nextMeetingIndex = 0;
  async function meetingWorker() {
    while (nextMeetingIndex < selectedMeetings.length) {
      const meetingIndex = nextMeetingIndex;
      nextMeetingIndex += 1;
      const meeting = selectedMeetings[meetingIndex];
      const meetingSessions = sessionsByMeeting.get(meeting.meeting_key) ?? [];
      const filePath = path.join(seasonDir, `${meeting.meeting_key}.json`);
      const existing = options.force ? null : await readExistingJson(filePath);
      let meetingFile;
      if (existing && meetingReusable(existing, meeting, meetingSessions)) {
        meetingFile = existing;
        reused += 1;
      } else if (meeting.is_cancelled) {
        meetingFile = {
          snapshotVersion: SNAPSHOT_VERSION,
          season,
          meeting_key: meeting.meeting_key,
          generatedAt: new Date().toISOString(),
          sessions: {},
        };
      } else {
        const sessionData = {};
        for (const session of meetingSessions) {
          const data = await buildSessionData(options, session, warnings);
          if (data) sessionData[String(session.session_key)] = data;
        }
        meetingFile = {
          snapshotVersion: SNAPSHOT_VERSION,
          season,
          meeting_key: meeting.meeting_key,
          generatedAt: new Date().toISOString(),
          sessions: sessionData,
        };
        fetched += 1;
      }
      meetingFiles.set(meeting.meeting_key, meetingFile);
      indexMeetings[meetingIndex] = {
        meeting_key: meeting.meeting_key,
        meeting_name: meeting.meeting_name ?? null,
        meeting_official_name: meeting.meeting_official_name ?? null,
        location: meeting.location ?? null,
        country_name: meeting.country_name ?? null,
        country_code: meeting.country_code ?? null,
        circuit_short_name: meeting.circuit_short_name ?? null,
        date_start: meeting.date_start ?? null,
        date_end: meeting.date_end ?? null,
        is_cancelled: Boolean(meeting.is_cancelled),
        sessions: meetingSessions.map((session) => ({
          session_key: session.session_key,
          meeting_key: session.meeting_key,
          session_name: session.session_name ?? null,
          session_type: session.session_type ?? null,
          date_start: session.date_start ?? null,
          date_end: session.date_end ?? null,
          is_cancelled: Boolean(session.is_cancelled),
          bundled: bundledSummary(meetingFile.sessions[String(session.session_key)]),
        })),
      };
      const stintCount = Object.values(meetingFile.sessions).reduce((n, d) => n + (d.stints?.length ?? 0), 0);
      const presetCount = Object.values(meetingFile.sessions).reduce(
        (n, d) => n + Object.keys(d.telemetryPresets ?? {}).length,
        0,
      );
      console.log(
        `  ${season} ${meeting.meeting_name ?? meeting.meeting_key}: ` +
            `${meetingSessions.length} sessions, ${stintCount} stints, ${presetCount} telemetry presets` +
          `${existing && meetingFile === existing ? ' (reused)' : ''}`,
      );
    }
  }
  await Promise.all([meetingWorker(), meetingWorker()]);

  const index = {
    snapshotVersion: SNAPSHOT_VERSION,
    season,
    source: 'OpenF1 historical API via tools/build-openf1-snapshots.mjs',
    generatedAt: new Date().toISOString(),
    format: {
      drivers: '[driverNumber, acronym, broadcastName, fullName, firstName, lastName, team, teamColour, countryCode]',
      stints: '[driverNumber, stintNumber, lapStart, lapEnd, compound, tyreAgeAtStart]',
      classification: '[driverNumber, position]',
      laps: '[driverNumber, lapNumber, durationMs, sector1Ms, sector2Ms, sector3Ms, isPitOutLap(0/1), dateStartOffsetMsFromLapsBaseMs]',
      raceControl: '[lapNumber, category, flag, message] (neutralisation messages only)',
      telemetryPresetSamples: '[offsetMsFromLapStart, speedKmh, throttlePct, brake, gear, rpm, drs] (downsampled)',
    },
    meetings: indexMeetings,
  };
  validateSeason(season, index, meetingFiles);
  for (const warning of warnings) console.warn(`  warning: ${warning}`);

  // All fetching/validation succeeded: only now write anything for this season.
  let totalBytes = 0;
  let changedFiles = 0;
  for (const [meetingKey, meetingFile] of meetingFiles) {
    const { bytes, changed } = await writeIfChanged(path.join(seasonDir, `${meetingKey}.json`), meetingFile);
    totalBytes += bytes;
    if (changed) changedFiles += 1;
  }
  const indexWrite = await writeIfChanged(path.join(seasonDir, 'index.json'), index);
  totalBytes += indexWrite.bytes;
  if (indexWrite.changed) changedFiles += 1;

  const gz = gzipSync(JSON.stringify(index)).length +
    [...meetingFiles.values()].reduce((n, f) => n + gzipSync(JSON.stringify(f)).length, 0);
  const raceSessions = indexMeetings.flatMap((m) => m.sessions).filter((s) => sessionKind(s) === 'race');
  const bundledRaceSessions = raceSessions.filter((s) => s.bundled.stints);
  const presetSessions = indexMeetings.flatMap((m) => m.sessions).filter((s) => s.bundled.telemetryPresets.length > 0);
  console.log(
    `${season}: OK ${indexMeetings.length} meetings (${reused} reused, ${fetched} fetched), ` +
      `${bundledRaceSessions.length}/${raceSessions.length} race/sprint sessions with stints, ` +
      `${presetSessions.length} sessions with telemetry presets, ` +
      `${(totalBytes / 1024).toFixed(1)} KiB total (${(gz / 1024).toFixed(1)} KiB gzip across files), ` +
      `${changedFiles} file(s) changed.`,
  );
  return {
    season,
    meetings: indexMeetings.length,
    raceSessions: raceSessions.length,
    bundledRaceSessions: bundledRaceSessions.length,
    presetSessions: presetSessions.length,
    bytes: totalBytes,
    gz,
    changedFiles,
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const current = await currentSeason();
  if (options.current) options.seasons = [current];
  else if (options.seasons.length === 0) {
    options.seasons = [];
    for (let y = FIRST_OPENF1_SEASON; y <= current; y += 1) options.seasons.push(y);
  }
  for (const season of options.seasons) {
    if (season < FIRST_OPENF1_SEASON) {
      console.error(`Refusing to snapshot ${season}: OpenF1 history starts in ${FIRST_OPENF1_SEASON}.`);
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
  console.log(
    `\nProcessed ${written.length}/${options.seasons.length} seasons ` +
      `(${written.reduce((n, w) => n + w.meetings, 0)} meetings, ` +
      `${written.reduce((n, w) => n + w.bundledRaceSessions, 0)}/${written.reduce((n, w) => n + w.raceSessions, 0)} race/sprint sessions with stints), ` +
      `total ${(written.reduce((n, w) => n + w.bytes, 0) / 1024).toFixed(1)} KiB. ` +
      `Network requests: ${networkRequests}, cache hits: ${cacheHits}.`,
  );
  if (failures.length > 0) {
    console.error(`FAILED seasons: ${failures.length}. No file was written for a failing season.`);
    process.exit(1);
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
