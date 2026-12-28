#!/usr/bin/env node
/**
 * Builds bundled track geometry from free OpenF1 data (api.openf1.org, no key):
 *
 * 1. `public/data/track-zones.json` — sector boundaries and DRS zones as
 *    lap-distance fractions per circuit, derived from the fastest clean
 *    qualifying laps of a recent session (2025; 2026 for circuits only on
 *    the 2026 calendar):
 *      - sector boundaries from `laps.duration_sector_*` timestamps mapped
 *        through the same lap's `location` trace (cumulative chord length);
 *      - DRS zones from `car_data.drs` flap-open values (10/12/14) on the
 *        same laps, clustered across laps (median edges).
 *    `pathOffset`/`pathDirection` map lap fractions onto the bundled SVG
 *    outline's arc-length fractions, fitted by aligning the reference lap's
 *    location trace to the outline (see src/lib/trackZones.ts).
 *
 * 2. Outlines for Bahrain / Jeddah / Imola in `public/data/track-paths.json`,
 *    generated as original SVG from the reference lap's OpenF1 `location`
 *    trace (smoothed, resampled, starting at start/finish, direction of
 *    travel). Chirality is fixed against each circuit's known running
 *    direction (Bahrain clockwise; Jeddah/Imola anti-clockwise), so the
 *    schematic is never a mirror image.
 *
 * Circuits whose last Grand Prix predates OpenF1 (Paul Ricard 2022,
 * Portimao/Sochi/Istanbul 2021) get an explicit `unavailable` entry —
 * sector/DRS geometry is never estimated.
 *
 * Requests are paced and cached under /tmp (override with
 * F1_TRACK_CACHE_DIR) so re-runs are cheap and rate-limit friendly.
 *
 * Usage:
 *   node --experimental-strip-types tools/build-track-geometry.mjs [--only=id,id] [--force-fetch]
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  alignLocationsToTrack,
  sampleSvgPathUniform,
} from '../src/lib/cornerTelemetry.ts';
import {
  circularMedianFrac,
  clusterDrsZones,
  distanceFracAtTime,
  drsIntervalsForLap,
  median,
  mod1,
} from '../src/lib/trackZones.ts';

const ROOT = process.cwd();
const ZONES_FILE = path.join(ROOT, 'public', 'data', 'track-zones.json');
const PATHS_FILE = path.join(ROOT, 'public', 'data', 'track-paths.json');
const CACHE_DIR = process.env.F1_TRACK_CACHE_DIR || '/tmp/f1-track-cache';
fs.mkdirSync(CACHE_DIR, { recursive: true });

const args = process.argv.slice(2);
const onlyArg = args.find((a) => a.startsWith('--only='));
const only = onlyArg ? new Set(onlyArg.split('=')[1].split(',')) : null;
const forceFetch = args.includes('--force-fetch');

/**
 * id: archive/supplemental circuit id; slug: key in track-paths.json;
 * openf1: circuit_short_name match; year: session season to derive from;
 * outlineFromOpenF1: generate the outline from the location trace;
 * clockwise: known running direction (chirality check for new outlines).
 */
