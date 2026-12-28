import { fetchOpenF1 } from '@/lib/openf1Client';
import type { LiveSessionInfo } from '@/lib/liveTiming';
import type { ReplayDataset } from '@/lib/sessionReplay';
import { normalizedRaceName, type OpenF1Session } from '@/lib/tyreStrategyApi';

export const LOCATION_CHUNK_MS = 120_000; // 2-minute chunks (strictly low-volume)
export const LIVE_LOCATION_WINDOW_MS = 90_000; // 90s sliding window for Live Timing
export const LIVE_LOCATION_POLL_MS = 4_500;
export const DOWNSAMPLE_BUCKET_MS = 1_000; // ~1 point per second per driver
export const MAX_INTERPOLATION_GAP_MS = 10_000;
export const MAX_OUTLINE_WINDOW_MS = 210_000; // 3.5 min cap for single-driver lap outline
const FALLBACK_SHORT_WINDOW_MS = 150_000; // 2.5 min cap for bounded fallback search
const MAX_CACHED_CHUNKS = 40;

export interface OpenF1LocationRaw {
  date: string;
  driver_number: number;
  x: number;
  y: number;
  z?: number;
}

export interface OpenF1LapSummaryRaw {
  driver_number: number;
  lap_number: number;
  date_start?: string | null;
  lap_duration?: number | null;
  is_pit_out_lap?: boolean | null;
}

export interface LocationSample {
  timeMs: number;
  x: number;
  y: number;
}

export interface ChunkBounds {
  chunkIndex: number;
  startMs: number;
  endMs: number;
}

export interface SessionLocationChunk {
  sessionKey: number;
  chunkIndex: number;
  startMs: number;
  endMs: number;
  byDriver: Map<string, LocationSample[]>;
}

export interface OutlineTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
  flipY: boolean;
}

export interface TrackOutlineGeometry {
  sessionKey: number;
  driverNumber: string;
  lapNumber: number | null;
  width: number;
  height: number;
  viewBox: string;
  viewBoxBounds: [number, number, number, number];
  unitScale: number;
  pathD: string;
  startPoint: { x: number; y: number } | null;
  transform: OutlineTransform;
  sampleCount: number;
}

export interface OutlineLapWindow {
  driverNumber: string;
  lapNumber: number | null;
  startMs: number;
  endMs: number;
}

export interface CarMarkerInput {
  driverNumber: string;
  code: string;
  teamColor: string;
  position: number | null;
  inPit?: boolean;
}

export interface PlottedCarMarker extends CarMarkerInput {
  x: number;
  y: number;
}

export interface PositionedCarMarker extends PlottedCarMarker {
  labelX: number;
  labelY: number;
  pillW: number;
  pillH: number;
  fontSize: number;
  dotR: number;
  displaced: boolean;
}

export interface OpenF1SessionSummary extends OpenF1Session {
  location?: string;
  circuit_short_name?: string;
  year?: number;
}

// ==================== In-Memory Caches ====================

const chunkCache = new Map<string, SessionLocationChunk>();
const outlineCache = new Map<number, TrackOutlineGeometry>();
const sessionsByYearCache = new Map<number, OpenF1SessionSummary[]>();

export function locationChunkCacheKey(sessionKey: number, chunkIndex: number): string {
  return `${sessionKey}:${chunkIndex}`;
}

export function getCachedLocationChunk(sessionKey: number, chunkIndex: number): SessionLocationChunk | null {
  const key = locationChunkCacheKey(sessionKey, chunkIndex);
  const existing = chunkCache.get(key);
  if (!existing) return null;
  chunkCache.delete(key);
  chunkCache.set(key, existing);
  return existing;
}

export function setCachedLocationChunk(chunk: SessionLocationChunk): void {
  const key = locationChunkCacheKey(chunk.sessionKey, chunk.chunkIndex);
  if (chunkCache.has(key)) {
    chunkCache.delete(key);
  }
  chunkCache.set(key, chunk);
  while (chunkCache.size > MAX_CACHED_CHUNKS) {
    const oldest = chunkCache.keys().next().value;
    if (oldest === undefined) break;
    chunkCache.delete(oldest);
  }
}

export function getCachedTrackOutline(sessionKey: number): TrackOutlineGeometry | null {
  return outlineCache.get(sessionKey) ?? null;
}

export function setCachedTrackOutline(outline: TrackOutlineGeometry): void {
  outlineCache.set(outline.sessionKey, outline);
}

/** Test hook to isolate in-memory caches across unit tests. */
export function clearOpenF1LocationCaches(): void {
  chunkCache.clear();
  outlineCache.clear();
  sessionsByYearCache.clear();
}

// ==================== Chunking & Query Builders ====================

export function getChunkBounds(timeMs: number, chunkMs = LOCATION_CHUNK_MS): ChunkBounds {
  const safeChunkMs = Math.max(10_000, chunkMs);
  const safeTime = Number.isFinite(timeMs) ? timeMs : 0;
  const chunkIndex = Math.floor(safeTime / safeChunkMs);
  const startMs = chunkIndex * safeChunkMs;
  const endMs = startMs + safeChunkMs;
  return { chunkIndex, startMs, endMs };
}

