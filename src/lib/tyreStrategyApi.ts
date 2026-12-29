import type { CSSProperties } from 'react';
import { fetchStaticJson } from '@/hooks/useCachedData';
import { fetchOpenF1, OpenF1Error } from '@/lib/openf1Client';
import {
  fetchJolpicaJson as fetchSharedJolpicaJson,
  JolpicaClientError,
} from '@/lib/jolpicaClient';
import {
  tyreCompoundKey,
  tyreNormalizeStint,
  type TyreCompoundKey,
} from '@/pages/TireStrategy.helpers';
import {
  loadTyrePresets,
  presetDrivers,
  presetMeeting,
  presetSession,
  presetStints,
} from '@/lib/tyrePresets';
import {
  loadOpenF1SnapshotIndex,
  loadSnapshotMeetingByKey,
  loadSnapshotSessionData,
  snapshotClassification,
  snapshotDrivers,
  snapshotLaps,
  snapshotRaceControl,
  snapshotStints,
} from '@/lib/openf1Snapshots';

/** OpenF1 history starts in 2023; the newest selectable season follows the calendar year. */
export const FIRST_TYRE_YEAR = 2023;
export const YEARS: number[] = Array.from(
  { length: Math.max(1, new Date().getFullYear() - FIRST_TYRE_YEAR + 1) },
  (_, i) => new Date().getFullYear() - i,
);

export type TyreQueryError = Error & { status?: number; statusText?: string };

export interface LocalCalendarRace {
  round: number;
  officialRound?: number;
  name: string;
  circuit?: string;
  locality?: string;
  country?: string;
  date: string;
  status?: string;
}

export interface LocalCalendar {
  season: number;
  races: LocalCalendarRace[];
}

interface JolpicaPitStop {
  driverId: string;
  lap: string;
  stop: string;
  time: string;
  duration: string;
}

interface LocalDriverEntry {
  driverId: string;
  permanentNumber?: string;
  code?: string;
  givenName: string;
  familyName: string;
}

interface LocalDriversJson {
  MRData?: {
    DriverTable?: {
      Drivers?: LocalDriverEntry[];
    };
  };
}

interface LocalResultsJson {
  races?: Record<
    string,
    {
      round: number;
      results?: Array<{
        pos: number | null;
        driver: string;
        code: string;
        team: string;
      }>;
    }
  >;
}

export interface PitStopDriverSummary {
  driverId: string;
  name: string;
  code: string;
  team: string;
  position: number | null;
  totalLaps: number | null;
  stops: Array<{
    stop: number;
    lap: number;
    durationSec: number | null;
    durationRaw: string;
    time: string;
  }>;
  stints: Array<{
    stintNumber: number;
    lapStart: number;
    lapEnd: number | null;
    laps: number | null;
    pitLapAfter: number | null;
    pitDurationRaw: string | null;
  }>;
}

export interface MeetingsResult {
  meetings: OpenF1Meeting[];
  /** OpenF1's free tier restricts access while a session is running; data is historical/post-session only. */
  openF1LiveLocked: boolean;
  openF1TimedOut?: boolean;
}

export interface OpenF1Meeting {
  meeting_key: number;
  meeting_name: string | null;
  meeting_official_name: string | null;
  location: string | null;
  country_name: string | null;
  country_code: string | null;
  circuit_short_name: string | null;
  date_start: string | null;
}

export interface OpenF1Session {
  session_key: number;
  meeting_key: number;
  session_name: string | null;
  session_type: string | null;
  date_start: string | null;
  date_end: string | null;
}

export interface OpenF1Driver {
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

export interface OpenF1Stint {
  driver_number: number;
  stint_number: number | null;
  lap_start: number | null;
  lap_end: number | null;
  compound: string | null;
  tyre_age_at_start: number | null;
}

export type StintCompoundKey = TyreCompoundKey | 'UNKNOWN';

export const COMPOUND_META: Record<
  StintCompoundKey,
  {
    label: string;
    short: string;
    ring: string;
    chip: string;
    badge: string;
    rowAccent: string;
    solid: string;
    barText: string;
    text: string;
  }
> = {
  SOFT: {
    label: 'Soft',
    short: 'S',
    ring: 'ring-red-500/75',
    chip: 'bg-red-500/25 text-red-100 border-red-500/85',
    badge: 'bg-red-500 text-white',
    rowAccent: 'border-l-4 border-l-red-500 bg-red-500/[0.08]',
    solid: 'bg-red-500',
    barText: 'text-white',
    text: 'text-red-400',
  },
  MEDIUM: {
    label: 'Medium',
    short: 'M',
    ring: 'ring-yellow-400/75',
    chip: 'bg-yellow-400/25 text-yellow-100 border-yellow-400/85',
    badge: 'bg-yellow-400 text-gray-950',
    rowAccent: 'border-l-4 border-l-yellow-400 bg-yellow-400/[0.08]',
    solid: 'bg-yellow-400',
    barText: 'text-gray-950',
    text: 'text-yellow-300',
  },
  HARD: {
    label: 'Hard',
    short: 'H',
    ring: 'ring-white/60',
    chip: 'bg-white/15 text-gray-100 border-white/45',
    badge: 'bg-white text-gray-950',
    rowAccent: 'border-l-4 border-l-white bg-white/[0.04]',
    solid: 'bg-white',
    barText: 'text-gray-950',
    text: 'text-gray-200',
  },
  INTERMEDIATE: {
    label: 'Intermediate',
    short: 'I',
    ring: 'ring-emerald-400/70',
    chip: 'bg-emerald-400/20 text-emerald-100 border-emerald-400/70',
    badge: 'bg-emerald-400 text-gray-950',
    rowAccent: 'border-l-4 border-l-emerald-400 bg-emerald-400/[0.07]',
    solid: 'bg-emerald-400',
    barText: 'text-gray-950',
    text: 'text-emerald-300',
  },
  WET: {
    label: 'Wet',
    short: 'W',
    ring: 'ring-blue-400/70',
    chip: 'bg-blue-400/20 text-blue-100 border-blue-400/70',
    badge: 'bg-blue-400 text-white',
    rowAccent: 'border-l-4 border-l-blue-400 bg-blue-400/[0.07]',
    solid: 'bg-blue-400',
    barText: 'text-white',
    text: 'text-blue-300',
  },
  UNKNOWN: {
    label: 'Unconfirmed',
    short: '?',
    ring: 'ring-slate-400/40',
    chip: 'bg-slate-800/80 text-slate-300 border-slate-600/60 border-dashed',
    badge: 'bg-slate-700 text-slate-200',
    rowAccent: 'border-l-4 border-l-slate-600',
    solid: 'bg-slate-600/80',
    barText: 'text-slate-100',
    text: 'text-slate-300',
  },
};

export interface StintRow {
  key: string;
  driverNumber: number;
  stintNumber: number;
  lapStart: number;
  lapEnd: number | null;
  compound: string;
  compoundKey: StintCompoundKey;
  ageAtStart: number | null;
  lapCount: number;
}

export interface DriverRow {
  driverNumber: number;
  /** Finishing classification position when OpenF1 session_result/position data is available. */
  position: number | null;
  stints: StintRow[];
  maxLap: number;
  name: string;
  acronym: string;
  team: string;
  teamColour: string;
  totalStints: number;
  pitLaps: number[];
}

export function normalizedRaceName(value: string | null | undefined): string {
  return (value ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(formula\s*1|f1|grand\s*prix|gp|202\d)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

export function calendarMatchesMeeting(cal: LocalCalendarRace, meeting: OpenF1Meeting): boolean {
  const calName = normalizedRaceName(cal.name);
  const meetName = normalizedRaceName(meeting.meeting_name ?? meeting.meeting_official_name);
  if (calName && meetName && (calName === meetName || meetName.includes(calName) || calName.includes(meetName))) {
    return true;
  }
  const calCountry = normalizedRaceName(cal.country);
  const meetCountry = normalizedRaceName(meeting.country_name);
  const calLoc = normalizedRaceName(cal.locality);
  const meetLoc = normalizedRaceName(meeting.location);
  if (cal.date && meeting.date_start) {
    const calMs = Date.parse(`${cal.date}T12:00:00Z`);
    const meetMs = Date.parse(meeting.date_start);
    if (Number.isFinite(calMs) && Number.isFinite(meetMs)) {
      const diffDays = Math.abs(calMs - meetMs) / 86_400_000;
      if (
        diffDays <= 4 &&
        ((calCountry && meetCountry && calCountry === meetCountry) ||
          (calLoc && meetLoc && (meetLoc.includes(calLoc) || calLoc.includes(meetLoc))) ||
          diffDays <= 3)
      ) {
        return true;
      }
    }
  }
  return false;
}

export const OPENF1_TIMEOUT_MS = 20_000;

/** Rejects with a clear timeout error instead of leaving a loading state spinning forever. */
export function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (err) => { clearTimeout(timer); reject(err); },
    );
  });
}