const CIRCUITS = [
  { id: 'albert_park', slug: 'albert_park', openf1: /melbourne/i, year: 2025 },
  { id: 'shanghai', slug: 'shanghai', openf1: /shanghai/i, year: 2025 },
  { id: 'suzuka', slug: 'suzuka', openf1: /suzuka/i, year: 2025 },
  { id: 'bahrain', slug: 'bahrain', openf1: /sakhir/i, year: 2025, outlineFromOpenF1: true, clockwise: true },
  { id: 'jeddah', slug: 'jeddah', openf1: /jeddah/i, year: 2025, outlineFromOpenF1: true, clockwise: false },
  { id: 'miami', slug: 'miami', openf1: /miami/i, year: 2025 },
  { id: 'imola', slug: 'imola', openf1: /imola/i, year: 2025, outlineFromOpenF1: true, clockwise: false },
  { id: 'gilles_villeneuve', slug: 'montreal', openf1: /montreal/i, year: 2025 },
  { id: 'monaco', slug: 'monaco', openf1: /monte carlo/i, year: 2025 },
  { id: 'catalunya', slug: 'barcelona', openf1: /catalunya/i, year: 2025 },
  { id: 'red_bull_ring', slug: 'red_bull_ring', openf1: /spielberg/i, year: 2025 },
  { id: 'silverstone', slug: 'silverstone', openf1: /silverstone/i, year: 2025 },
  { id: 'spa', slug: 'spa', openf1: /spa/i, year: 2025 },
  { id: 'hungaroring', slug: 'hungaroring', openf1: /hungaroring/i, year: 2025 },
  { id: 'zandvoort', slug: 'zandvoort', openf1: /zandvoort/i, year: 2025 },
  { id: 'monza', slug: 'monza', openf1: /monza/i, year: 2025 },
  { id: 'madring', slug: 'madrid', openf1: /madring|madrid/i, year: 2026 },
  { id: 'baku', slug: 'baku', openf1: /baku/i, year: 2025 },
  { id: 'sepang', slug: 'sepang', openf1: /kuala lumpur|sepang/i, year: 2026 },
  { id: 'marina_bay', slug: 'singapore', openf1: /singapore/i, year: 2025 },
  { id: 'cota', slug: 'cota', openf1: /austin/i, year: 2025 },
  { id: 'rodriguez', slug: 'mexico', openf1: /mexico/i, year: 2025 },
  { id: 'interlagos', slug: 'interlagos', openf1: /interlagos/i, year: 2025 },
  { id: 'las_vegas', slug: 'las_vegas', openf1: /las vegas/i, year: 2025 },
  { id: 'lusail', slug: 'losail', openf1: /lusail|losail/i, year: 2025 },
  { id: 'yas_marina', slug: 'yas_marina', openf1: /yas marina/i, year: 2025 },
  {
    id: 'paul_ricard',
    unavailable:
      'Last Grand Prix was 2022, before OpenF1 coverage begins (2023), so no free sector/DRS trace exists to derive from.',
  },
  {
    id: 'portimao',
    unavailable:
      'Last Grand Prix was 2021, before OpenF1 coverage begins (2023), so no free sector/DRS trace exists to derive from.',
  },
  {
    id: 'sochi',
    unavailable:
      'Last Grand Prix was 2021, before OpenF1 coverage begins (2023), so no free sector/DRS trace exists to derive from.',
  },
  {
    id: 'istanbul_park',
    unavailable:
      'Last Grand Prix was 2021, before OpenF1 coverage begins (2023), so no free sector/DRS trace exists to derive from.',
  },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let lastReqAt = 0;

async function fetchJson(url) {
  const cacheFile = path.join(
    CACHE_DIR,
    crypto.createHash('sha1').update(url).digest('hex') + '.json',
  );
  if (!forceFetch && fs.existsSync(cacheFile)) {
    return JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
  }
  let lastErr = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    const wait = Math.max(0, lastReqAt + 700 - Date.now());
    if (wait > 0) await sleep(wait);
    lastReqAt = Date.now();
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'f1-dashboard-track-geometry' } });
      if (res.status === 429 || res.status >= 500) {
        lastErr = new Error(`HTTP ${res.status} for ${url}`);
        await sleep(3000 * (attempt + 1));
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      const data = await res.json();
      fs.writeFileSync(cacheFile, JSON.stringify(data));
      return data;
    } catch (err) {
      lastErr = err;
      await sleep(2000 * (attempt + 1));
    }
  }
  throw lastErr ?? new Error(`fetch failed: ${url}`);
}

const iso = (ms) => new Date(ms).toISOString();
const round = (n, dp = 4) => Math.round(n * 10 ** dp) / 10 ** dp;

