import { fetchJolpicaJson } from '@/lib/jolpicaClient';
import { DEFAULT_SEASON } from '@/lib/jolpicaNormalize';
import { normalizeTeamName } from '@/lib/jolpicaNormalize';
import { heldRaceNumber } from '@/lib/points';
import {
  fetchJolpicaPitStops,
  type PitStopDriverSummary,
} from '@/lib/tyreStrategyApi';
import type { GrandPrixRace, RaceResultEntry } from '@/models/grandPrix';

/**
 * Stops longer than this threshold (in seconds) are flagged as outliers —
 * typically red-flag holds, drive-through/repair stops, or wing/nose changes
 * in the garage. Jolpica reports total pit-lane transit time (entry to exit),
 * normally ~18–35 seconds depending on the circuit.
 */
export const MAX_NORMAL_PIT_DURATION_SEC = 60;

export interface PitStopRoundMeta {
  round: number;
  officialRound: number;
  raceName: string;
  circuit?: string;
  date?: string;
}

export interface PitStopRecord {
  driverId: string;
  driverName: string;
  code: string;
  team: string;
  position: number | null;
  stop: number;
  lap: number;
  durationSec: number | null;
  durationRaw: string;
  time: string;
  isOutlier: boolean;
  round: number;
  officialRound: number;
  raceName: string;
}

export interface TeamPitStats {
  team: string;
  stopsCount: number;
  validStopsCount: number;
  excludedOutliers: number;
  avgSec: number | null;
  medianSec: number | null;
  minSec: number | null;
  maxSec: number | null;
  totalTimeSec: number;
}

export interface StopCountBucket {
  stopCount: number;
  label: string;
  driversCount: number;
}

export interface DurationHistogramBucket {
  label: string;
  minSec: number;
  maxSec: number;
  count: number;
}

export interface TimeLostEntry {
  key: string;
  label: string;
  code?: string;
  team: string;
  stopsCount: number;
  validStopsCount: number;
  outliersExcluded: number;
  totalSec: number;
  avgSec: number | null;
}

export interface PitImpactRecord {
  stop: PitStopRecord;
  posBefore: number | null;
  posAfter: number | null;
  /** Positive means positions gained (e.g. P6 -> P4 = +2); negative means lost. */
  delta: number | null;
  lapBefore: number | null;
  lapAfter: number | null;
  estimated: true;
  basis: 'derived_lap_positions';
}

export interface RacePitStopDataset {
  meta: PitStopRoundMeta;
  summaries: PitStopDriverSummary[];
  stops: PitStopRecord[];
  /** Lap number -> driverId -> race position (when Jolpica laps.json is available). */
  lapPositions: Record<number, Record<string, number>> | null;
}

export interface SeasonPitOverview {
  loadedRounds: number;
  totalCompletedRounds: number;
  totalStops: number;
  validStops: number;
  excludedOutliers: number;
  fastestStops: PitStopRecord[];
  teamStats: TeamPitStats[];
  stopDistribution: StopCountBucket[];
  durationHistogram: DurationHistogramBucket[];
  driverTimeLost: TimeLostEntry[];
  teamTimeLost: TimeLostEntry[];
  failedRounds: Array<{ round: number; raceName: string; message: string }>;
}

/** Deep link to the Pit-Stop Analysis page with optional season and round query params. */
export function buildPitStopsPath(season?: number, round?: number): string {
  const params = new URLSearchParams();
  if (season && season !== DEFAULT_SEASON) {
    params.set('season', String(season));
  }
  if (round && Number.isFinite(round) && round > 0) {
    params.set('round', String(round));
  }
  const qs = params.toString();
  return `/pit-stops${qs ? `?${qs}` : ''}`;
}

/**
 * Parses Jolpica pit-stop duration strings into seconds.
 * Supports decimal seconds ("23.456") and minute-formatted durations ("1:05.123" or "12:03.45").
 * Returns null for missing, invalid, or non-positive values.
 */
