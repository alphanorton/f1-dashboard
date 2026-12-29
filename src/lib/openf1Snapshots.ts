/**
 * Bundled OpenF1 snapshots (tools/build-openf1-snapshots.mjs).
 *
 * Static-first data for /tyres and /telemetry: a small per-season index
 * (meeting/session metadata) plus one lazy file per Grand Prix weekend
 * (drivers, stints, classification, laps, race-control neutralisations and
 * downsampled telemetry presets for the default comparison drivers).
 * Callers use these first and only fall back to the live OpenF1 API for
 * sessions/drivers/laps that are not bundled (practice sessions, non-preset
 * telemetry laps, or a race held after the last snapshot sync).
 *
 * Every loader resolves to null instead of throwing when a snapshot is
 * missing or malformed, so a bad/missing file degrades to the API path
 * rather than breaking the page.
 */
import { fetchStaticJson } from '@/hooks/useCachedData';
import type { TelemetryCarSample, TelemetryLap } from '@/lib/telemetry';

export interface SnapshotBundledSummary {
  drivers: boolean;
  stints: boolean;
  classification: boolean;
  laps: boolean;
  raceControl: boolean;
  telemetryPresets: number[];
}

export interface SnapshotSessionMeta {
  session_key: number;
  meeting_key: number;
  session_name: string | null;
  session_type: string | null;
  date_start: string | null;
  date_end: string | null;
  is_cancelled: boolean;
  bundled: SnapshotBundledSummary;
}

export interface SnapshotMeetingMeta {
  meeting_key: number;
  meeting_name: string | null;
  meeting_official_name: string | null;
  location: string | null;
  country_name: string | null;
  country_code: string | null;
  circuit_short_name: string | null;
  date_start: string | null;
  date_end: string | null;
  is_cancelled: boolean;
  sessions: SnapshotSessionMeta[];
}

export interface OpenF1SnapshotIndex {
  snapshotVersion: number;
  season: number;
  source?: string;
  generatedAt?: string;
  meetings: SnapshotMeetingMeta[];
}

type DriverTuple = [
  number,
  string | null,
  string | null,
  string | null,
  string | null,
  string | null,
  string | null,
  string | null,
  string | null,
];
type StintTuple = [number, number | null, number | null, number | null, string | null, number | null];
type LapTuple = [
  number,
  number,
  number | null,
  number | null,
  number | null,
  number | null,
  number,
  number | null,
];
type SampleTuple = [number, number, number, number, number, number, number];

export interface SnapshotSessionData {
  drivers?: DriverTuple[];
  stints?: StintTuple[];
  classification?: Array<[number, number]>;
  laps?: LapTuple[];
  lapsBaseMs?: number;
  raceControl?: Array<[number | null, string | null, string | null, string | null]>;
  raceControlAvailable?: boolean;
  telemetryPresets?: Record<string, { lapNumber: number; samples: SampleTuple[] }>;
}

export interface OpenF1SnapshotMeeting {
  snapshotVersion: number;
  season: number;
  meeting_key: number;
  generatedAt?: string;
  sessions: Record<string, SnapshotSessionData>;
}

export interface SnapshotDriver {
  driver_number: number;
  broadcast_name: string | null;
  full_name: string | null;
  first_name: string | null;
  last_name: string | null;
  name_acronym: string | null;
  team_name: string | null;
  team_colour: string | null;
  country_code: string | null;
}

export interface SnapshotStint {
  driver_number: number;
  stint_number: number | null;
  lap_start: number | null;
  lap_end: number | null;
  compound: string | null;
  tyre_age_at_start: number | null;
}

const indexCache = new Map<number, Promise<OpenF1SnapshotIndex | null>>();
const meetingCache = new Map<string, Promise<OpenF1SnapshotMeeting | null>>();
/** meeting_key -> season, learned from loaded indexes (keys are globally unique). */
const meetingSeason = new Map<number, number>();
/** session_key -> { season, meetingKey }, learned from loaded indexes. */
const sessionLocation = new Map<number, { season: number; meetingKey: number }>();

