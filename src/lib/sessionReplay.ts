import { fetchJolpicaJson } from '@/lib/jolpicaClient';
import { DEFAULT_SEASON } from '@/lib/jolpicaNormalize';
import { fetchOpenF1 } from '@/lib/openf1Client';
import {
  loadOpenF1SnapshotIndex,
  loadOpenF1SnapshotMeeting,
  snapshotDrivers,
  snapshotLaps,
  snapshotRaceControl,
  snapshotStints,
  type SnapshotMeetingMeta,
  type SnapshotSessionMeta,
} from '@/lib/openf1Snapshots';
import { resolveOfficialRound } from '@/lib/pitStops';
import { getTeamColor } from '@/lib/teamColors';
import { normalizedRaceName, type OpenF1Meeting, type OpenF1Session, type OpenF1Stint } from '@/lib/tyreStrategyApi';
import type { GrandPrixRace, RaceResultEntry } from '@/models/grandPrix';

export const REPLAY_SPEEDS = [1, 2, 5, 10, 30] as const;
export type ReplaySpeed = (typeof REPLAY_SPEEDS)[number];

export type ReplayGranularity = 'timestamped' | 'lap-by-lap';

export type ReplaySessionType = 'Race' | 'Sprint' | 'Qualifying' | 'Practice 1' | 'Practice 2' | 'Practice 3';

export const REPLAY_SESSION_TYPES: ReplaySessionType[] = [
  'Race',
  'Sprint',
  'Qualifying',
  'Practice 1',
  'Practice 2',
  'Practice 3',
];

export const REPLAY_SKIP_MS_TIMESTAMPED = 30_000;

export interface ReplayDriverMeta {
  key: string; // OpenF1 driver_number as string, or Jolpica driverId
  number: string;
  code: string;
  name: string;
  team: string;
  teamColor: string;
}

export interface ReplayPositionSample {
  timeMs: number;
  position: number;
}

export interface ReplayIntervalSample {
  timeMs: number;
  gap: string;
  interval: string;
}

export interface ReplayLapSample {
  timeMs: number; // completion timestamp (or lap start when duration missing)
  lapNumber: number;
  durationSec: number | null;
  durationLabel: string;
  s1: string;
  s2: string;
  s3: string;
  isPitOut: boolean;
}

export interface ReplayStintRange {
  stintNumber: number;
  lapStart: number;
  lapEnd: number | null;
  compound: string | null;
  tyreAgeAtStart: number | null;
}

export interface ReplayRaceControlItem {
  timeMs: number;
  lap: number | null;
  category: string | null;
  flag: string | null;
  message: string;
}

export interface ReplayWeatherSample {
  timeMs: number;
  airTemp: number | null;
  trackTemp: number | null;
  humidity: number | null;
  windSpeed: number | null;
  rainfall: number | null;
}

export interface ReplayDriverTimeline {
  meta: ReplayDriverMeta;
  positions: ReplayPositionSample[];
  intervals: ReplayIntervalSample[];
  laps: ReplayLapSample[];
  stints: ReplayStintRange[];
  pitLaps: number[];
}

export interface ReplayDataset {
  season: number;
  round: number;
  raceName: string;
  sessionName: string;
  granularity: ReplayGranularity;
  sourceLabel: string;
  startTimeMs: number;
  endTimeMs: number;
  durationMs: number;
  totalLaps: number | null;
  drivers: ReplayDriverTimeline[];
  raceControl: ReplayRaceControlItem[];
  weather: ReplayWeatherSample[];
  capabilities: {
    hasIntervals: boolean;
    hasSectors: boolean;
    hasTyres: boolean;
    hasRaceControl: boolean;
    hasWeather: boolean;
    hasPitStops: boolean;
  };
  openF1SessionKey?: number;
  openF1MeetingKey?: number;
  note?: string;
}

export interface ReplayTimingRow {
  key: string;
  number: string;
  position: number | null;
  code: string;
  name: string;
  team: string;
  teamColor: string;
  gap: string;
  interval: string;
  lastLap: string;
  bestLap: string;
  s1: string;
  s2: string;
  s3: string;
  lap: number | null;
  compound: string | null;
  stintAge: number | null;
  pitStops: number | null;
  inPit: boolean;
}

export interface ReplayFrame {
  elapsedMs: number;
  currentTimeMs: number;
  currentLap: number | null;
  totalLaps: number | null;
  rows: ReplayTimingRow[];
  raceControl: ReplayRaceControlItem[];
  weather: ReplayWeatherSample | null;
  trackFlag: string | null;
}

// ==================== Routing & Clock Helpers ====================

export function buildReplayPath(season?: number, round?: number, session?: string): string {
  const params = new URLSearchParams();
  if (season && season !== DEFAULT_SEASON) params.set('season', String(season));
  if (round && Number.isFinite(round) && round > 0) params.set('round', String(round));
  if (session && session !== 'Race') params.set('session', session);
  const qs = params.toString();
  return `/replay${qs ? `?${qs}` : ''}`;
}

export function clampElapsedMs(elapsedMs: number, durationMs: number): number {
  const safeDuration = Math.max(0, Number.isFinite(durationMs) ? durationMs : 0);
  if (!Number.isFinite(elapsedMs)) return 0;
  return Math.max(0, Math.min(safeDuration, elapsedMs));
}