export function parsePitDurationSeconds(raw: string | number | null | undefined): number | null {
  if (raw == null) return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? raw : null;
  }
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed.includes(':')) {
    const parts = trimmed.split(':').map((p) => Number.parseFloat(p));
    if (parts.some((p) => !Number.isFinite(p) || p < 0)) return null;
    let total = 0;
    for (const part of parts) {
      total = total * 60 + part;
    }
    return Number.isFinite(total) && total > 0 ? total : null;
  }

  const parsed = Number.parseFloat(trimmed);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/** Formats a pit-lane duration in seconds for display (e.g. "23.456s" or "1:05.123"). */
export function formatPitDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return '—';
  if (seconds >= 60) {
    const mins = Math.floor(seconds / 60);
    const rem = seconds - mins * 60;
    const remStr = rem.toFixed(3).padStart(6, '0');
    return `${mins}:${remStr}`;
  }
  return `${seconds.toFixed(3)}s`;
}

/** Computes the arithmetic mean of a non-empty numeric array, or null when empty. */
export function computeMean(values: number[]): number | null {
  if (values.length === 0) return null;
  const sum = values.reduce((acc, v) => acc + v, 0);
  return sum / values.length;
}

/** Computes the median of a non-empty numeric array, or null when empty. */
export function computeMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Resolves the Jolpica official round number, accounting for cancelled rounds (e.g. 2026). */
export function resolveOfficialRound(
  races: Array<Pick<GrandPrixRace, 'round' | 'status' | 'officialRound'>>,
  round: number,
): number {
  const held = heldRaceNumber(races, round);
  if (held != null) return held;
  const match = races.find((r) => r.round === round);
  return match?.officialRound ?? round;
}

/**
 * Flattens per-driver pit-stop summaries into sorted PitStopRecord rows.
 * Re-parses `durationRaw` so `mm:ss.xxx` strings are accurately converted to seconds.
 */
export function flattenRacePitStops(
  summaries: PitStopDriverSummary[],
  meta: PitStopRoundMeta,
): PitStopRecord[] {
  const rows: PitStopRecord[] = [];
  for (const driver of summaries) {
    const team = normalizeTeamName(driver.team || 'Unknown Team');
    for (const s of driver.stops) {
      const durationSec = parsePitDurationSeconds(s.durationRaw) ?? parsePitDurationSeconds(s.durationSec);
      const isOutlier = durationSec != null && durationSec > MAX_NORMAL_PIT_DURATION_SEC;
      rows.push({
        driverId: driver.driverId,
        driverName: driver.name,
        code: driver.code,
        team,
        position: driver.position,
        stop: s.stop,
        lap: s.lap,
        durationSec,
        durationRaw: s.durationRaw,
        time: s.time,
        isOutlier,
        round: meta.round,
        officialRound: meta.officialRound,
        raceName: meta.raceName,
      });
    }
  }
  return rows.sort((a, b) => {
    if (a.durationSec != null && b.durationSec != null) {
      return a.durationSec - b.durationSec || a.lap - b.lap;
    }
    if (a.durationSec != null) return -1;
    if (b.durationSec != null) return 1;
    return a.round - b.round || a.lap - b.lap;
  });
}

/**
 * Ranks fastest pit stops ascending by duration.
 * Excludes invalid/missing durations and (by default) extreme outliers > 60s.
 */
export function rankFastestPitStops(
  stops: PitStopRecord[],
  options: { limit?: number; includeOutliers?: boolean } = {},
): PitStopRecord[] {
  const { limit, includeOutliers = false } = options;
  const filtered = stops.filter(
    (s) => s.durationSec != null && (includeOutliers || !s.isOutlier),
  );
  const sorted = [...filtered].sort(
    (a, b) => (a.durationSec ?? Infinity) - (b.durationSec ?? Infinity) || a.round - b.round || a.lap - b.lap,
  );
  return limit != null ? sorted.slice(0, limit) : sorted;
}

/**
 * Aggregates average, median, min, max, and total pit-lane time per team.
 * Outliers (> 60s) are excluded from averages/medians/totals and counted transparently.
 */