export function getChunksForPlayback(
  currentTimeMs: number,
  sessionStartMs: number,
  sessionEndMs: number,
  isPlaying: boolean,
  chunkMs = LOCATION_CHUNK_MS,
): { current: ChunkBounds; prefetch: ChunkBounds | null } {
  const clamped = Math.max(sessionStartMs, Math.min(sessionEndMs, currentTimeMs));
  const current = getChunkBounds(clamped, chunkMs);
  const nextStartMs = current.endMs;
  const shouldPrefetch =
    isPlaying &&
    nextStartMs <= sessionEndMs &&
    clamped >= current.startMs + Math.round(chunkMs * 0.25);

  return {
    current,
    prefetch: shouldPrefetch ? getChunkBounds(nextStartMs, chunkMs) : null,
  };
}

export function buildLocationQueryPath(params: {
  sessionKey: number;
  startMs: number;
  endMs: number;
  driverNumber?: string | number;
}): string {
  const { sessionKey, startMs, endMs, driverNumber } = params;
  const fromIso = new Date(Math.min(startMs, endMs)).toISOString();
  const toIso = new Date(Math.max(startMs, endMs)).toISOString();
  const driverPart = driverNumber != null && String(driverNumber).trim() !== ''
    ? `&driver_number=${encodeURIComponent(String(driverNumber).trim())}`
    : '';
  return `/location?session_key=${encodeURIComponent(String(sessionKey))}${driverPart}&date>=${fromIso}&date<=${toIso}`;
}

// ==================== Downsampling & Merging ====================

/**
 * Downsamples raw OpenF1 location points (~3.7 Hz) to ~1 point per second
 * per driver, picking the point closest to each bucket's midpoint.
 */
export function downsampleLocationSamples(
  raw: OpenF1LocationRaw[],
  bucketMs = DOWNSAMPLE_BUCKET_MS,
): Map<string, LocationSample[]> {
  const safeBucketMs = Math.max(200, bucketMs);
  const byDriverRaw = new Map<string, LocationSample[]>();

  for (const item of raw) {
    if (!item || !Number.isFinite(item.driver_number)) continue;
    const timeMs = Date.parse(item.date);
    if (!Number.isFinite(timeMs) || !Number.isFinite(item.x) || !Number.isFinite(item.y)) {
      continue;
    }
    const key = String(item.driver_number);
    const list = byDriverRaw.get(key) ?? [];
    list.push({ timeMs, x: item.x, y: item.y });
    byDriverRaw.set(key, list);
  }

  const out = new Map<string, LocationSample[]>();
  for (const [driverKey, samples] of byDriverRaw.entries()) {
    samples.sort((a, b) => a.timeMs - b.timeMs);

    const downsampled: LocationSample[] = [];
    let currentBucket = -1;
    let bestSample: LocationSample | null = null;
    let bestDistToCenter = Infinity;

    for (const s of samples) {
      const bucket = Math.floor(s.timeMs / safeBucketMs);
      const bucketCenter = (bucket + 0.5) * safeBucketMs;
      const dist = Math.abs(s.timeMs - bucketCenter);

      if (bucket !== currentBucket) {
        if (bestSample) downsampled.push(bestSample);
        currentBucket = bucket;
        bestSample = s;
        bestDistToCenter = dist;
      } else if (dist < bestDistToCenter) {
        bestSample = s;
        bestDistToCenter = dist;
      }
    }
    if (bestSample) downsampled.push(bestSample);
    if (downsampled.length > 0) {
      out.set(driverKey, downsampled);
    }
  }

  return out;
}

/**
 * Merges newly fetched downsampled driver samples into an existing sliding
 * per-driver buffer (used by Live Timing polling) and prunes older points.
 */
export function mergeDownsampledSeries(
  previous: Map<string, LocationSample[]>,
  incoming: Map<string, LocationSample[]>,
  minKeepTimeMs: number,
  bucketMs = DOWNSAMPLE_BUCKET_MS,
): Map<string, LocationSample[]> {
  const next = new Map<string, LocationSample[]>();
  const allKeys = new Set<string>([...previous.keys(), ...incoming.keys()]);

  for (const key of allKeys) {
    const combined = [
      ...(previous.get(key) ?? []).filter((s) => s.timeMs >= minKeepTimeMs),
      ...(incoming.get(key) ?? []).filter((s) => s.timeMs >= minKeepTimeMs),
    ].sort((a, b) => a.timeMs - b.timeMs);

    if (combined.length === 0) continue;

    const deduped: LocationSample[] = [];
    let lastBucket = -1;
    for (const s of combined) {
      const bucket = Math.floor(s.timeMs / Math.max(200, bucketMs));
      if (bucket === lastBucket && deduped.length > 0) {
        deduped[deduped.length - 1] = s;
      } else {
        deduped.push(s);
        lastBucket = bucket;
      }
    }
    next.set(key, deduped);
  }

  return next;
}

// ==================== Smooth Interpolation ====================

/**
 * Smoothly interpolates a driver's (x, y) location at `targetTimeMs` over
 * sorted downsampled samples. Returns null when data is missing or separated
 * by a gap larger than `maxGapMs`.
 */