export function advanceReplayClock(
  elapsedMs: number,
  deltaWallMs: number,
  speed: ReplaySpeed,
  durationMs: number,
): { elapsedMs: number; ended: boolean } {
  const safeDuration = Math.max(0, Number.isFinite(durationMs) ? durationMs : 0);
  if (safeDuration <= 0) return { elapsedMs: 0, ended: true };
  const safeDelta = Number.isFinite(deltaWallMs) && deltaWallMs > 0 ? deltaWallMs : 0;
  const next = elapsedMs + safeDelta * speed;
  if (next >= safeDuration) return { elapsedMs: safeDuration, ended: true };
  return { elapsedMs: Math.max(0, next), ended: false };
}

export function seekReplayProgress(progress01: number, durationMs: number): number {
  if (!Number.isFinite(progress01) || !Number.isFinite(durationMs) || durationMs <= 0) return 0;
  const clamped = Math.max(0, Math.min(1, progress01));
  return Math.round(clamped * durationMs);
}

export function formatReplayClock(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor((Number.isFinite(elapsedMs) ? elapsedMs : 0) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function formatLapDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return '';
  if (seconds >= 60) {
    const mins = Math.floor(seconds / 60);
    const rem = seconds - mins * 60;
    return `${mins}:${rem.toFixed(3).padStart(6, '0')}`;
  }
  return seconds.toFixed(3);
}

export function formatSectorDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return '';
  return seconds.toFixed(3);
}

export function formatGapValue(raw: number | string | null | undefined): string {
  if (raw == null || raw === '') return '';
  if (typeof raw === 'string') return raw;
  if (!Number.isFinite(raw)) return '';
  if (raw <= 0) return 'LEADER';
  return `+${raw.toFixed(3)}`;
}

export function parseLapTimeToMs(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.includes(':')) {
    const parts = trimmed.split(':').map((p) => Number.parseFloat(p));
    if (parts.some((p) => !Number.isFinite(p) || p < 0)) return null;
    let totalSec = 0;
    for (const p of parts) totalSec = totalSec * 60 + p;
    return totalSec > 0 ? Math.round(totalSec * 1000) : null;
  }
  const sec = Number.parseFloat(trimmed);
  return Number.isFinite(sec) && sec > 0 ? Math.round(sec * 1000) : null;
}

/** O(log n) binary search returning the latest sample at or before `targetMs`. */
export function findLastAtOrBefore<T>(
  items: T[],
  targetMs: number,
  getTimeMs: (item: T) => number,
): T | null {
  if (items.length === 0) return null;
  if (targetMs < getTimeMs(items[0])) return null;
  let lo = 0;
  let hi = items.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (getTimeMs(items[mid]) <= targetMs) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return items[lo];
}

// ==================== Frame Evaluator ====================

const getTime = <T extends { timeMs: number }>(item: T) => item.timeMs;

/**
 * Derives the complete replay frame (timing tower, race-control feed, weather, lap counter)
 * at a given elapsed millisecond offset using binary search over sorted timelines.
 */
export function computeReplayFrame(dataset: ReplayDataset, elapsedMs: number): ReplayFrame {
  const clampedElapsed = clampElapsedMs(elapsedMs, dataset.durationMs);
  const currentTimeMs = dataset.startTimeMs + clampedElapsed;

  let currentLap: number | null = null;
  const rows: ReplayTimingRow[] = dataset.drivers.map((driver) => {
    const posSample = findLastAtOrBefore(driver.positions, currentTimeMs, getTime);
    const intervalSample = findLastAtOrBefore(driver.intervals, currentTimeMs, getTime);
    const lastLapSample = findLastAtOrBefore(driver.laps, currentTimeMs, getTime);
    const activeLapNum = lastLapSample?.lapNumber ?? null;

    if (activeLapNum != null && (currentLap == null || activeLapNum > currentLap)) {
      currentLap = activeLapNum;
    }

    // Best lap up to current replay timestamp
    let bestSec: number | null = null;
    for (const l of driver.laps) {
      if (l.timeMs > currentTimeMs) break;
      if (l.durationSec != null && l.durationSec > 0 && (bestSec == null || l.durationSec < bestSec)) {
        bestSec = l.durationSec;
      }
    }

    // Active stint & honest stint age computation
    let compound: string | null = null;
    let stintAge: number | null = null;
    if (activeLapNum != null && driver.stints.length > 0) {
      const stint = driver.stints.find(
        (st) => activeLapNum >= st.lapStart && (st.lapEnd == null || activeLapNum <= st.lapEnd),
      );
      if (stint) {
        compound = stint.compound;
        if (stint.tyreAgeAtStart != null) {
          stintAge = Math.max(0, stint.tyreAgeAtStart + (activeLapNum - stint.lapStart));
        } else {
          stintAge = Math.max(0, activeLapNum - stint.lapStart + 1);
        }
      }
    }

    // Pit stops taken up to current lap
    let pitStops: number | null = null;
    if (dataset.capabilities.hasPitStops) {
      pitStops = activeLapNum != null
        ? driver.pitLaps.filter((pl) => pl <= activeLapNum).length
        : 0;
    }

    return {
      key: driver.meta.key,
      number: driver.meta.number,
      position: posSample?.position ?? null,
      code: driver.meta.code,
      name: driver.meta.name,
      team: driver.meta.team,
      teamColor: driver.meta.teamColor,
      gap: intervalSample?.gap ?? '',
      interval: intervalSample?.interval ?? '',
      lastLap: lastLapSample?.durationLabel ?? '',
      bestLap: formatLapDuration(bestSec),
      s1: lastLapSample?.s1 ?? '',
      s2: lastLapSample?.s2 ?? '',
      s3: lastLapSample?.s3 ?? '',
      lap: activeLapNum,
      compound,
      stintAge,
      pitStops,
      inPit: Boolean(lastLapSample?.isPitOut),
    };
  });

  rows.sort((a, b) => {
    if (a.position != null && b.position != null) return a.position - b.position;
    if (a.position != null) return -1;
    if (b.position != null) return 1;
    return (b.lap ?? 0) - (a.lap ?? 0) || a.code.localeCompare(b.code);
  });

  // For lap-by-lap datasets without explicit intervals, derive honest gap/interval only if positions exist
  const raceControl = dataset.raceControl
    .filter((m) => m.timeMs <= currentTimeMs)
    .slice(-25)
    .reverse();

  const weather = findLastAtOrBefore(dataset.weather, currentTimeMs, getTime);
  const latestFlagMsg = raceControl.find((m) => m.flag && m.flag.trim().length > 0);
  const trackFlag = latestFlagMsg?.flag ?? null;

  return {
    elapsedMs: clampedElapsed,
    currentTimeMs,
    currentLap,
    totalLaps: dataset.totalLaps,
    rows,
    raceControl,
    weather,
    trackFlag,
  };
}

