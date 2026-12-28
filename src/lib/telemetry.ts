export interface TelemetryLap {
  lap_number: number;
  driver_number: number;
  lap_duration: number | null;
  duration_sector_1?: number | null;
  duration_sector_2?: number | null;
  duration_sector_3?: number | null;
  is_pit_out_lap?: boolean;
  date_start: string | null;
}

export interface TelemetryCarSample {
  date: string;
  speed: number;
  rpm: number;
  n_gear: number;
  throttle: number;
  brake: number;
  drs: number;
}

export interface TelemetryWindow {
  startMs: number;
  endMs: number;
  durationSec: number;
  startIso: string;
  endIso: string;
}

export interface AlignedTelemetryPoint {
  progress: number;
  speedA: number | null;
  speedB: number | null;
  speedDelta: number | null;
  throttleA: number | null;
  throttleB: number | null;
  brakeA: number | null;
  brakeB: number | null;
  gearA: number | null;
  gearB: number | null;
  rpmA: number | null;
  rpmB: number | null;
  drsA: number | null;
  drsB: number | null;
  /**
   * Seconds Driver A needed to reach this point minus Driver B. Positive: B was ahead.
   * Only available when the comparison is aligned by distance.
   */
  deltaTime: number | null;
}

/** 'distance' integrates speed over time to get track position; 'time' uses the share of lap time. */
export type TelemetryAlignment = 'distance' | 'time';

export interface TelemetryComparison {
  points: AlignedTelemetryPoint[];
  /** What the points are actually aligned by (distance falls back to time when data has gaps). */
  alignment: TelemetryAlignment;
  requested: TelemetryAlignment;
  /** Share (0..1) of each lap's duration spanned by the returned car samples, null when there are none. */
  coverageA: number | null;
  coverageB: number | null;
}

export interface DriverTelemetrySummary {
  topSpeed: number;
  avgSpeed: number;
  fullThrottlePct: number;
  brakingPct: number;
  maxRpm: number;
  drsPct: number;
  hasDrs?: boolean;
  sampleCount: number;
}

export function isValidTimedLap(lap: TelemetryLap): boolean {
  return (
    typeof lap.lap_duration === 'number' &&
    Number.isFinite(lap.lap_duration) &&
    lap.lap_duration > 10 &&
    typeof lap.date_start === 'string' &&
    Number.isFinite(Date.parse(lap.date_start))
  );
}

export function pickBestLap(laps: TelemetryLap[]): TelemetryLap | null {
  const timed = laps.filter(isValidTimedLap);
  if (timed.length === 0) return null;
  const clean = timed.filter((l) => !l.is_pit_out_lap);
  const pool = clean.length > 0 ? clean : timed;
  return pool.reduce((best, cur) =>
    (cur.lap_duration as number) < (best.lap_duration as number) ? cur : best,
  );
}

export function computeLapTimeWindow(lap: TelemetryLap | null): TelemetryWindow | null {
  if (!lap || !isValidTimedLap(lap)) return null;
  const startMs = Date.parse(lap.date_start as string);
  const durationSec = lap.lap_duration as number;
  const endMs = startMs + durationSec * 1000;
  // Pad by 250ms on either side so start/finish samples are included in API date filters.
  const padMs = 250;
  return {
    startMs,
    endMs,
    durationSec,
    startIso: new Date(startMs - padMs).toISOString(),
    endIso: new Date(endMs + padMs).toISOString(),
  };
}

/** Interpolate only between samples at most this far apart; larger holes stay empty. */
const MAX_INTERP_GAP_SEC = 2;
/** Distance integration needs near-continuous data: at least this much of the lap covered... */
const MIN_DISTANCE_COVERAGE = 0.9;
/** ...with no hole longer than this (car_data normally arrives at ~3.7 Hz). */
const MAX_DISTANCE_GAP_SEC = 2;
/** Allowed slack (in axis percent) before the first / after the last sample. */
const EDGE_TOLERANCE_PCT = 1;
const EPS = 1e-6;

interface NormalizedSample {
  /** Share of lap time, 0..100. */
  progress: number;
  /** Seconds since the lap started. */
  tSec: number;
  /** Position on the active axis (time share or distance share), 0..100. */
  x: number;
  speed: number;
  throttle: number;
  brake: number;
  gear: number;
  rpm: number;
  drs: number;
}

function clampPct(v: number): number {
  return Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 0;
}