export function interpolateDriverPosition(
  samples: LocationSample[],
  targetTimeMs: number,
  maxGapMs = MAX_INTERPOLATION_GAP_MS,
): { x: number; y: number } | null {
  if (!Number.isFinite(targetTimeMs) || samples.length === 0) return null;

  const first = samples[0];
  if (targetTimeMs <= first.timeMs) {
    return first.timeMs - targetTimeMs <= 2_500 ? { x: first.x, y: first.y } : null;
  }

  const last = samples[samples.length - 1];
  if (targetTimeMs >= last.timeMs) {
    return targetTimeMs - last.timeMs <= 5_000 ? { x: last.x, y: last.y } : null;
  }

  let lo = 0;
  let hi = samples.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].timeMs < targetTimeMs) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }

  const b = samples[lo];
  const a = samples[lo - 1];
  if (!a) return { x: b.x, y: b.y };

  const dt = b.timeMs - a.timeMs;
  if (dt <= 0) return { x: b.x, y: b.y };
  if (dt > maxGapMs) {
    if (targetTimeMs - a.timeMs <= 3_000) return { x: a.x, y: a.y };
    if (b.timeMs - targetTimeMs <= 2_000) return { x: b.x, y: b.y };
    return null;
  }

  const ratio = Math.max(0, Math.min(1, (targetTimeMs - a.timeMs) / dt));
  return {
    x: a.x + ratio * (b.x - a.x),
    y: a.y + ratio * (b.y - a.y),
  };
}

// ==================== Bounded Reference-Lap Candidate Selection ====================

/**
 * Picks up to `maxCandidates` short, single-driver complete-lap windows across
 * distinct drivers and race phases (mid-race + early clean laps) so one missing
 * telemetry lap never hides a valid 2023+ session outline.
 */
export function pickReplayOutlineLapCandidates(
  dataset: ReplayDataset,
  maxCandidates = 6,
): OutlineLapWindow[] {
  const perDriver = new Map<string, OutlineLapWindow[]>();

  for (const driver of dataset.drivers) {
    const num = driver.meta.number.trim();
    if (!/^\d+$/.test(num)) continue;

    const clean: OutlineLapWindow[] = [];
    const fallback: OutlineLapWindow[] = [];

    for (let i = 0; i < driver.laps.length; i += 1) {
      const lap = driver.laps[i];
      let durSec = lap.durationSec;

      if ((durSec == null || !Number.isFinite(durSec) || durSec <= 0) && i + 1 < driver.laps.length) {
        const nextLap = driver.laps[i + 1];
        const nextStartMs =
          nextLap.durationSec != null && Number.isFinite(nextLap.durationSec) && nextLap.durationSec > 0
            ? nextLap.timeMs - Math.round(nextLap.durationSec * 1000)
            : nextLap.timeMs;
        const diffSec = (nextStartMs - lap.timeMs) / 1000;
        if (Number.isFinite(diffSec) && diffSec >= 40 && diffSec <= 220) {
          durSec = diffSec;
        }
      }

      if (durSec == null || !Number.isFinite(durSec) || durSec < 40 || durSec > 260) {
        continue;
      }

      const durMs = Math.round(durSec * 1000);
      const startMs =
        lap.durationSec != null && lap.durationSec > 0
          ? lap.timeMs - durMs - 500
          : lap.timeMs - 500;
      const endMs = Math.min(startMs + durMs + 1_000, startMs + MAX_OUTLINE_WINDOW_MS);
      if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) continue;

      const win: OutlineLapWindow = {
        driverNumber: num,
        lapNumber: lap.lapNumber,
        startMs,
        endMs,
      };
      if (!lap.isPitOut && lap.lapNumber >= 2) {
        clean.push(win);
      } else {
        fallback.push(win);
      }
    }

    const combined = clean.length > 0 ? clean : fallback;
    if (combined.length > 0) {
      // Pick representative early, mid, and late clean laps for this driver
      const picks: OutlineLapWindow[] = [];
      const midIdx = Math.floor(combined.length / 2);
      picks.push(combined[midIdx]);
      if (combined[0] && combined[0] !== combined[midIdx]) picks.push(combined[0]);
      const lateIdx = Math.max(0, combined.length - 2);
      if (combined[lateIdx] && !picks.includes(combined[lateIdx])) picks.push(combined[lateIdx]);
      perDriver.set(num, picks);
    }
  }

  // Round-robin across drivers so candidate failures rotate to another driver + lap
  const out: OutlineLapWindow[] = [];
  const seen = new Set<string>();
  const driverLists = Array.from(perDriver.values());
  let roundIdx = 0;

  while (out.length < maxCandidates) {
    let added = false;
    for (const list of driverLists) {
      if (roundIdx < list.length) {
        const cand = list[roundIdx];
        const key = `${cand.driverNumber}:${cand.lapNumber}:${cand.startMs}`;
        if (!seen.has(key)) {
          seen.add(key);
          out.push(cand);
          added = true;
          if (out.length >= maxCandidates) break;
        }
      }
    }
    if (!added) break;
    roundIdx += 1;
  }

  return out;
}

export function pickReplayOutlineLapWindow(dataset: ReplayDataset): OutlineLapWindow | null {
  return pickReplayOutlineLapCandidates(dataset, 1)[0] ?? null;
}