/** Signed area in SVG coordinates (y down): positive = clockwise on screen. */
function signedArea(pts) {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

/** Resample a closed polyline to `count` arc-length-uniform points. */
function resampleClosed(pts, count) {
  const cum = [0];
  for (let i = 1; i <= pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i % pts.length];
    cum.push(cum[i - 1] + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const total = cum[cum.length - 1];
  const out = [];
  let j = 0;
  for (let i = 0; i < count; i++) {
    const target = (total * i) / count;
    while (j < cum.length - 2 && cum[j + 1] < target) j++;
    const a = pts[j % pts.length];
    const b = pts[(j + 1) % pts.length];
    const seg = cum[j + 1] - cum[j] || 1;
    const r = Math.min(1, Math.max(0, (target - cum[j]) / seg));
    out.push({ x: a.x + r * (b.x - a.x), y: a.y + r * (b.y - a.y) });
  }
  return { points: out, totalLength: total };
}

/** Closed Catmull-Rom spline through pts as an SVG cubic path (same style as traced outlines). */
function catmullRomPath(pts) {
  const n = pts.length;
  const f = (v) => Math.round(v * 10) / 10;
  let d = `M${f(pts[0].x)},${f(pts[0].y)}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
    d += `C${f(c1.x)},${f(c1.y)} ${f(c2.x)},${f(c2.y)} ${f(p2.x)},${f(p2.y)}`;
  }
  return d + 'Z';
}

/**
 * Original outline from a reference lap's OpenF1 location trace: smoothed,
 * arc-length resampled starting at start/finish, scaled into the same
 * 960x720 canvas as the traced outlines. Chirality is chosen so the
 * running direction matches the circuit's known direction.
 */
function outlineFromTrace(trace, t0, t1, clockwise) {
  const inLap = trace.filter((p) => p.t >= t0 && p.t <= t1);
  if (inLap.length < 100) throw new Error(`location trace too short (${inLap.length})`);
  // Moving-average smoothing (window 5 ≈ 1.35 s) removes GPS jitter while
  // keeping corner shapes; endpoints wrap because the lap is a closed loop.
  const smooth = inLap.map((p, i) => {
    let x = 0;
    let y = 0;
    for (let k = -2; k <= 2; k++) {
      const q = inLap[(i + k + inLap.length) % inLap.length];
      x += q.x;
      y += q.y;
    }
    return { x: x / 5, y: y / 5 };
  });
  // Try both chiralities; keep the one whose on-screen running direction
  // matches the known direction (positive signed area = clockwise, y down).
  const candidates = [
    smooth.map((p) => ({ x: p.x, y: -p.y })),
    smooth.map((p) => ({ x: p.x, y: p.y })),
  ];
  const chosen = candidates.find((pts) => (signedArea(pts) > 0) === clockwise);
  if (!chosen) throw new Error('could not determine outline chirality');
  const { points } = resampleClosed(chosen, 150);
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const scale = Math.min(850 / (maxX - minX), 610 / (maxY - minY));
  const offX = 480 - ((minX + maxX) / 2) * scale;
  const offY = 360 - ((minY + maxY) / 2) * scale;
  const scaled = points.map((p) => ({ x: p.x * scale + offX, y: p.y * scale + offY }));
  const sxs = scaled.map((p) => p.x);
  const sys = scaled.map((p) => p.y);
  return {
    w: 960,
    h: 720,
    d: catmullRomPath(scaled),
    bbox: [
      round(Math.min(...sxs), 1),
      round(Math.min(...sys), 1),
      round(Math.max(...sxs), 1),
      round(Math.max(...sys), 1),
    ],
    points: scaled,
  };
}

/**
 * Fits pathOffset/pathDirection for an existing traced outline by aligning
 * the reference lap trace onto it and comparing each sample's outline
 * arc-length fraction with its lap-distance fraction.
 */
function fitPathMapping(trace, t0, t1, trackPath) {
  const trackPts = sampleSvgPathUniform(trackPath.d, 720);
  const inLap = trace.filter((p) => p.t >= t0 && p.t <= t1);
  const aligned = alignLocationsToTrack(
    inLap.map((p) => ({ x: p.x, y: p.y })),
    trackPts,
  );
  // Sequential nearest-point tracking: on circuits whose outline folds
  // back near itself (Monaco, Baku) a global nearest point snaps to the
  // wrong branch; restricting the search to a window around the previous
  // sample's index keeps the arc fraction continuous along the lap.
  const samples = [];
  let prevIdx = null;
  inLap.forEach((p, i) => {
    const lapFrac = distanceFracAtTime(trace, p.t, t0, t1);
    if (lapFrac === null) return;
    let bestIdx = 0;
    let bestD = Infinity;
    const consider = (j) => {
      const tp = trackPts[((j % trackPts.length) + trackPts.length) % trackPts.length];
      const d2 = (aligned.points[i].x - tp.x) ** 2 + (aligned.points[i].y - tp.y) ** 2;
      if (d2 < bestD) {
        bestD = d2;
        bestIdx = ((j % trackPts.length) + trackPts.length) % trackPts.length;
      }
    };
    if (prevIdx === null) {
      for (let j = 0; j < trackPts.length; j++) consider(j);
    } else {
      for (let j = prevIdx - 45; j <= prevIdx + 45; j++) consider(j);
    }
    prevIdx = bestIdx;
    samples.push({ lapFrac, arcFrac: bestIdx / trackPts.length });
  });
  // Fit both directions and keep the one with the smaller residual: the
  // outline may run with or against the direction of travel, and comparing
  // arc fractions half a lap apart cannot tell the two apart.
  const fit = (direction) => {
    const offsets = samples.map((s) => mod1(s.arcFrac - direction * s.lapFrac));
    const offset = circularMedianFrac(offsets);
    const residuals = offsets
      .map((o) => {
        const d = Math.abs(o - offset);
        return Math.min(d, 1 - d);
      })
      .sort((a, b) => a - b);
    return { offset, p90: residuals[Math.floor(residuals.length * 0.9)] ?? 0 };
  };
  const forward = fit(1);
  const reverse = fit(-1);
  const direction = forward.p90 <= reverse.p90 ? 1 : -1;
  const best = direction === 1 ? forward : reverse;
  return {
    pathOffset: round(best.offset),
    pathDirection: direction,
    mappingResidualP90: round(best.p90),
    alignmentRmsePx: aligned.rmsePx,
    alignedSamples: inLap
      .map((p, i) => ({
        lapFrac: distanceFracAtTime(trace, p.t, t0, t1),
        x: aligned.points[i].x,
        y: aligned.points[i].y,
      }))
      .filter((s) => s.lapFrac !== null),
  };
}

/**
 * Sector/DRS segment polylines in outline coordinates, for outlines whose
 * path order does not follow the lap (dash segments would misplace).
 * Points are the aligned reference-lap trace snapped onto the outline.
 */
function buildSegmentPolylines(alignedSamples, trackPath, sectorBoundaries, drsZones) {
  const dense = sampleSvgPathUniform(trackPath.d, 1440);
  const snap = (pt) => {
    let best = dense[0];
    let bestD = Infinity;
    for (const tp of dense) {
      const d2 = (pt.x - tp.x) ** 2 + (pt.y - tp.y) ** 2;
      if (d2 < bestD) {
        bestD = d2;
        best = tp;
      }
    }
    return [round(best.x, 1), round(best.y, 1)];
  };
  const pointAt = (frac) => {
    const f = mod1(frac);
    let prev = alignedSamples[alignedSamples.length - 1];
    for (const s of alignedSamples) {
      if (s.lapFrac >= f) {
        const span = s.lapFrac - prev.lapFrac;
        const r = span > 0 ? (f - prev.lapFrac) / span : 0;
        return { x: prev.x + r * (s.x - prev.x), y: prev.y + r * (s.y - prev.y) };
      }
      prev = s;
    }
    return alignedSamples[0];
  };
  const segment = (a, b) => {
    const pts = [pointAt(a)];
    if (b <= 1) {
      for (const s of alignedSamples) if (s.lapFrac > a && s.lapFrac < b) pts.push(s);
    } else {
      for (const s of alignedSamples) if (s.lapFrac > a) pts.push(s);
      for (const s of alignedSamples) if (s.lapFrac < b - 1) pts.push(s);
    }
    pts.push(pointAt(b));
    const snapped = pts.map(snap);
    // Repair snap jumps: where the nearest outline point leapt to another
    // branch (tight parallel sections), fall back to the aligned trace
    // point so the polyline never cuts a chord across the circuit.
    const diag = Math.hypot(
      trackPath.bbox[2] - trackPath.bbox[0],
      trackPath.bbox[3] - trackPath.bbox[1],
    );
    for (let i = 1; i < snapped.length; i++) {
      const jump = Math.hypot(snapped[i][0] - snapped[i - 1][0], snapped[i][1] - snapped[i - 1][1]);
      const traceStep = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      if (jump > Math.max(0.06 * diag, 4 * traceStep)) {
        snapped[i] = [round(pts[i].x, 1), round(pts[i].y, 1)];
      }
    }
    const deduped = snapped.filter(
      (p, i) => i === 0 || p[0] !== snapped[i - 1][0] || p[1] !== snapped[i - 1][1],
    );
    if (deduped.length <= 56) return deduped;
    const out = [];
    for (let i = 0; i < 56; i++) {
      out.push(deduped[Math.round((i / 55) * (deduped.length - 1))]);
    }
    return out;
  };
  const [b1, b2] = sectorBoundaries;
  return {
    sectors: [segment(0, b1), segment(b1, b2), segment(b2, 1)],
    drs: drsZones.map(([a, b]) => segment(a, b)),
  };
}

const trackPaths = JSON.parse(fs.readFileSync(PATHS_FILE, 'utf8'));
const existingZones = fs.existsSync(ZONES_FILE)
  ? JSON.parse(fs.readFileSync(ZONES_FILE, 'utf8'))
  : { circuits: {} };
const zones = { ...(existingZones.circuits ?? {}) };

const sessionsByYear = new Map();
async function qualifyingSessions(year) {
  if (!sessionsByYear.has(year)) {
    sessionsByYear.set(
      year,
      await fetchJson(`https://api.openf1.org/v1/sessions?year=${year}&session_name=Qualifying`),
    );
  }
  return sessionsByYear.get(year);
}