export function aggregateTeamPitStats(stops: PitStopRecord[]): TeamPitStats[] {
  const byTeam = new Map<
    string,
    { total: number; valid: number[]; outliers: number }
  >();

  for (const s of stops) {
    const key = s.team || 'Unknown Team';
    const entry = byTeam.get(key) ?? { total: 0, valid: [], outliers: 0 };
    entry.total += 1;
    if (s.durationSec != null) {
      if (s.isOutlier) {
        entry.outliers += 1;
      } else {
        entry.valid.push(s.durationSec);
      }
    }
    byTeam.set(key, entry);
  }

  return Array.from(byTeam.entries())
    .map(([team, entry]) => {
      const sorted = [...entry.valid].sort((a, b) => a - b);
      const totalTimeSec = sorted.reduce((acc, v) => acc + v, 0);
      return {
        team,
        stopsCount: entry.total,
        validStopsCount: sorted.length,
        excludedOutliers: entry.outliers,
        avgSec: computeMean(sorted),
        medianSec: computeMedian(sorted),
        minSec: sorted.length > 0 ? sorted[0] : null,
        maxSec: sorted.length > 0 ? sorted[sorted.length - 1] : null,
        totalTimeSec,
      };
    })
    .sort((a, b) => {
      if (a.avgSec != null && b.avgSec != null) return a.avgSec - b.avgSec;
      if (a.avgSec != null) return -1;
      if (b.avgSec != null) return 1;
      return a.team.localeCompare(b.team);
    });
}

/**
 * Computes stop-count distribution across drivers (e.g. 0-stop, 1-stop, 2-stop, 3+ stops).
 * Optionally accepts classified race results to include drivers who made 0 stops (e.g. lap-1 DNF).
 */
export function computeStopCountDistribution(
  summaries: PitStopDriverSummary[],
  raceResults?: RaceResultEntry[],
): StopCountBucket[] {
  const counts = new Map<number, number>();
  const seenCodes = new Set<string>();

  for (const s of summaries) {
    const key = s.stops.length >= 4 ? 4 : s.stops.length;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    if (s.code) seenCodes.add(s.code.toUpperCase());
  }

  if (raceResults && raceResults.length > 0) {
    let zeroStops = 0;
    for (const r of raceResults) {
      if (!seenCodes.has(r.code.toUpperCase())) {
        zeroStops += 1;
      }
    }
    if (zeroStops > 0) {
      counts.set(0, (counts.get(0) ?? 0) + zeroStops);
    }
  }

  return Array.from(counts.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([stopCount, driversCount]) => ({
      stopCount,
      label: stopCount >= 4 ? '4+ stops' : stopCount === 1 ? '1 stop' : `${stopCount} stops`,
      driversCount,
    }));
}

/**
 * Bins non-outlier pit-lane durations into histogram buckets for Recharts bar charts.
 */
export function computeDurationHistogram(
  stops: PitStopRecord[],
  bucketSizeSec = 2,
): DurationHistogramBucket[] {
  const valid = stops
    .filter((s) => s.durationSec != null && !s.isOutlier)
    .map((s) => s.durationSec as number);

  if (valid.length === 0) return [];

  const minVal = Math.floor(Math.min(...valid) / bucketSizeSec) * bucketSizeSec;
  const maxVal = Math.ceil(Math.max(...valid) / bucketSizeSec) * bucketSizeSec;
  const span = Math.max(bucketSizeSec, maxVal - minVal);
  const bucketCount = Math.min(20, Math.ceil(span / bucketSizeSec));

  const buckets: DurationHistogramBucket[] = [];
  for (let i = 0; i < bucketCount; i += 1) {
    const lo = minVal + i * bucketSizeSec;
    const hi = lo + bucketSizeSec;
    buckets.push({
      label: `${lo}–${hi}s`,
      minSec: lo,
      maxSec: hi,
      count: 0,
    });
  }

  for (const val of valid) {
    const rawIdx = Math.floor((val - minVal) / bucketSizeSec);
    const idx = Math.max(0, Math.min(buckets.length - 1, rawIdx));
    buckets[idx].count += 1;
  }

  return buckets;
}

/**
 * Aggregates cumulative pit-lane time lost per driver and per team.
 * Outliers (> 60s) are excluded from summed totals and reported via `outliersExcluded`.
 */