async function fetchOpenF1Json<T>(
  pathAndQuery: string,
): Promise<{ data: T | null; liveLocked: boolean; timedOut: boolean }> {
  try {
    const list = await withTimeout(fetchOpenF1<unknown>(pathAndQuery), OPENF1_TIMEOUT_MS, 'OpenF1 request');
    return { data: list as unknown as T, liveLocked: false, timedOut: false };
  } catch (err) {
    return {
      data: null,
      liveLocked: err instanceof OpenF1Error && err.kind === 'locked',
      timedOut: err instanceof Error && /timed out/i.test(err.message),
    };
  }
}

export async function fetchCalendarRaces(year: number): Promise<LocalCalendarRace[]> {
  // Current season lives in calendar.json; completed seasons are archived
  // under seasons/<year>.json. Either file only counts for its own season.
  for (const path of ['/data/calendar.json', `/data/seasons/${year}.json`]) {
    try {
      const raw = await fetchStaticJson<LocalCalendar & { calendar?: LocalCalendar }>(path);
      const calendar = raw?.calendar ?? raw;
      if (calendar?.season === year && Array.isArray(calendar.races)) return calendar.races;
    } catch {
      // Try the next location; no bundled calendar is not an error.
    }
  }
  return [];
}

async function fetchLocalCalendar(year: number): Promise<OpenF1Meeting[]> {
  const races = await fetchCalendarRaces(year);
  return races.map((race) => ({
    meeting_key: -Math.abs(race.round),
    meeting_name: race.name,
    meeting_official_name: race.name,
    location: race.locality ?? null,
    country_name: race.country ?? null,
    country_code: null,
    circuit_short_name: race.circuit ?? null,
    date_start: race.date ? `${race.date}T00:00:00Z` : null,
  }));
}

export async function fetchMeetings(year: number): Promise<MeetingsResult> {
  const presets = (await loadTyrePresets()).filter((p) => p.season === year);
  const presetMeetings = presets.map(presetMeeting);

  const [snapshotIndex, calendarRaces, calendarMeetings] = await Promise.all([
    loadOpenF1SnapshotIndex(year).catch(() => null),
    fetchCalendarRaces(year),
    fetchLocalCalendar(year),
  ]);

  const snapshotMeetings: OpenF1Meeting[] = (snapshotIndex?.meetings ?? []).map((m) => ({
    meeting_key: m.meeting_key,
    meeting_name: m.meeting_name,
    meeting_official_name: m.meeting_official_name,
    location: m.location,
    country_name: m.country_name,
    country_code: m.country_code,
    circuit_short_name: m.circuit_short_name,
    date_start: m.date_start,
  }));

  // Bundled-first: the OpenF1 API is only consulted when there is no bundled
  // snapshot for the season, or the bundled calendar shows more completed
  // races than the snapshot covers (a race held after the last sync).
  const completedCalendarRaces = calendarRaces.filter((r) => r.status === 'completed').length;
  const bundledRaceMeetings = (snapshotIndex?.meetings ?? []).filter(
    (m) =>
      !m.is_cancelled &&
      !/pre-season|testing/i.test(`${m.meeting_name ?? ''} ${m.meeting_official_name ?? ''}`) &&
      m.sessions.some((session) => session.bundled.stints),
  ).length;
  const needsApiRefresh =
    snapshotMeetings.length === 0 ||
    (completedCalendarRaces > 0 && bundledRaceMeetings < completedCalendarRaces);

  const { data: remoteData, liveLocked, timedOut } = needsApiRefresh
    ? await fetchOpenF1Json<OpenF1Meeting[]>(`/meetings?year=${year}`)
    : { data: null, liveLocked: false, timedOut: false };

  const enrichedPresetMeetings = presetMeetings.map((pm) => {
    const calRace = calendarRaces.find((r) => calendarMatchesMeeting(r, pm));
    if (!calRace) return pm;
    return {
      ...pm,
      country_name: pm.country_name ?? calRace.country ?? null,
      location: pm.location ?? calRace.locality ?? null,
      circuit_short_name: pm.circuit_short_name ?? calRace.circuit ?? null,
    };
  });

  const presetKeys = new Set(enrichedPresetMeetings.map((m) => m.meeting_key));
  const presetNames = new Set(enrichedPresetMeetings.map((m) => normalizedRaceName(m.meeting_name)));
  const snapshotKeys = new Set(snapshotMeetings.map((m) => m.meeting_key));

  // Presets (hand-verified) win over snapshot/API rows for the same race;
  // snapshot rows win over API rows. The API only adds meetings the bundle
  // does not have yet.
  const bundledMeetings = snapshotMeetings.filter(
    (m) => !presetKeys.has(m.meeting_key) && !presetNames.has(normalizedRaceName(m.meeting_name ?? m.meeting_official_name)),
  );
  const remoteMeetings = (Array.isArray(remoteData) ? remoteData : []).filter(
    (m) =>
      !presetKeys.has(m.meeting_key) &&
      !snapshotKeys.has(m.meeting_key) &&
      !presetNames.has(normalizedRaceName(m.meeting_name ?? m.meeting_official_name)),
  );

  const knownMeetings = [...enrichedPresetMeetings, ...bundledMeetings, ...remoteMeetings];
  const calendarOnly = calendarMeetings.filter((calMeeting) => {
    const round = Math.abs(calMeeting.meeting_key);
    const calRace = calendarRaces.find((r) => r.round === round);
    if (!calRace) return true;
    return !knownMeetings.some((m) => calendarMatchesMeeting(calRace, m));
  });

  return {
    meetings: [...knownMeetings, ...calendarOnly],
    openF1LiveLocked: liveLocked,
    openF1TimedOut: timedOut,
  };
}

