import { fetchStaticJson } from '@/hooks/useCachedData';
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
  /** Where the stops came from: the bundled snapshot, or the live Jolpica API. */
  source?: 'bundled' | 'api';
  /** Snapshot generation time when `source` is 'bundled'. */
  snapshotGeneratedAt?: string;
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

// ==================== Bundled Snapshots ====================

/**
 * Bundled per-season pit-stop snapshots (public/data/pitstops/<season>.json),
 * generated by tools/build-pitstop-snapshots.mjs from the free Jolpica API.
 * They are the primary source for held rounds: instant and offline-safe (the
 * service worker caches /data/*), with the live API only as a refresh or as a
 * fallback for rounds the snapshot does not cover yet.
 *
 * Compact tuple format (also documented in each JSON file's `format` field):
 *   drivers: [driverId, name, code, team, position|null, totalLaps|null]
 *   stops:   [driverIndex, stop, lap, durationRaw, time]
 */
export type BundledPitStopDriverTuple = [
  driverId: string,
  name: string,
  code: string,
  team: string,
  position: number | null,
  totalLaps: number | null,
];
export type BundledPitStopTuple = [
  driverIndex: number,
  stop: number,
  lap: number,
  durationRaw: string,
  time: string,
];

export interface BundledPitStopRound {
  round: number;
  officialRound: number;
  raceName: string;
  date?: string;
  drivers: BundledPitStopDriverTuple[];
  stops: BundledPitStopTuple[];
}

export interface BundledPitStopSnapshot {
  season: number;
  source?: string;
  generatedAt?: string;
  rounds: BundledPitStopRound[];
}

export function bundledPitStopSnapshotPath(season: number): string {
  return `/data/pitstops/${season}.json`;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNullableFiniteNumber(value: unknown): value is number | null {
  return value === null || isFiniteNumber(value);
}

/**
 * Validates a raw snapshot payload. Returns null (never throws) for anything
 * missing, malformed, or for the wrong season, so callers fall back to the
 * live API instead of rendering corrupt data.
 */
export function parseBundledPitStopSnapshot(
  raw: unknown,
  season: number,
): BundledPitStopSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<BundledPitStopSnapshot>;
  if (candidate.season !== season || !Array.isArray(candidate.rounds)) return null;

  for (const round of candidate.rounds) {
    if (
      !round ||
      typeof round !== 'object' ||
      !isFiniteNumber(round.round) ||
      !isFiniteNumber(round.officialRound) ||
      typeof round.raceName !== 'string' ||
      !Array.isArray(round.drivers) ||
      !Array.isArray(round.stops)
    ) {
      return null;
    }
    for (const driver of round.drivers) {
      if (
        !Array.isArray(driver) ||
        driver.length !== 6 ||
        typeof driver[0] !== 'string' ||
        typeof driver[1] !== 'string' ||
        typeof driver[2] !== 'string' ||
        typeof driver[3] !== 'string' ||
        !isNullableFiniteNumber(driver[4]) ||
        !isNullableFiniteNumber(driver[5])
      ) {
        return null;
      }
    }
    for (const stop of round.stops) {
      if (
        !Array.isArray(stop) ||
        stop.length !== 5 ||
        !isFiniteNumber(stop[0]) ||
        stop[0] < 0 ||
        stop[0] >= round.drivers.length ||
        !isFiniteNumber(stop[1]) ||
        !isFiniteNumber(stop[2]) ||
        typeof stop[3] !== 'string' ||
        typeof stop[4] !== 'string'
      ) {
        return null;
      }
    }
  }
  return candidate as BundledPitStopSnapshot;
}