export function aggregateTimeLostInPits(stops: PitStopRecord[]): {
  byDriver: TimeLostEntry[];
  byTeam: TimeLostEntry[];
} {
  const driverMap = new Map<
    string,
    { label: string; code: string; team: string; stopsCount: number; valid: number[]; outliers: number }
  >();
  const teamMap = new Map<
    string,
    { label: string; stopsCount: number; valid: number[]; outliers: number }
  >();

  for (const s of stops) {
    const dEntry = driverMap.get(s.driverId) ?? {
      label: s.driverName,
      code: s.code,
      team: s.team,
      stopsCount: 0,
      valid: [],
      outliers: 0,
    };
    dEntry.stopsCount += 1;
    if (s.durationSec != null) {
      if (s.isOutlier) dEntry.outliers += 1;
      else dEntry.valid.push(s.durationSec);
    }
    driverMap.set(s.driverId, dEntry);

    const tKey = s.team || 'Unknown Team';
    const tEntry = teamMap.get(tKey) ?? {
      label: tKey,
      stopsCount: 0,
      valid: [],
      outliers: 0,
    };
    tEntry.stopsCount += 1;
    if (s.durationSec != null) {
      if (s.isOutlier) tEntry.outliers += 1;
      else tEntry.valid.push(s.durationSec);
    }
    teamMap.set(tKey, tEntry);
  }

  const byDriver: TimeLostEntry[] = Array.from(driverMap.entries())
    .map(([key, e]) => ({
      key,
      label: e.label,
      code: e.code,
      team: e.team,
      stopsCount: e.stopsCount,
      validStopsCount: e.valid.length,
      outliersExcluded: e.outliers,
      totalSec: e.valid.reduce((acc, v) => acc + v, 0),
      avgSec: computeMean(e.valid),
    }))
    .sort((a, b) => a.totalSec - b.totalSec || a.label.localeCompare(b.label));

  const byTeam: TimeLostEntry[] = Array.from(teamMap.entries())
    .map(([key, e]) => ({
      key,
      label: e.label,
      team: e.label,
      stopsCount: e.stopsCount,
      validStopsCount: e.valid.length,
      outliersExcluded: e.outliers,
      totalSec: e.valid.reduce((acc, v) => acc + v, 0),
      avgSec: computeMean(e.valid),
    }))
    .sort((a, b) => a.totalSec - b.totalSec || a.label.localeCompare(b.label));

  return { byDriver, byTeam };
}

/**
 * Computes derived/estimated position delta around each pit stop using lap-by-lap positions.
 * Compares the driver's position on lap `L - 1` (pre-stop) to lap `L + 2` (settled post-stop,
 * falling back to `L + 1` or `L` if the race ended earlier).
 * Always marks entries `estimated: true` so the UI never presents derived deltas as official timing facts.
 */
export function computePitImpact(
  stops: PitStopRecord[],
  lapPositions: Record<number, Record<string, number>> | null,
): PitImpactRecord[] {
  if (!lapPositions) return [];
  const availableLaps = Object.keys(lapPositions)
    .map((k) => Number.parseInt(k, 10))
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => a - b);

  if (availableLaps.length === 0) return [];

  const records: PitImpactRecord[] = [];
  for (const stop of stops) {
    if (stop.lap <= 1) continue;
    const lapBefore = stop.lap - 1;
    const posBefore = lapPositions[lapBefore]?.[stop.driverId] ?? null;

    let lapAfter: number | null = null;
    let posAfter: number | null = null;
    for (const candidate of [stop.lap + 2, stop.lap + 1, stop.lap]) {
      const p = lapPositions[candidate]?.[stop.driverId];
      if (typeof p === 'number' && Number.isFinite(p)) {
        lapAfter = candidate;
        posAfter = p;
        break;
      }
    }

    if (posBefore == null && posAfter == null) continue;
    const delta = posBefore != null && posAfter != null ? posBefore - posAfter : null;
    records.push({
      stop,
      posBefore,
      posAfter,
      delta,
      lapBefore: posBefore != null ? lapBefore : null,
      lapAfter,
      estimated: true,
      basis: 'derived_lap_positions',
    });
  }

  return records.sort((a, b) => {
    if (a.delta != null && b.delta != null) return b.delta - a.delta || a.stop.lap - b.stop.lap;
    if (a.delta != null) return -1;
    if (b.delta != null) return 1;
    return a.stop.lap - b.stop.lap;
  });
}

