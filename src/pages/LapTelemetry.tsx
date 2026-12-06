import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Flame,
  Gauge,
  Timer,
  Zap,
} from 'lucide-react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { PageHeader } from '@/components/ui/PageHeader';
import { PageLoader } from '@/components/ui/PageLoader';
import { ErrorState } from '@/components/ui/ErrorState';
import { EmptyState } from '@/components/ui/EmptyState';
import { DriverAvatar } from '@/components/ui/DriverAvatar';
import { formatLapTime } from '@/lib/motion';
import { isReducedMotionActive, subscribeReducedMotion } from '@/lib/motionPrefs';
import {
  buildAlignedTelemetryComparison,
  computeLapTimeWindow,
  isValidTimedLap,
  pickBestLap,
  summarizeTelemetry,
  type AlignedTelemetryPoint,
  type TelemetryCarSample,
  type TelemetryLap,
} from '@/lib/telemetry';

const YEARS = [2026, 2025, 2024, 2023] as const;

interface OpenF1Meeting {
  meeting_key: number;
  meeting_name: string;
  meeting_official_name?: string | null;
  location?: string | null;
  country_name?: string | null;
  date_start?: string | null;
}

interface OpenF1Session {
  session_key: number;
  meeting_key: number;
  session_name: string;
  session_type: string;
  date_start?: string | null;
  date_end?: string | null;
}

interface OpenF1Driver {
  driver_number: number;
  full_name?: string | null;
  broadcast_name?: string | null;
  name_acronym?: string | null;
  team_name?: string | null;
  team_colour?: string | null;
}

async function fetchOpenF1Json<T>(pathAndQuery: string): Promise<{ data: T | null; liveLocked: boolean; rateLimited: boolean }> {
  const urls = [`/api/openf1${pathAndQuery}`, `https://api.openf1.org/v1${pathAndQuery}`];
  let liveLocked = false;
  let rateLimited = false;

  for (const url of urls) {
    try {
      const response = await fetch(url);
      if (response.status === 401 || response.status === 403) {
        liveLocked = true;
        continue;
      }
      if (response.status === 429) {
        rateLimited = true;
        continue;
      }
      if (response.ok) {
        const parsed = (await response.json()) as T;
        return { data: parsed, liveLocked: false, rateLimited: false };
      }
    } catch {
      // Try next URL
    }
  }
  return { data: null, liveLocked, rateLimited };
}

function normalizeTeamColor(hex: string | null | undefined, fallback = '#E10600'): string {
  if (!hex) return fallback;
  const cleaned = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return fallback;
  // Avoid ultra-dark colors disappearing into dark chart background
  const r = parseInt(cleaned.slice(0, 2), 16);
  const g = parseInt(cleaned.slice(2, 4), 16);
  const b = parseInt(cleaned.slice(4, 6), 16);
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (luminance < 48) return '#60A5FA';
  return `#${cleaned.toUpperCase()}`;
}

function pickSecondaryColor(colorA: string, rawColorB: string | null | undefined): string {
  const candidate = normalizeTeamColor(rawColorB, '#38BDF8');
  if (candidate.toUpperCase() === colorA.toUpperCase()) {
    return colorA.toUpperCase() === '#38BDF8' ? '#FBBF24' : '#38BDF8';
  }
  return candidate;
}

function sessionPriority(session: OpenF1Session): number {
  const name = `${session.session_name} ${session.session_type}`.toLowerCase();
  if (name === 'qualifying' || name.includes('qualifying') && !name.includes('sprint')) return 0;
  if (name === 'race' || (name.includes('race') && !name.includes('sprint'))) return 1;
  if (name.includes('sprint qualifying') || name.includes('shootout')) return 2;
  if (name.includes('sprint')) return 3;
  if (name.includes('practice 3')) return 4;
  if (name.includes('practice 2')) return 5;
  return 6;
}

function formatDriverLabel(driver: OpenF1Driver): string {
  const code = driver.name_acronym || `#${driver.driver_number}`;
  const name = driver.full_name || driver.broadcast_name || `Driver #${driver.driver_number}`;
  return `${code} — ${name}`;
}

function formatShortDriver(driver: OpenF1Driver | null, fallback: string): string {
  if (!driver) return fallback;
  return driver.name_acronym || driver.broadcast_name || `#${driver.driver_number}`;
}