// ==================== Pure Normalizers ====================

export interface OpenF1DriverRaw {
  driver_number: number;
  name_acronym?: string | null;
  full_name?: string | null;
  broadcast_name?: string | null;
  team_name?: string | null;
  team_colour?: string | null;
}

export interface OpenF1PositionRaw {
  driver_number: number;
  date: string;
  position: number;
}

export interface OpenF1IntervalRaw {
  driver_number: number;
  date: string;
  gap_to_leader?: number | string | null;
  interval?: number | string | null;
}

export interface OpenF1LapRaw {
  driver_number: number;
  lap_number: number;
  date_start?: string | null;
  lap_duration?: number | null;
  duration_sector_1?: number | null;
  duration_sector_2?: number | null;
  duration_sector_3?: number | null;
  is_pit_out_lap?: boolean | null;
}

export interface OpenF1RaceControlRaw {
  date: string;
  lap_number?: number | null;
  category?: string | null;
  flag?: string | null;
  message?: string | null;
}

export interface OpenF1WeatherRaw {
  date: string;
  air_temperature?: number | null;
  track_temperature?: number | null;
  humidity?: number | null;
  wind_speed?: number | null;
  rainfall?: number | null;
}

export function buildOpenF1ReplayDataset(params: {
  season: number;
  round: number;
  raceName: string;
  sessionName: string;
  drivers: OpenF1DriverRaw[];
  positions: OpenF1PositionRaw[];
  intervals?: OpenF1IntervalRaw[];
  laps?: OpenF1LapRaw[];
  stints?: OpenF1Stint[];
  raceControl?: OpenF1RaceControlRaw[];
  weather?: OpenF1WeatherRaw[];
  sessionKey?: number;
  meetingKey?: number;
  sourceLabel?: string;
  note?: string;
}): ReplayDataset | null {
  const {
    season,
    round,
    raceName,
    sessionName,
    drivers,
    positions,
    intervals = [],
    laps = [],
    stints = [],
    raceControl = [],
    weather = [],
    sessionKey,
    meetingKey,
    sourceLabel,
    note,
  } = params;

  if (positions.length === 0 && laps.length === 0) return null;

  let minMs = Infinity;
  let maxMs = -Infinity;
  const trackBound = (ms: number) => {
    if (!Number.isFinite(ms)) return;
    if (ms < minMs) minMs = ms;
    if (ms > maxMs) maxMs = ms;
  };

  const posByDriver = new Map<string, ReplayPositionSample[]>();
  for (const p of positions) {
    const ms = Date.parse(p.date);
    if (!Number.isFinite(ms) || !Number.isFinite(p.position)) continue;
    trackBound(ms);
    const key = String(p.driver_number);
    const list = posByDriver.get(key) ?? [];
    list.push({ timeMs: ms, position: p.position });
    posByDriver.set(key, list);
  }

  const intByDriver = new Map<string, ReplayIntervalSample[]>();
  for (const iv of intervals) {
    const ms = Date.parse(iv.date);
    if (!Number.isFinite(ms)) continue;
    const key = String(iv.driver_number);
    const list = intByDriver.get(key) ?? [];
    list.push({
      timeMs: ms,
      gap: formatGapValue(iv.gap_to_leader),
      interval: formatGapValue(iv.interval),
    });
    intByDriver.set(key, list);
  }

  let totalLaps: number | null = null;
  let hasSectors = false;
  const lapsByDriver = new Map<string, ReplayLapSample[]>();
  for (const l of laps) {
    const startMs = l.date_start ? Date.parse(l.date_start) : NaN;
    if (!Number.isFinite(startMs)) continue;
    const durMs = typeof l.lap_duration === 'number' && Number.isFinite(l.lap_duration) && l.lap_duration > 0
      ? Math.round(l.lap_duration * 1000)
      : 0;
    const completionMs = startMs + durMs;
    trackBound(startMs);
    trackBound(completionMs);
    if (l.lap_number > 0 && (totalLaps == null || l.lap_number > totalLaps)) {
      totalLaps = l.lap_number;
    }
    const s1 = formatSectorDuration(l.duration_sector_1);
    const s2 = formatSectorDuration(l.duration_sector_2);
    const s3 = formatSectorDuration(l.duration_sector_3);
    if (s1 || s2 || s3) hasSectors = true;
    const key = String(l.driver_number);
    const list = lapsByDriver.get(key) ?? [];
    list.push({
      timeMs: completionMs,
      lapNumber: l.lap_number,
      durationSec: l.lap_duration ?? null,
      durationLabel: formatLapDuration(l.lap_duration),
      s1,
      s2,
      s3,
      isPitOut: Boolean(l.is_pit_out_lap),
    });
    lapsByDriver.set(key, list);
  }

  const stintsByDriver = new Map<string, ReplayStintRange[]>();
  const pitLapsByDriver = new Map<string, number[]>();
  for (const st of stints) {
    if (st.lap_start == null) continue;
    const key = String(st.driver_number);
    const list = stintsByDriver.get(key) ?? [];
    list.push({
      stintNumber: st.stint_number ?? list.length + 1,
      lapStart: st.lap_start,
      lapEnd: st.lap_end ?? null,
      compound: st.compound ? st.compound.toUpperCase() : null,
      tyreAgeAtStart: st.tyre_age_at_start ?? null,
    });
    stintsByDriver.set(key, list);
    if ((st.stint_number ?? 1) > 1) {
      const pits = pitLapsByDriver.get(key) ?? [];
      pits.push(Math.max(1, st.lap_start - 1));
      pitLapsByDriver.set(key, pits);
    }
  }

  const driverMetaMap = new Map<string, ReplayDriverMeta>();
  for (const d of drivers) {
    const key = String(d.driver_number);
    const team = d.team_name ?? '';
    const color = d.team_colour
      ? `#${d.team_colour.replace(/^#/, '')}`
      : getTeamColor(team);
    driverMetaMap.set(key, {
      key,
      number: key,
      code: (d.name_acronym ?? key).toUpperCase(),
      name: d.full_name ?? d.broadcast_name ?? `#${key}`,
      team,
      teamColor: color,
    });
  }

  const allDriverKeys = new Set<string>([
    ...posByDriver.keys(),
    ...lapsByDriver.keys(),
    ...driverMetaMap.keys(),
  ]);

  const driverTimelines: ReplayDriverTimeline[] = Array.from(allDriverKeys)
    .map((key) => {
      const meta = driverMetaMap.get(key) ?? {
        key,
        number: key,
        code: `#${key}`,
        name: `Driver #${key}`,
        team: '',
        teamColor: '#6B7280',
      };
      return {
        meta,
        positions: (posByDriver.get(key) ?? []).sort((a, b) => a.timeMs - b.timeMs),
        intervals: (intByDriver.get(key) ?? []).sort((a, b) => a.timeMs - b.timeMs),
        laps: (lapsByDriver.get(key) ?? []).sort((a, b) => a.timeMs - b.timeMs),
        stints: (stintsByDriver.get(key) ?? []).sort((a, b) => a.lapStart - b.lapStart),
        pitLaps: (pitLapsByDriver.get(key) ?? []).sort((a, b) => a - b),
      };
    })
    .filter((dt) => dt.positions.length > 0 || dt.laps.length > 0);

  if (!Number.isFinite(minMs) || !Number.isFinite(maxMs) || driverTimelines.length === 0) {
    return null;
  }

  const rcTimeline: ReplayRaceControlItem[] = raceControl
    .map((m) => ({
      timeMs: Date.parse(m.date),
      lap: m.lap_number ?? null,
      category: m.category ?? null,
      flag: m.flag ?? null,
      message: (m.message ?? '').trim(),
    }))
    .filter((m) => Number.isFinite(m.timeMs) && m.message.length > 0)
    .sort((a, b) => a.timeMs - b.timeMs);

  const weatherTimeline: ReplayWeatherSample[] = weather
    .map((w) => ({
      timeMs: Date.parse(w.date),
      airTemp: w.air_temperature ?? null,
      trackTemp: w.track_temperature ?? null,
      humidity: w.humidity ?? null,
      windSpeed: w.wind_speed ?? null,
      rainfall: w.rainfall ?? null,
    }))
    .filter((w) => Number.isFinite(w.timeMs))
    .sort((a, b) => a.timeMs - b.timeMs);

  return {
    season,
    round,
    raceName,
    sessionName,
    granularity: 'timestamped',
    sourceLabel: sourceLabel ?? 'OpenF1 historical timing',
    startTimeMs: minMs,
    endTimeMs: maxMs,
    durationMs: Math.max(1000, maxMs - minMs),
    totalLaps,
    drivers: driverTimelines,
    raceControl: rcTimeline,
    weather: weatherTimeline,
    capabilities: {
      hasIntervals: intervals.length > 0,
      hasSectors,
      hasTyres: stints.length > 0,
      hasRaceControl: rcTimeline.length > 0,
      hasWeather: weatherTimeline.length > 0,
      hasPitStops: stints.length > 0,
    },
    ...(sessionKey != null ? { openF1SessionKey: sessionKey } : {}),
    ...(meetingKey != null ? { openF1MeetingKey: meetingKey } : {}),
    note: note ?? 'Derived from OpenF1 timestamped position, lap, stint, interval, race-control, and weather feeds.',
  };
}