/** Derives stint ranges from a driver's stops, mirroring the API summaries. */
function deriveStints(
  stops: PitStopDriverSummary['stops'],
  totalLaps: number | null,
): PitStopDriverSummary['stints'] {
  const stints: PitStopDriverSummary['stints'] = [];
  let currentStart = 1;
  stops.forEach((s, idx) => {
    const stopLap = Math.max(currentStart, s.lap || currentStart);
    stints.push({
      stintNumber: idx + 1,
      lapStart: currentStart,
      lapEnd: stopLap,
      laps: stopLap - currentStart + 1,
      pitLapAfter: s.lap || null,
      pitDurationRaw: s.durationRaw || null,
    });
    currentStart = stopLap + 1;
  });
  const finalEnd = totalLaps != null && totalLaps >= currentStart ? totalLaps : null;
  stints.push({
    stintNumber: stops.length + 1,
    lapStart: currentStart,
    lapEnd: finalEnd,
    laps: finalEnd != null ? finalEnd - currentStart + 1 : null,
    pitLapAfter: null,
    pitDurationRaw: null,
  });
  return stints;
}

/**
 * Decodes one bundled round into the same dataset shape the API path returns.
 * Returns null when the snapshot does not cover `meta.officialRound`. A round
 * present with zero stops decodes to an empty dataset (callers may still try
 * the API for it, in case stops were published after the snapshot was built).
 */
export function bundledRoundToDataset(
  snapshot: BundledPitStopSnapshot,
  meta: PitStopRoundMeta,
): RacePitStopDataset | null {
  const round = snapshot.rounds.find((r) => r.officialRound === meta.officialRound);
  if (!round) return null;

  const raceTotalLaps = round.drivers.reduce<number | null>(
    (max, driver) => (driver[5] != null && (max == null || driver[5] > max) ? driver[5] : max),
    null,
  );
  const stopsByDriver = new Map<number, PitStopDriverSummary['stops']>();
  for (const [driverIndex, stop, lap, durationRaw, time] of round.stops) {
    const list = stopsByDriver.get(driverIndex) ?? [];
    list.push({
      stop,
      lap,
      durationSec: parsePitDurationSeconds(durationRaw),
      durationRaw,
      time,
    });
    stopsByDriver.set(driverIndex, list);
  }

  const summaries: PitStopDriverSummary[] = round.drivers
    .map(([driverId, name, code, team, position, totalLaps], index) => {
      const stops = (stopsByDriver.get(index) ?? []).sort((a, b) => a.stop - b.stop || a.lap - b.lap);
      const laps = totalLaps ?? raceTotalLaps;
      return {
        driverId,
        name,
        code,
        team,
        position,
        totalLaps: laps,
        stops,
        stints: deriveStints(stops, laps),
      };
    })
    .filter((summary) => summary.stops.length > 0)
    .sort((a, b) => {
      if (a.position != null && b.position != null) return a.position - b.position;
      if (a.position != null) return -1;
      if (b.position != null) return 1;
      return b.stops.length - a.stops.length || a.name.localeCompare(b.name);
    });

  return {
    meta,
    summaries,
    stops: flattenRacePitStops(summaries, meta),
    lapPositions: null,
    source: 'bundled',
    snapshotGeneratedAt: snapshot.generatedAt,
  };
}

const bundledSnapshotCache = new Map<number, Promise<BundledPitStopSnapshot | null>>();

/** Test/reset hook: drops the in-memory bundled-snapshot cache. */
export function clearBundledPitStopSnapshotCache(): void {
  bundledSnapshotCache.clear();
}

/**
 * Loads (and session-caches) the bundled snapshot for a season. Returns null
 * when the file is missing/invalid so callers fall back to the API; failures
 * are not cached, so a later retry can succeed.
 */