export async function fetchSessions(meetingKey: number): Promise<OpenF1Session[]> {
  if (meetingKey < 0) return [];

  const presets = await loadTyrePresets();
  const preset = presets.find((p) => p.meeting_key === meetingKey);
  if (preset) return [presetSession(preset)];

  const snapshotMeeting = await loadSnapshotMeetingByKey(meetingKey).catch(() => null);
  if (snapshotMeeting) {
    // Session metadata for this meeting is in the season index; the meeting
    // file proves the bundle exists. Re-read the index via the meeting's
    // season so session names/dates come from the same bundled source.
    const index = await loadOpenF1SnapshotIndex(snapshotMeeting.season).catch(() => null);
    const meta = index?.meetings.find((m) => m.meeting_key === meetingKey);
    if (meta && meta.sessions.length > 0) {
      return meta.sessions.map((session) => ({
        session_key: session.session_key,
        meeting_key: session.meeting_key,
        session_name: session.session_name,
        session_type: session.session_type,
        date_start: session.date_start,
        date_end: session.date_end,
      }));
    }
  }

  const { data } = await fetchOpenF1Json<OpenF1Session[]>(`/sessions?meeting_key=${meetingKey}`);
  return Array.isArray(data) ? data : [];
}

export async function fetchDrivers(sessionKey: number): Promise<OpenF1Driver[]> {
  const presets = await loadTyrePresets();
  const preset = presets.find((p) => p.session_key === sessionKey);
  if (preset) return presetDrivers(preset);

  const bundled = snapshotDrivers(await loadSnapshotSessionData(sessionKey).catch(() => null));
  if (bundled) return bundled;

  const { data } = await fetchOpenF1Json<OpenF1Driver[]>(`/drivers?session_key=${sessionKey}`);
  return Array.isArray(data) ? data : [];
}

export async function fetchStints(sessionKey: number): Promise<OpenF1Stint[]> {
  const presets = await loadTyrePresets();
  const preset = presets.find((p) => p.session_key === sessionKey);
  if (preset) return presetStints(preset);

  const bundled = snapshotStints(await loadSnapshotSessionData(sessionKey).catch(() => null));
  if (bundled) return bundled;

  const { data } = await fetchOpenF1Json<OpenF1Stint[]>(`/stints?session_key=${sessionKey}`);
  return Array.isArray(data) ? data : [];
}

/** Versioned localStorage cache for successful pit-stop summaries (completed races are stable). */
const PIT_STOP_CACHE_PREFIX = 'f1-pitstops-v1';
const PIT_STOP_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

function pitStopCacheKey(year: number, officialRound: number): string {
  return `${PIT_STOP_CACHE_PREFIX}:${year}:${officialRound}`;
}

function readCachedPitStops(year: number, officialRound: number): PitStopDriverSummary[] | null {
  try {
    const raw = window.localStorage.getItem(pitStopCacheKey(year, officialRound));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: number; summaries?: unknown };
    if (!parsed || typeof parsed.savedAt !== 'number') return null;
    if (Date.now() - parsed.savedAt > PIT_STOP_CACHE_TTL_MS) return null;
    if (!Array.isArray(parsed.summaries) || parsed.summaries.length === 0) return null;
    const valid = parsed.summaries.every(
      (entry) =>
        entry != null &&
        typeof entry === 'object' &&
        typeof (entry as PitStopDriverSummary).driverId === 'string' &&
        Array.isArray((entry as PitStopDriverSummary).stops) &&
        Array.isArray((entry as PitStopDriverSummary).stints),
    );
    return valid ? (parsed.summaries as PitStopDriverSummary[]) : null;
  } catch {
    return null;
  }
}

function writeCachedPitStops(
  year: number,
  officialRound: number,
  summaries: PitStopDriverSummary[],
): void {
  if (summaries.length === 0) return;
  try {
    window.localStorage.setItem(
      pitStopCacheKey(year, officialRound),
      JSON.stringify({ savedAt: Date.now(), summaries }),
    );
  } catch {
    // Quota / private-mode failures must never break the data path.
  }
}

/** Maps low-level Jolpica failures to a message a fan can act on (never raw "Failed to fetch"). */
export function pitStopErrorMessage(err: unknown): string {
  if (err instanceof JolpicaClientError) {
    switch (err.kind) {
      case 'rate_limited':
        return 'The pit-stop data service is busy right now (rate limit). Wait a few seconds and press Retry.';
      case 'timeout':
        return 'Pit-stop data took too long to load. Check your connection and press Retry.';
      case 'invalid_response':
        return 'Pit-stop data came back in an unexpected (non-JSON) format. Press Retry in a moment.';
      case 'http':
        return `The pit-stop data service returned an error${err.status ? ` (HTTP ${err.status})` : ''}. Press Retry in a moment.`;
      case 'network':
      default:
        return "Couldn't reach the pit-stop data service. Check your connection and press Retry.";
    }
  }
  return "Couldn't load pit-stop data. Check your connection and press Retry.";
}

function friendlyPitStopError(err: unknown): Error {
  const friendly = new Error(pitStopErrorMessage(err));
  friendly.name = 'PitStopDataError';
  (friendly as Error & { cause?: unknown }).cause = err;
  return friendly;
}