export interface JolpicaLapRaw {
  number?: string;
  Timings?: Array<{
    driverId?: string;
    position?: string;
    time?: string;
  }>;
}

export interface JolpicaPitStopEntryRaw {
  driverId?: string;
  lap?: string;
}

export function buildJolpicaLapReplayDataset(params: {
  season: number;
  round: number;
  raceName: string;
  laps: JolpicaLapRaw[];
  pitStops?: JolpicaPitStopEntryRaw[];
  results?: RaceResultEntry[];
}): ReplayDataset | null {
  const { season, round, raceName, laps, pitStops = [], results = [] } = params;
  if (laps.length === 0) return null;

  // Build driver metadata lookup from race results (if available)
  const metaByDriverId = new Map<string, ReplayDriverMeta>();
  const metaBySurname = new Map<string, RaceResultEntry>();
  for (const r of results) {
    const parts = r.driver.toLowerCase().split(/\s+/);
    const surname = parts[parts.length - 1]?.replace(/[^a-z]/g, '');
    if (surname) metaBySurname.set(surname, r);
  }

  const cumulativeMsByDriver = new Map<string, number>();
  const posByDriver = new Map<string, ReplayPositionSample[]>();
  const lapsByDriver = new Map<string, ReplayLapSample[]>();
  const intByDriver = new Map<string, ReplayIntervalSample[]>();
  const lapCrossings = new Map<number, Array<{ driverId: string; cumMs: number; pos: number }>>();

  let maxLap = 0;
  let maxMs = 0;

  const sortedLaps = [...laps]
    .map((l) => ({ lapNum: Number.parseInt(l.number ?? '', 10), timings: l.Timings ?? [] }))
    .filter((l) => Number.isFinite(l.lapNum) && l.lapNum > 0)
    .sort((a, b) => a.lapNum - b.lapNum);

  for (const { lapNum, timings } of sortedLaps) {
    if (lapNum > maxLap) maxLap = lapNum;
    const crossings: Array<{ driverId: string; cumMs: number; pos: number }> = [];

    for (const t of timings) {
      const driverId = t.driverId;
      if (!driverId) continue;
      const pos = t.position ? Number.parseInt(t.position, 10) : NaN;
      const lapMs = parseLapTimeToMs(t.time);
      const prevCum = cumulativeMsByDriver.get(driverId) ?? 0;
      const nextCum = lapMs != null ? prevCum + lapMs : prevCum + 90_000;
      cumulativeMsByDriver.set(driverId, nextCum);
      if (nextCum > maxMs) maxMs = nextCum;

      if (!metaByDriverId.has(driverId)) {
        const cleanedId = driverId.toLowerCase().replace(/[^a-z]/g, '');
        const matchedResult = Array.from(metaBySurname.entries()).find(
          ([surname]) => cleanedId.includes(surname) || surname.includes(cleanedId),
        )?.[1];
        const fallbackName = driverId.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
        const team = matchedResult?.team ?? '';
        metaByDriverId.set(driverId, {
          key: driverId,
          number: '',
          code: matchedResult?.code ?? driverId.slice(0, 3).toUpperCase(),
          name: matchedResult?.driver ?? fallbackName,
          team,
          teamColor: getTeamColor(team),
        });
      }

      if (Number.isFinite(pos) && pos > 0) {
        const pList = posByDriver.get(driverId) ?? [];
        pList.push({ timeMs: nextCum, position: pos });
        posByDriver.set(driverId, pList);
        crossings.push({ driverId, cumMs: nextCum, pos });
      }

      const lList = lapsByDriver.get(driverId) ?? [];
      lList.push({
        timeMs: nextCum,
        lapNumber: lapNum,
        durationSec: lapMs != null ? lapMs / 1000 : null,
        durationLabel: t.time ?? '',
        s1: '',
        s2: '',
        s3: '',
        isPitOut: false,
      });
      lapsByDriver.set(driverId, lList);
    }

    crossings.sort((a, b) => a.pos - b.pos);
    lapCrossings.set(lapNum, crossings);

    const leaderCum = crossings[0]?.cumMs ?? null;
    for (let i = 0; i < crossings.length; i += 1) {
      const c = crossings[i];
      const gap = leaderCum != null
        ? i === 0 ? 'LEADER' : `+${((c.cumMs - leaderCum) / 1000).toFixed(3)}`
        : '';
      const ahead = i > 0 ? crossings[i - 1] : null;
      const interval = ahead ? `+${((c.cumMs - ahead.cumMs) / 1000).toFixed(3)}` : '';
      const ivList = intByDriver.get(c.driverId) ?? [];
      ivList.push({ timeMs: c.cumMs, gap, interval });
      intByDriver.set(c.driverId, ivList);
    }
  }

  if (maxLap === 0 || metaByDriverId.size === 0) return null;

  const pitLapsByDriver = new Map<string, number[]>();
  for (const ps of pitStops) {
    if (!ps.driverId || !ps.lap) continue;
    const lapNum = Number.parseInt(ps.lap, 10);
    if (!Number.isFinite(lapNum) || lapNum <= 0) continue;
    const list = pitLapsByDriver.get(ps.driverId) ?? [];
    list.push(lapNum);
    pitLapsByDriver.set(ps.driverId, list);
  }

  const drivers: ReplayDriverTimeline[] = Array.from(metaByDriverId.values()).map((meta) => ({
    meta,
    positions: (posByDriver.get(meta.key) ?? []).sort((a, b) => a.timeMs - b.timeMs),
    intervals: (intByDriver.get(meta.key) ?? []).sort((a, b) => a.timeMs - b.timeMs),
    laps: (lapsByDriver.get(meta.key) ?? []).sort((a, b) => a.timeMs - b.timeMs),
    stints: [],
    pitLaps: (pitLapsByDriver.get(meta.key) ?? []).sort((a, b) => a - b),
  }));

  return {
    season,
    round,
    raceName,
    sessionName: 'Race',
    granularity: 'lap-by-lap',
    sourceLabel: 'Jolpica F1 lap-by-lap timings',
    startTimeMs: 0,
    endTimeMs: maxMs,
    durationMs: Math.max(1000, maxMs),
    totalLaps: maxLap,
    drivers,
    raceControl: [],
    weather: [],
    capabilities: {
      hasIntervals: true,
      hasSectors: false,
      hasTyres: false,
      hasRaceControl: false,
      hasWeather: false,
      hasPitStops: pitStops.length > 0,
    },
    note: 'Lap-by-lap fallback from Jolpica. Gaps are derived from cumulative lap times; sectors, tyre compounds, race control, and weather require OpenF1.',
  };
}

