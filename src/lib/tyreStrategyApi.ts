import type { CSSProperties } from 'react';
import { fetchStaticJson } from '@/hooks/useCachedData';
import { fetchOpenF1, OpenF1Error } from '@/lib/openf1Client';
import {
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

export const YEARS = [2026, 2025, 2024, 2023] as const;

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
  openF1LiveLocked: boolean;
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

async function fetchOpenF1Json<T>(pathAndQuery: string): Promise<{ data: T | null; liveLocked: boolean }> {
  try {
    const list = await fetchOpenF1<unknown>(pathAndQuery);
    return { data: list as unknown as T, liveLocked: false };
  } catch (err) {
    return {
      data: null,
      liveLocked: err instanceof OpenF1Error && err.kind === 'locked',
    };
  }
}

export async function fetchCalendarRaces(year: number): Promise<LocalCalendarRace[]> {
  try {
    const calendar = await fetchStaticJson<LocalCalendar>('/data/calendar.json');
    if (calendar.season !== year || !Array.isArray(calendar.races)) return [];
    return calendar.races;
  } catch {
    return [];
  }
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

  const [{ data: remoteData, liveLocked }, calendarRaces, calendarMeetings] = await Promise.all([
    fetchOpenF1Json<OpenF1Meeting[]>(`/meetings?year=${year}`),
    fetchCalendarRaces(year),
    fetchLocalCalendar(year),
  ]);

  const remoteMeetings = Array.isArray(remoteData) ? remoteData : [];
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

  const filteredRemote = remoteMeetings.filter(
    (m) =>
      !presetKeys.has(m.meeting_key) &&
      !presetNames.has(normalizedRaceName(m.meeting_name ?? m.meeting_official_name)),
  );

  const calendarOnly = calendarMeetings.filter((calMeeting) => {
    const round = Math.abs(calMeeting.meeting_key);
    const calRace = calendarRaces.find((r) => r.round === round);
    if (!calRace) return true;
    const matchesPreset = enrichedPresetMeetings.some((p) => calendarMatchesMeeting(calRace, p));
    const matchesRemote = filteredRemote.some((r) => calendarMatchesMeeting(calRace, r));
    return !matchesPreset && !matchesRemote;
  });

  return {
    meetings: [...enrichedPresetMeetings, ...filteredRemote, ...calendarOnly],
    openF1LiveLocked: liveLocked,
  };
}

export async function fetchSessions(meetingKey: number): Promise<OpenF1Session[]> {
  if (meetingKey < 0) return [];

  const presets = await loadTyrePresets();
  const preset = presets.find((p) => p.meeting_key === meetingKey);
  if (preset) return [presetSession(preset)];

  const { data } = await fetchOpenF1Json<OpenF1Session[]>(`/sessions?meeting_key=${meetingKey}`);
  return Array.isArray(data) ? data : [];
}

export async function fetchDrivers(sessionKey: number): Promise<OpenF1Driver[]> {
  const presets = await loadTyrePresets();
  const preset = presets.find((p) => p.session_key === sessionKey);
  if (preset) return presetDrivers(preset);

  const { data } = await fetchOpenF1Json<OpenF1Driver[]>(`/drivers?session_key=${sessionKey}`);
  return Array.isArray(data) ? data : [];
}

export async function fetchStints(sessionKey: number): Promise<OpenF1Stint[]> {
  const presets = await loadTyrePresets();
  const preset = presets.find((p) => p.session_key === sessionKey);
  if (preset) return presetStints(preset);

  const { data } = await fetchOpenF1Json<OpenF1Stint[]>(`/stints?session_key=${sessionKey}`);
  return Array.isArray(data) ? data : [];
}

export async function fetchJolpicaPitStops(
  year: number,
  officialRound: number,
  projectRound: number | null,
  circuitHint?: string | null,
): Promise<PitStopDriverSummary[]> {
  const pitUrls = [
    `/api/jolpica/${year}/${officialRound}/pitstops.json?limit=100`,
    `https://api.jolpi.ca/ergast/f1/${year}/${officialRound}/pitstops.json?limit=100`,
  ];

  let rawStops: JolpicaPitStop[] = [];
  let gotValidResponse = false;
  let lastError: Error | null = null;

  for (const url of pitUrls) {
    try {
      const response = await fetch(url);
      if (!response.ok) {
        lastError = new Error(`Pit stops request failed (HTTP ${response.status})`);
        continue;
      }
      const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
      if (contentType.includes('text/html') || (contentType && !contentType.includes('json'))) {
        lastError = new Error('Unexpected non-JSON pit stop response');
        continue;
      }
      const json = (await response.json()) as {
        MRData?: { RaceTable?: { Races?: Array<{ PitStops?: JolpicaPitStop[] }> } };
      };
      if (!json || typeof json !== 'object' || !json.MRData) {
        lastError = new Error('Malformed pit stop payload');
        continue;
      }
      gotValidResponse = true;
      const stops = json.MRData.RaceTable?.Races?.[0]?.PitStops;
      if (Array.isArray(stops)) {
        rawStops = stops;
      }
      break;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error('Failed to fetch pit stops');
    }
  }

  if (!gotValidResponse && lastError) {
    throw lastError;
  }

  if (rawStops.length === 0) return [];

  let localDrivers: LocalDriverEntry[] = [];
  let roundResults: Array<{ pos: number | null; driver: string; code: string; team: string }> = [];
  const driverLapsMap = new Map<string, number>();
  let raceTotalLaps: number | null = null;

  const fetchJolpicaJson = async (url: string) => {
    const res = await fetch(url);
    if (!res.ok) return null;
    const type = res.headers.get('content-type') ?? '';
    if (!type.toLowerCase().includes('json')) return null;
    return res.json();
  };

  const [driversRes, resultsRes, circuitsRes, jolpicaResultsRes] = await Promise.allSettled([
    year === 2026 ? fetchStaticJson<LocalDriversJson>('/data/drivers.json') : Promise.resolve(null),
    year === 2026 ? fetchStaticJson<LocalResultsJson>('/data/results.json') : Promise.resolve(null),
    fetchStaticJson<{ circuits?: Array<{ name?: string; laps?: number }> }>('/data/circuits.json'),
    fetchJolpicaJson(`/api/jolpica/${year}/${officialRound}/results.json?limit=30`)
      .then((json) => json ?? fetchJolpicaJson(`https://api.jolpi.ca/ergast/f1/${year}/${officialRound}/results.json?limit=30`))
      .catch(() => null),
  ]);

  if (driversRes.status === 'fulfilled' && driversRes.value?.MRData?.DriverTable?.Drivers) {
    localDrivers = driversRes.value.MRData.DriverTable.Drivers;
  }
  if (resultsRes.status === 'fulfilled' && projectRound != null && resultsRes.value?.races) {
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

  return Array.from(grouped.values())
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

export function buildDriverRows(stints: OpenF1Stint[], drivers: OpenF1Driver[]): DriverRow[] {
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
  return rows.sort((a, b) => b.maxLap - a.maxLap || a.name.localeCompare(b.name) || a.driverNumber - b.driverNumber);
}