export function loadBundledPitStopSnapshot(
  season: number,
): Promise<BundledPitStopSnapshot | null> {
  const existing = bundledSnapshotCache.get(season);
  if (existing) return existing;
  const request = fetchStaticJson<unknown>(bundledPitStopSnapshotPath(season))
    .then((raw) => parseBundledPitStopSnapshot(raw, season))
    .catch(() => null)
    .then((snapshot) => {
      if (!snapshot && bundledSnapshotCache.get(season) === request) {
        bundledSnapshotCache.delete(season);
      }
      return snapshot;
    });
  bundledSnapshotCache.set(season, request);
  return request;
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

export interface FetchRacePitStopOptions {
  includeLapPositions?: boolean;
  signal?: AbortSignal;
  /** Skip the bundled snapshot and go straight to the live API (explicit refresh). */
  forceApi?: boolean;
  /** Preloaded snapshot (or explicit null) instead of loading the bundled file. */
  bundledSnapshot?: BundledPitStopSnapshot | null;
  /** Injectable loaders, for tests. */
  loadBundledSnapshot?: (season: number) => Promise<BundledPitStopSnapshot | null>;
  fetchSummaries?: typeof fetchJolpicaPitStops;
  fetchLapPositions?: typeof fetchJolpicaLapPositions;
}

function abortError(): Error {
  const err = new Error('Aborted');
  err.name = 'AbortError';
  return err;
}

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

/**
 * Whether a bundled zero-stop round can be trusted as genuinely empty
 * (no recorded pit stops upstream) rather than "not published yet":
 * completed seasons are immutable, and a race held over a week ago would
 * have had its pit-stop timing published by now if any existed.
 */
export function isAuthoritativeEmptyRound(
  snapshot: BundledPitStopSnapshot,
  season: number,
  meta: PitStopRoundMeta,
  now: Date = new Date(),
): boolean {
  const round = snapshot.rounds.find((r) => r.officialRound === meta.officialRound);
  if (!round || round.stops.length > 0) return false;
  if (season < DEFAULT_SEASON) return true;
  const dateText = meta.date ?? round.date;
  const raceMs = dateText ? Date.parse(`${dateText}T23:59:59Z`) : NaN;
  return Number.isFinite(raceMs) && now.getTime() - raceMs > 7 * 24 * 60 * 60 * 1000;
}

/**
 * Loads pit-stop records for a single race weekend, bundled snapshot first.
 *
 * - A bundled round with stops returns immediately (no API request, works
 *   offline once the snapshot is cached). Lap-by-lap positions are NOT
 *   awaited on this path, so the page renders instantly; callers fetch them
 *   in the background via `fetchJolpicaLapPositions` for the impact tab.
 * - A missing round, or a recently-held bundled round with zero stops (data
 *   may have been published after the snapshot), falls back to the live
 *   Jolpica API via `fetchJolpicaPitStops`, preserving its local enrichment
 *   and cache. A zero-stop round from a completed season (or held more than
 *   a week ago) is authoritative — e.g. the one-lap 2021 Belgian GP genuinely
 *   has no pit stops upstream — so it returns the empty bundled dataset with
 *   no API request and the UI shows an honest empty state, never an error.
 * - If the API fails but a bundled (empty) round exists, that empty dataset
 *   is returned instead of an error; an error is only thrown when there is
 *   genuinely no data anywhere.
 * - `forceApi` bypasses the snapshot for an explicit user refresh.
 */
export async function fetchRacePitStopDataset(
  season: number,
  meta: PitStopRoundMeta,
  options: FetchRacePitStopOptions = {},
): Promise<RacePitStopDataset> {
  let bundled: RacePitStopDataset | null = null;
  if (!options.forceApi) {
    const snapshot =
      options.bundledSnapshot !== undefined
        ? options.bundledSnapshot
        : await (options.loadBundledSnapshot ?? loadBundledPitStopSnapshot)(season).catch(
            () => null,
          );
    if (options.signal?.aborted) throw abortError();
    bundled = snapshot ? bundledRoundToDataset(snapshot, meta) : null;
    if (bundled && bundled.stops.length > 0) return bundled;
    if (bundled && snapshot && isAuthoritativeEmptyRound(snapshot, season, meta)) {
      return bundled;
    }
  }

  const fetchSummaries = options.fetchSummaries ?? fetchJolpicaPitStops;
  const fetchLapPositions = options.fetchLapPositions ?? fetchJolpicaLapPositions;
  try {
    const [summaries, lapPositions] = await Promise.all([
      fetchSummaries(season, meta.officialRound, meta.round, meta.circuit, {
        signal: options.signal,
      }),
      options.includeLapPositions
        ? fetchLapPositions(season, meta.officialRound, options.signal)
        : Promise.resolve(null),
    ]);
    return {
      meta,
      summaries,
      stops: flattenRacePitStops(summaries, meta),
      lapPositions,
      source: 'api',
    };
  } catch (err) {
    if (isAbortError(err) || options.signal?.aborted) throw abortError();
    if (bundled) return bundled;
    throw err;
  }
}

export interface SeasonPitStopFailure {
  round: number;
  raceName: string;
  message: string;
}

export interface SeasonPitStopProgress {
  loaded: number;
  total: number;
  datasets: RacePitStopDataset[];
  failed: SeasonPitStopFailure[];
}

export interface LoadSeasonPitStopOptions {
  /** Max rounds loading at once (bundled decodes are instant; the shared
   *  Jolpica client additionally caps live API concurrency). Default 4. */
  concurrency?: number;
  forceApi?: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: SeasonPitStopProgress) => void;
  /** Injectable per-round loader, for tests. */
  loadRound?: (meta: PitStopRoundMeta) => Promise<RacePitStopDataset>;
}

