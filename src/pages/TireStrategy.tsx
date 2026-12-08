import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import clsx from 'clsx';
import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Clock,
  Flag,
  Layers,
  Search,
  Timer,
  TrendingUp,
  Wrench,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { PageLoader } from '@/components/ui/PageLoader';
import { ErrorState } from '@/components/ui/ErrorState';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/input';
import { FlagImage } from '@/components/ui/FlagImage';
import { getTeamColor2026 } from '@/lib/teamColors';
import { fetchStaticJson } from '@/hooks/useCachedData';
import { useAppStore } from '@/hooks/useAppStore';
import { fetchOpenF1, OpenF1Error } from '@/lib/openf1Client';
import {
  TYRE_COMPOUND_ORDER,
  tyreDefaultMeetingKey,
  tyreDefaultRaceSessionKey,
  tyreIsPreSeasonTest,
  tyreIsRaceLikeSession,
  tyreLatestMeetingWithSource,
  tyreNormalizeStint,
} from './TireStrategy.helpers';
import type { TyreCompoundKey } from './TireStrategy.helpers';
import { findTyreAllocation2026, TYRE_ALLOCATIONS_2026 } from '@/lib/tyreAllocations2026';
import {
  loadTyrePresets,
  presetDrivers,
  presetMeeting,
  presetSession,
  presetStints,
} from '@/lib/tyrePresets';

const YEARS = [2026, 2025, 2024, 2023] as const;

type TyreQueryError = Error & { status?: number; statusText?: string };

interface LocalCalendarRace {
  round: number;
  officialRound?: number;
  name: string;
  circuit?: string;
  locality?: string;
  country?: string;
  date: string;
  status?: string;
}

