/**
 * Sector-boundary and DRS-zone geometry derived from free OpenF1 data.
 *
 * The bundled snapshot (`/public/data/track-zones.json`, built by
 * `tools/build-track-geometry.mjs`) stores, per circuit, positions as
 * lap-distance fractions (0 = start/finish, 1 = full lap, direction of
 * travel):
 *
 * - sector boundaries: the timestamps `lap start + sector 1 time` and
 *   `lap start + sector 1 + sector 2 time` from OpenF1 `laps`, mapped to
 *   lap-distance fractions through the same lap's OpenF1 `location` trace;
 * - DRS zones: runs of `car_data` samples with `drs` in {10, 12, 14}
 *   (flap open) on reference qualifying laps, mapped the same way and
 *   clustered across laps. A zone may end past 1 (it wraps start/finish).
 *
 * `pathOffset` / `pathDirection` map a lap fraction onto the arc-length
 * fraction of the bundled SVG outline path, whose start point is arbitrary
 * for traced outlines: `pathFrac = pathOffset + pathDirection * lapFrac`
 * (mod 1). They are fitted at build time by aligning the reference lap's
 * location trace to the outline; the fit residual is stored alongside so
 * the UI never claims more precision than the outline supports.
 *
 * Nothing here estimates geometry: circuits without a usable free session
 * carry `status: 'unavailable'` with the reason, and the UI says so.
 */

export interface TrackZonesDerived {
  status: 'derived';
  /** Season of the OpenF1 session the geometry was derived from. */
  season: number;
  sessionKey: number;
  sessionName: string;
  circuitShortName: string;
  /** Reference laps used (fastest clean qualifying laps, distinct drivers). */
  referenceLaps: Array<{ driverNumber: number; lapNumber: number; lapDurationSec: number }>;
  /** Lap-distance fractions of the S1/S2 and S2/S3 boundaries. */
  sectorBoundariesLapFrac: [number, number];
  /** DRS zones as [start, end] lap fractions; end may exceed 1 (wraps S/F). */
  drsZonesLapFrac: Array<[number, number]>;
  /** Present when no DRS flap-open samples were found (zones not drawn). */
  drsNote?: string;
  /** Arc-length fraction of start/finish along the outline path. */
  pathOffset: number;
  /** +1 when the outline path runs in the direction of travel, else -1. */
  pathDirection: 1 | -1;
  /** p90 |arcFrac - (offset + direction * lapFrac)| over the reference lap. */
  mappingResidualP90?: number;
  /**
   * Segment polylines in outline coordinates, present only when the
   * outline path's arc-length order does not follow the lap (traced
   * outlines such as Monaco), so dash-pattern segments would misplace.
   * Points come from the aligned reference-lap trace snapped onto the
   * outline; the renderer prefers these over dash segments when present.
   */
  segmentPolylines?: {
    sectors: Array<Array<[number, number]>>;
    drs: Array<Array<[number, number]>>;
  };
}

export interface TrackZonesUnavailable {
  status: 'unavailable';
  reason: string;
}

export type TrackZonesEntry = TrackZonesDerived | TrackZonesUnavailable;

export interface TrackZonesFile {
  generatedAt: string;
  source: string;
  method: string;
  circuits: Record<string, TrackZonesEntry>;
}

const isFrac = (n: unknown): n is number =>
  typeof n === 'number' && Number.isFinite(n) && n >= 0 && n < 1;

/** Shape guard so malformed zone data falls back to "unavailable" UI. */
export function isValidTrackZonesEntry(value: unknown): value is TrackZonesEntry {
  if (!value || typeof value !== 'object') return false;
  const e = value as Partial<TrackZonesDerived> & Partial<TrackZonesUnavailable>;
  if (e.status === 'unavailable') return typeof e.reason === 'string' && e.reason.length > 0;
  if (e.status !== 'derived') return false;
  return (
    typeof e.season === 'number' &&
    typeof e.sessionKey === 'number' &&
    Array.isArray(e.sectorBoundariesLapFrac) &&
    e.sectorBoundariesLapFrac.length === 2 &&
    isFrac(e.sectorBoundariesLapFrac[0]) &&
    isFrac(e.sectorBoundariesLapFrac[1]) &&
    e.sectorBoundariesLapFrac[0] < e.sectorBoundariesLapFrac[1] &&
    Array.isArray(e.drsZonesLapFrac) &&
    e.drsZonesLapFrac.every(
      (z) =>
        Array.isArray(z) &&
        z.length === 2 &&
        isFrac(z[0]) &&
        typeof z[1] === 'number' &&
        z[1] > z[0] &&
        z[1] - z[0] < 0.6,
    ) &&
    isFrac(e.pathOffset) &&
    (e.pathDirection === 1 || e.pathDirection === -1)
  );
}