// ==================== Network Loader (OpenF1 -> Jolpica Fallback) ====================
//
// Data tiers, in order (bundled-first, per project direction):
//   1. Bundled OpenF1 snapshot (public/data/openf1/<season>/<meeting_key>.json):
//      drivers, laps (with sectors), stints and key race-control messages for
//      Race/Sprint/Qualifying sessions, served same-origin. The snapshot has no
//      position/interval/weather feeds, so those are enriched from the OpenF1
//      API (4 requests, no meetings/sessions lookup needed). If the API is
//      rate-limited, slow, or unreachable, the replay still loads from the
//      snapshot alone, with positions/gaps derived from lap-completion order.
//   2. OpenF1 API (2023+): meetings -> sessions -> core feeds (drivers,
//      position, laps, stints), then secondary feeds (intervals, race control,
//      weather). Phased so queued secondary requests cannot time out in the
//      client scheduler while large core payloads download.
//   3. Jolpica lap-by-lap (Race only, any season): paginated, because Jolpica
//      caps `limit` at 100 timings per page regardless of the value requested.
//
// Failures are not swallowed: if every tier yields nothing and the OpenF1 API
// actually errored (rate limit, timeout, locked), the loader throws that error
// so the page can show an honest error + retry instead of a misleading
// "no data" empty state.