function normalizeSamples(
  samples: TelemetryCarSample[],
  win: TelemetryWindow,
): NormalizedSample[] {
  const span = win.endMs - win.startMs;
  if (span <= 0 || samples.length === 0) return [];
  const out: NormalizedSample[] = [];
  for (const s of samples) {
    const ms = Date.parse(s.date);
    // A sample without a usable speed would draw as a false 0 km/h dip, so drop it entirely.
    if (!Number.isFinite(ms) || !Number.isFinite(s.speed) || s.speed < 0) continue;
    const rawPct = ((ms - win.startMs) / span) * 100;
    if (rawPct < -2 || rawPct > 102) continue;
    const progress = Math.max(0, Math.min(100, rawPct));
    out.push({
      progress,
      tSec: Math.max(0, Math.min(win.durationSec, (ms - win.startMs) / 1000)),
      x: progress,
      speed: s.speed,
      throttle: clampPct(s.throttle),
      brake: clampPct(s.brake),
      gear: Number.isFinite(s.n_gear) ? s.n_gear : 0,
      rpm: Number.isFinite(s.rpm) ? s.rpm : 0,
      drs: Number.isFinite(s.drs) ? s.drs : 0,
    });
  }
  out.sort((a, b) => a.progress - b.progress);
  return out;
}

function coverageOf(norm: NormalizedSample[], win: TelemetryWindow | null): number | null {
  if (!win || norm.length === 0) return null;
  const first = norm[0].tSec;
  const last = norm[norm.length - 1].tSec;
  return Math.max(0, Math.min(1, (last - first) / win.durationSec));
}

/**
 * Re-maps samples from "share of lap time" onto "share of lap distance".
 * OpenF1 has no distance channel, so distance is the running integral of speed (trapezoid rule),
 * scaled so the lap ends at exactly 100 % (both laps finish on the same line, which removes
 * most of the integration drift). Returns null when the data is too sparse to trust.
 */
function toDistanceAxis(norm: NormalizedSample[], win: TelemetryWindow): NormalizedSample[] | null {
  if (norm.length < 3) return null;
  const sorted = [...norm].sort((a, b) => a.tSec - b.tSec);
  const dur = win.durationSec;
  const first = sorted[0];
  const last = sorted[sorted.length - 1];

  if ((last.tSec - first.tSec) / dur < MIN_DISTANCE_COVERAGE) return null;
  if (first.tSec > MAX_DISTANCE_GAP_SEC || dur - last.tSec > MAX_DISTANCE_GAP_SEC) return null;
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].tSec - sorted[i - 1].tSec > MAX_DISTANCE_GAP_SEC) return null;
  }

  // Pin the ends of the lap so the integral spans the whole lap time.
  const pts: NormalizedSample[] = [];
  if (first.tSec > 0) pts.push({ ...first, tSec: 0 });
  pts.push(...sorted);
  if (last.tSec < dur) pts.push({ ...last, tSec: dur });

  const dist: number[] = [0];
  for (let i = 1; i < pts.length; i++) {
    const dt = pts[i].tSec - pts[i - 1].tSec;
    const avgMps = (pts[i].speed + pts[i - 1].speed) / 2 / 3.6;
    dist.push(dist[i - 1] + avgMps * dt);
  }
  const total = dist[dist.length - 1];
  if (!(total > 0)) return null;
  return pts.map((p, i) => ({ ...p, x: (dist[i] / total) * 100 }));
}

interface ResampledPoint {
  tSec: number;
  speed: number;
  throttle: number;
  brake: number;
  gear: number;
  rpm: number;
  drs: number;
}

function pointFrom(s: NormalizedSample): ResampledPoint {
  return { tSec: s.tSec, speed: s.speed, throttle: s.throttle, brake: s.brake, gear: s.gear, rpm: s.rpm, drs: s.drs };
}

/**
 * Value of the lap at axis position `target`. Returns null when the position is outside the
 * recorded data or sits inside a hole larger than MAX_INTERP_GAP_SEC, so charts show a gap
 * instead of a made-up flat line.
 */