let cache: Promise<Record<string, TrackZonesEntry>> | null = null;

/** Loads the bundled sector/DRS snapshot once; {} when unavailable. */
export function loadTrackZones(): Promise<Record<string, TrackZonesEntry>> {
  if (!cache) {
    cache = fetch('/data/track-zones.json')
      .then((res) => {
        if (!res.ok) throw new Error('track zones unavailable');
        return res.json() as Promise<TrackZonesFile>;
      })
      .then((file) => {
        const out: Record<string, TrackZonesEntry> = {};
        for (const [id, entry] of Object.entries(file.circuits ?? {})) {
          if (isValidTrackZonesEntry(entry)) out[id] = entry;
        }
        return out;
      })
      .catch(() => {
        cache = null;
        return {} as Record<string, TrackZonesEntry>;
      });
  }
  return cache;
}

export const mod1 = (n: number): number => ((n % 1) + 1) % 1;

/** Lap-distance fraction -> outline arc-length fraction. */
export function lapFracToPathFrac(
  lapFrac: number,
  pathOffset: number,
  pathDirection: 1 | -1,
): number {
  return mod1(pathOffset + pathDirection * lapFrac);
}

export interface DashSegment {
  strokeDasharray: string;
  strokeDashoffset: number;
}

/**
 * SVG dash pattern (with `pathLength={1000}` on the path) that strokes only
 * the lap-fraction interval [start, end] of the outline. `end` may exceed 1
 * for a zone wrapping start/finish; the dash pattern period is the full
 * path length, so wrapped segments render correctly in both directions.
 */
export function lapSegmentDash(
  start: number,
  end: number,
  pathOffset: number,
  pathDirection: 1 | -1,
  pathLength = 1000,
): DashSegment {
  const len = Math.min(Math.max(end - start, 0), 1);
  const a = lapFracToPathFrac(start, pathOffset, pathDirection);
  // In path coordinates the segment runs from `a` forwards (direction +1)
  // or backwards (direction -1), i.e. it covers [a - len, a].
  const segStart = pathDirection === 1 ? a : mod1(a - len);
  return {
    strokeDasharray: `${(len * pathLength).toFixed(2)} ${((1 - len) * pathLength).toFixed(2)}`,
    strokeDashoffset: -segStart * pathLength,
  };
}

/** The three sector intervals as lap fractions: S1, S2, S3. */
export function sectorIntervals(
  boundaries: [number, number],
): Array<[number, number]> {
  return [
    [0, boundaries[0]],
    [boundaries[0], boundaries[1]],
    [boundaries[1], 1],
  ];
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Median on the circle [0,1): values are rotated so the cluster is linear. */
export function circularMedianFrac(values: number[]): number {
  if (values.length === 0) return 0;
  const anchor = values[0];
  const rotated = values.map((v) => anchor + ((v - anchor + 1.5) % 1) - 0.5);
  return mod1(median(rotated));
}

export interface TimedPoint {
  /** Epoch milliseconds. */
  t: number;
  x: number;
  y: number;
}

/**
 * Lap-distance fraction at time `tTarget`, from the cumulative chord length
 * of a location trace between lap start `t0` and lap end `t1` (positions at
 * the boundaries are interpolated). Returns null when the trace cannot
 * cover the lap.
 */
export function distanceFracAtTime(
  trace: TimedPoint[],
  tTarget: number,
  t0: number,
  t1: number,
): number | null {
  if (trace.length < 2 || !(t1 > t0)) return null;
  const posAt = (t: number): { x: number; y: number } | null => {
    if (t <= trace[0].t) return trace[0];
    if (t >= trace[trace.length - 1].t) return trace[trace.length - 1];
    let lo = 0;
    let hi = trace.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (trace[mid].t < t) lo = mid + 1;
      else hi = mid;
    }
    const a = trace[lo - 1];
    const b = trace[lo];
    const r = (t - a.t) / Math.max(1, b.t - a.t);
    return { x: a.x + r * (b.x - a.x), y: a.y + r * (b.y - a.y) };
  };
  const start = posAt(t0);
  const end = posAt(t1);
  const target = posAt(Math.min(Math.max(tTarget, t0), t1));
  if (!start || !end || !target) return null;

  // Walk the trace once, accumulating chord length from t0 to t1 and
  // recording the cumulative length at tTarget.
  const nodes: Array<{ t: number; x: number; y: number }> = [
    { t: t0, ...start },
    ...trace.filter((p) => p.t > t0 && p.t < t1),
    { t: t1, ...end },
  ];
  let total = 0;
  let atTarget: number | null = null;
  const tc = Math.min(Math.max(tTarget, t0), t1);
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i - 1];
    const b = nodes[i];
    const seg = Math.hypot(b.x - a.x, b.y - a.y);
    if (atTarget === null && tc <= b.t) {
      const r = b.t > a.t ? (tc - a.t) / (b.t - a.t) : 0;
      atTarget = total + r * seg;
    }
    total += seg;
  }
  if (total <= 0) return null;
  if (atTarget === null) atTarget = total;
  return Math.min(1, Math.max(0, atTarget / total));
}