interface LocalCalendar {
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

interface PitStopDriverSummary {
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

interface MeetingsResult {
  meetings: OpenF1Meeting[];
  openF1LiveLocked: boolean;
}

function normalizedRaceName(value: string | null | undefined): string {
  return (value ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(formula\s*1|f1|grand\s*prix|gp|202\d)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function calendarMatchesMeeting(cal: LocalCalendarRace, meeting: OpenF1Meeting): boolean {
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
      if (diffDays <= 4 && ((calCountry && meetCountry && calCountry === meetCountry) || (calLoc && meetLoc && (meetLoc.includes(calLoc) || calLoc.includes(meetLoc))) || diffDays <= 3)) {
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

async function fetchCalendarRaces(year: number): Promise<LocalCalendarRace[]> {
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
    // Negative keys distinguish calendar-only entries from real OpenF1/preset keys.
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

async function fetchMeetings(year: number): Promise<MeetingsResult> {
  const presets = (await loadTyrePresets()).filter((p) => p.season === year);
  const presetMeetings = presets.map(presetMeeting);

  const [{ data: remoteData, liveLocked }, calendarRaces, calendarMeetings] = await Promise.all([
    fetchOpenF1Json<OpenF1Meeting[]>(`/meetings?year=${year}`),
    fetchCalendarRaces(year),
    fetchLocalCalendar(year),
  ]);

  const remoteMeetings = Array.isArray(remoteData) ? remoteData : [];
  const presetKeys = new Set(presetMeetings.map((m) => m.meeting_key));
  const presetNames = new Set(presetMeetings.map((m) => normalizedRaceName(m.meeting_name)));

  const filteredRemote = remoteMeetings.filter(
    (m) =>
      !presetKeys.has(m.meeting_key) &&
      !presetNames.has(normalizedRaceName(m.meeting_name ?? m.meeting_official_name)),
  );

  const calendarOnly = calendarMeetings.filter((calMeeting) => {
    const round = Math.abs(calMeeting.meeting_key);
    const calRace = calendarRaces.find((r) => r.round === round);
    if (!calRace) return true;
    const matchesPreset = presetMeetings.some((p) => calendarMatchesMeeting(calRace, p));
    const matchesRemote = filteredRemote.some((r) => calendarMatchesMeeting(calRace, r));
    return !matchesPreset && !matchesRemote;
  });

  return {
    meetings: [...presetMeetings, ...filteredRemote, ...calendarOnly],
    openF1LiveLocked: liveLocked,
  };
}

async function fetchSessions(meetingKey: number): Promise<OpenF1Session[]> {
  if (meetingKey < 0) return [];

  const presets = await loadTyrePresets();
  const preset = presets.find((p) => p.meeting_key === meetingKey);
  if (preset) return [presetSession(preset)];

  const { data } = await fetchOpenF1Json<OpenF1Session[]>(`/sessions?meeting_key=${meetingKey}`);
  return Array.isArray(data) ? data : [];
}

async function fetchDrivers(sessionKey: number): Promise<OpenF1Driver[]> {
  const presets = await loadTyrePresets();
  const preset = presets.find((p) => p.session_key === sessionKey);
  if (preset) return presetDrivers(preset);

  const { data } = await fetchOpenF1Json<OpenF1Driver[]>(`/drivers?session_key=${sessionKey}`);
  return Array.isArray(data) ? data : [];
}

async function fetchStints(sessionKey: number): Promise<OpenF1Stint[]> {
  const presets = await loadTyrePresets();
  const preset = presets.find((p) => p.session_key === sessionKey);
  if (preset) return presetStints(preset);

  const { data } = await fetchOpenF1Json<OpenF1Stint[]>(`/stints?session_key=${sessionKey}`);
  return Array.isArray(data) ? data : [];
}

async function fetchJolpicaPitStops(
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
  for (const url of pitUrls) {
    try {
      const response = await fetch(url);
      if (!response.ok) continue;
      const json = (await response.json()) as {
        MRData?: { RaceTable?: { Races?: Array<{ PitStops?: JolpicaPitStop[] }> } };
      };
      const stops = json?.MRData?.RaceTable?.Races?.[0]?.PitStops;
      if (Array.isArray(stops)) {
        rawStops = stops;
        break;
      }
    } catch {
      // Try next URL
    }
  }

  if (rawStops.length === 0) return [];

  // Fetch optional driver classification + lap counts (Jolpica results + local fallback)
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

interface OpenF1Meeting {
  meeting_key: number;
  meeting_name: string | null;
  meeting_official_name: string | null;
  location: string | null;
  country_name: string | null;
  country_code: string | null;
  circuit_short_name: string | null;
  date_start: string | null;
}

interface OpenF1Session {
  session_key: number;
  meeting_key: number;
  session_name: string | null;
  session_type: string | null;
  date_start: string | null;
  date_end: string | null;
}

interface OpenF1Driver {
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

interface OpenF1Stint {
  driver_number: number;
  stint_number: number | null;
  lap_start: number | null;
  lap_end: number | null;
  compound: string | null;
  tyre_age_at_start: number | null;
}

type StintCompoundKey = TyreCompoundKey | 'UNKNOWN';

const COMPOUND_META: Record<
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

interface StintRow {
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

interface DriverRow {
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

function formatSessionDate(value: string | null): string {
  if (!value) return 'Date unavailable';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'Date unavailable';
  return new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric' }).format(d);
}

function teamColorStyle(colour: string | null): React.CSSProperties {
  if (!colour) return {};
  const hex = colour.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) return {};
  return { backgroundColor: `#${hex}` };
}

function TyreRingBadge({ colorHex, code }: { colorHex: string; code: string }) {
  return (
    <div className="relative flex h-11 w-11 shrink-0 items-center justify-center" aria-hidden="true">
      <svg viewBox="0 0 44 44" className="h-11 w-11">
        <circle cx="22" cy="22" r="19" fill="#0f141c" stroke="#273142" strokeWidth="3" />
        <circle
          cx="22"
          cy="22"
          r="15"
          fill="none"
          stroke={colorHex}
          strokeWidth="2.8"
          strokeDasharray="34 6 34 6"
          strokeLinecap="round"
        />
        <circle cx="22" cy="22" r="10.5" fill="#161d28" stroke="#334155" strokeWidth="1" />
      </svg>
      <span className="absolute font-mono text-[10px] font-black text-white">{code}</span>
    </div>
  );
}

function buildDriverRows(stints: OpenF1Stint[], drivers: OpenF1Driver[]): DriverRow[] {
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

export function TireStrategy() {
  const [searchParams] = useSearchParams();
  const requestedRoundParam = searchParams.get('round');
  const [appliedRoundParam, setAppliedRoundParam] = useState<string | null>(null);
  const selectedSeason = useAppStore((s) => s.selectedSeason);

  const [year, setYear] = useState<number>(() => Math.max(2023, Math.min(2026, selectedSeason)));
  const [meetingKey, setMeetingKey] = useState<number | null>(null);
  const [selectedSessionKey, setSelectedSessionKey] = useState<number | null>(null);
  const [selectedDriverNumber, setSelectedDriverNumber] = useState<number | null>(null);
  const [expandedStintKey, setExpandedStintKey] = useState<string | null>(null);

  React.useEffect(() => {
    const clamped = Math.max(2023, Math.min(2026, selectedSeason));
    setYear(clamped);
    setMeetingKey(null);
    setSelectedSessionKey(null);
    setSelectedDriverNumber(null);
  }, [selectedSeason]);

  // New interactive UX states
  const [driverSearch, setDriverSearch] = useState('');
  const [compoundFilter, setCompoundFilter] = useState<'ALL' | TyreCompoundKey>('ALL');
  const [allocationTierFilter, setAllocationTierFilter] = useState<'all' | 'hardest' | 'balanced' | 'softest'>('all');
  const [pitSearch, setPitSearch] = useState('');

  const meetingsQuery = useQuery({
    queryKey: ['tyre', 'meetings', year],
    queryFn: () => fetchMeetings(year),
    staleTime: 10 * 60 * 1000,
  });

  const calendarQuery = useQuery({
    queryKey: ['tyre', 'calendar', year],
    queryFn: () => fetchCalendarRaces(year),
    staleTime: 30 * 60 * 1000,
  });

  const meetings = useMemo(() => {
    const list = meetingsQuery.data?.meetings ?? [];
    return [...list].sort((a, b) => {
      const da = a.date_start ? new Date(a.date_start).getTime() : 0;
      const db = b.date_start ? new Date(b.date_start).getTime() : 0;
      return da - db || a.meeting_key - b.meeting_key;
    });
  }, [meetingsQuery.data]);

  const openF1LiveLocked = Boolean(meetingsQuery.data?.openF1LiveLocked);

  const now = useMemo(() => Date.now(), []);
  const effectiveMeetingKey = useMemo(
    () => meetingKey ?? tyreDefaultMeetingKey(meetings, now),
    [meetingKey, meetings, now],
  );

  const activeMeetingIndex = useMemo(
    () => meetings.findIndex((m) => m.meeting_key === effectiveMeetingKey),
    [meetings, effectiveMeetingKey],
  );

  // Sync optional ?round=XX URL parameter once meetings load
  React.useEffect(() => {
    if (!requestedRoundParam || requestedRoundParam === appliedRoundParam || meetings.length === 0) return;
    const targetRound = Number.parseInt(requestedRoundParam, 10);
    if (!Number.isFinite(targetRound)) return;
    const calRace = (calendarQuery.data ?? []).find((r) => r.round === targetRound);
    const byNegativeKey = meetings.find((m) => m.meeting_key === -Math.abs(targetRound));
    const byCalendarMatch = calRace
      ? meetings.find((m) => calendarMatchesMeeting(calRace, m))
      : undefined;
    const match = byCalendarMatch ?? byNegativeKey;
    if (match) {
      setMeetingKey(match.meeting_key);
      setSelectedSessionKey(null);
      setSelectedDriverNumber(null);
      setExpandedStintKey(null);
      setAppliedRoundParam(requestedRoundParam);
    }
  }, [requestedRoundParam, appliedRoundParam, meetings, calendarQuery.data]);

  const sessionsQuery = useQuery({
    queryKey: ['tyre', 'sessions', effectiveMeetingKey],
    queryFn: () => fetchSessions(effectiveMeetingKey as number),
    enabled: effectiveMeetingKey != null,
    staleTime: 10 * 60 * 1000,
  });

  const sessions = useMemo(() => {
    const list = sessionsQuery.data ?? [];
    return [...list].sort((a, b) => {
      const da = a.date_start ? new Date(a.date_start).getTime() : 0;
      const db = b.date_start ? new Date(b.date_start).getTime() : 0;
      return da - db || a.session_key - b.session_key;
    });
  }, [sessionsQuery.data]);

  const raceSessions = useMemo(() => sessions.filter(tyreIsRaceLikeSession), [sessions]);

  const defaultSessionKey = useMemo(
    () => tyreDefaultRaceSessionKey(sessions, now),
    [sessions, now],
  );

  const sessionKey = selectedSessionKey ?? defaultSessionKey;

  const activeSession = useMemo(
    () => raceSessions.find((s) => s.session_key === sessionKey) ?? null,
    [raceSessions, sessionKey],
  );

  const driversQuery = useQuery({
    queryKey: ['tyre', 'drivers', sessionKey],
    queryFn: () => fetchDrivers(sessionKey as number),
    enabled: sessionKey != null,
    staleTime: 30 * 60 * 1000,
  });

  const stintsQuery = useQuery({
    queryKey: ['tyre', 'stints', sessionKey],
    queryFn: () => fetchStints(sessionKey as number),
    enabled: sessionKey != null,
    staleTime: 10 * 60 * 1000,
  });

  const driverRows = useMemo(
    () => buildDriverRows(stintsQuery.data ?? [], driversQuery.data ?? []),
    [stintsQuery.data, driversQuery.data],
  );

  const filteredDriverRows = useMemo(() => {
    const q = driverSearch.trim().toLowerCase();
    return driverRows.filter((row) => {
      const matchesCompound =
        compoundFilter === 'ALL' || row.stints.some((s) => s.compoundKey === compoundFilter);
      if (!matchesCompound) return false;
      if (!q) return true;
      return (
        row.name.toLowerCase().includes(q) ||
        row.acronym.toLowerCase().includes(q) ||
        row.team.toLowerCase().includes(q)
      );
    });
  }, [driverRows, driverSearch, compoundFilter]);

  const selectedDriverRow = useMemo(
    () => driverRows.find((r) => r.driverNumber === selectedDriverNumber) ?? null,
    [driverRows, selectedDriverNumber],
  );

  const timelineMaxLap = useMemo(
    () => driverRows.reduce((acc, r) => Math.max(acc, r.maxLap), 0),
    [driverRows],
  );

  // Lap-axis ticks on "nice" steps, shared by the gridlines and the axis labels so they always line up.
  const timelineTicks = useMemo(() => {
    if (timelineMaxLap <= 0) return [] as number[];
    const step = [5, 10, 20, 25, 50].find((n) => timelineMaxLap / n <= 8) ?? 100;
    const ticks: number[] = [];
    for (let lap = step; lap < timelineMaxLap; lap += step) ticks.push(lap);
    ticks.push(timelineMaxLap);
    return ticks;
  }, [timelineMaxLap]);

  const usedCompounds = useMemo(() => {
    const seen = new Set<TyreCompoundKey>();
    for (const row of driverRows) {
      for (const stint of row.stints) {
        if (stint.compoundKey !== 'UNKNOWN') {
          seen.add(stint.compoundKey);
        }
      }
    }
    return TYRE_COMPOUND_ORDER.filter((c) => seen.has(c));
  }, [driverRows]);

  const compoundStats = useMemo(() => {
    const stats = TYRE_COMPOUND_ORDER.map((key) => ({
      key,
      meta: COMPOUND_META[key],
      stints: 0,
      laps: 0,
    }));
    const byKey = new Map(stats.map((item) => [item.key, item]));
    for (const row of driverRows) {
      for (const stint of row.stints) {
        if (stint.compoundKey === 'UNKNOWN') continue;
        const item = byKey.get(stint.compoundKey);
        if (!item) continue;
        item.stints += 1;
        item.laps +=
          stint.lapCount ?? (stint.lapEnd != null ? Math.max(0, stint.lapEnd - stint.lapStart + 1) : 0);
      }
    }
    return stats.filter((item) => item.stints > 0).sort((a, b) => b.laps - a.laps);
  }, [driverRows]);

  const verifiedStintCount = driverRows.reduce(
    (total, row) => total + row.stints.filter((s) => s.compoundKey !== 'UNKNOWN').length,
    0,
  );
  const unconfirmedStintCount = driverRows.reduce(
    (total, row) => total + row.stints.filter((s) => s.compoundKey === 'UNKNOWN').length,
    0,
  );
  const sourceStintCount = stintsQuery.data?.length ?? 0;
  const omittedStintCount = Math.max(unconfirmedStintCount, sourceStintCount - verifiedStintCount);
  const totalVerifiedLaps = compoundStats.reduce((total, item) => total + item.laps, 0);

  React.useEffect(() => {
    if (meetingKey == null && meetings.length > 0) {
      setMeetingKey(tyreDefaultMeetingKey(meetings, now));
    }
  }, [meetings, meetingKey, now]);

  React.useEffect(() => {
    if (selectedSessionKey != null && !raceSessions.some((s) => s.session_key === selectedSessionKey)) {
      setSelectedSessionKey(null);
    }
  }, [raceSessions, selectedSessionKey]);

  React.useEffect(() => {
    if (driverRows.length === 0) {
      if (selectedDriverNumber != null) setSelectedDriverNumber(null);
      return;
    }
    if (selectedDriverNumber == null || !driverRows.some((r) => r.driverNumber === selectedDriverNumber)) {
      setSelectedDriverNumber(driverRows[0].driverNumber);
    }
  }, [driverRows, selectedDriverNumber]);

  const changeYear = (next: number) => {
    setYear(next);
    setMeetingKey(null);
    setSelectedSessionKey(null);
    setSelectedDriverNumber(null);
    setExpandedStintKey(null);
    setDriverSearch('');
    setCompoundFilter('ALL');
    setPitSearch('');
  };

  const changeMeeting = (key: number) => {
    setMeetingKey(key);
    setSelectedSessionKey(null);
    setSelectedDriverNumber(null);
    setExpandedStintKey(null);
    setDriverSearch('');
    setCompoundFilter('ALL');
    setPitSearch('');
  };

  const changeSession = (key: number) => {
    setSelectedSessionKey(key);
    setSelectedDriverNumber(null);
    setExpandedStintKey(null);
  };

  const stepMeeting = (delta: -1 | 1) => {
    if (activeMeetingIndex === -1) return;
    const next = meetings[activeMeetingIndex + delta];
    if (next) changeMeeting(next.meeting_key);
  };

  const status = useMemo(() => {
    if (meetingsQuery.isLoading || sessionsQuery.isLoading) return 'loading' as const;
    if (meetingsQuery.isError && !meetings.length) return 'error' as const;
    if (!effectiveMeetingKey) return 'empty' as const;
    if (sessionsQuery.isError && !sessions.length) return 'error' as const;
    if (raceSessions.length === 0) return 'empty' as const;
    if (sessionKey == null) return 'empty' as const;
    if (driversQuery.isError || stintsQuery.isError) return 'error' as const;
    if (driversQuery.isLoading || stintsQuery.isLoading) return 'loading' as const;
    if (driverRows.length === 0) return 'empty' as const;
    return 'ready' as const;
  }, [
    meetingsQuery.isLoading,
    meetingsQuery.isError,
    meetings.length,
    sessionsQuery.isLoading,
    sessionsQuery.isError,
    sessions.length,
    raceSessions.length,
    sessionKey,
    driversQuery.isError,
    stintsQuery.isError,
    driversQuery.isLoading,
    stintsQuery.isLoading,
    driverRows.length,
    effectiveMeetingKey,
  ]);

  const meetingsError = (meetingsQuery.error as TyreQueryError) ?? null;
  const sessionsError = (sessionsQuery.error as TyreQueryError) ?? null;
  const driversError = (driversQuery.error as TyreQueryError) ?? null;
  const stintsError = (stintsQuery.error as TyreQueryError) ?? null;
  const firstError = meetingsError || sessionsError || driversError || stintsError;

  const activeMeeting = meetings.find((m) => m.meeting_key === effectiveMeetingKey) ?? null;
  const tyreAllocation =
    year === 2026 && activeMeeting
      ? findTyreAllocation2026([
          activeMeeting.meeting_name,
          activeMeeting.meeting_official_name,
          activeMeeting.location,
          activeMeeting.country_name,
          activeMeeting.circuit_short_name,
        ])
      : null;

  const activeCalendarRace = useMemo(() => {
    if (!activeMeeting || !calendarQuery.data) return null;
    if (activeMeeting.meeting_key < 0) {
      const round = Math.abs(activeMeeting.meeting_key);
      return calendarQuery.data.find((r) => r.round === round) ?? null;
    }
    return calendarQuery.data.find((r) => calendarMatchesMeeting(r, activeMeeting)) ?? null;
  }, [activeMeeting, calendarQuery.data]);

  const isFutureMeeting = activeMeeting?.date_start
    ? new Date(activeMeeting.date_start).getTime() > Date.now()
    : false;

  const officialJolpicaRound = useMemo(() => {
    if (year === 2026 && activeCalendarRace) {
      if (activeCalendarRace.status === 'cancelled' || activeCalendarRace.status === 'next' || activeCalendarRace.status === 'upcoming') {
        return null;
      }
      if (typeof activeCalendarRace.officialRound === 'number') return activeCalendarRace.officialRound;
      // Official rounds skip cancelled events, so count the non-cancelled rounds up to this one.
      const officialCount = (calendarQuery.data ?? []).filter(
        (r) => r.round <= activeCalendarRace.round && r.status !== 'cancelled',
      ).length;
      return officialCount > 0 ? officialCount : null;
    }
    if (year !== 2026 && !isFutureMeeting && activeMeeting && !tyreIsPreSeasonTest(activeMeeting)) {
      // OpenF1 lists pre-season testing as a meeting. It has no Jolpica round, so leaving it in
      // the count shifted every race by one and showed the wrong race's pit stops.
      const racingMeetings = meetings.filter((m) => !tyreIsPreSeasonTest(m));
      const racingIndex = racingMeetings.findIndex((m) => m.meeting_key === activeMeeting.meeting_key);
      return racingIndex >= 0 ? racingIndex + 1 : null;
    }
    return null;
  }, [year, activeCalendarRace, calendarQuery.data, isFutureMeeting, activeMeeting, meetings]);

  const shouldFetchPitStops =
    status === 'empty' &&
    !isFutureMeeting &&
    tyreAllocation?.status !== 'cancelled' &&
    officialJolpicaRound != null;

  const pitStopsQuery = useQuery({
    queryKey: ['tyre', 'jolpica-pitstops', year, officialJolpicaRound, activeCalendarRace?.round ?? null, activeCalendarRace?.circuit ?? activeMeeting?.circuit_short_name ?? null],
    queryFn: () =>
      fetchJolpicaPitStops(
        year,
        officialJolpicaRound as number,
        activeCalendarRace?.round ?? null,
        activeCalendarRace?.circuit ?? activeMeeting?.circuit_short_name ?? null,
      ),
    enabled: shouldFetchPitStops,
    staleTime: 15 * 60 * 1000,
  });

  const pitStops = pitStopsQuery.data ?? [];
  const filteredPitStops = useMemo(() => {
    const q = pitSearch.trim().toLowerCase();
    if (!q) return pitStops;
    return pitStops.filter(
      (entry) =>
        entry.name.toLowerCase().includes(q) ||
        entry.code.toLowerCase().includes(q) ||
        entry.team.toLowerCase().includes(q),
    );
  }, [pitStops, pitSearch]);

  const fastestPitStop = useMemo(() => {
    let best: { driver: string; code: string; lap: number; durationSec: number; durationRaw: string } | null = null;
    for (const entry of pitStops) {
      for (const stop of entry.stops) {
        if (stop.durationSec == null) continue;
        if (!best || stop.durationSec < best.durationSec) {
          best = {
            driver: entry.name,
            code: entry.code,
            lap: stop.lap,
            durationSec: stop.durationSec,
            durationRaw: stop.durationRaw,
          };
        }
      }
    }
    return best;
  }, [pitStops]);

  const totalPitStopsCount = useMemo(
    () => pitStops.reduce((sum, item) => sum + item.stops.length, 0),
    [pitStops],
  );

  const filteredAllocations2026 = useMemo(() => {
    return TYRE_ALLOCATIONS_2026.filter((allocation) => {
      if (allocationTierFilter === 'all') return true;
      if (allocationTierFilter === 'hardest') return allocation.hard === 'C1';
      if (allocationTierFilter === 'balanced') return allocation.hard === 'C2';
      if (allocationTierFilter === 'softest') return allocation.hard === 'C3';
      return true;
    });
  }, [allocationTierFilter]);

  const jumpToAllocation = (allocationLabel: string, aliases: string[]) => {
    const match = meetings.find((m) => {
      const found = findTyreAllocation2026([
        m.meeting_name,
        m.meeting_official_name,
        m.location,
        m.country_name,
        m.circuit_short_name,
      ]);
      return found?.label === allocationLabel || aliases.some((a) => (m.meeting_name ?? '').toLowerCase().includes(a));
    });
    if (match) changeMeeting(match.meeting_key);
  };

  const latestDataMeetingKey = useMemo(() => tyreLatestMeetingWithSource(meetings, now), [meetings, now]);
  const canJumpToLatest = latestDataMeetingKey != null && latestDataMeetingKey !== effectiveMeetingKey;
  const latestDataMeeting = meetings.find((m) => m.meeting_key === latestDataMeetingKey) ?? null;

  const retryAll = () => {
    if (meetingsQuery.isError) meetingsQuery.refetch();
    if (sessionsQuery.isError && effectiveMeetingKey != null) sessionsQuery.refetch();
    if (driversQuery.isError && sessionKey != null) driversQuery.refetch();
    if (stintsQuery.isError && sessionKey != null) stintsQuery.refetch();
  };

  const compoundLegend = usedCompounds.map((c) => ({
    key: c,
    meta: COMPOUND_META[c],
  }));

  const hasTimeline = timelineMaxLap > 0;

  return (
    <div className="min-w-0 max-w-full space-y-6 overflow-x-clip pb-16">
      <PageHeader
        title="Tyre Strategy"
        subtitle="Pirelli compound allocations, stint timelines, and official race pit-stop telemetry."
        icon={TrendingUp}
        actions={
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
            {YEARS.map((y) => (
              <button
                key={y}
                type="button"
                onClick={() => changeYear(y)}
                aria-pressed={year === y}
                className={clsx(
                  'min-h-11 rounded-lg border px-3.5 py-2 font-f1 text-sm font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red sm:px-4',
                  year === y
                    ? 'border-f1-red bg-f1-red text-white'
                    : 'border-gray-700 bg-muted text-gray-300 hover:border-gray-500 hover:text-white',
                )}
              >
                {y}
              </button>
            ))}
          </div>
        }
      />

      {openF1LiveLocked && (
        <div
          role="status"
          className="flex min-w-0 items-start gap-2.5 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3.5 py-3 text-xs leading-relaxed text-amber-100"
        >
          <CircleDot className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <p className="min-w-0 break-words">
            OpenF1 live session restriction active: compound telemetry feed pauses during live track sessions. Showing verified local stints and official Jolpica pit-stop stint windows where available.
          </p>
        </div>
      )}

      {/* Quick Race Selector */}
      <section className="tyre-event-selector min-w-0 overflow-hidden rounded-2xl border border-gray-700/60 bg-gradient-to-br from-muted/70 via-muted/40 to-surface p-4 shadow-lg sm:p-5">
        <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(280px,0.75fr)] lg:items-end">
          <div className="min-w-0">
            <div className="mb-3 flex min-w-0 flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-f1-red/15 text-f1-red">
                  <Flag className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs uppercase tracking-[0.2em] text-f1-red">Race selector</p>
                  <h2 className="truncate font-f1 text-base font-bold text-white">Choose a Grand Prix</h2>
                </div>
              </div>
              {meetings.length > 0 && activeMeetingIndex >= 0 && (
                <span className="shrink-0 font-mono text-xs text-gray-400 tabular-nums">
                  Event {activeMeetingIndex + 1} / {meetings.length}
                </span>
              )}
            </div>

            <label htmlFor="tyre-meeting-select" className="mb-2 block text-xs font-semibold text-gray-400">
              Season {year} · Grand Prix
            </label>
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                onClick={() => stepMeeting(-1)}
                disabled={activeMeetingIndex <= 0}
                aria-label="Previous Grand Prix"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-gray-700 bg-surface text-gray-200 transition hover:border-gray-500 hover:text-white disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>

              <select
                id="tyre-meeting-select"
                value={effectiveMeetingKey ?? ''}
                onChange={(event) => changeMeeting(Number(event.target.value))}
                disabled={meetings.length === 0}
                className="h-11 w-full min-w-0 max-w-full flex-1 truncate rounded-xl border border-gray-700 bg-surface px-3 text-sm font-semibold text-white outline-none transition focus:border-f1-red focus:ring-2 focus:ring-f1-red/20 disabled:opacity-50 sm:px-4"
              >
                {meetings.length === 0 && <option value="">No events available</option>}
                {meetings.map((m, idx) => (
                  <option key={m.meeting_key} value={m.meeting_key}>
                    {String(idx + 1).padStart(2, '0')} · {m.meeting_name ?? m.meeting_official_name ?? m.country_name ?? `Meeting ${m.meeting_key}`} ({formatSessionDate(m.date_start)})
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => stepMeeting(1)}
                disabled={activeMeetingIndex === -1 || activeMeetingIndex >= meetings.length - 1}
                aria-label="Next Grand Prix"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-gray-700 bg-surface text-gray-200 transition hover:border-gray-500 hover:text-white disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3">
            <div className="min-w-0 rounded-xl border border-gray-700/60 bg-black/20 p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">Location</p>
              <p className="mt-1 truncate text-sm font-semibold text-white" title={activeMeeting?.location ?? ''}>
                {activeMeeting?.location ?? '—'}
              </p>
            </div>
            <div className="min-w-0 rounded-xl border border-gray-700/60 bg-black/20 p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">Country</p>
              <div className="mt-1 flex min-w-0 items-center gap-2">
                <FlagImage country={activeMeeting?.country_name} decorative className="h-3.5 w-5 shrink-0 rounded-[2px] object-cover" />
                <p className="truncate text-sm font-semibold text-white" title={activeMeeting?.country_name ?? ''}>
                  {activeMeeting?.country_name ?? '—'}
                </p>
              </div>
            </div>
            <div className="col-span-2 min-w-0 rounded-xl border border-gray-700/60 bg-black/20 p-3 sm:col-span-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">Weekend date</p>
              <p className="mt-1 truncate text-sm font-semibold text-white tabular-nums">
                {formatSessionDate(activeMeeting?.date_start ?? null)}
              </p>
            </div>
          </div>
        </div>

        {activeSession && (
          <div className="mt-4 flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-f1-red/20 bg-f1-red/[0.04] px-3 py-2.5">
            <span className="text-xs font-bold uppercase tracking-wider text-gray-400">Selected session</span>
            <span className="text-sm font-semibold text-white">
              {activeSession.session_name ?? activeSession.session_type ?? 'Race session'}
            </span>
            {activeSession.date_start && (
              <span className="text-xs text-gray-400 tabular-nums">{formatSessionDate(activeSession.date_start)}</span>
            )}
          </div>
        )}

        {raceSessions.length > 1 && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-gray-700/60 pt-4">
            <p className="text-xs font-bold uppercase tracking-wider text-gray-300">Session format</p>
            <div className="flex flex-wrap gap-2">
              {raceSessions.map((s) => {
                const isActive = s.session_key === sessionKey;
                return (
                  <button
                    key={s.session_key}
                    type="button"
                    onClick={() => changeSession(s.session_key)}
                    aria-pressed={isActive}
                    className={clsx(
                      'min-h-9 rounded-lg border px-3 py-1.5 text-xs font-semibold uppercase tracking-wide transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red',
                      isActive
                        ? 'border-f1-red bg-f1-red text-white'
                        : 'border-gray-700/60 bg-surface text-gray-300 hover:border-gray-500 hover:text-white',
                    )}
                  >
                    {s.session_name ?? `Session ${s.session_key}`}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* 2026 Pirelli Nominations Card */}
      {year === 2026 && tyreAllocation && (
        <section
          className="min-w-0 overflow-hidden rounded-2xl border border-gray-700/60 bg-gradient-to-br from-muted/70 via-muted/40 to-surface p-4 shadow-lg shadow-black/10 sm:p-5"
          aria-label="Official race tyre allocation"
        >
          <div className="mb-4 flex min-w-0 flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-f1-red/15 text-f1-red">
                <Layers className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-f1-red">
                  2026 Pirelli allocation
                </p>
                <h2 className="mt-1 break-words font-f1 text-base font-bold text-white">{tyreAllocation.label}</h2>
                <p className="mt-1 text-xs text-gray-400">Official weekend dry nominations · Hard / Medium / Soft</p>
              </div>
            </div>
            <a
              href={tyreAllocation.source}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-9 shrink-0 items-center rounded-lg border border-gray-700 bg-surface/80 px-3 py-1.5 text-xs font-semibold text-gray-300 transition hover:border-f1-red/60 hover:text-white"
            >
              Pirelli press ↗
            </a>
          </div>

          {tyreAllocation.status === 'cancelled' ? (
            <div className="rounded-xl border border-amber-400/25 bg-amber-400/10 p-4 text-sm text-amber-100">
              This Grand Prix was cancelled, so no race tyre usage was recorded.
            </div>
          ) : tyreAllocation.status === 'pending' ? (
            <div className="rounded-xl border border-sky-400/25 bg-sky-400/10 p-4 text-sm text-sky-100">
              Pirelli has not published this event’s dry-compound nomination yet.
            </div>
          ) : (
            <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3">
              {[
                {
                  key: 'hard',
                  name: 'Hard',
                  hex: '#f8fafc',
                  bar: 'bg-white',
                  text: 'text-white',
                  description: 'High durability · lowest thermal degradation',
                },
                {
                  key: 'medium',
                  name: 'Medium',
                  hex: '#facc15',
                  bar: 'bg-yellow-400',
                  text: 'text-yellow-300',
                  description: 'Balanced pace, warm-up and stint length',
                },
                {
                  key: 'soft',
                  name: 'Soft',
                  hex: '#ef4444',
                  bar: 'bg-red-500',
                  text: 'text-red-400',
                  description: 'Peak traction · highest mechanical grip',
                },
              ].map((item) => {
                const compound = tyreAllocation[item.key as 'hard' | 'medium' | 'soft'] ?? '—';
                return (
                  <div
                    key={item.key}
                    className="group relative min-w-0 overflow-hidden rounded-xl border border-gray-700/70 bg-surface/90 p-4 transition hover:border-gray-500"
                  >
                    <span className={clsx('absolute inset-x-0 top-0 h-1', item.bar)} />
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <span className="text-xs font-bold uppercase tracking-widest text-gray-400">
                          {item.name}
                        </span>
                        <p className={clsx('mt-1 font-f1 text-3xl font-black tracking-tight', item.text)}>
                          {compound}
                        </p>
                      </div>
                      <TyreRingBadge colorHex={item.hex} code={compound} />
                    </div>
                    <p className="mt-2 text-xs text-gray-400">{item.description}</p>
                  </div>
                );
              })}
            </div>
          )}

          <p className="mt-4 border-t border-gray-700/50 pt-3 text-[11px] leading-relaxed text-gray-500">
            Official 2026 Pirelli dry-compound range spans C1 (hardest) to C5 (softest). Nominations indicate compounds supplied for the race weekend.
          </p>
        </section>
      )}

      {/* Interactive 2026 Season Tyre Nominations Overview */}
      {year === 2026 && (
        <details className="group min-w-0 overflow-hidden rounded-xl border border-gray-700/60 bg-muted/30">
          <summary className="flex min-w-0 cursor-pointer list-none flex-wrap items-center justify-between gap-3 px-4 py-4 transition hover:bg-white/[0.025] sm:px-5">
            <span className="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-f1-red/15 text-f1-red">
                <BarChart3 className="h-4 w-4" />
              </span>
              <span className="min-w-0">
                <span className="block break-words font-f1 text-sm font-bold text-white">
                  2026 season tyre allocations ({TYRE_ALLOCATIONS_2026.filter((a) => a.status === 'confirmed').length}/23 active confirmed)
                </span>
                <span className="mt-0.5 block text-xs text-gray-400">
                  Tap any Grand Prix card to inspect its weekend strategy and pit telemetry
                </span>
              </span>
            </span>
            <span className="inline-flex min-h-9 shrink-0 items-center rounded-lg border border-gray-700 px-3 py-1.5 text-xs font-semibold text-gray-300 group-open:text-white">
              Browse all slots <span className="ml-1 inline-block transition-transform group-open:rotate-180">⌄</span>
            </span>
          </summary>

          <div className="min-w-0 border-t border-gray-700/60 p-3 sm:p-4">
            <div className="mb-3 flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'All 25 slots' },
                  { id: 'hardest', label: 'Hardest (C1–C3)' },
                  { id: 'balanced', label: 'Balanced (C2–C4)' },
                  { id: 'softest', label: 'Softest (C3–C5)' },
                ] as const
              ).map((tier) => (
                <button
                  key={tier.id}
                  type="button"
                  onClick={() => setAllocationTierFilter(tier.id)}
                  aria-pressed={allocationTierFilter === tier.id}
                  className={clsx(
                    'min-h-10 rounded-lg border px-3 py-1.5 text-xs font-semibold transition',
                    allocationTierFilter === tier.id
                      ? 'border-f1-red bg-f1-red/15 text-white'
                      : 'border-gray-700/60 bg-surface text-gray-400 hover:border-gray-500 hover:text-gray-200',
                  )}
                >
                  {tier.label}
                </button>
              ))}
            </div>

            <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {filteredAllocations2026.map((allocation) => {
                const slotNum = TYRE_ALLOCATIONS_2026.findIndex((a) => a.id === allocation.id) + 1;
                const isSelected = tyreAllocation?.id === allocation.id;
                return (
                  <button
                    key={allocation.id}
                    type="button"
                    onClick={() => jumpToAllocation(allocation.label, allocation.aliases)}
                    className={clsx(
                      'min-w-0 rounded-xl border p-3 text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red',
                      isSelected
                        ? 'border-f1-red bg-f1-red/[0.08]'
                        : 'border-gray-700/60 bg-surface/80 hover:border-gray-500 hover:bg-surface',
                    )}
                  >
                    <div className="mb-3 flex min-w-0 items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white/[0.06] font-mono text-[10px] font-bold text-gray-300 tabular-nums">
                          {String(slotNum).padStart(2, '0')}
                        </span>
                        <h3 className="truncate text-xs font-bold leading-5 text-white">{allocation.label}</h3>
                      </div>
                      <span
                        className={clsx(
                          'shrink-0 font-mono text-[10px] font-bold uppercase',
                          allocation.status === 'confirmed'
                            ? 'text-emerald-400'
                            : allocation.status === 'cancelled'
                              ? 'text-amber-300'
                              : 'text-sky-300',
                        )}
                      >
                        {allocation.status === 'confirmed'
                          ? 'Confirmed'
                          : allocation.status === 'cancelled'
                            ? 'Cancelled'
                            : 'Pending'}
                      </span>
                    </div>
                    {allocation.status === 'confirmed' ? (
                      <div className="grid grid-cols-3 gap-1.5">
                        {[
                          { name: 'HARD', value: allocation.hard, colour: 'border-white/20 text-white' },
                          { name: 'MED', value: allocation.medium, colour: 'border-yellow-400/25 text-yellow-300' },
                          { name: 'SOFT', value: allocation.soft, colour: 'border-red-500/25 text-red-300' },
                        ].map((compound) => (
                          <div
                            key={compound.name}
                            className={clsx('rounded-lg border bg-black/20 px-2 py-1.5 text-center', compound.colour)}
                          >
                            <p className="text-[9px] font-bold tracking-wider opacity-70">{compound.name}</p>
                            <p className="mt-0.5 font-mono text-sm font-black">{compound.value}</p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="rounded-lg bg-black/20 px-3 py-2 text-xs leading-5 text-gray-400">
                        {allocation.status === 'cancelled'
                          ? 'Event cancelled — no tyre allocation.'
                          : 'Pirelli nomination not published yet.'}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </details>
      )}

      {/* Loading / Error / Pit-Stop Fallback when Stints Unavailable */}
      {(status === 'loading' || status === 'error') && (
        <section className="rounded-xl border border-gray-700/50 bg-muted/40 p-6 text-center sm:p-10">
          {status === 'loading' && (
            <PageLoader message="Loading local race calendar and verified tyre records" />
          )}
          {status === 'error' && (
            <ErrorState
              title="Could not load tyre data"
              message={`${firstError?.message ?? 'OpenF1 request failed'}${firstError?.status ? ` (HTTP ${firstError.status})` : ''}`}
              onRetry={retryAll}
              className="mx-auto max-w-md"
            />
          )}
        </section>
      )}

      {status === 'empty' && (
        <>
          {shouldFetchPitStops && pitStopsQuery.isLoading && (
            <section className="rounded-xl border border-gray-700/50 bg-muted/40 p-6 text-center sm:p-10">
              <PageLoader message="Fetching official pit-stop timing from Jolpica F1 API..." />
            </section>
          )}

          {shouldFetchPitStops && !pitStopsQuery.isLoading && pitStops.length > 0 && (
            <section className="min-w-0 space-y-4 overflow-hidden rounded-2xl border border-gray-700/60 bg-muted/40 p-4 sm:p-5">
              <div className="flex min-w-0 flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300">
                    <Wrench className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-400">
                      Jolpica F1 API · Official Stint Windows &amp; Pit Telemetry
                    </p>
                    <h2 className="mt-0.5 break-words font-f1 text-base font-bold text-white">
                      {activeMeeting?.meeting_name ?? 'Grand Prix'} — Pit Stop &amp; Stint Windows
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-gray-400">
                      Reconstructed stint lap periods and pit-lane stop times from official race timing.
                      {year === 2026 && tyreAllocation?.status === 'confirmed'
                        ? ` Dry compounds available this weekend: Hard ${tyreAllocation.hard}, Medium ${tyreAllocation.medium}, Soft ${tyreAllocation.soft}.`
                        : ' OpenF1 per-stint compound labels are currently unavailable for this round.'}
                    </p>
                  </div>
                </div>

                <div className="grid min-w-0 grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-3">
                  <div className="min-w-0 rounded-xl border border-gray-700/60 bg-surface px-3.5 py-2">
                    <p className="text-[10px] uppercase tracking-wider text-gray-400">Total pit stops</p>
                    <p className="font-f1 text-lg font-black text-white tabular-nums">{totalPitStopsCount}</p>
                  </div>
                  {fastestPitStop && (
                    <div className="min-w-0 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2">
                      <p className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-emerald-300">
                        <Timer className="h-3 w-3 shrink-0" /> Shortest stop
                      </p>
                      <p className="truncate font-mono text-sm font-black text-white tabular-nums">
                        {fastestPitStop.code} · {fastestPitStop.durationRaw}s <span className="text-xs font-normal text-emerald-200">(L{fastestPitStop.lap})</span>
                      </p>
                    </div>
                  )}
                </div>
              </div>

              <div className="relative w-full min-w-0 sm:max-w-xs">
                <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <Input
                  aria-label="Filter drivers in pit stop table"
                  placeholder="Filter driver or team..."
                  value={pitSearch}
                  onChange={(e) => setPitSearch(e.target.value)}
                  className="h-11 w-full border-gray-700 bg-surface pr-9 text-sm text-white placeholder:text-gray-400"
                />
              </div>

              <div className="space-y-2.5">
                {filteredPitStops.map((driver) => {
                  const teamColor = getTeamColor2026(driver.team);
                  const maxDriverLap =
                    driver.totalLaps ??
                    driver.stints.reduce((acc, s) => Math.max(acc, s.lapEnd ?? s.lapStart), 1);
                  return (
                    <div
                      key={driver.driverId}
                      className="min-w-0 space-y-2.5 rounded-xl border border-gray-700/50 bg-surface/85 p-3.5"
                    >
                      <div className="flex min-w-0 items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className="h-8 w-1.5 shrink-0 rounded-full"
                            style={{ backgroundColor: teamColor }}
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              {driver.position != null && (
                                <span className="font-mono text-xs font-bold text-gray-400 tabular-nums">
                                  P{driver.position}
                                </span>
                              )}
                              <span className="font-mono text-xs font-bold text-gray-200">{driver.code}</span>
                              <span className="truncate text-sm font-bold text-white">{driver.name}</span>
                            </div>
                            <p className="truncate text-xs text-gray-400">{driver.team}</p>
                          </div>
                        </div>

                        <div className="shrink-0 text-right font-mono text-xs tabular-nums">
                          <span className="block font-bold text-white">
                            {driver.stints.length} {driver.stints.length === 1 ? 'stint' : 'stints'}
                          </span>
                          <span className="text-[11px] text-gray-400">
                            {driver.stops.length} {driver.stops.length === 1 ? 'stop' : 'stops'}
                            {driver.totalLaps ? ` · ${driver.totalLaps}L` : ''}
                          </span>
                        </div>
                      </div>

                      {maxDriverLap > 1 && driver.stints.length > 0 && (
                        <div className="flex h-6 w-full min-w-0 gap-1 overflow-hidden rounded-lg bg-black/25 p-0.5">
                          {driver.stints.map((stint) => {
                            const spanLaps = stint.laps ?? Math.max(1, Math.round(maxDriverLap / driver.stints.length));
                            const pct = Math.max(8, (spanLaps / maxDriverLap) * 100);
                            return (
                              <div
                                key={`${driver.driverId}-bar-${stint.stintNumber}`}
                                style={{ width: `${pct}%` }}
                                title={`Stint ${stint.stintNumber}: Laps ${stint.lapStart}${stint.lapEnd != null ? `-${stint.lapEnd}` : '+'}`}
                                className="flex min-w-0 items-center justify-center rounded-md border border-slate-500/40 bg-slate-700/50 px-1 font-mono text-[10px] font-bold text-slate-100 tabular-nums"
                              >
                                <span className="truncate">
                                  S{stint.stintNumber} · L{stint.lapStart}–{stint.lapEnd ?? '?'}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-1.5">
                        {driver.stints.map((stint) => (
                          <React.Fragment key={`${driver.driverId}-chip-${stint.stintNumber}`}>
                            <span className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-slate-600/70 bg-slate-800/70 px-2.5 py-1 font-mono text-[11px] text-slate-200 tabular-nums">
                              <span className="font-bold text-white">S{stint.stintNumber}</span>
                              <span>
                                L{stint.lapStart}
                                {stint.lapEnd != null ? `–${stint.lapEnd}` : '+'}
                              </span>
                              {stint.laps != null && (
                                <span className="text-slate-400">({stint.laps}L)</span>
                              )}
                            </span>
                            {stint.pitLapAfter != null && (
                              <span className="inline-flex items-center gap-1 rounded-lg border border-f1-red/30 bg-f1-red/10 px-2 py-1 font-mono text-[11px] text-gray-200 tabular-nums">
                                <Clock className="h-3 w-3 text-f1-red" />
                                <span>Pit L{stint.pitLapAfter}</span>
                                {stint.pitDurationRaw && (
                                  <span className="font-bold text-white">{stint.pitDurationRaw}s</span>
                                )}
                              </span>
                            )}
                          </React.Fragment>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              <p className="text-[11px] leading-relaxed text-gray-500">
                Source: Jolpica-Ergast F1 API pit-stop timing (`/{year}/{officialJolpicaRound}/pitstops.json`). Exact per-stint compound labels (Soft/Medium/Hard) are omitted rather than guessed when OpenF1 session compound data is restricted or unpublished.
              </p>
            </section>
          )}

          {(!shouldFetchPitStops || (!pitStopsQuery.isLoading && pitStops.length === 0)) && (
            <section aria-live="polite">
              <EmptyState
                icon={Flag}
                title={
                  tyreAllocation?.status === 'cancelled'
                    ? 'Grand Prix cancelled'
                    : isFutureMeeting
                      ? 'This race has not run yet'
                      : 'No stint or pit-stop telemetry available yet'
                }
                message={
                  tyreAllocation?.status === 'cancelled'
                    ? 'No race stints or pit stops took place because this round was cancelled.'
                    : isFutureMeeting
                      ? 'Tyre strategy and pit-stop records become available once the race weekend is complete.'
                      : 'Neither OpenF1 tyre compound stints nor Jolpica pit-stop records are available for this session right now. No data was guessed.'
                }
                className="mx-auto max-w-xl py-12"
                action={
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {canJumpToLatest && latestDataMeeting && (
                      <button
                        type="button"
                        onClick={() => changeMeeting(latestDataMeeting.meeting_key)}
                        className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-f1-red px-4 text-sm font-bold text-white transition hover:bg-red-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                      >
                        <Flag className="h-4 w-4" aria-hidden="true" />
                        Latest race with data: {latestDataMeeting.meeting_name ?? 'Grand Prix'}
                      </button>
                    )}
                    {activeMeetingIndex > 0 && (
                      <button
                        type="button"
                        onClick={() => stepMeeting(-1)}
                        className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-gray-600/70 px-4 text-sm font-semibold text-gray-200 transition hover:bg-white/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
                      >
                        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                        Previous Grand Prix
                      </button>
                    )}
                  </div>
                }
              />
            </section>
          )}
        </>
      )}

      {/* Compound Summary & Stint Timeline when OpenF1/Local Stint Data Exists */}
      {status === 'ready' && (
        <section className="min-w-0 overflow-hidden rounded-xl border border-gray-700/50 bg-muted/40 p-4 sm:p-5">
          <div className="mb-4 flex min-w-0 flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <BarChart3 className="h-4 w-4 shrink-0 text-f1-red" />
              <div className="min-w-0">
                <h2 className="font-f1 text-sm font-bold uppercase tracking-widest text-white">Race compound usage</h2>
                <p className="mt-1 text-xs text-gray-400">Verified stint segments and laps recorded for this race</p>
              </div>
            </div>
            <div className="flex gap-5 text-left sm:text-right">
              <div>
                <p className="font-f1 text-lg font-bold text-white tabular-nums">{verifiedStintCount}</p>
                <p className="text-[10px] uppercase tracking-wider text-gray-400">Verified stints</p>
              </div>
              <div>
                <p className="font-f1 text-lg font-bold text-white tabular-nums">{totalVerifiedLaps}</p>
                <p className="text-[10px] uppercase tracking-wider text-gray-400">Verified laps</p>
              </div>
            </div>
          </div>

          {compoundStats.length > 0 ? (
            <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
              {compoundStats.map(({ key, meta, stints, laps }) => {
                const share = totalVerifiedLaps > 0 ? Math.round((laps / totalVerifiedLaps) * 100) : 0;
                const activeFilter = compoundFilter === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setCompoundFilter(activeFilter ? 'ALL' : key)}
                    aria-pressed={activeFilter}
                    className={clsx(
                      'min-w-0 rounded-xl border p-3 text-left transition',
                      activeFilter
                        ? 'border-f1-red bg-f1-red/10'
                        : 'border-gray-700/60 bg-surface/80 hover:border-gray-500',
                    )}
                  >
                    <div className="mb-3 flex items-center gap-2">
                      <span className={clsx('h-3 w-3 shrink-0 rounded-full ring-2', meta.solid, meta.ring)} />
                      <span className="truncate text-sm font-bold text-white">{meta.label}</span>
                      <span className="ml-auto font-mono text-xs text-gray-400 tabular-nums">{share}%</span>
                    </div>
                    <div className="mb-2 h-2 overflow-hidden rounded-full bg-gray-800">
                      <div className={clsx('h-full rounded-full transition-all', meta.solid)} style={{ width: `${share}%` }} />
                    </div>
                    <div className="flex items-center justify-between text-xs text-gray-400 tabular-nums">
                      <span>{stints} stints</span>
                      <span>{laps} laps</span>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="rounded-lg border border-gray-700/60 bg-surface p-4 text-sm text-gray-400">
              No verified tyre compound records are available for this session yet.
            </p>
          )}

          {omittedStintCount > 0 && (
            <p className="mt-4 flex items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-xs leading-relaxed text-amber-100/80">
              <CircleDot className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <span>
                {omittedStintCount} stint segments show confirmed lap ranges whose tyre compound label was not published by the timing feed (marked Unconfirmed instead of guessed).
              </span>
            </p>
          )}
        </section>
      )}

      {status === 'ready' && hasTimeline && (
        <section className="min-w-0 overflow-hidden rounded-xl border border-gray-700/50 bg-muted/40 p-4 sm:p-5">
          <div className="mb-4 flex min-w-0 flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <p className="text-xs uppercase tracking-widest text-gray-400">Stint timeline &amp; tyres per driver</p>
              <p className="break-words font-f1 text-sm font-bold text-white">
                {activeMeeting?.meeting_official_name ?? activeMeeting?.meeting_name ?? 'Race'} · {filteredDriverRows.length} drivers · {timelineMaxLap} laps
              </p>
            </div>

            <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
              <div className="relative w-full min-w-0 sm:w-56">
                <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <Input
                  aria-label="Filter drivers in stint timeline"
                  placeholder="Search driver or team..."
                  value={driverSearch}
                  onChange={(e) => setDriverSearch(e.target.value)}
                  className="h-10 w-full border-gray-700 bg-surface pr-9 text-xs text-white placeholder:text-gray-400 sm:h-9"
                />
              </div>

              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCompoundFilter('ALL')}
                  aria-pressed={compoundFilter === 'ALL'}
                  className={clsx(
                    'min-h-10 rounded-lg border px-2.5 text-xs font-semibold transition sm:min-h-9',
                    compoundFilter === 'ALL'
                      ? 'border-f1-red bg-f1-red text-white'
                      : 'border-gray-700 bg-surface text-gray-300 hover:border-gray-500',
                  )}
                >
                  All
                </button>
                {compoundLegend.map(({ key, meta }) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setCompoundFilter(compoundFilter === key ? 'ALL' : key)}
                    aria-pressed={compoundFilter === key}
                    className={clsx(
                      'inline-flex min-h-10 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition sm:min-h-9',
                      compoundFilter === key ? meta.chip : 'border-gray-700 bg-surface text-gray-300 hover:border-gray-500',
                    )}
                  >
                    <span className={clsx('h-2.5 w-2.5 shrink-0 rounded-full', meta.solid)} />
                    {meta.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Mobile Driver Stint Cards (fit 375px with zero overflow, showing compounds & lap periods) */}
          <div className="space-y-2.5 md:hidden">
            {filteredDriverRows.map((row) => {
              const isSelected = row.driverNumber === selectedDriverNumber;
              return (
                <button
                  key={`mobile-${row.driverNumber}`}
                  type="button"
                  onClick={() => setSelectedDriverNumber(isSelected ? null : row.driverNumber)}
                  aria-pressed={isSelected}
                  className={clsx(
                    'block w-full min-w-0 rounded-xl border p-3 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red',
                    isSelected
                      ? 'border-f1-red bg-f1-red/[0.08]'
                      : 'border-gray-700/60 bg-surface/85 hover:border-gray-600',
                  )}
                >
                  <div className="flex min-w-0 items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-7 w-1.5 shrink-0 rounded-full"
                        style={teamColorStyle(row.teamColour) || { backgroundColor: '#4b5563' }}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-xs font-black text-white">{row.acronym}</span>
                          <span className="truncate text-sm font-bold text-white">{row.name}</span>
                        </div>
                        <p className="truncate text-[11px] text-gray-400">{row.team}</p>
                      </div>
                    </div>
                    <div className="shrink-0 text-right font-mono text-[11px] text-gray-400 tabular-nums">
                      <span className="block font-bold text-gray-200">{row.totalStints}S · {row.maxLap}L</span>
                      {row.pitLaps.length > 0 && (
                        <span>{row.pitLaps.length} {row.pitLaps.length === 1 ? 'pit' : 'pits'}</span>
                      )}
                    </div>
                  </div>

                  {/* Proportional full-width stint bar */}
                  <div className="relative mt-2.5 h-6 w-full overflow-hidden rounded-md bg-black/30">
                    {row.stints.map((stint) => {
                      const start = Math.max(stint.lapStart - 1, 0);
                      const endLap = stint.lapEnd ?? row.maxLap;
                      const width = Math.max(endLap - start, 1);
                      const widthPct = timelineMaxLap > 0 ? (width / timelineMaxLap) * 100 : 0;
                      const meta = COMPOUND_META[stint.compoundKey];
                      const dimmed = compoundFilter !== 'ALL' && stint.compoundKey !== compoundFilter;
                      return (
                        <span
                          key={`mbar-${stint.key}`}
                          className={clsx(
                            'absolute inset-y-[2px] flex items-center justify-center overflow-hidden rounded px-1 text-[10px] font-black ring-1 ring-inset ring-black/30',
                            meta.solid,
                            meta.barText,
                            stint.compoundKey === 'UNKNOWN' && 'border border-dashed border-slate-400/50',
                            dimmed && 'opacity-20',
                          )}
                          style={{
                            left: `${(start / timelineMaxLap) * 100}%`,
                            width: `max(10px, calc(${widthPct}% - 2px))`,
                          }}
                        >
                          {widthPct >= 9 && (
                            <span className="truncate font-mono tabular-nums">{meta.short}</span>
                          )}
                        </span>
                      );
                    })}
                  </div>

                  {/* Compound + lap period sequence */}
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {row.stints.map((stint, idx) => {
                      const meta = COMPOUND_META[stint.compoundKey];
                      const dimmed = compoundFilter !== 'ALL' && stint.compoundKey !== compoundFilter;
                      const pitAfter = idx < row.stints.length - 1 ? stint.lapEnd : null;
                      return (
                        <React.Fragment key={`mchip-${stint.key}`}>
                          <span
                            className={clsx(
                              'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums',
                              meta.chip,
                              dimmed && 'opacity-30',
                            )}
                          >
                            <span
                              className={clsx(
                                'inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-black',
                                meta.badge,
                              )}
                            >
                              {meta.short}
                            </span>
                            <span>{meta.label}</span>
                            <span className="opacity-90">
                              L{stint.lapStart}–{stint.lapEnd ?? '?'}
                            </span>
                            {stint.lapCount > 0 && (
                              <span className="opacity-75">({stint.lapCount}L)</span>
                            )}
                          </span>
                          {pitAfter != null && (
                            <span className="font-mono text-[10px] font-bold text-gray-400 tabular-nums">
                              → Pit L{pitAfter}
                            </span>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </div>
                </button>
              );
            })}

            {filteredDriverRows.length === 0 && (
              <p className="py-6 text-center text-sm text-gray-400">No drivers match the current filter.</p>
            )}
          </div>

          {/* Desktop Proportional Stint Timeline + Tyre Period Sequence */}
          <div className="hidden overflow-x-auto md:block">
            <div className="min-w-[680px] space-y-2">
              {filteredDriverRows.map((row) => {
                const isSelected = row.driverNumber === selectedDriverNumber;
                return (
                  <button
                    key={row.driverNumber}
                    type="button"
                    onClick={() => setSelectedDriverNumber(isSelected ? null : row.driverNumber)}
                    aria-pressed={isSelected}
                    className={clsx(
                      'grid w-full grid-cols-[175px_1fr] items-start gap-3 rounded-xl border px-3 py-2 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red',
                      isSelected
                        ? 'border-f1-red/60 bg-f1-red/5'
                        : 'border-transparent hover:border-gray-700/70 hover:bg-white/[0.03]',
                    )}
                  >
                    <span className="min-w-0 pt-0.5">
                      <span className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={teamColorStyle(row.teamColour)}
                        />
                        <span className="truncate font-mono text-xs font-bold text-white">{row.acronym}</span>
                        <span className="ml-auto font-mono text-[10px] text-gray-400 tabular-nums">
                          {row.totalStints}S{row.pitLaps.length > 0 ? ` · ${row.pitLaps.length}P` : ''}
                        </span>
                      </span>
                      <span className="block truncate text-xs text-gray-400">{row.name}</span>
                    </span>

                    <span className="min-w-0 space-y-1.5">
                      <span className="relative block h-7 rounded bg-black/25">
                        {timelineTicks.slice(0, -1).map((lap) => (
                          <span
                            key={`grid-${lap}`}
                            aria-hidden="true"
                            className="absolute inset-y-0 w-px bg-white/[0.07]"
                            style={{ left: `${(lap / timelineMaxLap) * 100}%` }}
                          />
                        ))}
                        {row.stints.map((stint) => {
                          const start = stint.lapStart != null ? Math.max(stint.lapStart - 1, 0) : null;
                          const width = stint.lapEnd != null && start != null ? Math.max(stint.lapEnd - start, 1) : null;
                          const meta = COMPOUND_META[stint.compoundKey];
                          if (start == null) return null;
                          const widthPct = width != null ? (width / timelineMaxLap) * 100 : 0;
                          const dimmed = compoundFilter !== 'ALL' && stint.compoundKey !== compoundFilter;
                          return (
                            <span
                              key={stint.key}
                              title={`Stint ${stint.stintNumber} - ${meta.label}${stint.ageAtStart != null ? ` - age ${stint.ageAtStart} at start` : ''}${stint.lapEnd != null ? ` - laps ${stint.lapStart}-${stint.lapEnd}` : ` from lap ${stint.lapStart}`}`}
                              className={clsx(
                                'absolute inset-y-[3px] flex items-center justify-center overflow-hidden rounded-md px-1 text-[10px] font-black ring-1 ring-inset ring-black/30 transition-opacity',
                                meta.solid,
                                meta.barText,
                                stint.compoundKey === 'UNKNOWN' && 'border border-dashed border-slate-400/50',
                                stint.lapEnd == null &&
                                  'opacity-70 [background-image:repeating-linear-gradient(45deg,rgba(0,0,0,0.3)_0_6px,transparent_6px_12px)]',
                                dimmed && 'opacity-20',
                                isSelected && 'ring-2 ring-white/80',
                              )}
                              style={{
                                left: `${(start / timelineMaxLap) * 100}%`,
                                width: width != null ? `max(8px, calc(${widthPct}% - 2px))` : '40px',
                              }}
                            >
                              {widthPct >= 5.5 && (
                                <span className="truncate font-mono tabular-nums">
                                  {meta.short}
                                  {widthPct >= 11 && stint.lapCount > 0 ? ` · ${stint.lapCount}L` : ''}
                                </span>
                              )}
                            </span>
                          );
                        })}
                      </span>

                      <span className="flex flex-wrap items-center gap-1.5">
                        {row.stints.map((stint, idx) => {
                          const meta = COMPOUND_META[stint.compoundKey];
                          const dimmed = compoundFilter !== 'ALL' && stint.compoundKey !== compoundFilter;
                          const pitAfter = idx < row.stints.length - 1 ? stint.lapEnd : null;
                          return (
                            <React.Fragment key={`dchip-${stint.key}`}>
                              <span
                                className={clsx(
                                  'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums',
                                  meta.chip,
                                  dimmed && 'opacity-25',
                                )}
                              >
                                <span
                                  className={clsx(
                                    'inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full text-[8px] font-black',
                                    meta.badge,
                                  )}
                                >
                                  {meta.short}
                                </span>
                                <span>{meta.label}</span>
                                <span className="opacity-90">
                                  L{stint.lapStart}–{stint.lapEnd ?? '?'}
                                </span>
                              </span>
                              {pitAfter != null && (
                                <span className="font-mono text-[10px] text-gray-500 tabular-nums">
                                  Pit L{pitAfter}
                                </span>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </span>
                    </span>
                  </button>
                );
              })}

              {filteredDriverRows.length === 0 && (
                <p className="py-6 text-center text-sm text-gray-400">No drivers match the current filter.</p>
              )}

              <div
                aria-hidden="true"
                className="mt-1 grid grid-cols-[175px_1fr] gap-3 border border-transparent px-3 text-[11px] text-gray-400 tabular-nums"
              >
                <span className="text-right font-mono uppercase tracking-wider text-gray-500">Lap</span>
                <span className="relative block h-5">
                  {timelineTicks.map((lap, i) => {
                    const last = i === timelineTicks.length - 1;
                    return (
                      <span
                        key={`tick-${lap}`}
                        className={clsx('absolute top-0 font-mono', last ? 'right-0' : '-translate-x-1/2')}
                        style={last ? undefined : { left: `${(lap / timelineMaxLap) * 100}%` }}
                      >
                        {lap}
                      </span>
                    );
                  })}
                </span>
              </div>
            </div>
          </div>
        </section>
      )}

      {status === 'ready' && selectedDriverRow && (
        <section className="min-w-0 overflow-hidden rounded-xl border border-gray-700/50 bg-muted/40 p-4 sm:p-5">
          <div className="mb-4 flex min-w-0 flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <span
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-sm font-black text-white"
                style={teamColorStyle(selectedDriverRow.teamColour) || { backgroundColor: '#2a2a40' }}
              >
                {selectedDriverRow.acronym}
              </span>
              <div className="min-w-0">
                <p className="text-xs uppercase tracking-widest text-gray-400">Selected driver</p>
                <p className="truncate font-f1 text-base font-bold text-white">
                  {selectedDriverRow.name}{' '}
                  <span className="text-gray-400 tabular-nums">#{selectedDriverRow.driverNumber}</span>
                </p>
                <p className="truncate text-xs text-gray-400">{selectedDriverRow.team}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-4 text-left sm:text-right">
              <div>
                <p className="font-f1 text-lg font-bold text-white tabular-nums">{selectedDriverRow.totalStints}</p>
                <p className="text-xs uppercase tracking-wide text-gray-400">Stints</p>
              </div>
              <div>
                <p className="font-f1 text-lg font-bold text-white tabular-nums">{selectedDriverRow.pitLaps.length}</p>
                <p className="text-xs uppercase tracking-wide text-gray-400">Pit stops</p>
              </div>
              <div>
                <p className="font-f1 text-lg font-bold text-white tabular-nums">{selectedDriverRow.maxLap}</p>
                <p className="text-xs uppercase tracking-wide text-gray-400">Laps covered</p>
              </div>
            </div>
          </div>

          {selectedDriverRow.pitLaps.length > 0 && (
            <div className="mb-3 flex flex-wrap items-center gap-1.5 rounded-lg border border-gray-700/50 bg-black/20 px-3 py-2 text-xs text-gray-300">
              <Clock className="h-3.5 w-3.5 shrink-0 text-f1-red" />
              <span className="font-semibold text-gray-400">Pit stop laps:</span>
              {selectedDriverRow.pitLaps.map((lap, idx) => (
                <span
                  key={`sel-pit-${lap}-${idx}`}
                  className="rounded border border-gray-700 bg-surface px-2 py-0.5 font-mono text-[11px] font-bold text-white tabular-nums"
                >
                  Stop {idx + 1}: L{lap}
                </span>
              ))}
            </div>
          )}

          <ul className="space-y-2">
            {selectedDriverRow.stints.map((stint) => {
              const expanded = expandedStintKey === stint.key;
              const meta = COMPOUND_META[stint.compoundKey];
              return (
                <li key={stint.key} className="min-w-0">
                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => setExpandedStintKey(expanded ? null : stint.key)}
                    className={clsx(
                      'w-full min-w-0 rounded-xl border px-3 py-3 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red',
                      meta.rowAccent,
                      expanded ? 'border-f1-red/50' : 'border-gray-700/60 hover:border-gray-500',
                    )}
                  >
                    <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
                      <span className="font-mono text-xs font-bold text-gray-300 tabular-nums">
                        Stint {stint.stintNumber}
                      </span>
                      <span
                        className={clsx(
                          'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-bold',
                          meta.chip,
                        )}
                      >
                        <span
                          className={clsx(
                            'inline-flex h-4 w-4 items-center justify-center rounded-full font-mono text-[10px] font-black',
                            meta.badge,
                          )}
                        >
                          {meta.short}
                        </span>
                        {meta.label}
                      </span>
                      <span className="text-sm font-semibold text-white tabular-nums">
                        {stint.lapEnd != null ? `Laps ${stint.lapStart} - ${stint.lapEnd}` : `From lap ${stint.lapStart}`}
                      </span>
                      <span className="text-xs text-gray-400 tabular-nums">{stint.lapCount} laps</span>
                      <span className="text-xs text-gray-400 tabular-nums">
                        {stint.ageAtStart != null ? `Tyre age at start: ${stint.ageAtStart}` : 'Tyre age not supplied'}
                        {stint.ageAtStart === 0 ? ' (new)' : stint.ageAtStart != null ? ' (used)' : ''}
                      </span>
                      <span className="ml-auto text-xs uppercase tracking-wide text-gray-400">
                        {expanded ? 'Hide' : 'Details'}
                      </span>
                    </span>
                    {expanded && (
                      <span className="mt-3 block border-t border-gray-700/60 pt-3 text-xs text-gray-400">
                        <span className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                          <span>
                            <span className="block text-xs uppercase tracking-wide text-gray-400">Stint number</span>
                            <span className="font-semibold text-white tabular-nums">{stint.stintNumber || '—'}</span>
                          </span>
                          <span>
                            <span className="block text-xs uppercase tracking-wide text-gray-400">Compound (raw)</span>
                            <span className="font-semibold text-white">{stint.compound || '—'}</span>
                          </span>
                          <span>
                            <span className="block text-xs uppercase tracking-wide text-gray-400">Lap start</span>
                            <span className="font-semibold text-white tabular-nums">{stint.lapStart}</span>
                          </span>
                          <span>
                            <span className="block text-xs uppercase tracking-wide text-gray-400">Lap end</span>
                            <span className="font-semibold text-white tabular-nums">
                              {stint.lapEnd ?? 'null (in progress)'}
                            </span>
                          </span>
                        </span>
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