export async function fetchJolpicaPitStops(
  year: number,
  officialRound: number,
  projectRound: number | null,
  circuitHint?: string | null,
  options: { signal?: AbortSignal } = {},
): Promise<PitStopDriverSummary[]> {
  const cached = readCachedPitStops(year, officialRound);
  if (cached) return cached;

  let rawStops: JolpicaPitStop[] = [];
  try {
    // Shared client: rate limiting, retry with backoff, per-phase timeouts, and it
    // skips the dev-only /api/jolpica proxy in production (where it 404s as HTML).
    const json = await fetchSharedJolpicaJson<{
      MRData?: { RaceTable?: { Races?: Array<{ PitStops?: JolpicaPitStop[] }> } };
    }>(`/${year}/${officialRound}/pitstops.json?limit=100`, { signal: options.signal });
    if (!json || typeof json !== 'object' || !json.MRData) {
      throw new JolpicaClientError(
        'invalid_response',
        'Jolpica F1 API returned an unexpected (non-JSON) pit-stop payload.',
      );
    }
    const stops = json.MRData.RaceTable?.Races?.[0]?.PitStops;
    if (Array.isArray(stops)) {
      rawStops = stops;
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    throw friendlyPitStopError(err);
  }

  if (rawStops.length === 0) return [];

  let localDrivers: LocalDriverEntry[] = [];
  let roundResults: Array<{ pos: number | null; driver: string; code: string; team: string }> = [];
  const driverLapsMap = new Map<string, number>();
  let raceTotalLaps: number | null = null;

  // Enrichment is best-effort: same shared client (retry/timeout), failures degrade to null.
  const fetchResultsJson = async () => {
    try {
      return await fetchSharedJolpicaJson<{
        MRData?: { RaceTable?: { Races?: Array<{ Results?: unknown[] }> } };
      }>(`/${year}/${officialRound}/results.json?limit=30`, { signal: options.signal });
    } catch {
      return null;
    }
  };

  // drivers.json / results.json describe the bundled current season, whatever
  // year that is; they are only used when their own season matches `year`
  // (results.json carries its season; drivers.json is checked against the
  // calendar season via the results file, so both are gated together).
  const [driversRes, resultsRes, circuitsRes, jolpicaResultsRes] = await Promise.allSettled([
    fetchStaticJson<LocalDriversJson>('/data/drivers.json'),
    fetchStaticJson<LocalResultsJson & { season?: number }>('/data/results.json'),
    fetchStaticJson<{ circuits?: Array<{ name?: string; laps?: number }> }>('/data/circuits.json'),
    fetchResultsJson(),
  ]);

  const localSeasonMatches =
    resultsRes.status === 'fulfilled' && resultsRes.value?.season === year;
  if (localSeasonMatches && driversRes.status === 'fulfilled' && driversRes.value?.MRData?.DriverTable?.Drivers) {
    localDrivers = driversRes.value.MRData.DriverTable.Drivers;
  }
  if (localSeasonMatches && projectRound != null && resultsRes.value?.races) {
    roundResults = resultsRes.value.races[String(projectRound)]?.results ?? [];
  }
  if (circuitsRes.status === 'fulfilled' && circuitHint && circuitsRes.value?.circuits) {
    const needle = circuitHint.toLowerCase();
    const cMatch = circuitsRes.value.circuits.find(
      (c) => (c.name ?? '').toLowerCase().includes(needle) || needle.includes((c.name ?? '').toLowerCase()),
    );
    if (typeof cMatch?.laps === 'number') raceTotalLaps = cMatch.laps;
  }

  const jolpicaMetaById = new Map<string, { name: string; code: string; team: string; position: number | null; laps: number | null }>();
  if (jolpicaResultsRes.status === 'fulfilled' && jolpicaResultsRes.value) {
    const jRace = jolpicaResultsRes.value?.MRData?.RaceTable?.Races?.[0];
    const jResults = (jRace?.Results ?? []) as Array<{
      position?: string;
      laps?: string;
      Driver?: { driverId?: string; code?: string; givenName?: string; familyName?: string };
      Constructor?: { name?: string };
    }>;
    for (const row of jResults) {
      const id = row.Driver?.driverId;
      if (!id) continue;
      const lapsNum = row.laps ? Number.parseInt(row.laps, 10) : NaN;
      const posNum = row.position ? Number.parseInt(row.position, 10) : NaN;
      if (Number.isFinite(lapsNum) && lapsNum > 0) {
        driverLapsMap.set(id, lapsNum);
        if (raceTotalLaps == null || lapsNum > raceTotalLaps) raceTotalLaps = lapsNum;
      }
      jolpicaMetaById.set(id, {
        name: `${row.Driver?.givenName ?? ''} ${row.Driver?.familyName ?? ''}`.trim() || id,
        code: row.Driver?.code ?? id.slice(0, 3).toUpperCase(),
        team: row.Constructor?.name ?? 'Constructor classification pending',
        position: Number.isFinite(posNum) ? posNum : null,
        laps: Number.isFinite(lapsNum) ? lapsNum : null,
      });
    }
  }

  const driverById = new Map(localDrivers.map((d) => [d.driverId, d]));
  const resultByCode = new Map(roundResults.map((r) => [r.code.toUpperCase(), r]));
  const resultByName = new Map(
    roundResults.map((r) => [r.driver.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''), r]),
  );

  const grouped = new Map<string, PitStopDriverSummary>();
  for (const stop of rawStops) {
    const lapNum = Number.parseInt(stop.lap, 10);
    const stopNum = Number.parseInt(stop.stop, 10);
    const durNum = Number.parseFloat(stop.duration);
    const meta = driverById.get(stop.driverId);
    const jMeta = jolpicaMetaById.get(stop.driverId);
    const fullName = meta
      ? `${meta.givenName} ${meta.familyName}`
      : jMeta?.name ?? stop.driverId.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    const code = meta?.code ?? jMeta?.code ?? stop.driverId.slice(0, 3).toUpperCase();
    const normFull = fullName.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const resEntry = resultByCode.get(code.toUpperCase()) ?? resultByName.get(normFull);

    if (!grouped.has(stop.driverId)) {
      grouped.set(stop.driverId, {
        driverId: stop.driverId,
        name: resEntry?.driver ?? fullName,
        code: resEntry?.code ?? code,
        team: resEntry?.team ?? jMeta?.team ?? 'Constructor classification pending',
        position: resEntry?.pos ?? jMeta?.position ?? null,
        totalLaps: driverLapsMap.get(stop.driverId) ?? raceTotalLaps,
        stops: [],
        stints: [],
      });
    }
    grouped.get(stop.driverId)!.stops.push({
      stop: Number.isFinite(stopNum) ? stopNum : grouped.get(stop.driverId)!.stops.length + 1,
      lap: Number.isFinite(lapNum) ? lapNum : 0,
      durationSec: Number.isFinite(durNum) ? durNum : null,
      durationRaw: stop.duration,
      time: stop.time,
    });
  }

  const summaries = Array.from(grouped.values())
    .map((entry) => {
      const sortedStops = entry.stops.sort((a, b) => a.stop - b.stop || a.lap - b.lap);
      const maxLaps = entry.totalLaps ?? raceTotalLaps;
      const stints: PitStopDriverSummary['stints'] = [];
      let currentStart = 1;
      sortedStops.forEach((s, idx) => {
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
      const finalEnd = maxLaps != null && maxLaps >= currentStart ? maxLaps : null;
      stints.push({
        stintNumber: sortedStops.length + 1,
        lapStart: currentStart,
        lapEnd: finalEnd,
        laps: finalEnd != null ? finalEnd - currentStart + 1 : null,
        pitLapAfter: null,
        pitDurationRaw: null,
      });

      return {
        ...entry,
        totalLaps: maxLaps,
        stops: sortedStops,
        stints,
      };
    })
    .sort((a, b) => {
      if (a.position != null && b.position != null) return a.position - b.position;
      if (a.position != null) return -1;
      if (b.position != null) return 1;
      return b.stops.length - a.stops.length || a.name.localeCompare(b.name);
    });

  writeCachedPitStops(year, officialRound, summaries);
  return summaries;
}

export function formatSessionDate(value: string | null): string {
  if (!value) return 'Date unavailable';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'Date unavailable';
  return new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric' }).format(d);
}

export function teamColorStyle(colour: string | null): CSSProperties {
  if (!colour) return {};
  const hex = colour.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) return {};
  return { backgroundColor: `#${hex}` };
}

export function buildDriverRows(
  stints: OpenF1Stint[],
  drivers: OpenF1Driver[],
  classification: ClassificationEntry[] = [],
): DriverRow[] {
  const positionByDriver = new Map(classification.map((c) => [c.driverNumber, c.position]));
  const meta = new Map<number, OpenF1Driver>();
  for (const d of drivers) {
    if (d && typeof d.driver_number === 'number') meta.set(d.driver_number, d);
  }
  const byDriver = new Map<number, StintRow[]>();
  for (const s of stints) {
    if (!s || typeof s.driver_number !== 'number') continue;
    const normalized = tyreNormalizeStint(s);
    if (normalized.lapStart == null) continue;
    const compoundKey: StintCompoundKey = normalized.compoundKey ?? 'UNKNOWN';
    const row: StintRow = {
      key: `${s.driver_number}-${normalized.stintNumber ?? 'x'}-${normalized.lapStart}`,
      driverNumber: normalized.driverNumber,
      stintNumber: normalized.stintNumber,
      lapStart: normalized.lapStart,
      lapEnd: normalized.lapEnd,
      compound: normalized.compoundRaw || 'Unconfirmed',
      compoundKey,
      ageAtStart: normalized.ageAtStart,
      lapCount: normalized.lapCount ?? 0,
    };
    if (!byDriver.has(row.driverNumber)) byDriver.set(row.driverNumber, []);
    byDriver.get(row.driverNumber)!.push(row);
  }
  const rows: DriverRow[] = [];
  for (const [driverNumber, stintRows] of byDriver) {
    const chosen = meta.get(driverNumber);
    const sorted = stintRows.sort((a, b) => a.stintNumber - b.stintNumber || a.lapStart - b.lapStart);
    const pitLaps: number[] = [];
    for (let i = 0; i < sorted.length - 1; i++) {
      const endLap = sorted[i].lapEnd;
      if (endLap != null && endLap >= 1) pitLaps.push(endLap);
    }
    rows.push({
      driverNumber,
      position: positionByDriver.get(driverNumber) ?? null,
      stints: sorted,
      maxLap: sorted.reduce((acc, s) => Math.max(acc, s.lapEnd ?? s.lapStart), 0),
      name:
        chosen?.full_name ||
        chosen?.broadcast_name ||
        `${chosen?.first_name ?? ''} ${chosen?.last_name ?? ''}`.trim() ||
        `Driver ${driverNumber}`,
      acronym: chosen?.name_acronym || chosen?.broadcast_name || String(driverNumber).padStart(2, '0'),
      team: chosen?.team_name || 'Team data unavailable',
      teamColour: chosen?.team_colour || '',
      totalStints: sorted.length,
      pitLaps,
    });
  }
  // Finishing classification first (winner, runner-up, ...); drivers without a
  // classification fall back to laps completed, then name, so the order is stable.
  return rows.sort((a, b) => {
    if (a.position != null && b.position != null) return a.position - b.position;
    if (a.position != null) return -1;
    if (b.position != null) return 1;
    return b.maxLap - a.maxLap || a.name.localeCompare(b.name) || a.driverNumber - b.driverNumber;
  });
}

/* ------------------------------------------------------------------ */
/* Finishing classification (for ordering drivers winner-first)        */
/* ------------------------------------------------------------------ */

export interface ClassificationEntry {
  driverNumber: number;
  position: number;
}

interface SessionResultRow {
  driver_number?: number | null;
  position?: number | null;
}

interface PositionRow {
  driver_number?: number | null;
  position?: number | null;
  date?: string | null;
}

export function classificationFromSessionResult(rows: SessionResultRow[]): ClassificationEntry[] {
  const seen = new Set<number>();
  const out: ClassificationEntry[] = [];
  for (const row of rows) {
    if (typeof row.driver_number !== 'number' || typeof row.position !== 'number' || row.position < 1) continue;
    if (seen.has(row.driver_number)) continue;
    seen.add(row.driver_number);
    out.push({ driverNumber: row.driver_number, position: row.position });
  }
  return out.sort((a, b) => a.position - b.position);
}

/** Latest recorded position per driver from OpenF1's position feed (fallback when session_result is empty). */
export function classificationFromPositions(rows: PositionRow[]): ClassificationEntry[] {
  const latest = new Map<number, { position: number; ms: number }>();
  for (const row of rows) {
    if (typeof row.driver_number !== 'number' || typeof row.position !== 'number' || row.position < 1) continue;
    const ms = row.date ? Date.parse(row.date) : 0;
    const prev = latest.get(row.driver_number);
    if (!prev || ms >= prev.ms) latest.set(row.driver_number, { position: row.position, ms: Number.isFinite(ms) ? ms : 0 });
  }
  return [...latest.entries()]
    .map(([driverNumber, v]) => ({ driverNumber, position: v.position }))
    .sort((a, b) => a.position - b.position);
}

/**
 * Best-effort finishing order for a finished session. Never throws: an empty
 * result simply means the page falls back to laps-completed ordering.
 * Bundled presets carry no classification, and their session keys must not be
 * sent to OpenF1 (they could collide with a real, unrelated session).
 */
export async function fetchClassification(sessionKey: number): Promise<ClassificationEntry[]> {
  try {
    const presets = await loadTyrePresets().catch(() => []);
    if (presets.some((p) => p.session_key === sessionKey)) return [];
    const bundled = snapshotClassification(
      await loadSnapshotSessionData(sessionKey).catch(() => null),
    );
    if (bundled) return bundled;
    const { data } = await fetchOpenF1Json<SessionResultRow[]>(`/session_result?session_key=${sessionKey}`);
    const fromResult = Array.isArray(data) ? classificationFromSessionResult(data) : [];
    if (fromResult.length > 0) return fromResult;
    const { data: positionData } = await fetchOpenF1Json<PositionRow[]>(`/position?session_key=${sessionKey}`);
    return Array.isArray(positionData) ? classificationFromPositions(positionData) : [];
  } catch {
    return [];
  }
}

/* ------------------------------------------------------------------ */
/* Race pace & tyre degradation (historical OpenF1 laps, 2023-2026)    */
/*                                                                     */
/* OpenF1's free tier is restricted while a session is running, so     */
/* this is post-session analysis only - never live timing.             */
/* ------------------------------------------------------------------ */

export interface RacePaceLap {
  driver_number: number;
  lap_number: number;
  lap_duration: number | null;
  is_pit_out_lap?: boolean | null;
}

export interface RaceControlMessage {
  lap_number?: number | null;
  category?: string | null;
  flag?: string | null;
  message?: string | null;
}

export interface DriverPaceSummary {
  driverNumber: number;
  countedLaps: number;
  excludedLaps: number;
  medianSec: number;
  meanSec: number;
  /** Interquartile range of counted laps: smaller = more consistent. */
  spreadIqrSec: number;
  bestSec: number;
  /** Median of (lap - field median on that lap). Negative = faster than the field's middle. */
  medianDeltaToFieldSec: number | null;
  /** This driver's median minus the quickest median in the field. */
  gapToQuickestMedianSec: number;
}

export interface CompoundDegradation {
  compoundKey: StintCompoundKey;
  countedLaps: number;
  /** Seconds per lap of tyre age (regression on field-normalised deltas); null when data is too thin. */
  slopeSecPerLapOfAge: number | null;
  earlyMedianDeltaSec: number | null;
  lateMedianDeltaSec: number | null;
  ageBuckets: Array<{ age: number; medianDeltaSec: number; laps: number }>;
}

export interface RacePaceAnalysis {
  drivers: DriverPaceSummary[];
  compounds: CompoundDegradation[];
  countedLaps: number;
  excluded: {
    invalid: number;
    firstLap: number;
    pitInOut: number;
    neutralised: number;
    outlier: number;
  };
  neutralisedLaps: number[];
}

export function medianOf(values: number[]): number | null {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function meanOf(values: number[]): number | null {
  const usable = values.filter(Number.isFinite);
  if (usable.length === 0) return null;
  return usable.reduce((a, b) => a + b, 0) / usable.length;
}

export function quantileOf(values: number[], q: number): number | null {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const pos = Math.min(1, Math.max(0, q)) * (sorted.length - 1);
  const base = Math.floor(pos);
  const rest = pos - base;
  return sorted[base + 1] != null ? sorted[base] + rest * (sorted[base + 1] - sorted[base]) : sorted[base];
}

/** Ordinary least-squares slope of y against x; null when x has no spread. */
export function regressionSlope(points: Array<{ x: number; y: number }>): number | null {
  const usable = points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (usable.length < 2) return null;
  const meanX = meanOf(usable.map((p) => p.x)) as number;
  const meanY = meanOf(usable.map((p) => p.y)) as number;
  let num = 0;
  let den = 0;
  for (const p of usable) {
    num += (p.x - meanX) * (p.y - meanY);
    den += (p.x - meanX) ** 2;
  }
  return den > 0 ? num / den : null;
}

/**
 * Lap numbers run under safety car / virtual safety car / red flag, derived
 * from race-control messages. A deployment covers its lap through the lap the
 * ending message is issued on (inclusive); an unclosed deployment runs to the
 * last lap seen in the messages. This is an approximation: race control does
 * not timestamp every car's lap boundary, so the outlier filter below also
 * removes slow laps this misses.
 */
export function neutralisedLapNumbers(messages: RaceControlMessage[]): number[] {
  const laps = new Set<number>();
  let openFrom: number | null = null;
  let maxLapSeen = 0;
  const sorted = [...messages]
    .filter((m) => typeof m.lap_number === 'number' && m.lap_number >= 1)
    .sort((a, b) => (a.lap_number as number) - (b.lap_number as number));
  for (const m of sorted) {
    const lap = m.lap_number as number;
    maxLapSeen = Math.max(maxLapSeen, lap);
    const text = `${m.category ?? ''} ${m.flag ?? ''} ${m.message ?? ''}`.toUpperCase();
    const isNeutralisation =
      text.includes('SAFETY CAR') || text.includes('VIRTUAL SAFETY') || text.includes('RED FLAG') || (m.flag ?? '').toUpperCase() === 'RED';
    if (!isNeutralisation) continue;
    const isEnding = /ENDING|END OF|IN THIS LAP|GREEN|RESTART|WITHDRAWN/.test(text);
    if (isEnding) {
      if (openFrom != null) {
        for (let l = openFrom; l <= lap; l++) laps.add(l);
        openFrom = null;
      } else {
        laps.add(lap);
      }
    } else if (openFrom == null) {
      openFrom = lap;
    }
  }
  if (openFrom != null) {
    for (let l = openFrom; l <= Math.max(openFrom, maxLapSeen); l++) laps.add(l);
  }
  return [...laps].sort((a, b) => a - b);
}

interface CountedLap {
  driverNumber: number;
  lapNumber: number;
  durationSec: number;
  compoundKey: StintCompoundKey;
  tyreAge: number | null;
  deltaToFieldSec: number | null;
}

/**
 * Pure race-pace calculation.
 *
 * Excluded: lap 1 (standing start), pit in/out laps (from stint boundaries
 * and OpenF1's is_pit_out_lap flag), safety-car/VSC/red-flag laps (race
 * control), and per-driver outliers slower than median + max(4s, 5%) or
 * faster than 95% of the median (traffic, incidents, yellow flags and timing
 * glitches the other filters miss).
 *
 * Normalisation: each counted lap is also expressed against the field median
 * on that same lap number, which removes most fuel-burn, track-evolution and
 * weather drift. There is no separate fuel correction and traffic/DRS effects
 * remain, so treat gaps as indicative, not exact car pace.
 */
export function analyseRacePace(
  laps: RacePaceLap[],
  stints: OpenF1Stint[],
  raceControl: RaceControlMessage[],
): RacePaceAnalysis {
  const neutralised = new Set(neutralisedLapNumbers(raceControl));
  const excluded = { invalid: 0, firstLap: 0, pitInOut: 0, neutralised: 0, outlier: 0 };

  const stintsByDriver = new Map<number, OpenF1Stint[]>();
  for (const s of stints) {
    if (typeof s.driver_number !== 'number') continue;
    const list = stintsByDriver.get(s.driver_number) ?? [];
    list.push(s);
    stintsByDriver.set(s.driver_number, list);
  }
  const pitLapsByDriver = new Map<number, Set<number>>();
  for (const [driver, list] of stintsByDriver) {
    const sorted = [...list].sort((a, b) => (a.lap_start ?? 0) - (b.lap_start ?? 0));
    const pitLaps = new Set<number>();
    sorted.forEach((s, i) => {
      if (i > 0 && typeof s.lap_start === 'number') pitLaps.add(s.lap_start); // out lap
      if (i < sorted.length - 1 && typeof s.lap_end === 'number') pitLaps.add(s.lap_end); // in lap
    });
    pitLapsByDriver.set(driver, pitLaps);
  }

  const stintForLap = (driver: number, lap: number): OpenF1Stint | null =>
    (stintsByDriver.get(driver) ?? []).find(
      (s) => typeof s.lap_start === 'number' && lap >= s.lap_start && (s.lap_end == null || lap <= s.lap_end),
    ) ?? null;

  const candidates: CountedLap[] = [];
  const excludedByDriver = new Map<number, number>();
  const bumpExcluded = (driver: number) => excludedByDriver.set(driver, (excludedByDriver.get(driver) ?? 0) + 1);

  for (const lap of laps) {
    const driver = lap.driver_number;
    if (
      typeof driver !== 'number' ||
      typeof lap.lap_number !== 'number' ||
      typeof lap.lap_duration !== 'number' ||
      !Number.isFinite(lap.lap_duration) ||
      lap.lap_duration <= 10
    ) {
      excluded.invalid += 1;
      if (typeof driver === 'number') bumpExcluded(driver);
      continue;
    }
    if (lap.lap_number === 1) {
      excluded.firstLap += 1;
      bumpExcluded(driver);
      continue;
    }
    if (lap.is_pit_out_lap || pitLapsByDriver.get(driver)?.has(lap.lap_number)) {
      excluded.pitInOut += 1;
      bumpExcluded(driver);
      continue;
    }
    if (neutralised.has(lap.lap_number)) {
      excluded.neutralised += 1;
      bumpExcluded(driver);
      continue;
    }
    const stint = stintForLap(driver, lap.lap_number);
    const compoundKey: StintCompoundKey = tyreCompoundKey(stint?.compound) ?? 'UNKNOWN';
    const tyreAge =
      stint && typeof stint.lap_start === 'number'
        ? (typeof stint.tyre_age_at_start === 'number' ? stint.tyre_age_at_start : 0) + (lap.lap_number - stint.lap_start)
        : null;
    candidates.push({
      driverNumber: driver,
      lapNumber: lap.lap_number,
      durationSec: lap.lap_duration,
      compoundKey,
      tyreAge,
      deltaToFieldSec: null,
    });
  }

  // Per-driver outlier filter.
  const byDriver = new Map<number, CountedLap[]>();
  for (const c of candidates) {
    const list = byDriver.get(c.driverNumber) ?? [];
    list.push(c);
    byDriver.set(c.driverNumber, list);
  }
  const counted: CountedLap[] = [];
  for (const [driver, list] of byDriver) {
    const med = medianOf(list.map((l) => l.durationSec));
    for (const lap of list) {
      if (med != null && list.length >= 3 && (lap.durationSec > med + Math.max(4, med * 0.05) || lap.durationSec < med * 0.95)) {
        excluded.outlier += 1;
        bumpExcluded(driver);
      } else {
        counted.push(lap);
      }
    }
  }

  // Field median per lap number for normalisation (needs a real field, not 1-2 cars).
  const byLapNumber = new Map<number, number[]>();
  for (const lap of counted) {
    const list = byLapNumber.get(lap.lapNumber) ?? [];
    list.push(lap.durationSec);
    byLapNumber.set(lap.lapNumber, list);
  }
  for (const lap of counted) {
    const field = byLapNumber.get(lap.lapNumber) ?? [];
    const fieldMedian = field.length >= 4 ? medianOf(field) : null;
    lap.deltaToFieldSec = fieldMedian != null ? lap.durationSec - fieldMedian : null;
  }

  const countedByDriver = new Map<number, CountedLap[]>();
  for (const lap of counted) {
    const list = countedByDriver.get(lap.driverNumber) ?? [];
    list.push(lap);
    countedByDriver.set(lap.driverNumber, list);
  }
  const medians = [...countedByDriver.values()]
    .map((list) => medianOf(list.map((l) => l.durationSec)))
    .filter((v): v is number => v != null);
  const quickestMedian = medians.length > 0 ? Math.min(...medians) : 0;

  const drivers: DriverPaceSummary[] = [...countedByDriver.entries()]
    .map(([driverNumber, list]) => {
      const durations = list.map((l) => l.durationSec);
      const medianSec = medianOf(durations) ?? 0;
      const q1 = quantileOf(durations, 0.25) ?? medianSec;
      const q3 = quantileOf(durations, 0.75) ?? medianSec;
      const deltas = list.map((l) => l.deltaToFieldSec).filter((v): v is number => v != null);
      return {
        driverNumber,
        countedLaps: list.length,
        excludedLaps: excludedByDriver.get(driverNumber) ?? 0,
        medianSec,
        meanSec: meanOf(durations) ?? medianSec,
        spreadIqrSec: q3 - q1,
        bestSec: Math.min(...durations),
        medianDeltaToFieldSec: deltas.length > 0 ? medianOf(deltas) : null,
        gapToQuickestMedianSec: medianSec - quickestMedian,
      };
    })
    .sort((a, b) => {
      const da = a.medianDeltaToFieldSec ?? Number.POSITIVE_INFINITY;
      const db = b.medianDeltaToFieldSec ?? Number.POSITIVE_INFINITY;
      return da - db || a.medianSec - b.medianSec;
    });

  const compounds: CompoundDegradation[] = (['SOFT', 'MEDIUM', 'HARD', 'INTERMEDIATE', 'WET'] as StintCompoundKey[])
    .map((compoundKey) => {
      const list = counted.filter(
        (l) => l.compoundKey === compoundKey && l.tyreAge != null && l.deltaToFieldSec != null,
      );
      const points = list.map((l) => ({ x: l.tyreAge as number, y: l.deltaToFieldSec as number }));
      const ages = points.map((p) => p.x);
      const ageRange = ages.length > 0 ? Math.max(...ages) - Math.min(...ages) : 0;
      const early = list.filter((l) => (l.tyreAge as number) <= 5).map((l) => l.deltaToFieldSec as number);
      const late = list.filter((l) => (l.tyreAge as number) >= 12).map((l) => l.deltaToFieldSec as number);
      const buckets = new Map<number, number[]>();
      for (const l of list) {
        const age = l.tyreAge as number;
        const bucket = buckets.get(age) ?? [];
        bucket.push(l.deltaToFieldSec as number);
        buckets.set(age, bucket);
      }
      return {
        compoundKey,
        countedLaps: list.length,
        slopeSecPerLapOfAge: list.length >= 10 && ageRange >= 5 ? regressionSlope(points) : null,
        earlyMedianDeltaSec: early.length >= 5 ? medianOf(early) : null,
        lateMedianDeltaSec: late.length >= 5 ? medianOf(late) : null,
        ageBuckets: [...buckets.entries()]
          .filter(([, values]) => values.length >= 3)
          .map(([age, values]) => ({ age, medianDeltaSec: medianOf(values) ?? 0, laps: values.length }))
          .sort((a, b) => a.age - b.age),
      };
    })
    .filter((c) => c.countedLaps > 0);

  return {
    drivers,
    compounds,
    countedLaps: counted.length,
    excluded,
    neutralisedLaps: [...neutralised].sort((a, b) => a - b),
  };
}


export function formatPaceLapTime(sec: number | null | undefined): string {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec <= 0) return '—';
  const minutes = Math.floor(sec / 60);
  const rest = sec - minutes * 60;
  return `${minutes}:${rest.toFixed(3).padStart(6, '0')}`;
}

export interface RacePaceData {
  laps: RacePaceLap[];
  raceControl: RaceControlMessage[];
  raceControlAvailable: boolean;
  fromCache: boolean;
  /** True when served from the bundled OpenF1 snapshot instead of the API. */
  fromBundle?: boolean;
}

const RACE_PACE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const racePaceMemoryCache = new Map<number, { savedAt: number; data: RacePaceData }>();

export function racePaceCacheKey(sessionKey: number): string {
  return `f1-racepace-v1-${sessionKey}`;
}

function readRacePaceCache(sessionKey: number): RacePaceData | null {
  const memory = racePaceMemoryCache.get(sessionKey);
  if (memory && Date.now() - memory.savedAt < RACE_PACE_CACHE_TTL_MS) {
    return { ...memory.data, fromCache: true };
  }
  try {
    const raw = localStorage.getItem(racePaceCacheKey(sessionKey));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: number; laps?: RacePaceLap[]; raceControl?: RaceControlMessage[]; raceControlAvailable?: boolean };
    if (!parsed.savedAt || Date.now() - parsed.savedAt >= RACE_PACE_CACHE_TTL_MS || !Array.isArray(parsed.laps)) return null;
    return {
      laps: parsed.laps,
      raceControl: Array.isArray(parsed.raceControl) ? parsed.raceControl : [],
      raceControlAvailable: parsed.raceControlAvailable !== false,
      fromCache: true,
    };
  } catch {
    return null;
  }
}