export interface DrsSample {
  t: number;
  drs: number;
}

/** OpenF1 `drs` values meaning the flap is open. */
export const DRS_OPEN_VALUES = new Set([10, 12, 14]);

/**
 * DRS-open intervals of one lap as lap-distance fractions. Interval edges
 * are placed midway between the last closed and first open sample (and
 * vice versa); runs separated by a single dropped sample are merged, and
 * runs shorter than `minLenFrac` of the lap are discarded as noise.
 * Intervals are returned with start in [0,1); end may exceed 1 when the
 * zone wraps start/finish (the opening run before S/F and the closing run
 * after it are joined).
 */
export function drsIntervalsForLap(
  samples: DrsSample[],
  trace: TimedPoint[],
  t0: number,
  t1: number,
  minLenFrac = 0.003,
): Array<[number, number]> {
  const sorted = [...samples].sort((a, b) => a.t - b.t);
  const runs: Array<{ startT: number; endT: number }> = [];
  let openStart: number | null = null;
  let lastT: number | null = null;
  let lastOpen = false;
  for (const s of sorted) {
    const open = DRS_OPEN_VALUES.has(s.drs);
    if (open && !lastOpen) {
      openStart = lastT === null ? s.t : (lastT + s.t) / 2;
    } else if (!open && lastOpen && openStart !== null) {
      runs.push({ startT: openStart, endT: lastT === null ? s.t : (lastT + s.t) / 2 });
      openStart = null;
    }
    lastT = s.t;
    lastOpen = open;
  }
  if (openStart !== null && lastT !== null) runs.push({ startT: openStart, endT: lastT });

  // Merge runs separated by <= 0.8 s (single-sample dropout in the feed).
  const merged: Array<{ startT: number; endT: number }> = [];
  for (const run of runs) {
    const last = merged[merged.length - 1];
    if (last && run.startT - last.endT <= 800) last.endT = run.endT;
    else merged.push({ ...run });
  }

  // Clamp runs to the lap: a zone wrapping start/finish appears as one run
  // ending at the lap end and another starting at the lap start, joined
  // below into a single interval whose end exceeds 1.
  const intervals: Array<[number, number]> = [];
  for (const run of merged) {
    const startFrac = distanceFracAtTime(trace, Math.max(run.startT, t0), t0, t1);
    const endFrac = distanceFracAtTime(trace, Math.min(run.endT, t1), t0, t1);
    if (startFrac === null || endFrac === null || endFrac <= startFrac) continue;
    intervals.push([startFrac, endFrac]);
  }
  intervals.sort((a, b) => a[0] - b[0]);
  if (intervals.length >= 2) {
    const first = intervals[0];
    const last = intervals[intervals.length - 1];
    if (first[0] < 0.02 && last[1] > 0.98) {
      intervals.splice(intervals.length - 1, 1);
      intervals[0] = [last[0], first[1] + 1];
      intervals.sort((a, b) => a[0] - b[0]);
    }
  }
  return intervals.filter(([a, b]) => b - a >= minLenFrac && b - a <= 0.6);
}

/**
 * Clusters per-lap DRS intervals into zones: intervals whose midpoints are
 * within `clusterTolFrac` (circularly) belong to one zone; a zone must be
 * seen on at least `minLaps` reference laps. Zone edges are medians across
 * laps (circular for the start), so one car's early lift does not move the
 * published zone.
 */
export function clusterDrsZones(
  perLap: Array<Array<[number, number]>>,
  minLaps = 2,
  clusterTolFrac = 0.04,
): Array<[number, number]> {
  interface Cluster {
    starts: number[];
    lens: number[];
    laps: Set<number>;
    mid: number;
  }
  const clusters: Cluster[] = [];
  perLap.forEach((intervals, lapIdx) => {
    for (const [start, end] of intervals) {
      const mid = mod1(start + (end - start) / 2);
      const found = clusters.find((c) => {
        const d = Math.abs(c.mid - mid);
        return Math.min(d, 1 - d) < clusterTolFrac;
      });
      if (found) {
        found.starts.push(start);
        found.lens.push(end - start);
        found.laps.add(lapIdx);
      } else {
        clusters.push({ starts: [start], lens: [end - start], laps: new Set([lapIdx]), mid });
      }
    }
  });
  return clusters
    .filter((c) => c.laps.size >= Math.min(minLaps, perLap.length))
    .map((c) => {
      const start = circularMedianFrac(c.starts);
      return [start, start + median(c.lens)] as [number, number];
    })
    .sort((a, b) => a[0] - b[0]);
}