/**
 * Aggregates multiple loaded race pit-stop datasets into a season overview.
 */
export function aggregateSeasonPitOverview(
  datasets: RacePitStopDataset[],
  totalCompletedRounds: number,
  failedRounds: Array<{ round: number; raceName: string; message: string }> = [],
): SeasonPitOverview {
  const allStops = datasets.flatMap((d) => d.stops);
  const allSummaries = datasets.flatMap((d) => d.summaries);
  const validStops = allStops.filter((s) => s.durationSec != null && !s.isOutlier);
  const excludedOutliers = allStops.filter((s) => s.isOutlier).length;
  const { byDriver, byTeam } = aggregateTimeLostInPits(allStops);

  return {
    loadedRounds: datasets.length,
    totalCompletedRounds,
    totalStops: allStops.length,
    validStops: validStops.length,
    excludedOutliers,
    fastestStops: rankFastestPitStops(allStops, { limit: 25 }),
    teamStats: aggregateTeamPitStats(allStops),
    stopDistribution: computeStopCountDistribution(allSummaries),
    durationHistogram: computeDurationHistogram(allStops, 2),
    driverTimeLost: byDriver,
    teamTimeLost: byTeam,
    failedRounds,
  };
}

// ==================== Network Loaders ====================

interface JolpicaLapsEnvelope {
  MRData?: {
    RaceTable?: {
      Races?: Array<{
        Laps?: Array<{
          number?: string;
          Timings?: Array<{ driverId?: string; position?: string }>;
        }>;
      }>;
    };
  };
}

/**
 * Fetches lap-by-lap positions from Jolpica to compute derived position changes around stops.
 * Returns null gracefully if the endpoint is unavailable or empty.
 */
export async function fetchJolpicaLapPositions(
  season: number,
  officialRound: number,
  signal?: AbortSignal,
): Promise<Record<number, Record<string, number>> | null> {
  try {
    const data = await fetchJolpicaJson<JolpicaLapsEnvelope>(
      `/${season}/${officialRound}/laps.json?limit=2000`,
      signal ? { signal } : {},
    );
    const laps = data.MRData?.RaceTable?.Races?.[0]?.Laps;
    if (!Array.isArray(laps) || laps.length === 0) return null;

    const map: Record<number, Record<string, number>> = {};
    for (const lap of laps) {
      const lapNum = lap.number ? Number.parseInt(lap.number, 10) : NaN;
      if (!Number.isFinite(lapNum) || !Array.isArray(lap.Timings)) continue;
      const posMap: Record<string, number> = {};
      for (const t of lap.Timings) {
        if (!t.driverId || !t.position) continue;
        const pos = Number.parseInt(t.position, 10);
        if (Number.isFinite(pos) && pos > 0) {
          posMap[t.driverId] = pos;
        }
      }
      if (Object.keys(posMap).length > 0) {
        map[lapNum] = posMap;
      }
    }
    return Object.keys(map).length > 0 ? map : null;
  } catch {
    return null;
  }
}

/**
 * Loads pit-stop records (and optional lap-by-lap positions) for a single race weekend.
 * Reuses `fetchJolpicaPitStops` so existing local enrichment (2026 drivers/results) is preserved.
 */
export async function fetchRacePitStopDataset(
  season: number,
  meta: PitStopRoundMeta,
  options: { includeLapPositions?: boolean; signal?: AbortSignal } = {},
): Promise<RacePitStopDataset> {
  const [summaries, lapPositions] = await Promise.all([
    fetchJolpicaPitStops(season, meta.officialRound, meta.round, meta.circuit, {
      signal: options.signal,
    }),
    options.includeLapPositions
      ? fetchJolpicaLapPositions(season, meta.officialRound, options.signal)
      : Promise.resolve(null),
  ]);

  return {
    meta,
    summaries,
    stops: flattenRacePitStops(summaries, meta),
    lapPositions,
  };
}