function writeRacePaceCache(sessionKey: number, data: RacePaceData): void {
  racePaceMemoryCache.set(sessionKey, { savedAt: Date.now(), data });
  try {
    localStorage.setItem(
      racePaceCacheKey(sessionKey),
      JSON.stringify({
        savedAt: Date.now(),
        laps: data.laps,
        raceControl: data.raceControl,
        raceControlAvailable: data.raceControlAvailable,
      }),
    );
  } catch {
    // Quota/private-mode failures just mean no persistent cache.
  }
}

/**
 * Loads historical laps + race-control messages for one finished session.
 * Throws on failure/timeout so the UI can show a retryable error state;
 * race-control failure alone degrades to the outlier-filter approximation.
 */
export async function fetchRacePaceData(sessionKey: number): Promise<RacePaceData> {
  const cached = readRacePaceCache(sessionKey);
  if (cached) return cached;
  const presets = await loadTyrePresets().catch(() => []);
  if (presets.some((p) => p.session_key === sessionKey)) {
    throw new Error('Race pace is not available for this bundled preset race: it has stint data but no lap-by-lap timing.');
  }
  const snapshotData = await loadSnapshotSessionData(sessionKey).catch(() => null);
  const bundledLaps = snapshotLaps(snapshotData);
  if (bundledLaps) {
    const bundledRaceControl = snapshotRaceControl(snapshotData);
    return {
      laps: bundledLaps.map((l) => ({
        driver_number: l.driver_number,
        lap_number: l.lap_number,
        lap_duration: l.lap_duration,
        is_pit_out_lap: l.is_pit_out_lap ?? null,
      })),
      raceControl: bundledRaceControl ?? [],
      raceControlAvailable: bundledRaceControl != null,
      fromCache: false,
      fromBundle: true,
    };
  }
  const [lapsResult, raceControlResult] = await Promise.allSettled([
    withTimeout(fetchOpenF1<RacePaceLap>(`/laps?session_key=${sessionKey}`), 30_000, 'OpenF1 laps request'),
    withTimeout(fetchOpenF1<RaceControlMessage>(`/race_control?session_key=${sessionKey}`), 30_000, 'OpenF1 race-control request'),
  ]);
  if (lapsResult.status === 'rejected') {
    const err = lapsResult.reason;
    if (err instanceof OpenF1Error && err.kind === 'locked') {
      throw new Error('OpenF1 free access is restricted while a session is running. Race pace appears after the session ends.');
    }
    throw err instanceof Error ? err : new Error('Could not load lap data from OpenF1');
  }
  const laps = (Array.isArray(lapsResult.value) ? lapsResult.value : []).map((l) => ({
    driver_number: l.driver_number,
    lap_number: l.lap_number,
    lap_duration: l.lap_duration,
    is_pit_out_lap: l.is_pit_out_lap ?? null,
  }));
  const raceControlAvailable = raceControlResult.status === 'fulfilled';
  const raceControl = raceControlAvailable
    ? (raceControlResult.value as RaceControlMessage[]).map((m) => ({
        lap_number: m.lap_number ?? null,
        category: m.category ?? null,
        flag: m.flag ?? null,
        message: m.message ?? null,
      }))
    : [];
  const data: RacePaceData = { laps, raceControl, raceControlAvailable, fromCache: false };
  if (laps.length > 0) writeRacePaceCache(sessionKey, data);
  return data;
}