function sampleAtX(sorted: NormalizedSample[], target: number): ResampledPoint | null {
  if (sorted.length === 0) return null;
  const firstX = sorted[0].x;
  const lastX = sorted[sorted.length - 1].x;
  if (target < firstX - EDGE_TOLERANCE_PCT || target > lastX + EDGE_TOLERANCE_PCT) return null;
  if (sorted.length === 1) return pointFrom(sorted[0]);

  // Binary search for the first element >= target.
  let lo = 0;
  let hi = sorted.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid].x < target) lo = mid + 1;
    else hi = mid;
  }

  if (lo === 0) return pointFrom(sorted[0]);
  const prev = sorted[lo - 1];
  const next = sorted[lo];
  if (Math.abs(next.x - target) < EPS) return pointFrom(next);
  if (Math.abs(prev.x - target) < EPS) return pointFrom(prev);
  if (next.x < target) return pointFrom(next); // inside the end tolerance

  if (next.tSec - prev.tSec > MAX_INTERP_GAP_SEC) return null;
  const gap = next.x - prev.x;
  if (gap <= 0) return pointFrom(next);
  const ratio = Math.max(0, Math.min(1, (target - prev.x) / gap));
  const nearest = ratio < 0.5 ? prev : next;
  const lerp = (a: number, b: number) => a + (b - a) * ratio;

  return {
    tSec: lerp(prev.tSec, next.tSec),
    speed: Math.round(lerp(prev.speed, next.speed)),
    throttle: Math.round(lerp(prev.throttle, next.throttle)),
    rpm: Math.round(lerp(prev.rpm, next.rpm)),
    // Brake (on/off), gear and DRS are discrete: interpolating them draws ramps that never happened.
    brake: nearest.brake,
    gear: nearest.gear,
    drs: nearest.drs,
  };
}

export function summarizeTelemetry(samples: TelemetryCarSample[], win: TelemetryWindow | null): DriverTelemetrySummary | null {
  if (!win) return null;
  const norm = normalizeSamples(samples, win);
  if (norm.length === 0) return null;

  let topSpeed = 0;
  let speedSum = 0;
  let maxRpm = 0;
  let fullThrottleCount = 0;
  let brakingCount = 0;
  let drsCount = 0;

  for (const s of norm) {
    if (s.speed > topSpeed) topSpeed = s.speed;
    if (s.rpm > maxRpm) maxRpm = s.rpm;
    speedSum += s.speed;
    if (s.throttle >= 95) fullThrottleCount += 1;
    if (s.brake > 0) brakingCount += 1;
    if (s.drs >= 10) drsCount += 1;
  }

  const hasDrs = samples.some(
    (s) => typeof s.drs === 'number' && Number.isFinite(s.drs) && Date.parse(s.date) >= win.startMs - 500,
  );

  return {
    topSpeed: Math.round(topSpeed),
    avgSpeed: Math.round(speedSum / norm.length),
    fullThrottlePct: Math.round((fullThrottleCount / norm.length) * 100),
    brakingPct: Math.round((brakingCount / norm.length) * 100),
    maxRpm: Math.round(maxRpm),
    drsPct: Math.round((drsCount / norm.length) * 100),
    hasDrs,
    sampleCount: norm.length,
  };
}

export function compareTelemetry(
  samplesA: TelemetryCarSample[],
  samplesB: TelemetryCarSample[],
  lapA: TelemetryLap | null,
  lapB: TelemetryLap | null,
  opts: { steps?: number; alignBy?: TelemetryAlignment } = {},
): TelemetryComparison {
  const steps = Math.max(1, Math.floor(opts.steps ?? 100));
  const requested = opts.alignBy ?? 'time';
  const winA = computeLapTimeWindow(lapA);
  const winB = computeLapTimeWindow(lapB);
  const normA = winA ? normalizeSamples(samplesA, winA) : [];
  const normB = winB ? normalizeSamples(samplesB, winB) : [];
  const coverageA = coverageOf(normA, winA);
  const coverageB = coverageOf(normB, winB);

  if (normA.length === 0 && normB.length === 0) {
    return { points: [], alignment: requested, requested, coverageA, coverageB };
  }

  let alignment: TelemetryAlignment = 'time';
  let axisA = normA;
  let axisB = normB;
  if (requested === 'distance') {
    const distA = normA.length > 0 && winA ? toDistanceAxis(normA, winA) : null;
    const distB = normB.length > 0 && winB ? toDistanceAxis(normB, winB) : null;
    // Both laps must be on the same axis, so one unreliable lap sends the pair back to time.
    if ((normA.length === 0 || distA) && (normB.length === 0 || distB)) {
      alignment = 'distance';
      axisA = distA ?? [];
      axisB = distB ?? [];
    }
  }

  const round3 = (v: number) => Math.round(v * 1000) / 1000;
  const points: AlignedTelemetryPoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const pct = (i / steps) * 100;
    const a = sampleAtX(axisA, pct);
    const b = sampleAtX(axisB, pct);
    points.push({
      progress: Math.round(pct * 100) / 100,
      speedA: a ? a.speed : null,
      speedB: b ? b.speed : null,
      speedDelta: a && b ? a.speed - b.speed : null,
      throttleA: a ? a.throttle : null,
      throttleB: b ? b.throttle : null,
      brakeA: a ? a.brake : null,
      brakeB: b ? b.brake : null,
      gearA: a ? a.gear : null,
      gearB: b ? b.gear : null,
      rpmA: a ? a.rpm : null,
      rpmB: b ? b.rpm : null,
      drsA: a ? a.drs : null,
      drsB: b ? b.drs : null,
      deltaTime: alignment === 'distance' && a && b ? round3(a.tSec - b.tSec) : null,
    });
  }
  return { points, alignment, requested, coverageA, coverageB };
}