async function deriveForYear(circuit, year) {
  const sessions = await qualifyingSessions(year);
  const session = sessions.find((s) => circuit.openf1.test(s.circuit_short_name || ''));
  if (!session) throw new Error(`no ${year} qualifying session matching ${circuit.openf1}`);
  const laps = await fetchJson(`https://api.openf1.org/v1/laps?session_key=${session.session_key}`);
  const timed = laps
    .filter(
      (l) =>
        !l.is_pit_out_lap &&
        typeof l.lap_duration === 'number' &&
        l.lap_duration > 40 &&
        l.date_start &&
        typeof l.duration_sector_1 === 'number' &&
        typeof l.duration_sector_2 === 'number' &&
        typeof l.duration_sector_3 === 'number',
    )
    .sort((a, b) => a.lap_duration - b.lap_duration);
  const referenceLaps = [];
  const seenDrivers = new Set();
  for (const lap of timed) {
    if (seenDrivers.has(lap.driver_number)) continue;
    seenDrivers.add(lap.driver_number);
    referenceLaps.push(lap);
    if (referenceLaps.length === 3) break;
  }
  if (referenceLaps.length === 0) throw new Error('no timed laps with sector durations');

  const sector1 = [];
  const sector2 = [];
  const drsPerLap = [];
  let fastestTrace = null;
  for (const lap of referenceLaps) {
    const t0 = Date.parse(lap.date_start);
    const t1 = t0 + lap.lap_duration * 1000;
    const from = encodeURIComponent(iso(t0 - 2000));
    const to = encodeURIComponent(iso(t1 + 2000));
    const locations = await fetchJson(
      `https://api.openf1.org/v1/location?session_key=${session.session_key}&driver_number=${lap.driver_number}&date>=${from}&date<=${to}`,
    );
    const car = await fetchJson(
      `https://api.openf1.org/v1/car_data?session_key=${session.session_key}&driver_number=${lap.driver_number}&date>=${from}&date<=${to}`,
    );
    const trace = locations
      .map((p) => ({ t: Date.parse(p.date), x: Number(p.x), y: Number(p.y) }))
      .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.x) && Number.isFinite(p.y))
      .sort((a, b) => a.t - b.t);
    if (trace.length < 100) throw new Error(`location trace too short (${trace.length})`);
    const b1 = distanceFracAtTime(trace, t0 + lap.duration_sector_1 * 1000, t0, t1);
    const b2 = distanceFracAtTime(
      trace,
      t0 + (lap.duration_sector_1 + lap.duration_sector_2) * 1000,
      t0,
      t1,
    );
    if (b1 === null || b2 === null || !(b1 > 0.05 && b1 < b2 && b2 < 0.98)) {
      throw new Error(`implausible sector boundaries ${b1} ${b2}`);
    }
    sector1.push(b1);
    sector2.push(b2);
    drsPerLap.push(
      drsIntervalsForLap(
        car.map((c) => ({ t: Date.parse(c.date), drs: Number(c.drs) })),
        trace,
        t0,
        t1,
      ),
    );
    if (!fastestTrace) fastestTrace = { trace, t0, t1 };
  }

  let mapping;
  if (circuit.outlineFromOpenF1) {
    const outline = outlineFromTrace(
      fastestTrace.trace,
      fastestTrace.t0,
      fastestTrace.t1,
      circuit.clockwise,
    );
    trackPaths[circuit.slug] = {
      w: outline.w,
      h: outline.h,
      d: outline.d,
      bbox: outline.bbox,
      source: 'openf1-location',
      sourceSeason: year,
      sessionKey: session.session_key,
    };
    // Path starts at start/finish and runs in the direction of travel.
    mapping = { pathOffset: 0, pathDirection: 1, mappingResidualP90: 0 };
    console.log(
      `OUTLINE ${circuit.id}: bbox ${outline.bbox.join(',')} signedArea ${Math.round(signedArea(outline.points))}`,
    );
  } else {
    const trackPath = trackPaths[circuit.slug];
    if (!trackPath) throw new Error(`no outline for slug ${circuit.slug}`);
    mapping = fitPathMapping(fastestTrace.trace, fastestTrace.t0, fastestTrace.t1, trackPath);
  }

  const sectorBoundaries = [round(median(sector1)), round(median(sector2))];
  const drsZones = clusterDrsZones(drsPerLap).map(([a, b]) => [round(a), round(b)]);
  const entry = {
    status: 'derived',
    season: year,
    sessionKey: session.session_key,
    sessionName: session.session_name,
    circuitShortName: session.circuit_short_name,
    referenceLaps: referenceLaps.map((l) => ({
      driverNumber: l.driver_number,
      lapNumber: l.lap_number,
      lapDurationSec: l.lap_duration,
    })),
    sectorBoundariesLapFrac: sectorBoundaries,
    drsZonesLapFrac: drsZones,
    ...(drsZones.length === 0
      ? {
          drsNote: `No DRS flap-open samples (drs 10/12/14) on the ${year} qualifying reference laps, so no DRS zones are drawn.`,
        }
      : {}),
    pathOffset: mapping.pathOffset,
    pathDirection: mapping.pathDirection,
    mappingResidualP90: mapping.mappingResidualP90,
  };
  // Outlines whose path order does not follow the lap (residual p90 above
  // 2% of a lap) get explicit segment polylines instead of dash segments.
  if (mapping.mappingResidualP90 > 0.02 && mapping.alignedSamples) {
    entry.segmentPolylines = buildSegmentPolylines(
      mapping.alignedSamples,
      trackPaths[circuit.slug],
      sectorBoundaries,
      drsZones,
    );
  }
  return entry;
}