/**
 * Loads a whole season of pit-stop datasets with a bounded worker pool
 * instead of 20+ sequential requests. Bundled rounds resolve immediately;
 * only missing/newer rounds (or all rounds on `forceApi` refresh) hit the
 * API. Partial results are reported through `onProgress` as each round
 * settles, failures are collected per round instead of failing the season,
 * and the returned datasets are sorted by round. Aborting stops new work
 * and rejects with an AbortError.
 */
export async function loadSeasonPitStopDatasets(
  season: number,
  metas: PitStopRoundMeta[],
  options: LoadSeasonPitStopOptions = {},
): Promise<{ datasets: RacePitStopDataset[]; failed: SeasonPitStopFailure[] }> {
  const loadRound =
    options.loadRound ??
    ((meta: PitStopRoundMeta) =>
      fetchRacePitStopDataset(season, meta, {
        includeLapPositions: false,
        forceApi: options.forceApi,
        signal: options.signal,
      }));
  const concurrency = Math.max(1, Math.min(8, Math.floor(options.concurrency ?? 4) || 1));
  const byIndex: Array<RacePitStopDataset | undefined> = new Array(metas.length);
  const failed: SeasonPitStopFailure[] = [];
  let nextIndex = 0;
  let settled = 0;
  let aborted = false;

  const sortedDatasets = () =>
    byIndex
      .filter((dataset): dataset is RacePitStopDataset => dataset !== undefined)
      .sort((a, b) => a.meta.round - b.meta.round);

  async function worker(): Promise<void> {
    for (;;) {
      if (options.signal?.aborted) {
        aborted = true;
        return;
      }
      const index = nextIndex;
      nextIndex += 1;
      if (index >= metas.length) return;
      const meta = metas[index];
      try {
        byIndex[index] = await loadRound(meta);
      } catch (err) {
        if (isAbortError(err) || options.signal?.aborted) {
          aborted = true;
          return;
        }
        failed.push({
          round: meta.round,
          raceName: meta.raceName,
          message: err instanceof Error ? err.message : 'Failed to load pit stops',
        });
      }
      settled += 1;
      options.onProgress?.({
        loaded: settled,
        total: metas.length,
        datasets: sortedDatasets(),
        failed: [...failed].sort((a, b) => a.round - b.round),
      });
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, metas.length) }, () => worker()),
  );
  if (aborted || options.signal?.aborted) throw abortError();
  return {
    datasets: sortedDatasets(),
    failed: [...failed].sort((a, b) => a.round - b.round),
  };
}