export function clearOpenF1SnapshotCaches(): void {
  indexCache.clear();
  meetingCache.clear();
  meetingSeason.clear();
  sessionLocation.clear();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

export function parseSnapshotIndex(raw: unknown, season: number): OpenF1SnapshotIndex | null {
  if (!isRecord(raw) || raw.season !== season || !Array.isArray(raw.meetings)) return null;
  const meetings: SnapshotMeetingMeta[] = [];
  for (const meeting of raw.meetings) {
    if (!isRecord(meeting) || typeof meeting.meeting_key !== 'number') continue;
    const sessions: SnapshotSessionMeta[] = [];
    for (const session of Array.isArray(meeting.sessions) ? meeting.sessions : []) {
      if (!isRecord(session) || typeof session.session_key !== 'number') continue;
      const bundled = isRecord(session.bundled) ? session.bundled : {};
      sessions.push({
        session_key: session.session_key,
        meeting_key: meeting.meeting_key,
        session_name: typeof session.session_name === 'string' ? session.session_name : null,
        session_type: typeof session.session_type === 'string' ? session.session_type : null,
        date_start: typeof session.date_start === 'string' ? session.date_start : null,
        date_end: typeof session.date_end === 'string' ? session.date_end : null,
        is_cancelled: Boolean(session.is_cancelled),
        bundled: {
          drivers: Boolean(bundled.drivers),
          stints: Boolean(bundled.stints),
          classification: Boolean(bundled.classification),
          laps: Boolean(bundled.laps),
          raceControl: Boolean(bundled.raceControl),
          telemetryPresets: Array.isArray(bundled.telemetryPresets)
            ? bundled.telemetryPresets.filter((n): n is number => typeof n === 'number')
            : [],
        },
      });
    }
    meetings.push({
      meeting_key: meeting.meeting_key,
      meeting_name: typeof meeting.meeting_name === 'string' ? meeting.meeting_name : null,
      meeting_official_name:
        typeof meeting.meeting_official_name === 'string' ? meeting.meeting_official_name : null,
      location: typeof meeting.location === 'string' ? meeting.location : null,
      country_name: typeof meeting.country_name === 'string' ? meeting.country_name : null,
      country_code: typeof meeting.country_code === 'string' ? meeting.country_code : null,
      circuit_short_name:
        typeof meeting.circuit_short_name === 'string' ? meeting.circuit_short_name : null,
      date_start: typeof meeting.date_start === 'string' ? meeting.date_start : null,
      date_end: typeof meeting.date_end === 'string' ? meeting.date_end : null,
      is_cancelled: Boolean(meeting.is_cancelled),
      sessions,
    });
  }
  if (meetings.length === 0) return null;
  return {
    snapshotVersion: typeof raw.snapshotVersion === 'number' ? raw.snapshotVersion : 0,
    season,
    source: typeof raw.source === 'string' ? raw.source : undefined,
    generatedAt: typeof raw.generatedAt === 'string' ? raw.generatedAt : undefined,
    meetings,
  };
}

export function parseSnapshotMeeting(
  raw: unknown,
  season: number,
  meetingKey: number,
): OpenF1SnapshotMeeting | null {
  if (!isRecord(raw) || raw.season !== season || raw.meeting_key !== meetingKey) return null;
  if (!isRecord(raw.sessions)) return null;
  return {
    snapshotVersion: typeof raw.snapshotVersion === 'number' ? raw.snapshotVersion : 0,
    season,
    meeting_key: meetingKey,
    generatedAt: typeof raw.generatedAt === 'string' ? raw.generatedAt : undefined,
    sessions: raw.sessions as Record<string, SnapshotSessionData>,
  };
}

export function loadOpenF1SnapshotIndex(season: number): Promise<OpenF1SnapshotIndex | null> {
  const cached = indexCache.get(season);
  if (cached) return cached;
  const request = fetchStaticJson<unknown>(`/data/openf1/${season}/index.json`)
    .then((raw) => {
      const index = parseSnapshotIndex(raw, season);
      if (index) {
        for (const meeting of index.meetings) {
          meetingSeason.set(meeting.meeting_key, season);
          for (const session of meeting.sessions) {
            sessionLocation.set(session.session_key, { season, meetingKey: meeting.meeting_key });
          }
        }
      }
      return index;
    })
    .catch(() => null);
  indexCache.set(season, request);
  return request;
}

export function loadOpenF1SnapshotMeeting(
  season: number,
  meetingKey: number,
): Promise<OpenF1SnapshotMeeting | null> {
  const cacheKey = `${season}:${meetingKey}`;
  const cached = meetingCache.get(cacheKey);
  if (cached) return cached;
  const request = fetchStaticJson<unknown>(`/data/openf1/${season}/${meetingKey}.json`)
    .then((raw) => parseSnapshotMeeting(raw, season, meetingKey))
    .catch(() => null);
  meetingCache.set(cacheKey, request);
  return request;
}

/** Session data by session_key, resolving season/meeting from a loaded index. */
export async function loadSnapshotSessionData(
  sessionKey: number,
): Promise<SnapshotSessionData | null> {
  const location = sessionLocation.get(sessionKey);
  if (!location) return null;
  const meeting = await loadOpenF1SnapshotMeeting(location.season, location.meetingKey);
  return meeting?.sessions[String(sessionKey)] ?? null;
}

/** Meeting file by meeting_key, resolving the season from a loaded index. */
export async function loadSnapshotMeetingByKey(
  meetingKey: number,
): Promise<OpenF1SnapshotMeeting | null> {
  const season = meetingSeason.get(meetingKey);
  if (season == null) return null;
  return loadOpenF1SnapshotMeeting(season, meetingKey);
}

export function snapshotDrivers(data: SnapshotSessionData | null): SnapshotDriver[] | null {
  if (!data?.drivers?.length) return null;
  return data.drivers
    .filter((d) => Array.isArray(d) && typeof d[0] === 'number')
    .map((d) => ({
      driver_number: d[0],
      name_acronym: d[1] ?? null,
      broadcast_name: d[2] ?? null,
      full_name: d[3] ?? null,
      first_name: d[4] ?? null,
      last_name: d[5] ?? null,
      team_name: d[6] ?? null,
      team_colour: d[7] ?? null,
      country_code: d[8] ?? null,
    }));
}

export function snapshotStints(data: SnapshotSessionData | null): SnapshotStint[] | null {
  if (!data?.stints?.length) return null;
  return data.stints
    .filter((s) => Array.isArray(s) && typeof s[0] === 'number')
    .map((s) => ({
      driver_number: s[0],
      stint_number: s[1] ?? null,
      lap_start: s[2] ?? null,
      lap_end: s[3] ?? null,
      compound: s[4] ?? null,
      tyre_age_at_start: s[5] ?? null,
    }));
}

export function snapshotClassification(
  data: SnapshotSessionData | null,
): Array<{ driverNumber: number; position: number }> | null {
  if (!data?.classification?.length) return null;
  return data.classification
    .filter((c) => Array.isArray(c) && typeof c[0] === 'number' && typeof c[1] === 'number')
    .map(([driverNumber, position]) => ({ driverNumber, position }))
    .sort((a, b) => a.position - b.position);
}

/** All bundled laps for a session (optionally one driver), OpenF1-shaped. */
export function snapshotLaps(
  data: SnapshotSessionData | null,
  driverNumber?: number,
): Array<TelemetryLap & { driver_number: number }> | null {
  if (!data?.laps?.length) return null;
  const baseMs = typeof data.lapsBaseMs === 'number' ? data.lapsBaseMs : 0;
  const sec = (ms: number | null) => (typeof ms === 'number' ? ms / 1000 : null);
  const laps = data.laps
    .filter(
      (l) =>
        Array.isArray(l) &&
        typeof l[0] === 'number' &&
        typeof l[1] === 'number' &&
        (driverNumber == null || l[0] === driverNumber),
    )
    .map((l) => ({
      driver_number: l[0],
      lap_number: l[1],
      lap_duration: sec(l[2]),
      duration_sector_1: sec(l[3]),
      duration_sector_2: sec(l[4]),
      duration_sector_3: sec(l[5]),
      is_pit_out_lap: Boolean(l[6]),
      date_start: typeof l[7] === 'number' ? new Date(baseMs + l[7]).toISOString() : null,
    }));
  return laps.length > 0 ? laps : null;
}

export function snapshotRaceControl(
  data: SnapshotSessionData | null,
): Array<{
  lap_number: number | null;
  category: string | null;
  flag: string | null;
  message: string | null;
}> | null {
  if (!data || data.raceControlAvailable !== true || !Array.isArray(data.raceControl)) return null;
  return data.raceControl.map((m) => ({
    lap_number: m[0] ?? null,
    category: m[1] ?? null,
    flag: m[2] ?? null,
    message: m[3] ?? null,
  }));
}

/**
 * Bundled telemetry preset samples for one driver's best lap, or null when
 * that driver/lap is not a preset (caller then uses the API). Samples are
 * downsampled at build time; dates are reconstructed from the lap start.
 */
export function snapshotTelemetryPreset(
  data: SnapshotSessionData | null,
  driverNumber: number,
  lapNumber: number | null,
): TelemetryCarSample[] | null {
  const preset = data?.telemetryPresets?.[String(driverNumber)];
  if (!preset || lapNumber == null || preset.lapNumber !== lapNumber) return null;
  const lap = snapshotLaps(data, driverNumber)?.find((l) => l.lap_number === lapNumber);
  const lapStartMs = lap?.date_start ? Date.parse(lap.date_start) : NaN;
  if (!Number.isFinite(lapStartMs) || !Array.isArray(preset.samples) || preset.samples.length === 0) {
    return null;
  }
  return preset.samples
    .filter((s) => Array.isArray(s) && typeof s[0] === 'number')
    .map((s) => ({
      date: new Date(lapStartMs + s[0]).toISOString(),
      speed: s[1],
      throttle: s[2],
      brake: s[3],
      n_gear: s[4],
      rpm: s[5],
      drs: s[6],
    }));
}