interface MeetingLike {
  meeting_name: string | null;
  meeting_official_name: string | null;
  location: string | null;
  date_start: string | null;
}

function matchMeeting<T extends MeetingLike>(meetings: T[], race: GrandPrixRace): T | null {
  const targetName = normalizedRaceName(race.name);
  const targetLoc = normalizedRaceName(race.locality);
  const raceDate = Date.parse(`${race.date}T00:00:00Z`);

  let best: { meeting: T; score: number } | null = null;
  for (const m of meetings) {
    const mName = normalizedRaceName(m.meeting_name ?? m.meeting_official_name);
    const mLoc = normalizedRaceName(m.location);
    const mDate = m.date_start ? Date.parse(m.date_start) : NaN;
    let score = 0;

    if (mName && targetName && (mName.includes(targetName) || targetName.includes(mName))) score += 60;
    if (mLoc && targetLoc && (mLoc.includes(targetLoc) || targetLoc.includes(mLoc))) score += 40;
    if (Number.isFinite(mDate) && Number.isFinite(raceDate)) {
      const diffDays = Math.abs(mDate - raceDate) / 86_400_000;
      if (diffDays <= 4) score += 50;
      else if (diffDays <= 10) score += 20;
    }
    if (score >= 40 && (!best || score > best.score)) {
      best = { meeting: m, score };
    }
  }
  return best?.meeting ?? null;
}

function matchSession<T extends { session_name: string | null }>(
  sessions: T[],
  sessionType: ReplaySessionType,
): T | null {
  const needle = sessionType.toLowerCase();
  return (
    sessions.find((s) => (s.session_name ?? '').toLowerCase() === needle) ??
    sessions.find((s) => (s.session_name ?? '').toLowerCase().includes(needle)) ??
    null
  );
}

/**
 * Derives position + gap/interval samples from lap-completion order. Used when
 * the OpenF1 position/interval feeds are unavailable (bundled-snapshot tier):
 * at each lap number, drivers are ordered by when they completed that lap.
 * Lap-resolution only — mid-lap overtakes are not represented.
 */
export function deriveLapOrderSamples(laps: OpenF1LapRaw[]): {
  positions: OpenF1PositionRaw[];
  intervals: OpenF1IntervalRaw[];
} {
  const byLap = new Map<number, Array<{ driverNumber: number; completionMs: number }>>();
  for (const lap of laps) {
    if (!lap.date_start || lap.lap_duration == null || !(lap.lap_duration > 0)) continue;
    const startMs = Date.parse(lap.date_start);
    if (!Number.isFinite(startMs) || !(lap.lap_number > 0)) continue;
    const list = byLap.get(lap.lap_number) ?? [];
    list.push({ driverNumber: lap.driver_number, completionMs: startMs + Math.round(lap.lap_duration * 1000) });
    byLap.set(lap.lap_number, list);
  }

  const positions: OpenF1PositionRaw[] = [];
  const intervals: OpenF1IntervalRaw[] = [];
  for (const completions of byLap.values()) {
    completions.sort((a, b) => a.completionMs - b.completionMs);
    const leaderMs = completions[0]?.completionMs;
    completions.forEach((c, i) => {
      const date = new Date(c.completionMs).toISOString();
      positions.push({ driver_number: c.driverNumber, date, position: i + 1 });
      intervals.push({
        driver_number: c.driverNumber,
        date,
        gap_to_leader: leaderMs != null ? (c.completionMs - leaderMs) / 1000 : null,
        interval: i > 0 ? (c.completionMs - completions[i - 1].completionMs) / 1000 : 0,
      });
    });
  }
  return { positions, intervals };
}

interface JolpicaLapsResponse {
  MRData?: {
    total?: string;
    RaceTable?: { Races?: Array<{ Laps?: JolpicaLapRaw[] }> };
  };
}

interface JolpicaPitStopsResponse {
  MRData?: { RaceTable?: { Races?: Array<{ PitStops?: JolpicaPitStopEntryRaw[] }> } };
}

/**
 * Merges paginated Jolpica lap pages. A page boundary can split one lap's
 * Timings across two pages, so timings are concatenated per lap number and
 * de-duplicated by driver.
 */