export function pickOpenF1OutlineLaps(
  laps: OpenF1LapSummaryRaw[],
  maxCandidates = 5,
): OutlineLapWindow[] {
  const clean: OutlineLapWindow[] = [];
  const fallback: OutlineLapWindow[] = [];

  for (const lap of laps) {
    if (!Number.isFinite(lap.driver_number)) continue;
    const startMs = lap.date_start ? Date.parse(lap.date_start) : NaN;
    const durSec = lap.lap_duration;
    if (!Number.isFinite(startMs) || durSec == null || !Number.isFinite(durSec) || durSec < 40 || durSec > 260) {
      continue;
    }
    const durMs = Math.round(durSec * 1000);
    const windowStart = startMs - 500;
    const windowEnd = Math.min(startMs + durMs + 500, windowStart + MAX_OUTLINE_WINDOW_MS);
    const candidate: OutlineLapWindow = {
      driverNumber: String(lap.driver_number),
      lapNumber: lap.lap_number ?? null,
      startMs: windowStart,
      endMs: windowEnd,
    };
    if (!lap.is_pit_out_lap) clean.push(candidate);
    else fallback.push(candidate);
  }

  const ordered = [...clean, ...fallback];
  const seenDrivers = new Set<string>();
  const diverse: OutlineLapWindow[] = [];
  for (const item of ordered) {
    if (!seenDrivers.has(item.driverNumber)) {
      seenDrivers.add(item.driverNumber);
      diverse.push(item);
      if (diverse.length >= maxCandidates) return diverse;
    }
  }
  for (const item of ordered) {
    if (diverse.length >= maxCandidates) break;
    if (!diverse.includes(item)) diverse.push(item);
  }
  return diverse;
}

export function pickOpenF1OutlineLap(laps: OpenF1LapSummaryRaw[]): OutlineLapWindow | null {
  return pickOpenF1OutlineLaps(laps, 1)[0] ?? null;
}

// ==================== Geometry, Outlier Filtering & Label Layout ====================