let derived = 0;
let unavailable = 0;
for (const circuit of CIRCUITS) {
  if (only && !only.has(circuit.id)) continue;
  if (circuit.unavailable) {
    zones[circuit.id] = { status: 'unavailable', reason: circuit.unavailable };
    unavailable++;
    console.log(`UNAVAILABLE ${circuit.id}: pre-OpenF1`);
    continue;
  }
  // Prefer the configured season; fall back to earlier OpenF1 seasons when
  // a session has no laps (Baku 2025) or no DRS flap data (Las Vegas 2025
  // reports drs=9 throughout). The season actually used is recorded in the
  // entry and shown in the UI legend; layout gating uses that season.
  const years = [circuit.year, circuit.year - 1, circuit.year - 2].filter((y) => y >= 2023);
  let best = null;
  for (const year of years) {
    try {
      const entry = await deriveForYear(circuit, year);
      if (!best) best = entry;
      if (entry.drsZonesLapFrac.length > 0) {
        best = entry;
        break;
      }
      console.log(`  ${circuit.id} ${year}: sectors derived, no DRS flap data; trying earlier season`);
    } catch (err) {
      console.warn(`  ${circuit.id} ${year}: ${err.message}`);
    }
  }
  if (!best) {
    console.warn(`FAILED ${circuit.id}: no usable OpenF1 session`);
    continue;
  }
  zones[circuit.id] = best;
  derived++;
  console.log(
    `OK ${circuit.id.padEnd(18)} ${best.season} ${best.circuitShortName} sectors ${best.sectorBoundariesLapFrac.join('/')} drs ${best.drsZonesLapFrac.length} ${JSON.stringify(best.drsZonesLapFrac)} offset ${best.pathOffset} dir ${best.pathDirection} residP90 ${best.mappingResidualP90}${best.segmentPolylines ? ' polylines' : ''}`,
  );
}

fs.writeFileSync(PATHS_FILE, JSON.stringify(trackPaths));
fs.writeFileSync(
  ZONES_FILE,
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      source: 'OpenF1 (api.openf1.org) qualifying laps, location and car_data',
      method:
        'Sector boundaries: lap sector-duration timestamps mapped to lap-distance fractions via the same lap location trace. DRS zones: car_data drs flap-open (10/12/14) runs on the fastest clean qualifying laps (distinct drivers), clustered across laps with median edges. pathOffset/pathDirection map lap fractions onto the bundled outline arc-length fractions; segmentPolylines replace dash segments where the outline path order does not follow the lap. Built by tools/build-track-geometry.mjs.',
      circuits: zones,
    },
    null,
    1,
  ) + '\n',
);
console.log(`Derived ${derived}, unavailable ${unavailable}, total entries ${Object.keys(zones).length}`);