export function mergeJolpicaLapPages(pages: JolpicaLapRaw[][]): JolpicaLapRaw[] {
  const byLap = new Map<string, Map<string, NonNullable<JolpicaLapRaw['Timings']>[number]>>();
  for (const page of pages) {
    for (const lap of page) {
      if (!lap.number) continue;
      const timings = byLap.get(lap.number) ?? new Map();
      for (const t of lap.Timings ?? []) {
        if (t.driverId && !timings.has(t.driverId)) timings.set(t.driverId, t);
      }
      byLap.set(lap.number, timings);
    }
  }
  return Array.from(byLap.entries())
    .sort((a, b) => Number.parseInt(a[0], 10) - Number.parseInt(b[0], 10))
    .map(([number, timings]) => ({ number, Timings: Array.from(timings.values()) }));
}

const JOLPICA_PAGE_SIZE = 100; // Jolpica caps `limit` at 100 timings per page.
const JOLPICA_MAX_LAP_PAGES = 30;

async function loadJolpicaLapPages(
  season: number,
  officialRound: number,
  signal?: AbortSignal,
): Promise<JolpicaLapRaw[]> {
  const pages: JolpicaLapRaw[][] = [];
  let collectedTimings = 0;
  let total = Number.POSITIVE_INFINITY;
  for (let page = 0; page < JOLPICA_MAX_LAP_PAGES && collectedTimings < total; page += 1) {
    const offset = page * JOLPICA_PAGE_SIZE;
    const res = await fetchJolpicaJson<JolpicaLapsResponse>(
      `/${season}/${officialRound}/laps.json?limit=${JOLPICA_PAGE_SIZE}&offset=${offset}`,
      signal ? { signal } : {},
    );
    const parsedTotal = Number.parseInt(res.MRData?.total ?? '', 10);
    if (Number.isFinite(parsedTotal)) total = parsedTotal;
    const laps = res.MRData?.RaceTable?.Races?.[0]?.Laps ?? [];
    if (laps.length === 0) break;
    pages.push(laps);
    collectedTimings += laps.reduce((sum, l) => sum + (l.Timings?.length ?? 0), 0);
  }
  return mergeJolpicaLapPages(pages);
}

function isAbort(err: unknown, signal?: AbortSignal): boolean {
  return Boolean(signal?.aborted) || (err instanceof Error && err.name === 'AbortError');
}

/** Tier 1: bundled snapshot + best-effort OpenF1 enrichment. */
async function loadBundledReplayDataset(params: {
  season: number;
  race: GrandPrixRace;
  sessionType: ReplaySessionType;
  signal?: AbortSignal;
}): Promise<ReplayDataset | null> {
  const { season, race, sessionType, signal } = params;
  const index = await loadOpenF1SnapshotIndex(season);
  if (!index) return null;
  const meeting: SnapshotMeetingMeta | null = matchMeeting(index.meetings, race);
  if (!meeting) return null;
  const session: SnapshotSessionMeta | null = matchSession(meeting.sessions, sessionType);
  if (!session || !session.bundled.laps) return null;

  const meetingFile = await loadOpenF1SnapshotMeeting(season, meeting.meeting_key);
  const data = meetingFile?.sessions[String(session.session_key)] ?? null;
  const drivers = snapshotDrivers(data);
  const laps = snapshotLaps(data);
  if (!drivers?.length || !laps?.length) return null;
  const stints = snapshotStints(data) ?? [];
  const bundledRaceControl = snapshotRaceControl(data) ?? [];

  // Enrichment: the feeds the snapshot does not bundle. Each is optional;
  // a failure (rate limit, timeout, offline) must not lose the replay.
  const sk = session.session_key;
  const [positions, intervals, raceControl, weather] = await Promise.all([
    fetchOpenF1<OpenF1PositionRaw>(`/position?session_key=${sk}`, { signal }).catch(() => []),
    fetchOpenF1<OpenF1IntervalRaw>(`/intervals?session_key=${sk}`, { signal }).catch(() => []),
    fetchOpenF1<OpenF1RaceControlRaw>(`/race_control?session_key=${sk}`, { signal }).catch(() => []),
    fetchOpenF1<OpenF1WeatherRaw>(`/weather?session_key=${sk}`, { signal }).catch(() => []),
  ]);
  if (signal?.aborted) {
    const err = new Error('Aborted');
    err.name = 'AbortError';
    throw err;
  }

  const derived = positions.length === 0 && (sessionType === 'Race' || sessionType === 'Sprint')
    ? deriveLapOrderSamples(laps)
    : { positions: [], intervals: [] };
  const effectivePositions = positions.length > 0 ? positions : derived.positions;
  const effectiveIntervals = intervals.length > 0 ? intervals : derived.intervals;

  // Bundled race control has lap numbers but no timestamps; anchor each
  // message to the start of that lap (earliest driver lap-start) and say so.
  let effectiveRaceControl = raceControl;
  let raceControlNote = '';
  if (effectiveRaceControl.length === 0 && bundledRaceControl.length > 0) {
    const lapStartMs = new Map<number, number>();
    let sessionStartMs = Number.POSITIVE_INFINITY;
    for (const lap of laps) {
      if (!lap.date_start) continue;
      const ms = Date.parse(lap.date_start);
      if (!Number.isFinite(ms)) continue;
      if (ms < sessionStartMs) sessionStartMs = ms;
      const prev = lapStartMs.get(lap.lap_number);
      if (prev == null || ms < prev) lapStartMs.set(lap.lap_number, ms);
    }
    effectiveRaceControl = bundledRaceControl
      .filter((m) => m.message)
      .map((m) => ({
        date: new Date(
          (m.lap_number != null ? lapStartMs.get(m.lap_number) : undefined) ??
            (Number.isFinite(sessionStartMs) ? sessionStartMs : 0),
        ).toISOString(),
        lap_number: m.lap_number,
        category: m.category,
        flag: m.flag,
        message: m.message,
      }));
    raceControlNote = ' Race-control messages are the bundled key messages, timed to the start of their lap.';
  }

  const enriched = positions.length > 0 || intervals.length > 0 || weather.length > 0;
  const derivedNote = positions.length === 0 && derived.positions.length > 0
    ? ' Positions and gaps are derived from lap-completion order (lap resolution) because the live position/interval feeds were unavailable.'
    : positions.length === 0
      ? ' Live position/interval feeds were unavailable, so running order is not shown.'
      : '';

  return buildOpenF1ReplayDataset({
    season,
    round: race.round,
    raceName: race.name,
    sessionName: session.session_name ?? sessionType,
    drivers,
    positions: effectivePositions,
    intervals: effectiveIntervals,
    laps,
    stints,
    raceControl: effectiveRaceControl,
    weather,
    sessionKey: session.session_key,
    meetingKey: meeting.meeting_key,
    sourceLabel: enriched ? 'Bundled OpenF1 snapshot + live feeds' : 'Bundled OpenF1 snapshot',
    note:
      'Lap, sector, stint and driver data come from the snapshot bundled with this site' +
      (enriched ? ', enriched with live OpenF1 position/interval/weather feeds.' : '.') +
      derivedNote +
      raceControlNote,
  });
}