function medianNumber(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Strips isolated GPS/telemetry glitch points (such as stray (0, 0) frames or
 * single-frame coordinate spikes) so they never blow up the bounding box and
 * shrink the circuit outline into a tiny corner.
 */
function stripOutlineOutliers(pts: Array<{ x: number; y: number }>): Array<{ x: number; y: number }> {
  if (pts.length < 10) return pts;

  const medX = medianNumber(pts.map((p) => p.x));
  const medY = medianNumber(pts.map((p) => p.y));
  const steps: number[] = [];
  for (let i = 1; i < pts.length; i += 1) {
    steps.push(Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  }
  const medStep = Math.max(10, medianNumber(steps));
  const spikeLimit = Math.max(medStep * 10, 1500);
  const medOriginDist = Math.hypot(medX, medY);

  const filtered = pts.filter((p, i) => {
    const prev = pts[(i - 1 + pts.length) % pts.length];
    const next = pts[(i + 1) % pts.length];
    const prev2 = pts[(i - 2 + pts.length) % pts.length];
    const next2 = pts[(i + 2) % pts.length];
    const dPrev = Math.hypot(p.x - prev.x, p.y - prev.y);
    const dNext = Math.hypot(p.x - next.x, p.y - next.y);
    const dPrev2 = Math.hypot(p.x - prev2.x, p.y - prev2.y);
    const dNext2 = Math.hypot(p.x - next2.x, p.y - next2.y);

    if (p.x === 0 && p.y === 0 && (medOriginDist > spikeLimit || dPrev > spikeLimit || dNext > spikeLimit)) {
      return false;
    }
    if ((dPrev > spikeLimit && dNext > spikeLimit) || (dPrev2 > spikeLimit && dNext2 > spikeLimit && (dPrev > spikeLimit || dNext > spikeLimit))) {
      return false;
    }
    return true;
  });

  return filtered.length >= 20 ? filtered : pts;
}

/**
 * If a bounded fallback window covers > 1 lap, trim cleanly at the first
 * natural closure back near the starting point so we trace a single circuit loop.
 */
function trimToSingleClosedLoop(pts: Array<{ x: number; y: number }>): Array<{ x: number; y: number }> {
  if (pts.length < 40) return pts;
  const start = pts[0];
  let maxRadius = 0;
  for (const p of pts) {
    const d = Math.hypot(p.x - start.x, p.y - start.y);
    if (d > maxRadius) maxRadius = d;
  }
  if (maxRadius <= 0) return pts;

  const minLoopIndex = Math.max(24, Math.floor(pts.length * 0.35));
  const closeThreshold = maxRadius * 0.12;
  let bestIdx = -1;
  let bestDist = Infinity;

  for (let i = minLoopIndex; i < pts.length - 4; i += 1) {
    const d = Math.hypot(pts[i].x - start.x, pts[i].y - start.y);
    if (d < closeThreshold && d < bestDist) {
      bestDist = d;
      bestIdx = i;
    } else if (bestIdx !== -1 && d > bestDist * 1.6) {
      return pts.slice(0, bestIdx + 1);
    }
  }

  return pts;
}

function resampleClosedPolyline(pts: Array<{ x: number; y: number }>, count: number): Array<{ x: number; y: number }> {
  const cum = [0];
  for (let i = 1; i <= pts.length; i += 1) {
    const a = pts[i - 1];
    const b = pts[i % pts.length];
    cum.push(cum[i - 1] + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const total = cum[cum.length - 1];
  if (total <= 0) return pts;

  const out: Array<{ x: number; y: number }> = [];
  let j = 0;
  for (let i = 0; i < count; i += 1) {
    const target = (total * i) / count;
    while (j < cum.length - 2 && cum[j + 1] < target) j += 1;
    const a = pts[j % pts.length];
    const b = pts[(j + 1) % pts.length];
    const seg = cum[j + 1] - cum[j] || 1;
    const r = Math.min(1, Math.max(0, (target - cum[j]) / seg));
    out.push({ x: a.x + r * (b.x - a.x), y: a.y + r * (b.y - a.y) });
  }
  return out;
}

function catmullRomSvgPath(pts: Array<{ x: number; y: number }>): string {
  const n = pts.length;
  const round1 = (v: number) => Math.round(v * 10) / 10;
  let d = `M${round1(pts[0].x)},${round1(pts[0].y)}`;
  for (let i = 0; i < n; i += 1) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
    d += `C${round1(c1.x)},${round1(c1.y)} ${round1(c2.x)},${round1(c2.y)} ${round1(p2.x)},${round1(p2.y)}`;
  }
  return `${d}Z`;
}

export function projectLocationToSvg(
  point: { x: number; y: number },
  transform: OutlineTransform,
): { x: number; y: number } {
  const py = transform.flipY ? -point.y : point.y;
  return {
    x: point.x * transform.scale + transform.offsetX,
    y: py * transform.scale + transform.offsetY,
  };
}

/**
 * Builds a closed SVG track outline from one complete lap of OpenF1 location
 * points of a single driver, tightly fitted to the circuit's own aspect ratio
 * so the track fills the SVG panel on both wide and tall circuits.
 */
export function buildTrackOutlineFromLap(params: {
  sessionKey: number;
  driverNumber: string;
  lapNumber: number | null;
  samples: LocationSample[];
  majorSpan?: number;
}): TrackOutlineGeometry | null {
  const {
    sessionKey,
    driverNumber,
    lapNumber,
    samples,
    majorSpan = 400,
  } = params;

  const dedupedRaw: Array<{ x: number; y: number }> = [];
  for (const s of samples) {
    if (!Number.isFinite(s.x) || !Number.isFinite(s.y)) continue;
    const prev = dedupedRaw[dedupedRaw.length - 1];
    if (!prev || Math.hypot(s.x - prev.x, s.y - prev.y) > 0.5) {
      dedupedRaw.push({ x: s.x, y: s.y });
    }
  }
  const stripped = stripOutlineOutliers(dedupedRaw);
  const deduped = lapNumber == null ? trimToSingleClosedLoop(stripped) : stripped;
  if (deduped.length < 20) return null;

  const flipY = true;
  const flipped = deduped.map((p) => ({ x: p.x, y: flipY ? -p.y : p.y }));
  const smoothed = flipped.map((_, i) => {
    const prev = flipped[(i - 1 + flipped.length) % flipped.length];
    const cur = flipped[i];
    const next = flipped[(i + 1) % flipped.length];
    return {
      x: 0.25 * prev.x + 0.5 * cur.x + 0.25 * next.x,
      y: 0.25 * prev.y + 0.5 * cur.y + 0.25 * next.y,
    };
  });

  const resampled = resampleClosedPolyline(smoothed, Math.min(120, Math.max(48, smoothed.length)));
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of resampled) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  const spanX = maxX - minX;
  const spanY = maxY - minY;
  if (!Number.isFinite(spanX) || !Number.isFinite(spanY) || (spanX <= 0 && spanY <= 0)) {
    return null;
  }

  const maxRawSpan = Math.max(spanX, spanY);
  const scale = majorSpan / maxRawSpan;
  const scaledW = spanX * scale;
  const scaledH = spanY * scale;
  const offsetX = -minX * scale;
  const offsetY = -minY * scale;

  const transform: OutlineTransform = { scale, offsetX, offsetY, flipY };
  const scaled = resampled.map((p) => ({
    x: p.x * scale + offsetX,
    y: p.y * scale + offsetY,
  }));

  // Tight proportional viewBox padding so driver pills never clip at edges
  // while avoiding giant empty bands on wide (Las Vegas) or tall (Abu Dhabi) circuits.
  const padX = Math.round(Math.max(42, scaledW * 0.11));
  const padTop = Math.round(Math.max(38, scaledH * 0.13));
  const padBottom = Math.round(Math.max(34, scaledH * 0.11));

  const vbX0 = -padX;
  const vbY0 = -padTop;
  const vbW = Math.round((scaledW + padX * 2) * 10) / 10;
  const vbH = Math.round((scaledH + padTop + padBottom) * 10) / 10;
  const unitScale = Math.max(vbW, vbH) / 420;

  const startPoint = scaled.length > 0 ? scaled[0] : null;
  return {
    sessionKey,
    driverNumber,
    lapNumber,
    width: vbW,
    height: vbH,
    viewBox: `${vbX0} ${vbY0} ${vbW} ${vbH}`,
    viewBoxBounds: [vbX0, vbY0, vbX0 + vbW, vbY0 + vbH],
    unitScale,
    pathD: catmullRomSvgPath(scaled),
    startPoint,
    transform,
    sampleCount: deduped.length,
  };
}

/**
 * Places driver code label pills around car dots with simple greedy overlap
 * avoidance so bunched/co-located cars remain readable on desktop and mobile.
 * Returns markers ordered back-to-front (leaders rendered last on top).
 */
export function layoutCarMarkers(
  markers: PlottedCarMarker[],
  unitScale: number,
  viewBoxBounds: [number, number, number, number],
): PositionedCarMarker[] {
  const sorted = [...markers].sort(
    (a, b) => (a.position ?? 999) - (b.position ?? 999) || a.code.localeCompare(b.code),
  );

  const u = Math.max(0.65, unitScale);
  const fontSize = 12.2 * u;
  const pillH = 16 * u;
  const dotRBase = 6 * u;
  const [bx0, by0, bx1, by1] = viewBoxBounds;
  const placedBoxes: Array<[number, number, number, number]> = [];

  const offsets: Array<[number, number]> = [
    [0, -16.5 * u],
    [0, 16.5 * u],
    [23 * u, -12.5 * u],
    [-23 * u, -12.5 * u],
    [23 * u, 12.5 * u],
    [-23 * u, 12.5 * u],
    [27 * u, 0],
    [-27 * u, 0],
    [0, -32 * u],
    [0, 32 * u],
    [34 * u, -24 * u],
    [-34 * u, -24 * u],
    [34 * u, 24 * u],
    [-34 * u, 24 * u],
    [0, -47 * u],
    [0, 47 * u],
  ];

  const placed: PositionedCarMarker[] = [];

  for (const car of sorted) {
    const isLeader = car.position === 1;
    const dotR = isLeader ? dotRBase * 1.15 : dotRBase;
    const pillW = (car.code.length * 7.4 + 9) * u;
    const halfW = pillW / 2;
    const halfH = pillH / 2;

    let bestDx = offsets[0][0];
    let bestDy = offsets[0][1];
    let bestCost = Infinity;

    for (let idx = 0; idx < offsets.length; idx += 1) {
      const [dx, dy] = offsets[idx];
      const cx = car.x + dx;
      const cy = car.y + dy;
      const rx0 = cx - halfW;
      const ry0 = cy - halfH;
      const rx1 = cx + halfW;
      const ry1 = cy + halfH;

      let cost = idx * 0.4;

      // Penalize overlapping existing label pills
      for (const [px0, py0, px1, py1] of placedBoxes) {
        const ox = Math.max(0, Math.min(rx1, px1) - Math.max(rx0, px0) + 2.5 * u);
        const oy = Math.max(0, Math.min(ry1, py1) - Math.max(ry0, py0) + 2.5 * u);
        if (ox > 0 && oy > 0) {
          cost += 120 + ox * oy;
        }
      }

      // Penalize covering any car dot
      for (const other of sorted) {
        const nearestX = Math.max(rx0, Math.min(other.x, rx1));
        const nearestY = Math.max(ry0, Math.min(other.y, ry1));
        const dist = Math.hypot(other.x - nearestX, other.y - nearestY);
        if (dist < dotRBase * 0.95) {
          cost += 45;
        }
      }

      // Penalize clipping outside viewBox
      if (rx0 < bx0 + 2 * u || rx1 > bx1 - 2 * u || ry0 < by0 + 2 * u || ry1 > by1 - 2 * u) {
        cost += 400;
      }

      if (cost < bestCost) {
        bestCost = cost;
        bestDx = dx;
        bestDy = dy;
        if (cost < 1) break;
      }
    }

    const labelX = car.x + bestDx;
    const labelY = car.y + bestDy;
    placedBoxes.push([labelX - halfW, labelY - halfH, labelX + halfW, labelY + halfH]);

    placed.push({
      ...car,
      labelX,
      labelY,
      pillW,
      pillH,
      fontSize,
      dotR,
      displaced: Math.hypot(bestDx, bestDy) > 19 * u,
    });
  }

  return placed.reverse();
}

// ==================== OpenF1 Network Helpers ====================

export async function fetchSingleLapOutline(params: {
  sessionKey: number;
  lapWindow: OutlineLapWindow;
  signal?: AbortSignal;
}): Promise<TrackOutlineGeometry | null> {
  const { sessionKey, lapWindow, signal } = params;
  const cached = getCachedTrackOutline(sessionKey);
  if (cached) return cached;

  const query = buildLocationQueryPath({
    sessionKey,
    driverNumber: lapWindow.driverNumber,
    startMs: lapWindow.startMs,
    endMs: lapWindow.endMs,
  });
  const raw = await fetchOpenF1<OpenF1LocationRaw>(query, { signal });
  const downsampled = downsampleLocationSamples(raw, 500);
  const driverSamples = downsampled.get(lapWindow.driverNumber) ?? Array.from(downsampled.values())[0] ?? [];

  const outline = buildTrackOutlineFromLap({
    sessionKey,
    driverNumber: lapWindow.driverNumber,
    lapNumber: lapWindow.lapNumber,
    samples: driverSamples,
  });

  if (outline) {
    setCachedTrackOutline(outline);
  }
  return outline;
}

/**
 * Bounded reference-lap search across a small set of single-lap windows (and,
 * if lap metadata is incomplete, up to two short 2.5-minute single-driver
 * windows). Never fetches whole-session location data.
 */
export async function fetchSingleLapOutlineWithFallback(params: {
  sessionKey: number;
  candidates: OutlineLapWindow[];
  driverNumbers?: string[];
  sessionStartMs?: number;
  sessionEndMs?: number;
  fallbackAnchorMs?: number;
  signal?: AbortSignal;
}): Promise<TrackOutlineGeometry | null> {
  const {
    sessionKey,
    candidates,
    driverNumbers = [],
    sessionStartMs,
    sessionEndMs,
    fallbackAnchorMs,
    signal,
  } = params;

  const cached = getCachedTrackOutline(sessionKey);
  if (cached) return cached;

  const triedKeys = new Set<string>();
  const tryCandidate = async (cand: OutlineLapWindow): Promise<TrackOutlineGeometry | null> => {
    if (signal?.aborted || cand.endMs <= cand.startMs) return null;
    const key = `${cand.driverNumber}:${cand.startMs}:${cand.endMs}`;
    if (triedKeys.has(key)) return null;
    triedKeys.add(key);
    return fetchSingleLapOutline({
      sessionKey,
      lapWindow: cand,
      signal,
    });
  };

  for (const cand of candidates.slice(0, 6)) {
    if (signal?.aborted) break;
    const built = await tryCandidate(cand);
    if (built) return built;
  }

  // If replay candidates were empty or none yielded location points, probe
  // OpenF1's own /laps windows across a couple of laps and drivers.
  const sessionCandidates = await fetchOutlineLapCandidatesForSession({
    sessionKey,
    driverNumbers,
    signal,
  });
  for (const cand of sessionCandidates) {
    if (signal?.aborted) break;
    const built = await tryCandidate(cand);
    if (built) return built;
  }

  // Final bounded fallback: if /laps lacked complete duration metadata, try up to
  // two short (2.5 min) single-driver windows around mid-session / current moment.
  const numericDrivers = driverNumbers.filter((n) => /^\d+$/.test(n));
  if (numericDrivers.length > 0 && sessionStartMs != null && sessionEndMs != null && sessionEndMs > sessionStartMs) {
    const midMs = fallbackAnchorMs && fallbackAnchorMs >= sessionStartMs && fallbackAnchorMs <= sessionEndMs
      ? fallbackAnchorMs
      : sessionStartMs + Math.round((sessionEndMs - sessionStartMs) * 0.4);
    const probeCenters = [midMs, sessionStartMs + Math.min(900_000, Math.round((sessionEndMs - sessionStartMs) * 0.25))];

    for (let i = 0; i < Math.min(2, numericDrivers.length); i += 1) {
      if (signal?.aborted) break;
      const center = probeCenters[i] ?? probeCenters[0];
      const half = Math.round(FALLBACK_SHORT_WINDOW_MS / 2);
      const startMs = Math.max(sessionStartMs, center - half);
      const endMs = Math.min(sessionEndMs, startMs + FALLBACK_SHORT_WINDOW_MS);
      if (endMs - startMs < 40_000) continue;

      const built = await fetchSingleLapOutline({
        sessionKey,
        lapWindow: {
          driverNumber: numericDrivers[i],
          lapNumber: null,
          startMs,
          endMs,
        },
        signal,
      });
      if (built) return built;
    }
  }

  return null;
}

export async function fetchLocationChunk(params: {
  sessionKey: number;
  chunk: ChunkBounds;
  signal?: AbortSignal;
}): Promise<SessionLocationChunk> {
  const { sessionKey, chunk, signal } = params;
  const cached = getCachedLocationChunk(sessionKey, chunk.chunkIndex);
  if (cached) return cached;

  const query = buildLocationQueryPath({
    sessionKey,
    startMs: chunk.startMs,
    endMs: chunk.endMs,
  });
  const raw = await fetchOpenF1<OpenF1LocationRaw>(query, { signal });
  const byDriver = downsampleLocationSamples(raw, DOWNSAMPLE_BUCKET_MS);
  const result: SessionLocationChunk = {
    sessionKey,
    chunkIndex: chunk.chunkIndex,
    startMs: chunk.startMs,
    endMs: chunk.endMs,
    byDriver,
  };
  setCachedLocationChunk(result);
  return result;
}

export async function fetchLatestLocationWindow(params: {
  sessionKey: number;
  startMs: number;
  endMs: number;
  signal?: AbortSignal;
}): Promise<Map<string, LocationSample[]>> {
  const { sessionKey, startMs, endMs, signal } = params;
  const query = buildLocationQueryPath({ sessionKey, startMs, endMs });
  const raw = await fetchOpenF1<OpenF1LocationRaw>(query, { signal });
  return downsampleLocationSamples(raw, DOWNSAMPLE_BUCKET_MS);
}

export async function fetchOutlineLapCandidatesForSession(params: {
  sessionKey: number;
  driverNumbers: string[];
  signal?: AbortSignal;
}): Promise<OutlineLapWindow[]> {
  const { sessionKey, driverNumbers, signal } = params;
  const candidates: OutlineLapWindow[] = [];

  for (const lapNum of [2, 5, 10]) {
    if (signal?.aborted) break;
    const rows = await fetchOpenF1<OpenF1LapSummaryRaw>(
      `/laps?session_key=${encodeURIComponent(String(sessionKey))}&lap_number=${lapNum}`,
      { signal },
    );
    candidates.push(...pickOpenF1OutlineLaps(rows, 3));
    if (candidates.length >= 4) break;
  }

  if (candidates.length === 0) {
    for (const driverNum of driverNumbers.filter((d) => /^\d+$/.test(d)).slice(0, 2)) {
      if (signal?.aborted) break;
      const driverLaps = await fetchOpenF1<OpenF1LapSummaryRaw>(
        `/laps?session_key=${encodeURIComponent(String(sessionKey))}&driver_number=${encodeURIComponent(driverNum)}`,
        { signal },
      );
      candidates.push(...pickOpenF1OutlineLaps(driverLaps, 3));
      if (candidates.length >= 3) break;
    }
  }

  return candidates.slice(0, 6);
}

export async function fetchOutlineLapWindowForSession(params: {
  sessionKey: number;
  driverNumbers: string[];
  signal?: AbortSignal;
}): Promise<OutlineLapWindow | null> {
  const list = await fetchOutlineLapCandidatesForSession(params);
  return list[0] ?? null;
}

export function extractYearFromLiveSession(
  info?: LiveSessionInfo,
  heartbeatUtc?: string,
): number | null {
  const candidates = [info?.StartDate, info?.EndDate, heartbeatUtc];
  for (const raw of candidates) {
    if (!raw) continue;
    const d = new Date(raw);
    if (!Number.isNaN(d.getTime())) {
      return d.getUTCFullYear();
    }
  }
  return null;
}

export function matchLiveSessionToOpenF1(
  sessions: OpenF1SessionSummary[],
  info?: LiveSessionInfo,
): OpenF1SessionSummary | null {
  if (sessions.length === 0) return null;
  const targetMeeting = normalizedRaceName(info?.Meeting?.Name ?? info?.Meeting?.OfficialName);
  const targetLoc = normalizedRaceName(info?.Meeting?.Location ?? info?.Meeting?.Circuit?.ShortName);
  const targetSession = (info?.Name ?? info?.Type ?? '').trim().toLowerCase();
  const targetStartMs = info?.StartDate ? Date.parse(info.StartDate) : NaN;

  let best: { session: OpenF1SessionSummary; score: number } | null = null;
  for (const s of sessions) {
    const sLoc = normalizedRaceName(s.location ?? s.circuit_short_name);
    const sName = (s.session_name ?? '').trim().toLowerCase();
    const sStartMs = s.date_start ? Date.parse(s.date_start) : NaN;
    let score = 0;

    if (targetLoc && sLoc && (sLoc.includes(targetLoc) || targetLoc.includes(sLoc))) {
      score += 50;
    }
    if (targetMeeting && sLoc && (targetMeeting.includes(sLoc) || sLoc.includes(targetMeeting))) {
      score += 30;
    }
    if (targetSession && sName) {
      if (sName === targetSession) score += 45;
      else if (sName.includes(targetSession) || targetSession.includes(sName)) score += 25;
    }
    if (Number.isFinite(targetStartMs) && Number.isFinite(sStartMs)) {
      const diffHours = Math.abs(targetStartMs - sStartMs) / 3_600_000;
      if (diffHours <= 6) score += 55;
      else if (diffHours <= 36) score += 25;
    }

    if (score >= 60 && (!best || score > best.score)) {
      best = { session: s, score };
    }
  }
  return best?.session ?? null;
}

export async function resolveOpenF1SessionForLive(params: {
  info?: LiveSessionInfo;
  heartbeatUtc?: string;
  isLive: boolean;
  signal?: AbortSignal;
}): Promise<OpenF1SessionSummary | null> {
  const { info, heartbeatUtc, isLive, signal } = params;
  const year = extractYearFromLiveSession(info, heartbeatUtc) ?? (isLive ? new Date().getUTCFullYear() : null);
  if (year == null || year < 2023) return null;

  let sessions = sessionsByYearCache.get(year);
  if (!sessions) {
    sessions = await fetchOpenF1<OpenF1SessionSummary>(`/sessions?year=${year}`, { signal });
    if (sessions.length > 0) {
      sessionsByYearCache.set(year, sessions);
    }
  }

  const matched = matchLiveSessionToOpenF1(sessions, info);
  if (matched) return matched;

  if (isLive) {
    const latest = await fetchOpenF1<OpenF1SessionSummary>('/sessions?session_key=latest', { signal });
    if (latest.length > 0) {
      const candidate = latest[0];
      const cYear = candidate.year ?? (candidate.date_start ? new Date(candidate.date_start).getUTCFullYear() : null);
      if (cYear != null && cYear >= 2023) {
        return candidate;
      }
    }
  }

  return null;
}