/** Kept for existing callers: returns only the points. Defaults to the original time alignment. */
export function buildAlignedTelemetryComparison(
  samplesA: TelemetryCarSample[],
  samplesB: TelemetryCarSample[],
  lapA: TelemetryLap | null,
  lapB: TelemetryLap | null,
  steps = 100,
  alignBy: TelemetryAlignment = 'time',
): AlignedTelemetryPoint[] {
  return compareTelemetry(samplesA, samplesB, lapA, lapB, { steps, alignBy }).points;
}

export interface SectorDelta {
  sector: 1 | 2 | 3;
  timeA: number | null;
  timeB: number | null;
  /** A minus B in seconds; positive means B was quicker in this sector. */
  deltaSec: number | null;
}

export interface SectorDeltaSummary {
  sectors: SectorDelta[];
  /** Sector where the slower-overall driver lost the most time, if sectors are complete. */
  biggestLossSector: 1 | 2 | 3 | null;
  /** Plain-language sentence, e.g. "NOR lost most time in sector 2 (+0.214s to VER)." */
  summary: string | null;
}

/**
 * Where time was lost, from the two laps' sector times. Only sectors both
 * laps recorded are compared; nothing is estimated for missing sectors.
 */
export function sectorDeltaSummary(
  lapA: TelemetryLap | null,
  lapB: TelemetryLap | null,
  labelA: string,
  labelB: string,
): SectorDeltaSummary {
  const pick = (lap: TelemetryLap | null, sector: 1 | 2 | 3): number | null => {
    if (!lap) return null;
    const value = sector === 1 ? lap.duration_sector_1 : sector === 2 ? lap.duration_sector_2 : lap.duration_sector_3;
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
  };
  const sectors: SectorDelta[] = ([1, 2, 3] as const).map((sector) => {
    const timeA = pick(lapA, sector);
    const timeB = pick(lapB, sector);
    return { sector, timeA, timeB, deltaSec: timeA != null && timeB != null ? timeA - timeB : null };
  });
  const comparable = sectors.filter((s) => s.deltaSec != null);
  if (comparable.length === 0) return { sectors, biggestLossSector: null, summary: null };

  const totalDelta = comparable.reduce((sum, s) => sum + (s.deltaSec as number), 0);
  const fmt = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(3)}s`;
  if (Math.abs(totalDelta) < 0.005) {
    return {
      sectors,
      biggestLossSector: null,
      summary: `${labelA} and ${labelB} were effectively level across the recorded sectors (${fmt(totalDelta)} in total).`,
    };
  }
  const loserIsA = totalDelta > 0;
  const loser = loserIsA ? labelA : labelB;
  const winner = loserIsA ? labelB : labelA;
  // The loser's biggest loss: largest positive delta for A, largest negative for B.
  const worst = comparable.reduce((acc, s) => {
    const loss = loserIsA ? (s.deltaSec as number) : -(s.deltaSec as number);
    const accLoss = loserIsA ? (acc.deltaSec as number) : -(acc.deltaSec as number);
    return loss > accLoss ? s : acc;
  });
  const worstLoss = loserIsA ? (worst.deltaSec as number) : -(worst.deltaSec as number);
  const gains = comparable
    .filter((s) => s.sector !== worst.sector && (loserIsA ? (s.deltaSec as number) < -0.005 : (s.deltaSec as number) > 0.005))
    .map((s) => `sector ${s.sector}`);
  const summary =
    worstLoss > 0.005
      ? `${loser} lost most time in sector ${worst.sector} (${fmt(worstLoss)} to ${winner})` +
        (gains.length > 0 ? `, while clawing some back in ${gains.join(' and ')}.` : '.')
      : `${loser} was slower overall (${fmt(Math.abs(totalDelta))}) without one sector standing out.`;
  return { sectors, biggestLossSector: worstLoss > 0.005 ? worst.sector : null, summary };
}