export async function loadSessionReplayDataset(params: {
  season: number;
  race: GrandPrixRace;
  allRaces: GrandPrixRace[];
  sessionType: ReplaySessionType;
  raceResults?: RaceResultEntry[];
  signal?: AbortSignal;
}): Promise<ReplayDataset | null> {
  const { season, race, allRaces, sessionType, raceResults = [], signal } = params;
  let openF1Error: Error | null = null;

  if (season >= 2023) {
    // Tier 1: bundled snapshot (same-origin, no API dependency for core data).
    try {
      const bundled = await loadBundledReplayDataset({ season, race, sessionType, signal });
      if (bundled) return bundled;
    } catch (err) {
      if (isAbort(err, signal)) throw err;
      // Snapshot loaders resolve to null on failure; anything thrown here is
      // unexpected — fall through to the API tier rather than failing the page.
    }

    // Tier 2: OpenF1 API, core feeds first, secondary feeds after.
    try {
      const meetings = await fetchOpenF1<OpenF1Meeting>(`/meetings?year=${season}`, { signal });
      const meeting = matchMeeting(meetings, race);
      if (meeting) {
        const sessions = await fetchOpenF1<OpenF1Session>(`/sessions?meeting_key=${meeting.meeting_key}`, { signal });
        const session = matchSession(sessions, sessionType);
        if (session) {
          const sk = session.session_key;
          const [drivers, positions, laps, stints] = await Promise.all([
            fetchOpenF1<OpenF1DriverRaw>(`/drivers?session_key=${sk}`, { signal }).catch(() => []),
            fetchOpenF1<OpenF1PositionRaw>(`/position?session_key=${sk}`, { signal }).catch(() => []),
            fetchOpenF1<OpenF1LapRaw>(`/laps?session_key=${sk}`, { signal }).catch(() => []),
            fetchOpenF1<OpenF1Stint>(`/stints?session_key=${sk}`, { signal }).catch(() => []),
          ]);
          if (positions.length > 0 || laps.length > 0) {
            const [intervals, raceControl, weather] = await Promise.all([
              fetchOpenF1<OpenF1IntervalRaw>(`/intervals?session_key=${sk}`, { signal }).catch(() => []),
              fetchOpenF1<OpenF1RaceControlRaw>(`/race_control?session_key=${sk}`, { signal }).catch(() => []),
              fetchOpenF1<OpenF1WeatherRaw>(`/weather?session_key=${sk}`, { signal }).catch(() => []),
            ]);
            const openF1Dataset = buildOpenF1ReplayDataset({
              season,
              round: race.round,
              raceName: race.name,
              sessionName: session.session_name ?? sessionType,
              drivers,
              positions,
              intervals,
              laps,
              stints,
              raceControl,
              weather,
              sessionKey: session.session_key,
              meetingKey: meeting.meeting_key,
            });
            if (openF1Dataset) return openF1Dataset;
          }
        }
      }
    } catch (err) {
      if (isAbort(err, signal)) throw err;
      openF1Error = err instanceof Error ? err : new Error(String(err));
    }
  }

  // Tier 3: Jolpica lap-by-lap fallback for Race sessions.
  if (sessionType === 'Race') {
    const officialRound = resolveOfficialRound(allRaces, race.round);
    const [laps, pitRes] = await Promise.all([
      loadJolpicaLapPages(season, officialRound, signal),
      fetchJolpicaJson<JolpicaPitStopsResponse>(
        `/${season}/${officialRound}/pitstops.json?limit=100`,
        signal ? { signal } : {},
      ).catch(() => null),
    ]);
    const pitStops = pitRes?.MRData?.RaceTable?.Races?.[0]?.PitStops ?? [];
    const jolpicaDataset = buildJolpicaLapReplayDataset({
      season,
      round: race.round,
      raceName: race.name,
      laps,
      pitStops,
      results: raceResults,
    });
    if (jolpicaDataset) {
      if (openF1Error) {
        jolpicaDataset.note = `OpenF1 was unavailable (${openF1Error.message}) Showing the Jolpica lap-by-lap replay instead. ${jolpicaDataset.note ?? ''}`.trim();
      }
      return jolpicaDataset;
    }
  }

  // Nothing loaded. If the API actually failed, say so (error state + retry)
  // instead of pretending this session simply has no data.
  if (openF1Error) throw openF1Error;
  return null;
}