function TelemetryChartTooltip({
  active,
  payload,
  label,
  labelA,
  labelB,
  colorA,
  colorB,
  mode,
}: {
  active?: boolean;
  payload?: Array<{ payload?: AlignedTelemetryPoint }>;
  label?: number | string;
  labelA: string;
  labelB: string;
  colorA: string;
  colorB: string;
  mode: 'speed' | 'delta' | 'inputs' | 'gear';
}) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  return (
    <div className="rounded-lg border border-gray-700 bg-[#0B0E16]/95 px-3 py-2 text-xs shadow-xl">
      <p className="mb-1.5 font-mono text-[11px] font-semibold text-gray-400">
        Lap distance {label}%
      </p>
      {mode === 'speed' && (
        <div className="space-y-1 tabular-nums">
          {pt.speedA != null && (
            <div className="flex items-center justify-between gap-4">
              <span className="font-semibold" style={{ color: colorA }}>{labelA}</span>
              <span className="font-mono text-white">
                {pt.speedA} km/h{pt.gearA ? ` · G${pt.gearA}` : ''}
              </span>
            </div>
          )}
          {pt.speedB != null && (
            <div className="flex items-center justify-between gap-4">
              <span className="font-semibold" style={{ color: colorB }}>{labelB}</span>
              <span className="font-mono text-white">
                {pt.speedB} km/h{pt.gearB ? ` · G${pt.gearB}` : ''}
              </span>
            </div>
          )}
        </div>
      )}
      {mode === 'delta' && pt.speedDelta != null && (
        <div className="flex items-center justify-between gap-4 tabular-nums">
          <span className="text-gray-300">Speed diff ({labelA} − {labelB})</span>
          <span
            className="font-mono font-semibold"
            style={{ color: pt.speedDelta >= 0 ? colorA : colorB }}
          >
            {pt.speedDelta > 0 ? `+${pt.speedDelta}` : pt.speedDelta} km/h
          </span>
        </div>
      )}
      {mode === 'inputs' && (
        <div className="space-y-1 tabular-nums">
          {pt.throttleA != null && (
            <div className="flex items-center justify-between gap-4">
              <span className="font-semibold" style={{ color: colorA }}>{labelA}</span>
              <span className="font-mono text-white">
                Thr {pt.throttleA}% · Brk {pt.brakeA ?? 0}%
              </span>
            </div>
          )}
          {pt.throttleB != null && (
            <div className="flex items-center justify-between gap-4">
              <span className="font-semibold" style={{ color: colorB }}>{labelB}</span>
              <span className="font-mono text-white">
                Thr {pt.throttleB}% · Brk {pt.brakeB ?? 0}%
              </span>
            </div>
          )}
        </div>
      )}
      {mode === 'gear' && (
        <div className="space-y-1 tabular-nums">
          {pt.gearA != null && (
            <div className="flex items-center justify-between gap-4">
              <span className="font-semibold" style={{ color: colorA }}>{labelA}</span>
              <span className="font-mono text-white">
                G{pt.gearA}{pt.rpmA ? ` · ${pt.rpmA.toLocaleString()} rpm` : ''}
              </span>
            </div>
          )}
          {pt.gearB != null && (
            <div className="flex items-center justify-between gap-4">
              <span className="font-semibold" style={{ color: colorB }}>{labelB}</span>
              <span className="font-mono text-white">
                G{pt.gearB}{pt.rpmB ? ` · ${pt.rpmB.toLocaleString()} rpm` : ''}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function LapTelemetry() {
  const [year, setYear] = useState<number>(2025);
  const [selectedMeetingKey, setSelectedMeetingKey] = useState<number | null>(null);
  const [selectedSessionKey, setSelectedSessionKey] = useState<number | null>(null);
  const [driverNumA, setDriverNumA] = useState<number | null>(null);
  const [driverNumB, setDriverNumB] = useState<number | null>(null);
  const [lapChoiceA, setLapChoiceA] = useState<'best' | number>('best');
  const [lapChoiceB, setLapChoiceB] = useState<'best' | number>('best');
  const [inputChannel, setInputChannel] = useState<'throttle' | 'brake'>('throttle');
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => isReducedMotionActive());

  useEffect(() => {
    setReducedMotion(isReducedMotionActive());
    return subscribeReducedMotion(setReducedMotion);
  }, []);

  // 1. Fetch completed OpenF1 meetings for the selected season
  const meetingsQuery = useQuery({
    queryKey: ['telemetry', 'meetings', year],
    staleTime: 10 * 60 * 1000,
    retry: 1,
    queryFn: async () => {
      const res = await fetchOpenF1Json<OpenF1Meeting[]>(`/meetings?year=${year}`);
      const list = Array.isArray(res.data) ? res.data : [];
      const now = Date.now();
      const completed = list.filter((m) => {
        if (!m.date_start) return true;
        const ms = Date.parse(m.date_start);
        return !Number.isFinite(ms) || ms <= now - 2 * 3600_000;
      });
      return {
        meetings: completed,
        liveLocked: res.liveLocked,
        rateLimited: res.rateLimited,
      };
    },
  });

  const meetings = meetingsQuery.data?.meetings ?? [];

  // Default to latest completed meeting in the list
  const effectiveMeetingKey = useMemo(() => {
    if (selectedMeetingKey != null && meetings.some((m) => m.meeting_key === selectedMeetingKey)) {
      return selectedMeetingKey;
    }
    return meetings.length > 0 ? meetings[meetings.length - 1].meeting_key : null;
  }, [meetings, selectedMeetingKey]);

  const activeMeetingIndex = meetings.findIndex((m) => m.meeting_key === effectiveMeetingKey);
  const activeMeeting = activeMeetingIndex >= 0 ? meetings[activeMeetingIndex] : null;

  // 2. Fetch sessions for the active Grand Prix
  const sessionsQuery = useQuery({
    queryKey: ['telemetry', 'sessions', effectiveMeetingKey],
    enabled: effectiveMeetingKey != null,
    staleTime: 10 * 60 * 1000,
    retry: 1,
    queryFn: async () => {
      const res = await fetchOpenF1Json<OpenF1Session[]>(`/sessions?meeting_key=${effectiveMeetingKey}`);
      const list = Array.isArray(res.data) ? res.data : [];
      const now = Date.now();
      const finished = list.filter((s) => {
        const end = s.date_end ? Date.parse(s.date_end) : s.date_start ? Date.parse(s.date_start) + 3 * 3600_000 : 0;
        return !end || end <= now;
      });
      finished.sort((a, b) => sessionPriority(a) - sessionPriority(b));
      return {
        sessions: finished,
        liveLocked: res.liveLocked,
        rateLimited: res.rateLimited,
      };
    },
  });

  const sessions = sessionsQuery.data?.sessions ?? [];
  const effectiveSessionKey = useMemo(() => {
    if (selectedSessionKey != null && sessions.some((s) => s.session_key === selectedSessionKey)) {
      return selectedSessionKey;
    }
    return sessions[0]?.session_key ?? null;
  }, [sessions, selectedSessionKey]);

  // 3. Fetch drivers for the active session
  const driversQuery = useQuery({
    queryKey: ['telemetry', 'drivers', effectiveSessionKey],
    enabled: effectiveSessionKey != null,
    staleTime: 10 * 60 * 1000,
    retry: 1,
    queryFn: async () => {
      const res = await fetchOpenF1Json<OpenF1Driver[]>(`/drivers?session_key=${effectiveSessionKey}`);
      const list = Array.isArray(res.data) ? res.data : [];
      // Deduplicate by driver_number
      const seen = new Set<number>();
      const unique: OpenF1Driver[] = [];
      for (const d of list) {
        if (typeof d.driver_number !== 'number' || seen.has(d.driver_number)) continue;
        seen.add(d.driver_number);
        unique.push(d);
      }
      return {
        drivers: unique,
        liveLocked: res.liveLocked,
        rateLimited: res.rateLimited,
      };
    },
  });

  const drivers = driversQuery.data?.drivers ?? [];

  const effectiveDriverNumA = useMemo(() => {
    if (driverNumA != null && drivers.some((d) => d.driver_number === driverNumA)) return driverNumA;
    return drivers[0]?.driver_number ?? null;
  }, [drivers, driverNumA]);

  const effectiveDriverNumB = useMemo(() => {
    if (driverNumB != null && drivers.some((d) => d.driver_number === driverNumB)) return driverNumB;
    const alt = drivers.find((d) => d.driver_number !== effectiveDriverNumA);
    return alt?.driver_number ?? drivers[0]?.driver_number ?? null;
  }, [drivers, driverNumB, effectiveDriverNumA]);

  const driverA = drivers.find((d) => d.driver_number === effectiveDriverNumA) ?? null;
  const driverB = drivers.find((d) => d.driver_number === effectiveDriverNumB) ?? null;

  // 4. Fetch laps for Driver A & Driver B (only when both driver numbers are resolved)
  const lapsAQuery = useQuery({
    queryKey: ['telemetry', 'laps', effectiveSessionKey, effectiveDriverNumA],
    enabled: effectiveSessionKey != null && effectiveDriverNumA != null,
    staleTime: 10 * 60 * 1000,
    retry: 1,
    queryFn: async () => {
      const res = await fetchOpenF1Json<TelemetryLap[]>(
        `/laps?session_key=${effectiveSessionKey}&driver_number=${effectiveDriverNumA}`,
      );
      const list = Array.isArray(res.data) ? res.data.filter(isValidTimedLap) : [];
      return { laps: list, liveLocked: res.liveLocked, rateLimited: res.rateLimited };
    },
  });

  const lapsBQuery = useQuery({
    queryKey: ['telemetry', 'laps', effectiveSessionKey, effectiveDriverNumB],
    enabled: effectiveSessionKey != null && effectiveDriverNumB != null,
    staleTime: 10 * 60 * 1000,
    retry: 1,
    queryFn: async () => {
      const res = await fetchOpenF1Json<TelemetryLap[]>(
        `/laps?session_key=${effectiveSessionKey}&driver_number=${effectiveDriverNumB}`,
      );
      const list = Array.isArray(res.data) ? res.data.filter(isValidTimedLap) : [];
      return { laps: list, liveLocked: res.liveLocked, rateLimited: res.rateLimited };
    },
  });

  const lapsA = lapsAQuery.data?.laps ?? [];
  const lapsB = lapsBQuery.data?.laps ?? [];
  const bestLapA = useMemo(() => pickBestLap(lapsA), [lapsA]);
  const bestLapB = useMemo(() => pickBestLap(lapsB), [lapsB]);

  const activeLapA = useMemo(() => {
    if (lapChoiceA === 'best') return bestLapA;
    return lapsA.find((l) => l.lap_number === lapChoiceA) ?? bestLapA;
  }, [lapChoiceA, lapsA, bestLapA]);

  const activeLapB = useMemo(() => {
    if (lapChoiceB === 'best') return bestLapB;
    return lapsB.find((l) => l.lap_number === lapChoiceB) ?? bestLapB;
  }, [lapChoiceB, lapsB, bestLapB]);

  const winA = useMemo(() => computeLapTimeWindow(activeLapA), [activeLapA]);
  const winB = useMemo(() => computeLapTimeWindow(activeLapB), [activeLapB]);

  // 5. Fetch car_data ONLY for the selected single lap window of Driver A & Driver B (~350 samples each)
  const carDataAQuery = useQuery({
    queryKey: ['telemetry', 'car_data', effectiveSessionKey, effectiveDriverNumA, activeLapA?.lap_number ?? null],
    enabled: effectiveSessionKey != null && effectiveDriverNumA != null && winA != null,
    staleTime: 15 * 60 * 1000,
    retry: 1,
    queryFn: async () => {
      if (!winA) return { samples: [] as TelemetryCarSample[], liveLocked: false, rateLimited: false };
      const q = `/car_data?session_key=${effectiveSessionKey}&driver_number=${effectiveDriverNumA}&date>=${encodeURIComponent(winA.startIso)}&date<=${encodeURIComponent(winA.endIso)}`;
      const res = await fetchOpenF1Json<TelemetryCarSample[]>(q);
      return {
        samples: Array.isArray(res.data) ? res.data : [],
        liveLocked: res.liveLocked,
        rateLimited: res.rateLimited,
      };
    },
  });

  const carDataBQuery = useQuery({
    queryKey: ['telemetry', 'car_data', effectiveSessionKey, effectiveDriverNumB, activeLapB?.lap_number ?? null],
    enabled: effectiveSessionKey != null && effectiveDriverNumB != null && winB != null,
    staleTime: 15 * 60 * 1000,
    retry: 1,
    queryFn: async () => {
      if (!winB) return { samples: [] as TelemetryCarSample[], liveLocked: false, rateLimited: false };
      const q = `/car_data?session_key=${effectiveSessionKey}&driver_number=${effectiveDriverNumB}&date>=${encodeURIComponent(winB.startIso)}&date<=${encodeURIComponent(winB.endIso)}`;
      const res = await fetchOpenF1Json<TelemetryCarSample[]>(q);
      return {
        samples: Array.isArray(res.data) ? res.data : [],
        liveLocked: res.liveLocked,
        rateLimited: res.rateLimited,
      };
    },
  });

  const samplesA = carDataAQuery.data?.samples ?? [];
  const samplesB = carDataBQuery.data?.samples ?? [];

  const alignedData = useMemo(
    () => buildAlignedTelemetryComparison(samplesA, samplesB, activeLapA, activeLapB, 100),
    [samplesA, samplesB, activeLapA, activeLapB],
  );

  const summaryA = useMemo(() => summarizeTelemetry(samplesA, winA), [samplesA, winA]);
  const summaryB = useMemo(() => summarizeTelemetry(samplesB, winB), [samplesB, winB]);

  const colorA = normalizeTeamColor(driverA?.team_colour, '#E10600');
  const colorB = pickSecondaryColor(colorA, driverB?.team_colour);
  const labelA = formatShortDriver(driverA, 'Driver A');
  const labelB = formatShortDriver(driverB, 'Driver B');

  const lapGapSec =
    activeLapA?.lap_duration != null && activeLapB?.lap_duration != null
      ? activeLapA.lap_duration - activeLapB.lap_duration
      : null;

  const anyLiveLocked = Boolean(
    meetingsQuery.data?.liveLocked ||
      sessionsQuery.data?.liveLocked ||
      driversQuery.data?.liveLocked ||
      lapsAQuery.data?.liveLocked ||
      lapsBQuery.data?.liveLocked ||
      carDataAQuery.data?.liveLocked ||
      carDataBQuery.data?.liveLocked,
  );

  const anyRateLimited = Boolean(
    meetingsQuery.data?.rateLimited ||
      sessionsQuery.data?.rateLimited ||
      driversQuery.data?.rateLimited ||
      lapsAQuery.data?.rateLimited ||
      lapsBQuery.data?.rateLimited ||
      carDataAQuery.data?.rateLimited ||
      carDataBQuery.data?.rateLimited,
  );

  const changeYear = (nextYear: number) => {
    setYear(nextYear);
    setSelectedMeetingKey(null);
    setSelectedSessionKey(null);
    setDriverNumA(null);
    setDriverNumB(null);
    setLapChoiceA('best');
    setLapChoiceB('best');
  };

  const changeMeeting = (key: number) => {
    setSelectedMeetingKey(key);
    setSelectedSessionKey(null);
    setDriverNumA(null);
    setDriverNumB(null);
    setLapChoiceA('best');
    setLapChoiceB('best');
  };

  const changeSession = (key: number) => {
    setSelectedSessionKey(key);
    setDriverNumA(null);
    setDriverNumB(null);
    setLapChoiceA('best');
    setLapChoiceB('best');
  };

  const swapDrivers = () => {
    setDriverNumA(effectiveDriverNumB);
    setDriverNumB(effectiveDriverNumA);
    setLapChoiceA(lapChoiceB);
    setLapChoiceB(lapChoiceA);
  };

  const isLoading =
    meetingsQuery.isLoading ||
    sessionsQuery.isLoading ||
    driversQuery.isLoading ||
    lapsAQuery.isLoading ||
    lapsBQuery.isLoading ||
    carDataAQuery.isLoading ||
    carDataBQuery.isLoading;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Lap Telemetry"
        subtitle="Post-session car telemetry comparison (speed, throttle, brake, gear) via OpenF1"
        icon={Activity}
      />

      {/* Selector Control Deck */}
      <section
        aria-label="Session and driver selectors"
        className="rounded-xl border border-gray-800 bg-surface p-4 space-y-4"
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          {/* Season */}
          <div className="md:col-span-2">
            <label htmlFor="tel-year" className="mb-1 block text-xs font-medium uppercase tracking-wider text-gray-400">
              Season
            </label>
            <select
              id="tel-year"
              value={year}
              onChange={(e) => changeYear(Number(e.target.value))}
              className="min-h-[44px] w-full rounded-lg border border-gray-700 bg-gray-900 px-3 text-sm text-white focus:border-f1-red focus:outline-none"
            >
              {YEARS.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          {/* Grand Prix */}
          <div className="md:col-span-6">
            <label htmlFor="tel-meeting" className="mb-1 block text-xs font-medium uppercase tracking-wider text-gray-400">
              Grand Prix
            </label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Previous Grand Prix"
                disabled={activeMeetingIndex <= 0}
                onClick={() => activeMeetingIndex > 0 && changeMeeting(meetings[activeMeetingIndex - 1].meeting_key)}
                className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-lg border border-gray-700 bg-gray-900 text-gray-300 hover:border-gray-500 hover:text-white disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <select
                id="tel-meeting"
                value={effectiveMeetingKey ?? ''}
                onChange={(e) => changeMeeting(Number(e.target.value))}
                disabled={meetings.length === 0}
                className="min-h-[44px] w-full min-w-0 rounded-lg border border-gray-700 bg-gray-900 px-3 text-sm text-white focus:border-f1-red focus:outline-none disabled:opacity-50"
              >
                {meetings.length === 0 ? (
                  <option value="">No completed sessions</option>
                ) : (
                  meetings.map((m) => (
                    <option key={m.meeting_key} value={m.meeting_key}>
                      {m.meeting_name}
                    </option>
                  ))
                )}
              </select>
              <button
                type="button"
                aria-label="Next Grand Prix"
                disabled={activeMeetingIndex === -1 || activeMeetingIndex >= meetings.length - 1}
                onClick={() =>
                  activeMeetingIndex >= 0 &&
                  activeMeetingIndex < meetings.length - 1 &&
                  changeMeeting(meetings[activeMeetingIndex + 1].meeting_key)
                }
                className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-lg border border-gray-700 bg-gray-900 text-gray-300 hover:border-gray-500 hover:text-white disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Session */}
          <div className="md:col-span-4">
            <label htmlFor="tel-session" className="mb-1 block text-xs font-medium uppercase tracking-wider text-gray-400">
              Session
            </label>
            <select
              id="tel-session"
              value={effectiveSessionKey ?? ''}
              onChange={(e) => changeSession(Number(e.target.value))}
              disabled={sessions.length === 0}
              className="min-h-[44px] w-full rounded-lg border border-gray-700 bg-gray-900 px-3 text-sm text-white focus:border-f1-red focus:outline-none disabled:opacity-50"
            >
              {sessions.length === 0 ? (
                <option value="">Unavailable</option>
              ) : (
                sessions.map((s) => (
                  <option key={s.session_key} value={s.session_key}>
                    {s.session_name}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        {/* Driver A vs Driver B + Lap selectors */}
        {drivers.length > 0 && (
          <div className="grid grid-cols-1 gap-3 border-t border-gray-800/80 pt-3 lg:grid-cols-[1fr_auto_1fr] lg:items-end">
            {/* Driver A */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_140px]">
              <div>
                <label htmlFor="tel-driver-a" className="mb-1 flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-gray-400">
                  <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: colorA }} />
                  Driver 1
                </label>
                <select
                  id="tel-driver-a"
                  value={effectiveDriverNumA ?? ''}
                  onChange={(e) => {
                    setDriverNumA(Number(e.target.value));
                    setLapChoiceA('best');
                  }}
                  className="min-h-[44px] w-full rounded-lg border border-gray-700 bg-gray-900 px-3 text-sm text-white focus:border-f1-red focus:outline-none"
                >
                  {drivers.map((d) => (
                    <option key={d.driver_number} value={d.driver_number}>
                      {formatDriverLabel(d)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="tel-lap-a" className="mb-1 block text-xs font-medium uppercase tracking-wider text-gray-400">
                  Lap
                </label>
                <select
                  id="tel-lap-a"
                  value={lapChoiceA === 'best' ? 'best' : String(lapChoiceA)}
                  onChange={(e) => setLapChoiceA(e.target.value === 'best' ? 'best' : Number(e.target.value))}
                  disabled={lapsA.length === 0}
                  className="min-h-[44px] w-full rounded-lg border border-gray-700 bg-gray-900 px-3 text-sm font-mono text-white focus:border-f1-red focus:outline-none"
                >
                  <option value="best">
                    Best ({bestLapA ? formatLapTime(bestLapA.lap_duration) : '—'})
                  </option>
                  {lapsA.map((l) => (
                    <option key={l.lap_number} value={l.lap_number}>
                      L{l.lap_number} · {formatLapTime(l.lap_duration)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Swap button */}
            <div className="flex justify-center">
              <button
                type="button"
                onClick={swapDrivers}
                aria-label="Swap Driver 1 and Driver 2"
                className="flex h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-gray-700 bg-gray-900 px-3 text-xs font-semibold uppercase tracking-wider text-gray-300 hover:border-gray-500 hover:text-white lg:w-[44px] lg:px-0"
                title="Swap drivers"
              >
                <ArrowLeftRight className="h-4 w-4" />
                <span className="lg:hidden">Swap</span>
              </button>
            </div>

            {/* Driver B */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_140px]">
              <div>
                <label htmlFor="tel-driver-b" className="mb-1 flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-gray-400">
                  <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: colorB }} />
                  Driver 2
                </label>
                <select
                  id="tel-driver-b"
                  value={effectiveDriverNumB ?? ''}
                  onChange={(e) => {
                    setDriverNumB(Number(e.target.value));
                    setLapChoiceB('best');
                  }}
                  className="min-h-[44px] w-full rounded-lg border border-gray-700 bg-gray-900 px-3 text-sm text-white focus:border-f1-red focus:outline-none"
                >
                  {drivers.map((d) => (
                    <option key={d.driver_number} value={d.driver_number}>
                      {formatDriverLabel(d)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="tel-lap-b" className="mb-1 block text-xs font-medium uppercase tracking-wider text-gray-400">
                  Lap
                </label>
                <select
                  id="tel-lap-b"
                  value={lapChoiceB === 'best' ? 'best' : String(lapChoiceB)}
                  onChange={(e) => setLapChoiceB(e.target.value === 'best' ? 'best' : Number(e.target.value))}
                  disabled={lapsB.length === 0}
                  className="min-h-[44px] w-full rounded-lg border border-gray-700 bg-gray-900 px-3 text-sm font-mono text-white focus:border-f1-red focus:outline-none"
                >
                  <option value="best">
                    Best ({bestLapB ? formatLapTime(bestLapB.lap_duration) : '—'})
                  </option>
                  {lapsB.map((l) => (
                    <option key={l.lap_number} value={l.lap_number}>
                      L{l.lap_number} · {formatLapTime(l.lap_duration)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* States */}
      {isLoading ? (
        <div className="flex min-h-[260px] items-center justify-center rounded-xl border border-gray-800 bg-surface">
          <PageLoader message="Loading OpenF1 telemetry..." />
        </div>
      ) : anyLiveLocked ? (
        <ErrorState
          title="Live session locked by OpenF1"
          message="OpenF1 restricts real-time telemetry while a live session is active. Select a completed historical race or season (such as 2025 or 2024) for free post-session telemetry."
          onRetry={() => meetingsQuery.refetch()}
        />
      ) : anyRateLimited ? (
        <ErrorState
          title="OpenF1 rate limit reached"
          message="Too many rapid telemetry requests were sent to OpenF1. Wait a few seconds and try again."
          onRetry={() => {
            carDataAQuery.refetch();
            carDataBQuery.refetch();
          }}
        />
      ) : meetings.length === 0 ? (
        <EmptyState
          title={`No completed OpenF1 telemetry sessions found for ${year}`}
          message={
            year === 2026
              ? 'OpenF1 historical telemetry is freely available for completed 2023–2025 sessions. Switch to 2025 to explore car telemetry traces.'
              : 'No completed sessions were returned by OpenF1 for this selection.'
          }
          action={
            year === 2026 ? (
              <button
                type="button"
                onClick={() => changeYear(2025)}
                className="min-h-[40px] rounded-lg bg-f1-red px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
              >
                Load 2025 Season Telemetry
              </button>
            ) : (
              <button
                type="button"
                onClick={() => meetingsQuery.refetch()}
                className="min-h-[40px] rounded-lg border border-gray-700 bg-gray-900 px-4 py-2 text-sm font-semibold text-white hover:border-gray-500"
              >
                Retry OpenF1
              </button>
            )
          }
        />
      ) : alignedData.length === 0 ? (
        <EmptyState
          title="Telemetry samples unavailable for this lap"
          message="Try choosing a different timed lap, another driver, or the Qualifying / Race session for this Grand Prix."
        />
      ) : (
        <>
          {/* Summary KPI comparison cards */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {[
              {
                driver: driverA,
                lap: activeLapA,
                summary: summaryA,
                color: colorA,
                tag: 'Driver 1',
                gap: lapGapSec,
              },
              {
                driver: driverB,
                lap: activeLapB,
                summary: summaryB,
                color: colorB,
                tag: 'Driver 2',
                gap: lapGapSec != null ? -lapGapSec : null,
              },
            ].map((item, idx) => (
              <div
                key={idx}
                className="relative overflow-hidden rounded-xl border border-gray-800 bg-surface p-4"
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-[2px]"
                  style={{ background: `linear-gradient(90deg, ${item.color}, transparent 75%)` }}
                />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <DriverAvatar
                      code={item.driver?.name_acronym ?? ''}
                      name={item.driver?.full_name ?? item.driver?.broadcast_name ?? `Driver ${idx + 1}`}
                      team={item.driver?.team_name ?? ''}
                      size={44}
                    />
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-gray-400">
                        {item.tag} · Lap {item.lap?.lap_number ?? '—'}
                      </p>
                      <h2 className="truncate font-f1 text-base font-bold text-white">
                        {item.driver?.full_name || item.driver?.broadcast_name || `Driver #${item.driver?.driver_number}`}
                      </h2>
                      <p className="truncate text-xs text-gray-400">{item.driver?.team_name ?? '—'}</p>
                    </div>
                  </div>
                  <div className="text-right tabular-nums">
                    <p className="font-f1 text-xl font-black text-white">
                      {formatLapTime(item.lap?.lap_duration)}
                    </p>
                    {item.gap != null && Math.abs(item.gap) > 0.0005 && (
                      <p
                        className="font-mono text-xs font-semibold"
                        style={{ color: item.gap < 0 ? '#34D399' : '#F87171' }}
                      >
                        {item.gap > 0 ? `+${item.gap.toFixed(3)}s` : `${item.gap.toFixed(3)}s`}
                      </p>
                    )}
                  </div>
                </div>

                {/* Metrics row */}
                <div className="mt-4 grid grid-cols-2 gap-2 border-t border-gray-800/80 pt-3 sm:grid-cols-4">
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-gray-400">Top speed</p>
                    <p className="mt-0.5 font-mono text-sm font-bold text-white tabular-nums">
                      {item.summary ? `${item.summary.topSpeed} km/h` : '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-gray-400">Avg speed</p>
                    <p className="mt-0.5 font-mono text-sm font-bold text-white tabular-nums">
                      {item.summary ? `${item.summary.avgSpeed} km/h` : '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-gray-400">Full throttle</p>
                    <p className="mt-0.5 font-mono text-sm font-bold text-emerald-400 tabular-nums">
                      {item.summary ? `${item.summary.fullThrottlePct}%` : '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-gray-400">Braking</p>
                    <p className="mt-0.5 font-mono text-sm font-bold text-red-400 tabular-nums">
                      {item.summary ? `${item.summary.brakingPct}%` : '—'}
                    </p>
                  </div>
                </div>

                {/* Sectors */}
                {(item.lap?.duration_sector_1 || item.lap?.duration_sector_2 || item.lap?.duration_sector_3) && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-400 tabular-nums">
                    <span>S1 <strong className="font-mono text-gray-200">{item.lap.duration_sector_1?.toFixed(3) ?? '—'}s</strong></span>
                    <span>S2 <strong className="font-mono text-gray-200">{item.lap.duration_sector_2?.toFixed(3) ?? '—'}s</strong></span>
                    <span>S3 <strong className="font-mono text-gray-200">{item.lap.duration_sector_3?.toFixed(3) ?? '—'}s</strong></span>
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Chart 1: Speed trace */}
          <section className="rounded-xl border border-gray-800 bg-surface p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Gauge className="h-4 w-4 text-f1-red" />
                <h3 className="font-f1 text-sm font-bold uppercase tracking-wider text-white">
                  Speed Trace (km/h)
                </h3>
              </div>
              <div className="flex items-center gap-4 text-xs">
                <span className="flex items-center gap-1.5 text-gray-200">
                  <span className="inline-block h-0.5 w-4" style={{ backgroundColor: colorA }} />
                  {labelA}
                </span>
                <span className="flex items-center gap-1.5 text-gray-200">
                  <span className="inline-block h-0.5 w-4" style={{ backgroundColor: colorB }} />
                  {labelB}
                </span>
              </div>
            </div>
            <div className="h-64 w-full sm:h-72">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={alignedData} syncId="lap-telemetry-sync" margin={{ top: 6, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.07)" />
                  <XAxis
                    dataKey="progress"
                    tickFormatter={(v) => `${v}%`}
                    stroke="#6B7280"
                    tick={{ fill: '#9CA3AF', fontSize: 11 }}
                    interval={9}
                  />
                  <YAxis
                    stroke="#6B7280"
                    tick={{ fill: '#9CA3AF', fontSize: 11 }}
                    domain={[40, 'dataMax + 15']}
                  />
                  <Tooltip
                    content={
                      <TelemetryChartTooltip
                        labelA={labelA}
                        labelB={labelB}
                        colorA={colorA}
                        colorB={colorB}
                        mode="speed"
                      />
                    }
                  />
                  <Line
                    type="monotone"
                    dataKey="speedA"
                    stroke={colorA}
                    strokeWidth={2}
                    dot={false}
                    isAnimationActive={!reducedMotion}
                  />
                  <Line
                    type="monotone"
                    dataKey="speedB"
                    stroke={colorB}
                    strokeWidth={2}
                    dot={false}
                    isAnimationActive={!reducedMotion}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* Chart 2: Speed Delta */}
          <section className="rounded-xl border border-gray-800 bg-surface p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Timer className="h-4 w-4 text-sky-400" />
                <h3 className="font-f1 text-sm font-bold uppercase tracking-wider text-white">
                  Speed Difference ({labelA} − {labelB})
                </h3>
              </div>
              <span className="text-xs text-gray-400">
                Above 0: {labelA} faster · Below 0: {labelB} faster
              </span>
            </div>
            <div className="h-44 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={alignedData} syncId="lap-telemetry-sync" margin={{ top: 6, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.07)" />
                  <XAxis
                    dataKey="progress"
                    tickFormatter={(v) => `${v}%`}
                    stroke="#6B7280"
                    tick={{ fill: '#9CA3AF', fontSize: 11 }}
                    interval={9}
                  />
                  <YAxis
                    stroke="#6B7280"
                    tick={{ fill: '#9CA3AF', fontSize: 11 }}
                    tickFormatter={(v) => `${v > 0 ? `+${v}` : v}`}
                  />
                  <ReferenceLine y={0} stroke="rgba(255,255,255,0.28)" />
                  <Tooltip
                    content={
                      <TelemetryChartTooltip
                        labelA={labelA}
                        labelB={labelB}
                        colorA={colorA}
                        colorB={colorB}
                        mode="delta"
                      />
                    }
                  />
                  <Area
                    type="monotone"
                    dataKey="speedDelta"
                    stroke="#38BDF8"
                    fill="rgba(56,189,248,0.16)"
                    strokeWidth={1.75}
                    isAnimationActive={!reducedMotion}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* Charts 3 & 4: Throttle/Brake + Gear side-by-side on large screens */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <section className="rounded-xl border border-gray-800 bg-surface p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Flame className="h-4 w-4 text-emerald-400" />
                  <h3 className="font-f1 text-sm font-bold uppercase tracking-wider text-white">
                    {inputChannel === 'throttle' ? 'Throttle (%)' : 'Brake (%)'}
                  </h3>
                </div>
                <div
                  role="radiogroup"
                  aria-label="Pedal input trace"
                  className="inline-flex items-center gap-1 rounded-lg border border-gray-700/70 bg-gray-900/80 p-0.5"
                >
                  {(['throttle', 'brake'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      role="radio"
                      aria-checked={inputChannel === mode}
                      onClick={() => setInputChannel(mode)}
                      className={
                        inputChannel === mode
                          ? 'rounded-md bg-f1-red px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-white'
                          : 'rounded-md px-2.5 py-1 text-[11px] font-medium uppercase tracking-wider text-gray-300 hover:text-white'
                      }
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>
              <div className="h-48 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={alignedData} syncId="lap-telemetry-sync" margin={{ top: 6, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.07)" />
                    <XAxis
                      dataKey="progress"
                      tickFormatter={(v) => `${v}%`}
                      stroke="#6B7280"
                      tick={{ fill: '#9CA3AF', fontSize: 11 }}
                      interval={19}
                    />
                    <YAxis domain={[0, 100]} stroke="#6B7280" tick={{ fill: '#9CA3AF', fontSize: 11 }} />
                    <Tooltip
                      content={
                        <TelemetryChartTooltip
                          labelA={labelA}
                          labelB={labelB}
                          colorA={colorA}
                          colorB={colorB}
                          mode="inputs"
                        />
                      }
                    />
                    <Line
                      type="monotone"
                      dataKey={inputChannel === 'throttle' ? 'throttleA' : 'brakeA'}
                      stroke={colorA}
                      strokeWidth={1.8}
                      dot={false}
                      isAnimationActive={!reducedMotion}
                    />
                    <Line
                      type="monotone"
                      dataKey={inputChannel === 'throttle' ? 'throttleB' : 'brakeB'}
                      stroke={colorB}
                      strokeWidth={1.8}
                      dot={false}
                      isAnimationActive={!reducedMotion}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="rounded-xl border border-gray-800 bg-surface p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Zap className="h-4 w-4 text-amber-400" />
                  <h3 className="font-f1 text-sm font-bold uppercase tracking-wider text-white">
                    Gear Selection (1–8)
                  </h3>
                </div>
                <span className="text-xs text-gray-400">
                  {activeMeeting?.meeting_name ?? 'Session'}
                </span>
              </div>
              <div className="h-48 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={alignedData} syncId="lap-telemetry-sync" margin={{ top: 6, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.07)" />
                    <XAxis
                      dataKey="progress"
                      tickFormatter={(v) => `${v}%`}
                      stroke="#6B7280"
                      tick={{ fill: '#9CA3AF', fontSize: 11 }}
                      interval={19}
                    />
                    <YAxis domain={[1, 8]} ticks={[1, 2, 3, 4, 5, 6, 7, 8]} stroke="#6B7280" tick={{ fill: '#9CA3AF', fontSize: 11 }} />
                    <Tooltip
                      content={
                        <TelemetryChartTooltip
                          labelA={labelA}
                          labelB={labelB}
                          colorA={colorA}
                          colorB={colorB}
                          mode="gear"
                        />
                      }
                    />
                    <Line type="stepAfter" dataKey="gearA" stroke={colorA} strokeWidth={1.8} dot={false} isAnimationActive={!reducedMotion} />
                    <Line type="stepAfter" dataKey="gearB" stroke={colorB} strokeWidth={1.8} dot={false} isAnimationActive={!reducedMotion} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
