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
import { getFlagUrl } from '@/lib/flags';
import { getTeamColor2026 } from '@/lib/teamColors';
import {
  TYRE_COMPOUND_ORDER,
  tyreDefaultMeetingKey,
  tyreDefaultRaceSessionKey,
  tyreIsRaceLikeSession,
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
  stops: Array<{
    stop: number;
    lap: number;
    durationSec: number | null;
    durationRaw: string;
    time: string;
  }>;
}

function normalizedRaceName(value: string | null | undefined): string {
  return (value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/grandprix/g, '');
}

async function fetchCalendarRaces(year: number): Promise<LocalCalendarRace[]> {
  try {
    const response = await fetch('/data/calendar.json');
    if (!response.ok) return [];
    const calendar = (await response.json()) as LocalCalendar;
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

async function fetchMeetings(year: number): Promise<OpenF1Meeting[]> {
  const presets = (await loadTyrePresets()).filter((p) => p.season === year);
  const presetMeetings = presets.map(presetMeeting);

  let remoteMeetings: OpenF1Meeting[] = [];
  try {
    const response = await fetch(`https://api.openf1.org/v1/meetings?year=${year}`);
    if (response.ok) {
      remoteMeetings = (await response.json()) as OpenF1Meeting[];
    }
  } catch {
    // Offline or restricted during live sessions
  }

  const calendarMeetings = await fetchLocalCalendar(year);

  const presetKeys = new Set(presetMeetings.map((m) => m.meeting_key));
  const presetNames = new Set(presetMeetings.map((m) => normalizedRaceName(m.meeting_name)));

  const filteredRemote = remoteMeetings.filter(
    (m) =>
      !presetKeys.has(m.meeting_key) &&
      !presetNames.has(normalizedRaceName(m.meeting_name ?? m.meeting_official_name)),
  );

  const knownNames = new Set([
    ...presetMeetings.map((m) => normalizedRaceName(m.meeting_name)),
    ...filteredRemote.map((m) => normalizedRaceName(m.meeting_name ?? m.meeting_official_name)),
  ]);

  const calendarOnly = calendarMeetings.filter(
    (m) => !knownNames.has(normalizedRaceName(m.meeting_name)),
  );

  return [...presetMeetings, ...filteredRemote, ...calendarOnly];
}

async function fetchSessions(meetingKey: number): Promise<OpenF1Session[]> {
  if (meetingKey < 0) return [];

  const presets = await loadTyrePresets();
  const preset = presets.find((p) => p.meeting_key === meetingKey);
  if (preset) return [presetSession(preset)];

  try {
    const response = await fetch(`https://api.openf1.org/v1/sessions?meeting_key=${meetingKey}`);
    if (response.ok) {
      return (await response.json()) as OpenF1Session[];
    }
  } catch {
    // Offline or network error
  }
  return [];
}

async function fetchDrivers(sessionKey: number): Promise<OpenF1Driver[]> {
  const presets = await loadTyrePresets();
  const preset = presets.find((p) => p.session_key === sessionKey);
  if (preset) return presetDrivers(preset);

  try {
    const response = await fetch(`https://api.openf1.org/v1/drivers?session_key=${sessionKey}`);
    if (response.ok) {
      return (await response.json()) as OpenF1Driver[];
    }
  } catch {
    // Offline or network error
  }
  return [];
}

async function fetchStints(sessionKey: number): Promise<OpenF1Stint[]> {
  const presets = await loadTyrePresets();
  const preset = presets.find((p) => p.session_key === sessionKey);
  if (preset) return presetStints(preset);

  try {
    const response = await fetch(`https://api.openf1.org/v1/stints?session_key=${sessionKey}`);
    if (response.ok) {
      return (await response.json()) as OpenF1Stint[];
    }
  } catch {
    // Offline or network error
  }
  return [];
}

async function fetchJolpicaPitStops(
  year: number,
  officialRound: number,
  projectRound: number | null,
): Promise<PitStopDriverSummary[]> {
  const urls = [
    `/api/jolpica/${year}/${officialRound}/pitstops.json?limit=100`,
    `https://api.jolpi.ca/ergast/f1/${year}/${officialRound}/pitstops.json?limit=100`,
  ];

  let rawStops: JolpicaPitStop[] = [];
  for (const url of urls) {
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

  let localDrivers: LocalDriverEntry[] = [];
  let roundResults: Array<{ pos: number | null; driver: string; code: string; team: string }> = [];
  if (year === 2026) {
    const [driversRes, resultsRes] = await Promise.allSettled([
      fetch('/data/drivers.json').then((r) => (r.ok ? (r.json() as Promise<LocalDriversJson>) : null)),
      fetch('/data/results.json').then((r) => (r.ok ? (r.json() as Promise<LocalResultsJson>) : null)),
    ]);
    if (driversRes.status === 'fulfilled' && driversRes.value?.MRData?.DriverTable?.Drivers) {
      localDrivers = driversRes.value.MRData.DriverTable.Drivers;
    }
    if (resultsRes.status === 'fulfilled' && projectRound != null && resultsRes.value?.races) {
      roundResults = resultsRes.value.races[String(projectRound)]?.results ?? [];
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
    const fullName = meta
      ? `${meta.givenName} ${meta.familyName}`
      : stop.driverId.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    const code = meta?.code ?? stop.driverId.slice(0, 3).toUpperCase();
    const normFull = fullName.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const resEntry = resultByCode.get(code.toUpperCase()) ?? resultByName.get(normFull);

    if (!grouped.has(stop.driverId)) {
      grouped.set(stop.driverId, {
        driverId: stop.driverId,
        name: resEntry?.driver ?? fullName,
        code: resEntry?.code ?? code,
        team: resEntry?.team ?? 'Constructor classification pending',
        position: resEntry?.pos ?? null,
        stops: [],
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
    .map((entry) => ({
      ...entry,
      stops: entry.stops.sort((a, b) => a.stop - b.stop || a.lap - b.lap),
    }))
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

const COMPOUND_META: Record<
  TyreCompoundKey,
  { label: string; short: string; ring: string; chip: string; solid: string; barText: string; text: string }
> = {
  SOFT: {
    label: 'Soft',
    short: 'S',
    ring: 'ring-red-500/60',
    chip: 'bg-red-500/15 text-red-300 border-red-500/40',
    solid: 'bg-red-500',
    barText: 'text-white',
    text: 'text-red-400',
  },
  MEDIUM: {
    label: 'Medium',
    short: 'M',
    ring: 'ring-yellow-400/60',
    chip: 'bg-yellow-400/15 text-yellow-200 border-yellow-400/40',
    solid: 'bg-yellow-400',
    barText: 'text-gray-950',
    text: 'text-yellow-300',
  },
  HARD: {
    label: 'Hard',
    short: 'H',
    ring: 'ring-white/50',
    chip: 'bg-white/10 text-gray-100 border-white/30',
    solid: 'bg-white',
    barText: 'text-gray-950',
    text: 'text-gray-200',
  },
  INTERMEDIATE: {
    label: 'Intermediate',
    short: 'I',
    ring: 'ring-emerald-400/60',
    chip: 'bg-emerald-400/15 text-emerald-200 border-emerald-400/40',
    solid: 'bg-emerald-400',
    barText: 'text-gray-950',
    text: 'text-emerald-300',
  },
  WET: {
    label: 'Wet',
    short: 'W',
    ring: 'ring-blue-400/60',
    chip: 'bg-blue-400/15 text-blue-200 border-blue-400/40',
    solid: 'bg-blue-400',
    barText: 'text-white',
    text: 'text-blue-300',
  },
};

interface StintRow {
  key: string;
  driverNumber: number;
  stintNumber: number;
  lapStart: number;
  lapEnd: number | null;
  compound: string;
  compoundKey: TyreCompoundKey;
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
    if (!normalized.compoundKey || !normalized.compoundRaw) continue;
    const row: StintRow = {
      key: `${s.driver_number}-${normalized.stintNumber ?? 'x'}-${normalized.lapStart}`,
      driverNumber: normalized.driverNumber,
      stintNumber: normalized.stintNumber,
      lapStart: normalized.lapStart ?? 1,
      lapEnd: normalized.lapEnd,
      compound: normalized.compoundRaw,
      compoundKey: normalized.compoundKey,
      ageAtStart: normalized.ageAtStart,
      lapCount: normalized.lapCount ?? 0,
    };
    if (!byDriver.has(row.driverNumber)) byDriver.set(row.driverNumber, []);
    byDriver.get(row.driverNumber)!.push(row);
  }
  const rows: DriverRow[] = [];
  for (const [driverNumber, stintRows] of byDriver) {
    const chosen = meta.get(driverNumber);
    rows.push({
      driverNumber,
      stints: stintRows.sort((a, b) => a.stintNumber - b.stintNumber || a.lapStart - b.lapStart),
      maxLap: stintRows.reduce((acc, s) => Math.max(acc, s.lapEnd ?? s.lapStart), 0),
      name:
        chosen?.full_name ||
        chosen?.broadcast_name ||
        `${chosen?.first_name ?? ''} ${chosen?.last_name ?? ''}`.trim() ||
        `Driver ${driverNumber}`,
      acronym: chosen?.name_acronym || chosen?.broadcast_name || String(driverNumber).padStart(2, '0'),
      team: chosen?.team_name || 'Team data unavailable',
      teamColour: chosen?.team_colour || '',
      totalStints: stintRows.length,
    });
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name) || a.driverNumber - b.driverNumber);
}

export function TireStrategy() {
  const [searchParams] = useSearchParams();
  const requestedRoundParam = searchParams.get('round');
  const [appliedRoundParam, setAppliedRoundParam] = useState<string | null>(null);

  const [year, setYear] = useState<number>(2026);
  const [meetingKey, setMeetingKey] = useState<number | null>(null);
  const [selectedSessionKey, setSelectedSessionKey] = useState<number | null>(null);
  const [selectedDriverNumber, setSelectedDriverNumber] = useState<number | null>(null);
  const [expandedStintKey, setExpandedStintKey] = useState<string | null>(null);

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
    const list = meetingsQuery.data ?? [];
    return [...list].sort((a, b) => {
      const da = a.date_start ? new Date(a.date_start).getTime() : 0;
      const db = b.date_start ? new Date(b.date_start).getTime() : 0;
      return da - db || a.meeting_key - b.meeting_key;
    });
  }, [meetingsQuery.data]);

  const now = Date.now();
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
    const byName = calRace
      ? meetings.find((m) => normalizedRaceName(m.meeting_name) === normalizedRaceName(calRace.name))
      : undefined;
    const match = byNegativeKey ?? byName;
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

  const usedCompounds = useMemo(() => {
    const seen = new Set<TyreCompoundKey>();
    for (const row of driverRows) {
      for (const stint of row.stints) {
        seen.add(stint.compoundKey);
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
        const item = byKey.get(stint.compoundKey);
        if (!item) continue;
        item.stints += 1;
        item.laps +=
          stint.lapCount ?? (stint.lapEnd != null ? Math.max(0, stint.lapEnd - stint.lapStart + 1) : 0);
      }
    }
    return stats.filter((item) => item.stints > 0).sort((a, b) => b.laps - a.laps);
  }, [driverRows]);

  const verifiedStintCount = driverRows.reduce((total, row) => total + row.stints.length, 0);
  const sourceStintCount = stintsQuery.data?.length ?? 0;
  const omittedStintCount = Math.max(0, sourceStintCount - verifiedStintCount);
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
    return (
      calendarQuery.data.find(
        (r) => normalizedRaceName(r.name) === normalizedRaceName(activeMeeting.meeting_name),
      ) ?? null
    );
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
      return activeCalendarRace.round <= 3 ? activeCalendarRace.round : Math.max(1, activeCalendarRace.round - 2);
    }
    if (year !== 2026 && activeMeetingIndex >= 0 && !isFutureMeeting) {
      return activeMeetingIndex + 1;
    }
    return null;
  }, [year, activeCalendarRace, activeMeetingIndex, isFutureMeeting]);

  const shouldFetchPitStops =
    status === 'empty' &&
    !isFutureMeeting &&
    tyreAllocation?.status !== 'cancelled' &&
    officialJolpicaRound != null;

  const pitStopsQuery = useQuery({
    queryKey: ['tyre', 'jolpica-pitstops', year, officialJolpicaRound, activeCalendarRace?.round ?? null],
    queryFn: () => fetchJolpicaPitStops(year, officialJolpicaRound as number, activeCalendarRace?.round ?? null),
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
  const flagUrl = activeMeeting?.country_name ? getFlagUrl(activeMeeting.country_name) : null;

  return (
    <div className="space-y-6 pb-16">
      <PageHeader
        title="Tyre Strategy"
        subtitle="Pirelli compound allocations, stint timelines, and official race pit-stop telemetry."
        icon={TrendingUp}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {YEARS.map((y) => (
              <button
                key={y}
                type="button"
                onClick={() => changeYear(y)}
                aria-pressed={year === y}
                className={clsx(
                  'min-h-10 rounded-lg border px-4 py-2 font-f1 text-sm font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red',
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

      {/* Quick Race Selector */}
      <section className="tyre-event-selector rounded-2xl border border-gray-700/60 bg-gradient-to-br from-muted/70 via-muted/40 to-surface p-4 shadow-lg sm:p-5">
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(280px,0.75fr)] lg:items-end">
          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-f1-red/15 text-f1-red">
                  <Flag className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-xs uppercase tracking-[0.2em] text-f1-red">Race selector</p>
                  <h2 className="font-f1 text-base font-bold text-white">Choose a Grand Prix</h2>
                </div>
              </div>
              {meetings.length > 0 && activeMeetingIndex >= 0 && (
                <span className="font-mono text-xs text-gray-400 tabular-nums">
                  Event {activeMeetingIndex + 1} / {meetings.length}
                </span>
              )}
            </div>

            <label htmlFor="tyre-meeting-select" className="mb-2 block text-xs font-semibold text-gray-400">
              Season {year} · Grand Prix
            </label>
            <div className="flex items-center gap-2">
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
                className="h-11 min-w-0 flex-1 rounded-xl border border-gray-700 bg-surface px-4 text-sm font-semibold text-white outline-none transition focus:border-f1-red focus:ring-2 focus:ring-f1-red/20 disabled:opacity-50"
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

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <div className="rounded-xl border border-gray-700/60 bg-black/20 p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">Location</p>
              <p className="mt-1 truncate text-sm font-semibold text-white" title={activeMeeting?.location ?? ''}>
                {activeMeeting?.location ?? '—'}
              </p>
            </div>
            <div className="rounded-xl border border-gray-700/60 bg-black/20 p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">Country</p>
              <div className="mt-1 flex items-center gap-2">
                {flagUrl && <img src={flagUrl} alt="" className="h-3.5 w-5 shrink-0 rounded-[2px] object-cover" />}
                <p className="truncate text-sm font-semibold text-white" title={activeMeeting?.country_name ?? ''}>
                  {activeMeeting?.country_name ?? '—'}
                </p>
              </div>
            </div>
            <div className="col-span-2 rounded-xl border border-gray-700/60 bg-black/20 p-3 sm:col-span-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">Weekend date</p>
              <p className="mt-1 text-sm font-semibold text-white tabular-nums">
                {formatSessionDate(activeMeeting?.date_start ?? null)}
              </p>
            </div>
          </div>
        </div>

        {activeSession && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-f1-red/20 bg-f1-red/[0.04] px-3 py-2.5">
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
          className="overflow-hidden rounded-2xl border border-gray-700/60 bg-gradient-to-br from-muted/70 via-muted/40 to-surface p-4 shadow-lg shadow-black/10 sm:p-5"
          aria-label="Official race tyre allocation"
        >
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-f1-red/15 text-f1-red">
                <Layers className="h-5 w-5" />
              </span>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-f1-red">
                  2026 Pirelli allocation
                </p>
                <h2 className="mt-1 font-f1 text-base font-bold text-white">{tyreAllocation.label}</h2>
                <p className="mt-1 text-xs text-gray-400">Official weekend dry nominations · Hard / Medium / Soft</p>
              </div>
            </div>
            <a
              href={tyreAllocation.source}
              target="_blank"
              rel="noreferrer"
              className="rounded-lg border border-gray-700 bg-surface/80 px-3 py-2 text-xs font-semibold text-gray-300 transition hover:border-f1-red/60 hover:text-white"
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
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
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
                    className="group relative overflow-hidden rounded-xl border border-gray-700/70 bg-surface/90 p-4 transition hover:border-gray-500"
                  >
                    <span className={clsx('absolute inset-x-0 top-0 h-1', item.bar)} />
                    <div className="flex items-center justify-between gap-3">
                      <div>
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

          <p className="mt-4 border-t border-gray-700/50 pt-3 text-[11px] text-gray-500">
            Official 2026 Pirelli dry-compound range spans C1 (hardest) to C5 (softest). Nominations indicate compounds supplied for the race weekend.
          </p>
        </section>
      )}

      {/* Interactive 2026 Season Tyre Nominations Overview */}
      {year === 2026 && (
        <details className="group overflow-hidden rounded-xl border border-gray-700/60 bg-muted/30">
          <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 px-4 py-4 transition hover:bg-white/[0.025] sm:px-5">
            <span className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-f1-red/15 text-f1-red">
                <BarChart3 className="h-4 w-4" />
              </span>
              <span>
                <span className="block font-f1 text-sm font-bold text-white">
                  2026 season tyre allocations ({TYRE_ALLOCATIONS_2026.filter((a) => a.status === 'confirmed').length}/23 active confirmed)
                </span>
                <span className="mt-0.5 block text-xs text-gray-400">
                  Click any Grand Prix card to inspect its weekend strategy and pit telemetry
                </span>
              </span>
            </span>
            <span className="rounded-lg border border-gray-700 px-3 py-1.5 text-xs font-semibold text-gray-300 group-open:text-white">
              Browse all slots <span className="ml-1 inline-block transition-transform group-open:rotate-180">⌄</span>
            </span>
          </summary>

          <div className="border-t border-gray-700/60 p-3 sm:p-4">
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
                    'min-h-9 rounded-lg border px-3 py-1.5 text-xs font-semibold transition',
                    allocationTierFilter === tier.id
                      ? 'border-f1-red bg-f1-red/15 text-white'
                      : 'border-gray-700/60 bg-surface text-gray-400 hover:border-gray-500 hover:text-gray-200',
                  )}
                >
                  {tier.label}
                </button>
              ))}
            </div>

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {filteredAllocations2026.map((allocation) => {
                const slotNum = TYRE_ALLOCATIONS_2026.findIndex((a) => a.id === allocation.id) + 1;
                const isSelected = tyreAllocation?.id === allocation.id;
                return (
                  <button
                    key={allocation.id}
                    type="button"
                    onClick={() => jumpToAllocation(allocation.label, allocation.aliases)}
                    className={clsx(
                      'rounded-xl border p-3 text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red',
                      isSelected
                        ? 'border-f1-red bg-f1-red/[0.08]'
                        : 'border-gray-700/60 bg-surface/80 hover:border-gray-500 hover:bg-surface',
                    )}
                  >
                    <div className="mb-3 flex items-start justify-between gap-2">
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
        <section className="rounded-xl border border-gray-700/50 bg-muted/40 p-10 text-center">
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
            <section className="rounded-xl border border-gray-700/50 bg-muted/40 p-10 text-center">
              <PageLoader message="Fetching official pit-stop timing from Jolpica F1 API..." />
            </section>
          )}

          {shouldFetchPitStops && !pitStopsQuery.isLoading && pitStops.length > 0 && (
            <section className="space-y-4 rounded-2xl border border-gray-700/60 bg-muted/40 p-4 sm:p-5">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300">
                    <Wrench className="h-5 w-5" />
                  </span>
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-400">
                      Jolpica F1 API · Official Pit Telemetry
                    </p>
                    <h2 className="mt-0.5 font-f1 text-base font-bold text-white">
                      {activeMeeting?.meeting_name ?? 'Grand Prix'} — Pit Stop Strategy Breakdown
                    </h2>
                    <p className="mt-1 text-xs text-gray-400">
                      Official pit-lane stop laps and stationary/lane durations (OpenF1 compound labels are not published for this round).
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4">
                  <div className="rounded-xl border border-gray-700/60 bg-surface px-3.5 py-2">
                    <p className="text-[10px] uppercase tracking-wider text-gray-400">Total pit stops</p>
                    <p className="font-f1 text-lg font-black text-white tabular-nums">{totalPitStopsCount}</p>
                  </div>
                  {fastestPitStop && (
                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2">
                      <p className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-emerald-300">
                        <Timer className="h-3 w-3" /> Shortest pit lane time
                      </p>
                      <p className="font-mono text-sm font-black text-white tabular-nums">
                        {fastestPitStop.code} · {fastestPitStop.durationRaw}s <span className="text-xs font-normal text-emerald-200">(Lap {fastestPitStop.lap})</span>
                      </p>
                    </div>
                  )}
                </div>
              </div>

              <div className="relative max-w-xs">
                <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <Input
                  aria-label="Filter drivers in pit stop table"
                  placeholder="Filter driver or team..."
                  value={pitSearch}
                  onChange={(e) => setPitSearch(e.target.value)}
                  className="bg-surface border-gray-700 pr-9 text-sm text-white placeholder:text-gray-400"
                />
              </div>

              <div className="space-y-2">
                {filteredPitStops.map((driver) => {
                  const teamColor = getTeamColor2026(driver.team);
                  return (
                    <div
                      key={driver.driverId}
                      className="flex flex-col gap-3 rounded-xl border border-gray-700/50 bg-surface/85 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className="h-8 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: teamColor }}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            {driver.position != null && (
                              <span className="font-mono text-xs font-bold text-gray-400 tabular-nums">
                                P{driver.position}
                              </span>
                            )}
                            <span className="font-mono text-xs font-bold text-gray-300">{driver.code}</span>
                            <span className="truncate text-sm font-bold text-white">{driver.name}</span>
                          </div>
                          <p className="truncate text-xs text-gray-400">{driver.team}</p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <span className="mr-1 font-mono text-xs font-semibold text-gray-400 tabular-nums">
                          {driver.stops.length} {driver.stops.length === 1 ? 'stop' : 'stops'}
                        </span>
                        {driver.stops.map((stop) => (
                          <span
                            key={`${driver.driverId}-${stop.stop}`}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-700 bg-black/25 px-2.5 py-1 font-mono text-xs text-gray-200 tabular-nums"
                          >
                            <Clock className="h-3 w-3 text-f1-red" />
                            <span>L{stop.lap}</span>
                            <span className="text-gray-500">·</span>
                            <span className="font-bold text-white">{stop.durationRaw}s</span>
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              <p className="text-[11px] text-gray-500">
                Source: Jolpica-Ergast F1 API pit-stop timing (`/{year}/{officialJolpicaRound}/pitstops.json`). Tyre compound types are omitted because Jolpica does not publish compound telemetry.
              </p>
            </section>
          )}

          {(!shouldFetchPitStops || (!pitStopsQuery.isLoading && pitStops.length === 0)) && (
            <section className="rounded-xl border border-gray-700/50 bg-muted/40 p-10 text-center">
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
                className="mx-auto max-w-md"
              />
            </section>
          )}
        </>
      )}

      {/* Compound Summary & Stint Timeline when OpenF1/Local Stint Data Exists */}
      {status === 'ready' && (
        <section className="rounded-xl border border-gray-700/50 bg-muted/40 p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-f1-red" />
              <div>
                <h2 className="font-f1 text-sm font-bold uppercase tracking-widest text-white">Race compound usage</h2>
                <p className="mt-1 text-xs text-gray-400">Verified stint segments and laps recorded for this race</p>
              </div>
            </div>
            <div className="flex gap-5 text-right">
              <div>
                <p className="font-f1 text-lg font-bold text-white tabular-nums">{verifiedStintCount}</p>
                <p className="text-[10px] uppercase tracking-wider text-gray-400">Verified stints</p>
              </div>
              <div>
                <p className="font-f1 text-lg font-bold text-white tabular-nums">{totalVerifiedLaps}</p>
                <p className="text-[10px] uppercase tracking-wider text-gray-400">Recorded laps</p>
              </div>
            </div>
          </div>

          {compoundStats.length > 0 ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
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
                      'rounded-xl border p-3 text-left transition',
                      activeFilter
                        ? 'border-f1-red bg-f1-red/10'
                        : 'border-gray-700/60 bg-surface/80 hover:border-gray-500',
                    )}
                  >
                    <div className="mb-3 flex items-center gap-2">
                      <span className={clsx('h-3 w-3 rounded-full ring-2', meta.solid, meta.ring)} />
                      <span className="text-sm font-bold text-white">{meta.label}</span>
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
              {omittedStintCount} source rows without a verified compound were omitted instead of being labelled or guessed.
            </p>
          )}
        </section>
      )}

      {status === 'ready' && hasTimeline && (
        <section className="rounded-xl border border-gray-700/50 bg-muted/40 p-4 sm:p-5">
          <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <p className="text-xs uppercase tracking-widest text-gray-400">Stint timeline</p>
              <p className="font-f1 text-sm font-bold text-white">
                {activeMeeting?.meeting_official_name ?? activeMeeting?.meeting_name ?? 'Race'} · {filteredDriverRows.length} drivers · {timelineMaxLap} laps
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[200px] flex-1 sm:flex-initial">
                <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <Input
                  aria-label="Filter drivers in stint timeline"
                  placeholder="Search driver or team..."
                  value={driverSearch}
                  onChange={(e) => setDriverSearch(e.target.value)}
                  className="h-9 bg-surface border-gray-700 pr-9 text-xs text-white placeholder:text-gray-400"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCompoundFilter('ALL')}
                  aria-pressed={compoundFilter === 'ALL'}
                  className={clsx(
                    'min-h-9 rounded-lg border px-2.5 text-xs font-semibold transition',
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
                      'inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition',
                      compoundFilter === key ? meta.chip : 'border-gray-700 bg-surface text-gray-300 hover:border-gray-500',
                    )}
                  >
                    <span className={clsx('h-2.5 w-2.5 rounded-full', meta.solid)} />
                    {meta.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <div className="min-w-[720px] space-y-1.5">
              {filteredDriverRows.map((row) => {
                const isSelected = row.driverNumber === selectedDriverNumber;
                return (
                  <button
                    key={row.driverNumber}
                    type="button"
                    onClick={() => setSelectedDriverNumber(isSelected ? null : row.driverNumber)}
                    aria-pressed={isSelected}
                    className={clsx(
                      'grid w-full grid-cols-[130px_1fr] items-center gap-3 rounded-lg border px-2.5 py-1.5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red sm:grid-cols-[170px_1fr]',
                      isSelected
                        ? 'border-f1-red/60 bg-f1-red/5'
                        : 'border-transparent hover:border-gray-700/70 hover:bg-white/[0.03]',
                    )}
                  >
                    <span className="min-w-0">
                      <span className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={teamColorStyle(row.teamColour)}
                        />
                        <span className="truncate font-mono text-xs font-bold text-white">{row.acronym}</span>
                        <span className="ml-auto font-mono text-[10px] text-gray-500 tabular-nums">
                          {row.totalStints}S
                        </span>
                      </span>
                      <span className="block truncate text-xs text-gray-400">{row.name}</span>
                    </span>
                    <span className="relative block h-7 rounded bg-black/20">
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
                              stint.lapEnd == null &&
                                'opacity-70 [background-image:repeating-linear-gradient(45deg,rgba(0,0,0,0.3)_0_6px,transparent_6px_12px)]',
                              dimmed && 'opacity-20',
                              isSelected && 'ring-2 ring-white/80',
                            )}
                            style={{
                              left: `${(start / timelineMaxLap) * 100}%`,
                              width: width != null ? `calc(${widthPct}% - 3px)` : '40px',
                            }}
                          >
                            {widthPct >= 6 && (
                              <span className="truncate font-mono tabular-nums">
                                {meta.short}
                                {widthPct >= 10 && stint.lapCount > 0 ? ` · ${stint.lapCount}L` : ''}
                              </span>
                            )}
                          </span>
                        );
                      })}
                    </span>
                  </button>
                );
              })}

              {filteredDriverRows.length === 0 && (
                <p className="py-6 text-center text-sm text-gray-400">No drivers match the current filter.</p>
              )}
            </div>
          </div>

          <div className="mt-2 flex justify-between pl-[130px] pr-2 text-xs text-gray-400 tabular-nums sm:pl-[170px]">
            {Array.from({ length: Math.min(6, timelineMaxLap) + 1 }, (_, i) => {
              const lap = Math.round((timelineMaxLap / Math.min(6, timelineMaxLap)) * i);
              return <span key={i}>L{lap}</span>;
            })}
          </div>
        </section>
      )}

      {status === 'ready' && selectedDriverRow && (
        <section className="rounded-xl border border-gray-700/50 bg-muted/40 p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <span
                className="flex h-11 w-11 items-center justify-center rounded-lg text-sm font-black text-white"
                style={teamColorStyle(selectedDriverRow.teamColour) || { backgroundColor: '#2a2a40' }}
              >
                {selectedDriverRow.acronym}
              </span>
              <div>
                <p className="text-xs uppercase tracking-widest text-gray-400">Selected driver</p>
                <p className="font-f1 text-base font-bold text-white">
                  {selectedDriverRow.name}{' '}
                  <span className="text-gray-400 tabular-nums">#{selectedDriverRow.driverNumber}</span>
                </p>
                <p className="text-xs text-gray-400">{selectedDriverRow.team}</p>
              </div>
            </div>
            <div className="flex gap-4 text-right">
              <div>
                <p className="font-f1 text-lg font-bold text-white tabular-nums">{selectedDriverRow.totalStints}</p>
                <p className="text-xs uppercase tracking-wide text-gray-400">Stints</p>
              </div>
              <div>
                <p className="font-f1 text-lg font-bold text-white tabular-nums">{selectedDriverRow.maxLap}</p>
                <p className="text-xs uppercase tracking-wide text-gray-400">Laps covered</p>
              </div>
            </div>
          </div>
          <ul className="space-y-2">
            {selectedDriverRow.stints.map((stint) => {
              const expanded = expandedStintKey === stint.key;
              return (
                <li key={stint.key}>
                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => setExpandedStintKey(expanded ? null : stint.key)}
                    className={clsx(
                      'w-full rounded-xl border px-3 py-3 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red',
                      expanded ? 'border-f1-red/50 bg-white/[0.04]' : 'border-gray-700/60 bg-surface hover:border-gray-500',
                    )}
                  >
                    <span className="flex flex-wrap items-center gap-x-4 gap-y-2">
                      <span
                        className={clsx(
                          'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-bold',
                          COMPOUND_META[stint.compoundKey].chip,
                        )}
                      >
                        <span
                          className={clsx(
                            'inline-block h-3 w-3 rounded-full ring-2',
                            COMPOUND_META[stint.compoundKey].solid,
                            COMPOUND_META[stint.compoundKey].ring,
                          )}
                        />
                        {COMPOUND_META[stint.compoundKey].label}
                        <span className="ml-1 font-mono">{COMPOUND_META[stint.compoundKey].short}</span>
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
