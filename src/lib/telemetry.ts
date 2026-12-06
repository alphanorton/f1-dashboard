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
}

export interface DriverTelemetrySummary {
  topSpeed: number;
  avgSpeed: number;
  fullThrottlePct: number;
  brakingPct: number;
  maxRpm: number;
  drsPct: number;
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

interface NormalizedSample {
  progress: number;
  speed: number;
  throttle: number;
  brake: number;
  gear: number;
  rpm: number;
  drs: number;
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
    if (!Number.isFinite(ms)) continue;
    const rawPct = ((ms - win.startMs) / span) * 100;
    if (rawPct < -2 || rawPct > 102) continue;
    const progress = Math.max(0, Math.min(100, rawPct));
    out.push({
      progress,
      speed: Number.isFinite(s.speed) ? s.speed : 0,
      throttle: Number.isFinite(s.throttle) ? Math.max(0, Math.min(100, s.throttle)) : 0,
      brake: Number.isFinite(s.brake) ? Math.max(0, Math.min(100, s.brake)) : 0,
      gear: Number.isFinite(s.n_gear) ? s.n_gear : 0,
      rpm: Number.isFinite(s.rpm) ? s.rpm : 0,
      drs: Number.isFinite(s.drs) ? s.drs : 0,
    });
  }
  out.sort((a, b) => a.progress - b.progress);
  return out;
}

function sampleAtProgress(
  sorted: NormalizedSample[],
  targetPct: number,
): NormalizedSample | null {
  if (sorted.length === 0) return null;
  if (sorted.length === 1) return sorted[0];

  // Binary search for the first element >= targetPct
  let lo = 0;
  let hi = sorted.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid].progress < targetPct) lo = mid + 1;
    else hi = mid;
  }

  if (lo === 0) return sorted[0];
  const prev = sorted[lo - 1];
  const next = sorted[lo];
  const gap = next.progress - prev.progress;
  if (gap <= 0) return next;
  const ratio = Math.max(0, Math.min(1, (targetPct - prev.progress) / gap));
  const nearest = ratio < 0.5 ? prev : next;

  return {
    progress: targetPct,
    speed: Math.round(prev.speed + (next.speed - prev.speed) * ratio),
    throttle: Math.round(prev.throttle + (next.throttle - prev.throttle) * ratio),
    brake: Math.round(prev.brake + (next.brake - prev.brake) * ratio),
    gear: nearest.gear,
    rpm: Math.round(prev.rpm + (next.rpm - prev.rpm) * ratio),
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

  return {
    topSpeed: Math.round(topSpeed),
    avgSpeed: Math.round(speedSum / norm.length),
    fullThrottlePct: Math.round((fullThrottleCount / norm.length) * 100),
    brakingPct: Math.round((brakingCount / norm.length) * 100),
    maxRpm: Math.round(maxRpm),
    drsPct: Math.round((drsCount / norm.length) * 100),
    sampleCount: norm.length,
  };
}

export function buildAlignedTelemetryComparison(
  samplesA: TelemetryCarSample[],
  samplesB: TelemetryCarSample[],
  lapA: TelemetryLap | null,
  lapB: TelemetryLap | null,
  steps = 100,
): AlignedTelemetryPoint[] {
  const winA = computeLapTimeWindow(lapA);
  const winB = computeLapTimeWindow(lapB);
  const normA = winA ? normalizeSamples(samplesA, winA) : [];
  const normB = winB ? normalizeSamples(samplesB, winB) : [];

  if (normA.length === 0 && normB.length === 0) return [];

  const points: AlignedTelemetryPoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const pct = (i / steps) * 100;
    const a = sampleAtProgress(normA, pct);
    const b = sampleAtProgress(normB, pct);
    points.push({
      progress: Math.round(pct),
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
    });
  }
  return points;
}
