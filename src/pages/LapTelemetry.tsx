import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  Gauge,
  Info,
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
import { useAppStore } from '@/hooks/useAppStore';
import { fetchOpenF1, OpenF1Error, type OpenF1ErrorKind } from '@/lib/openf1Client';
import {
  compareTelemetry,
  computeLapTimeWindow,
  isValidTimedLap,
  pickBestLap,
  summarizeTelemetry,
  type AlignedTelemetryPoint,
  type DriverTelemetrySummary,
  type TelemetryAlignment,
  type TelemetryCarSample,
  type TelemetryLap,
  type TelemetryWindow,
} from '@/lib/telemetry';

const FIRST_YEAR = 2023; // OpenF1 history starts in 2023
const CURRENT_YEAR = new Date().getFullYear();
const YEARS: number[] = Array.from({ length: Math.max(1, CURRENT_YEAR - FIRST_YEAR + 1) }, (_, i) => CURRENT_YEAR - i);
const STALE_MS = 10 * 60 * 1000;
const IMMUTABLE_STALE_MS = 60 * 60 * 1000;
const X_TICKS = [0, 25, 50, 75, 100];
const EMPTY: never[] = [];

interface OpenF1Meeting {
  meeting_key: number;
  meeting_name: string;
  meeting_official_name?: string | null;
  location?: string | null;
  country_name?: string | null;
  date_start?: string | null;
  is_cancelled?: boolean | null;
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

// ---- data access -----------------------------------------------------------------------------

/** Locked access is permanent until the live session ends; a network blip deserves one retry. */
const retryPolicy = (failureCount: number, error: unknown) =>
  error instanceof OpenF1Error && error.kind === 'network' && failureCount < 1;

const orEmpty = <T,>(list: T[] | undefined): T[] => list ?? (EMPTY as T[]);

function useLaps(sessionKey: number | null, driverNumber: number | null) {
  return useQuery({
    queryKey: ['telemetry', 'laps', sessionKey, driverNumber],
    enabled: sessionKey != null && driverNumber != null,
    staleTime: IMMUTABLE_STALE_MS,
    gcTime: IMMUTABLE_STALE_MS,
    retry: retryPolicy,
    queryFn: async ({ signal }) => {
      const list = await fetchOpenF1<TelemetryLap>(
        `/laps?session_key=${sessionKey}&driver_number=${driverNumber}`,
        { signal },
      );
      return list.filter(isValidTimedLap).sort((a, b) => a.lap_number - b.lap_number);
    },
  });
}

function useCarData(
  sessionKey: number | null,
  driverNumber: number | null,
  lapNumber: number | null,
  win: TelemetryWindow | null,
) {
  return useQuery({
    queryKey: ['telemetry', 'car_data', sessionKey, driverNumber, lapNumber],
    enabled: sessionKey != null && driverNumber != null && win != null,
    staleTime: IMMUTABLE_STALE_MS,
    gcTime: IMMUTABLE_STALE_MS,
    retry: retryPolicy,
    queryFn: ({ signal }) =>
      // A single lap window is about 350 samples per driver.
      fetchOpenF1<TelemetryCarSample>(
        `/car_data?session_key=${sessionKey}&driver_number=${driverNumber}` +
          `&date>=${encodeURIComponent(win!.startIso)}&date<=${encodeURIComponent(win!.endIso)}`,
        { signal },
      ),
  });
}

// ---- helpers ---------------------------------------------------------------------------------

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
  const isSprint = name.includes('sprint');
  if (name.includes('qualifying') && !isSprint) return 0;
  if (name.includes('race') && !isSprint) return 1;
  if (name.includes('sprint qualifying') || name.includes('shootout')) return 2;
  if (isSprint) return 3;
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

function lapOptionLabel(lap: TelemetryLap, bestLapNumber: number | undefined): string {
  const flags = [lap.is_pit_out_lap ? 'out lap' : null, lap.lap_number === bestLapNumber ? '★ best' : null]
    .filter(Boolean)
    .join(' · ');
  return `L${lap.lap_number} · ${formatLapTime(lap.lap_duration)}${flags ? ` · ${flags}` : ''}`;
}

function formatSector(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? `${value.toFixed(3)}s` : '—';
}

function signedSeconds(value: number, digits = 3): string {
  return `${value > 0 ? '+' : ''}${value.toFixed(digits)}s`;
}

function errorCopy(kind: OpenF1ErrorKind): { title: string; message: string } {
  switch (kind) {
    case 'locked':
      return {
        title: 'Live session locked by OpenF1',
        message:
          'OpenF1 restricts access while a live session is running. Try again after the session ends, or pick an older season for free post-session telemetry.',
      };
    case 'rate_limited':
      return {
        title: 'OpenF1 rate limit reached',
        message: 'Requests are already paced automatically, but the free limit was still hit. Wait a few seconds, then retry.',
      };
    default:
      return {
        title: 'Could not reach OpenF1',
        message: 'Check your connection and retry. OpenF1 is a community service and can be briefly unavailable.',
      };
  }
}

function worstKind(errors: unknown[]): OpenF1ErrorKind {
  const kinds = errors.map((e) => (e instanceof OpenF1Error ? e.kind : 'network'));
  if (kinds.includes('locked')) return 'locked';
  if (kinds.includes('rate_limited')) return 'rate_limited';
  return 'network';
}

// ---- small UI pieces -------------------------------------------------------------------------

const selectClass =
  'min-h-[44px] w-full min-w-0 rounded-lg border border-gray-700 bg-gray-900 px-3 text-sm text-white focus:border-f1-red focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red/60 disabled:cursor-not-allowed disabled:opacity-50';
const labelClass = 'mb-1 flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-gray-400';
const iconButtonClass =
  'flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-lg border border-gray-700 bg-gray-900 text-gray-300 hover:border-gray-500 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red/60 disabled:cursor-not-allowed disabled:opacity-40';

function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="inline-flex items-center gap-1 rounded-lg border border-gray-700/70 bg-gray-900/80 p-0.5"
    >
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          role="radio"
          aria-checked={value === opt.value}
          onClick={() => onChange(opt.value)}
          className={
            value === opt.value
              ? 'min-h-[32px] rounded-md bg-f1-red px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70'
              : 'min-h-[32px] rounded-md px-3 py-1 text-[11px] font-medium uppercase tracking-wider text-gray-300 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red/60'
          }
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

function ChartCard({
  icon,
  title,
  right,
  ariaLabel,
  heightClass,
  children,
}: {
  icon: React.ReactNode;
  title: React.ReactNode;
  right?: React.ReactNode;
  ariaLabel: string;
  heightClass: string;
  children: React.ReactNode;
}) {
  return (
    <section className="min-w-0 rounded-xl border border-gray-800 bg-surface p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {icon}
          <h3 className="font-f1 text-sm font-bold uppercase tracking-wider text-white">{title}</h3>
        </div>
        {right}
      </div>
      <div role="img" aria-label={ariaLabel} className={`${heightClass} w-full min-w-0`}>
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          {children as React.ReactElement}
        </ResponsiveContainer>
      </div>
    </section>
  );
}

function DriverLegend({ colorA, colorB, labelA, labelB }: { colorA: string; colorB: string; labelA: string; labelB: string }) {
  return (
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
  );
}

type TooltipMode = 'speed' | 'delta' | 'time' | 'inputs' | 'gear';

function TelemetryChartTooltip({
  active,
  payload,
  label,
  labelA,
  labelB,
  colorA,
  colorB,
  mode,
  axisLabel,
}: {
  active?: boolean;
  payload?: Array<{ payload?: AlignedTelemetryPoint }>;
  label?: number | string;
  labelA: string;
  labelB: string;
  colorA: string;
  colorB: string;
  mode: TooltipMode;
  axisLabel: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  const row = (name: string, color: string, value: string) => (
    <div className="flex items-center justify-between gap-4">
      <span className="font-semibold" style={{ color }}>{name}</span>
      <span className="font-mono text-white">{value}</span>
    </div>
  );

  return (
    <div className="rounded-lg border border-gray-700 bg-[#0B0E16]/95 px-3 py-2 text-xs shadow-xl">
      <p className="mb-1.5 font-mono text-[11px] font-semibold text-gray-400">
        {axisLabel} {Number(label).toFixed(0)}%
      </p>
      <div className="space-y-1 tabular-nums">
        {mode === 'speed' && (
          <>
            {pt.speedA != null && row(labelA, colorA, `${pt.speedA} km/h${pt.gearA ? ` · G${pt.gearA}` : ''}`)}
            {pt.speedB != null && row(labelB, colorB, `${pt.speedB} km/h${pt.gearB ? ` · G${pt.gearB}` : ''}`)}
          </>
        )}
        {mode === 'delta' && pt.speedDelta != null && (
          <div className="flex items-center justify-between gap-4">
            <span className="text-gray-300">Speed diff ({labelA} − {labelB})</span>
            <span className="font-mono font-semibold" style={{ color: pt.speedDelta >= 0 ? colorA : colorB }}>
              {pt.speedDelta > 0 ? `+${pt.speedDelta}` : pt.speedDelta} km/h
            </span>
          </div>
        )}
        {mode === 'time' && pt.deltaTime != null && (
          <div className="flex items-center justify-between gap-4">
            <span className="text-gray-300">
              {Math.abs(pt.deltaTime) < 0.0005 ? 'Level' : `${pt.deltaTime > 0 ? labelB : labelA} ahead by`}
            </span>
            <span className="font-mono font-semibold" style={{ color: pt.deltaTime > 0 ? colorB : colorA }}>
              {Math.abs(pt.deltaTime).toFixed(3)}s
            </span>
          </div>
        )}
        {mode === 'inputs' && (
          <>
            {pt.throttleA != null && row(labelA, colorA, `Thr ${pt.throttleA}% · Brk ${pt.brakeA ?? 0}%`)}
            {pt.throttleB != null && row(labelB, colorB, `Thr ${pt.throttleB}% · Brk ${pt.brakeB ?? 0}%`)}
          </>
        )}
        {mode === 'gear' && (
          <>
            {pt.gearA != null && row(labelA, colorA, `G${pt.gearA}${pt.rpmA ? ` · ${pt.rpmA.toLocaleString()} rpm` : ''}`)}
            {pt.gearB != null && row(labelB, colorB, `G${pt.gearB}${pt.rpmB ? ` · ${pt.rpmB.toLocaleString()} rpm` : ''}`)}
          </>
        )}
      </div>
    </div>
  );
}

function DriverLapPicker({
  idPrefix,
  tag,
  color,
  drivers,
  driverNumber,
  onDriver,
  lapChoice,
  onLap,
  laps,
  bestLap,
  lapsLoading,
}: {
  idPrefix: string;
  tag: string;
  color: string;
  drivers: OpenF1Driver[];
  driverNumber: number | null;
  onDriver: (n: number) => void;
  lapChoice: 'best' | number;
  onLap: (choice: 'best' | number) => void;
  laps: TelemetryLap[];
  bestLap: TelemetryLap | null;
  lapsLoading: boolean;
}) {
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_190px]">
      <div>
        <label htmlFor={`${idPrefix}-driver`} className={labelClass}>
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: color }} aria-hidden="true" />
          {tag}
        </label>
        <select
          id={`${idPrefix}-driver`}
          value={driverNumber ?? ''}
          onChange={(e) => onDriver(Number(e.target.value))}
          className={selectClass}
        >
          {drivers.map((d) => (
            <option key={d.driver_number} value={d.driver_number}>
              {formatDriverLabel(d)}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={`${idPrefix}-lap`} className={labelClass}>Lap</label>
        <select
          id={`${idPrefix}-lap`}
          value={lapChoice === 'best' ? 'best' : String(lapChoice)}
          onChange={(e) => onLap(e.target.value === 'best' ? 'best' : Number(e.target.value))}
          disabled={laps.length === 0}
          aria-busy={lapsLoading}
          className={`${selectClass} font-mono`}
        >
          <option value="best">
            {bestLap ? `Best · L${bestLap.lap_number} (${formatLapTime(bestLap.lap_duration)})` : lapsLoading ? 'Loading laps…' : 'No timed laps'}
          </option>
          {laps.map((l) => (
            <option key={l.lap_number} value={l.lap_number}>
              {lapOptionLabel(l, bestLap?.lap_number)}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

function sectorTone(mine: number | null | undefined, other: number | null | undefined): 'faster' | 'neutral' {
  return typeof mine === 'number' && typeof other === 'number' && mine < other ? 'faster' : 'neutral';
}

function DriverSummaryCard({
  tag,
  driver,
  lap,
  otherLap,
  summary,
  color,
  gap,
}: {
  tag: string;
  driver: OpenF1Driver | null;
  lap: TelemetryLap | null;
  otherLap: TelemetryLap | null;
  summary: DriverTelemetrySummary | null;
  color: string;
  gap: number | null;
}) {
  const name = driver?.full_name || driver?.broadcast_name || (driver ? `Driver #${driver.driver_number}` : tag);
  const metric = (label: string, value: string | null, tone = 'text-white') => (
    <div>
      <p className="text-[11px] uppercase tracking-wider text-gray-400">{label}</p>
      <p className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${tone}`}>{value ?? '—'}</p>
    </div>
  );
  const sectors = [
    ['S1', lap?.duration_sector_1, otherLap?.duration_sector_1],
    ['S2', lap?.duration_sector_2, otherLap?.duration_sector_2],
    ['S3', lap?.duration_sector_3, otherLap?.duration_sector_3],
  ] as const;
  const hasSectors = sectors.some(([, mine]) => typeof mine === 'number');

  return (
    <div className="relative overflow-hidden rounded-xl border border-gray-800 bg-surface p-4">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[2px]"
        style={{ background: `linear-gradient(90deg, ${color}, transparent 75%)` }}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <DriverAvatar code={driver?.name_acronym ?? ''} name={name} team={driver?.team_name ?? ''} size={44} />
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-gray-400">
              {tag} · Lap {lap?.lap_number ?? '—'}
              {lap?.is_pit_out_lap ? ' · out lap' : ''}
            </p>
            <h2 className="truncate font-f1 text-base font-bold text-white">{name}</h2>
            <p className="truncate text-xs text-gray-400">{driver?.team_name ?? '—'}</p>
          </div>
        </div>
        <div className="text-right tabular-nums">
          <p className="font-f1 text-xl font-black text-white">{formatLapTime(lap?.lap_duration)}</p>
          {gap != null && Math.abs(gap) > 0.0005 && (
            <p className="font-mono text-xs font-semibold" style={{ color: gap < 0 ? '#34D399' : '#F87171' }}>
              {signedSeconds(gap)}
              <span className="sr-only">{gap < 0 ? ' faster' : ' slower'}</span>
            </p>
          )}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-x-2 gap-y-3 border-t border-gray-800/80 pt-3 sm:grid-cols-3">
        {metric('Top speed', summary ? `${summary.topSpeed} km/h` : null)}
        {metric('Avg speed', summary ? `${summary.avgSpeed} km/h` : null)}
        {metric('Max RPM', summary && summary.maxRpm > 0 ? summary.maxRpm.toLocaleString() : null)}
        {metric('Full throttle', summary ? `${summary.fullThrottlePct}%` : null, 'text-emerald-400')}
        {metric('Braking', summary ? `${summary.brakingPct}%` : null, 'text-red-400')}
        {metric('DRS open', summary ? (summary.hasDrs === false ? 'N/A' : `${summary.drsPct}%`) : null, 'text-sky-300')}
      </div>

      {hasSectors && (
        <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums text-gray-400">
          {sectors.map(([label, mine, other]) => {
            const faster = sectorTone(mine, other) === 'faster';
            return (
              <span key={label}>
                {label}{' '}
                <strong className={`font-mono ${faster ? 'text-emerald-300' : 'text-gray-200'}`}>
                  {formatSector(mine)}
                </strong>
                {faster && <span className="sr-only"> (faster than the other lap)</span>}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ---- page ------------------------------------------------------------------------------------

export function LapTelemetry() {
  const selectedSeason = useAppStore((s) => s.selectedSeason);
  const [year, setYear] = useState<number>(() => Math.max(FIRST_YEAR, Math.min(YEARS[0], selectedSeason)));
  const [yearTouched, setYearTouched] = useState(false);
  const [selectedMeetingKey, setSelectedMeetingKey] = useState<number | null>(null);
  const [selectedSessionKey, setSelectedSessionKey] = useState<number | null>(null);
  const [driverNumA, setDriverNumA] = useState<number | null>(null);
  const [driverNumB, setDriverNumB] = useState<number | null>(null);
  const [lapChoiceA, setLapChoiceA] = useState<'best' | number>('best');
  const [lapChoiceB, setLapChoiceB] = useState<'best' | number>('best');
  const [inputChannel, setInputChannel] = useState<'throttle' | 'brake'>('throttle');
  const [alignBy, setAlignBy] = useState<TelemetryAlignment>('distance');
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => isReducedMotionActive());

  useEffect(() => {
    const clamped = Math.max(FIRST_YEAR, Math.min(YEARS[0], selectedSeason));
    setYear(clamped);
    setYearTouched(false);
    setSelectedMeetingKey(null);
    setSelectedSessionKey(null);
    setDriverNumA(null);
    setDriverNumB(null);
  }, [selectedSeason]);

  useEffect(() => {
    setReducedMotion(isReducedMotionActive());
    return subscribeReducedMotion(setReducedMotion);
  }, []);

  // 1. Completed meetings for the selected season (excluding cancelled weekends)
  const meetingsQuery = useQuery({
    queryKey: ['telemetry', 'meetings', year],
    staleTime: STALE_MS,
    retry: retryPolicy,
    queryFn: async ({ signal }) => {
      const list = await fetchOpenF1<OpenF1Meeting>(`/meetings?year=${year}`, { signal });
      const now = Date.now();
      return list.filter((m) => {
        if (m.is_cancelled) return false;
        if (!m.date_start) return true;
        const ms = Date.parse(m.date_start);
        return !Number.isFinite(ms) || ms <= now - 2 * 3600_000;
      });
    },
  });
  const meetings = orEmpty(meetingsQuery.data);
  const meetingNameCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of meetings) {
      counts.set(m.meeting_name, (counts.get(m.meeting_name) ?? 0) + 1);
    }
    return counts;
  }, [meetings]);

  // If the newest season has nothing yet (e.g. in January), quietly show the previous one.
  useEffect(() => {
    if (yearTouched || !meetingsQuery.isSuccess || meetings.length > 0 || year <= FIRST_YEAR) return;
    setYear(year - 1);
  }, [yearTouched, meetingsQuery.isSuccess, meetings.length, year]);

  const effectiveMeetingKey = useMemo(() => {
    if (selectedMeetingKey != null && meetings.some((m) => m.meeting_key === selectedMeetingKey)) {
      return selectedMeetingKey;
    }
    return meetings.length > 0 ? meetings[meetings.length - 1].meeting_key : null;
  }, [meetings, selectedMeetingKey]);

  const activeMeetingIndex = meetings.findIndex((m) => m.meeting_key === effectiveMeetingKey);
  const activeMeeting = activeMeetingIndex >= 0 ? meetings[activeMeetingIndex] : null;

  // 2. Finished sessions for the active Grand Prix
  const sessionsQuery = useQuery({
    queryKey: ['telemetry', 'sessions', effectiveMeetingKey],
    enabled: effectiveMeetingKey != null,
    staleTime: STALE_MS,
    retry: retryPolicy,
    queryFn: async ({ signal }) => {
      const list = await fetchOpenF1<OpenF1Session>(`/sessions?meeting_key=${effectiveMeetingKey}`, { signal });
      const now = Date.now();
      const finished = list.filter((s) => {
        const end = s.date_end ? Date.parse(s.date_end) : s.date_start ? Date.parse(s.date_start) + 3 * 3600_000 : 0;
        return !end || end <= now;
      });
      return finished.sort((a, b) => sessionPriority(a) - sessionPriority(b));
    },
  });
  const sessions = orEmpty(sessionsQuery.data);

  const effectiveSessionKey = useMemo(() => {
    if (selectedSessionKey != null && sessions.some((s) => s.session_key === selectedSessionKey)) {
      return selectedSessionKey;
    }
    return sessions[0]?.session_key ?? null;
  }, [sessions, selectedSessionKey]);

  // 3. Drivers in that session
  const driversQuery = useQuery({
    queryKey: ['telemetry', 'drivers', effectiveSessionKey],
    enabled: effectiveSessionKey != null,
    staleTime: IMMUTABLE_STALE_MS,
    gcTime: IMMUTABLE_STALE_MS,
    retry: retryPolicy,
    queryFn: async ({ signal }) => {
      const list = await fetchOpenF1<OpenF1Driver>(`/drivers?session_key=${effectiveSessionKey}`, { signal });
      const seen = new Set<number>();
      const unique: OpenF1Driver[] = [];
      for (const d of list) {
        if (typeof d.driver_number !== 'number' || seen.has(d.driver_number)) continue;
        seen.add(d.driver_number);
        unique.push(d);
      }
      return unique;
    },
  });
  const drivers = orEmpty(driversQuery.data);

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

  // 4. Timed laps for both drivers
  const lapsAQuery = useLaps(effectiveSessionKey, effectiveDriverNumA);
  const lapsBQuery = useLaps(effectiveSessionKey, effectiveDriverNumB);
  const lapsA = orEmpty(lapsAQuery.data);
  const lapsB = orEmpty(lapsBQuery.data);
  const bestLapA = useMemo(() => pickBestLap(lapsA), [lapsA]);
  const bestLapB = useMemo(() => pickBestLap(lapsB), [lapsB]);

  // A remembered lap number may not exist for the other driver / session: show "best" instead of a blank select.
  const shownLapChoiceA = lapChoiceA === 'best' || lapsA.some((l) => l.lap_number === lapChoiceA) ? lapChoiceA : 'best';
  const shownLapChoiceB = lapChoiceB === 'best' || lapsB.some((l) => l.lap_number === lapChoiceB) ? lapChoiceB : 'best';

  const activeLapA = useMemo(
    () => (shownLapChoiceA === 'best' ? bestLapA : lapsA.find((l) => l.lap_number === shownLapChoiceA) ?? bestLapA),
    [shownLapChoiceA, lapsA, bestLapA],
  );
  const activeLapB = useMemo(
    () => (shownLapChoiceB === 'best' ? bestLapB : lapsB.find((l) => l.lap_number === shownLapChoiceB) ?? bestLapB),
    [shownLapChoiceB, lapsB, bestLapB],
  );

  const winA = useMemo(() => computeLapTimeWindow(activeLapA), [activeLapA]);
  const winB = useMemo(() => computeLapTimeWindow(activeLapB), [activeLapB]);

  // 5. Car data for exactly one lap window per driver
  const carDataAQuery = useCarData(effectiveSessionKey, effectiveDriverNumA, activeLapA?.lap_number ?? null, winA);
  const carDataBQuery = useCarData(effectiveSessionKey, effectiveDriverNumB, activeLapB?.lap_number ?? null, winB);
  const samplesA = orEmpty(carDataAQuery.data);
  const samplesB = orEmpty(carDataBQuery.data);

  const comparison = useMemo(
    () => compareTelemetry(samplesA, samplesB, activeLapA, activeLapB, { steps: 100, alignBy }),
    [samplesA, samplesB, activeLapA, activeLapB, alignBy],
  );
  const alignedData = comparison.points;
  const hasChartData = alignedData.some((p) => p.speedA != null || p.speedB != null);
  const byDistance = comparison.alignment === 'distance';
  // Gap and difference charts compare two laps: with only one lap's data they would be empty.
  const hasDelta = alignedData.some((p) => p.speedDelta != null);
  const hasTimeDelta = byDistance && alignedData.some((p) => p.deltaTime != null);
  const axisLabel = byDistance ? 'Lap distance' : 'Lap time';

  const summaryA = useMemo(() => summarizeTelemetry(samplesA, winA), [samplesA, winA]);
  const summaryB = useMemo(() => summarizeTelemetry(samplesB, winB), [samplesB, winB]);

  const colorA = normalizeTeamColor(driverA?.team_colour, '#E10600');
  const colorB = pickSecondaryColor(colorA, driverB?.team_colour);
  const labelA = formatShortDriver(driverA, 'Driver 1');
  const labelB = formatShortDriver(driverB, 'Driver 2');

  const lapGapSec =
    activeLapA?.lap_duration != null && activeLapB?.lap_duration != null
      ? activeLapA.lap_duration - activeLapB.lap_duration
      : null;

  // ---- loading / error bookkeeping
  const blockingQueries = [meetingsQuery, sessionsQuery, driversQuery];
  const softQueries = [lapsAQuery, lapsBQuery, carDataAQuery, carDataBQuery];
  const blockingFailed = blockingQueries.filter((q) => q.isError);
  const softFailed = softQueries.filter((q) => q.isError);
  const isLoading = [...blockingQueries, ...softQueries].some((q) => q.isLoading);
  const retryFailed = (queries: Array<{ refetch: () => unknown }>) => queries.forEach((q) => q.refetch());

  // ---- notices that keep the charts honest
  const notices: string[] = [];
  if (carDataAQuery.isSuccess && winA && samplesA.length === 0) {
    notices.push(`OpenF1 returned no car data for ${labelA} on lap ${activeLapA?.lap_number}.`);
  }
  if (carDataBQuery.isSuccess && winB && samplesB.length === 0) {
    notices.push(`OpenF1 returned no car data for ${labelB} on lap ${activeLapB?.lap_number}.`);
  }
  if (hasChartData && !hasDelta) {
    notices.push('Time delta and Speed difference charts are hidden because car telemetry is only available for one driver.');
  }
  if (comparison.requested === 'distance' && comparison.alignment === 'time' && hasChartData) {
    notices.push(
      'Distance alignment needs continuous car data for the whole lap, so this comparison uses share of lap time instead. Positions are only approximate.',
    );
  }
  (
    [
      [labelA, comparison.coverageA],
      [labelB, comparison.coverageB],
    ] as const
  ).forEach(([label, coverage]) => {
    if (coverage != null && coverage > 0 && coverage < 0.9) {
      notices.push(`Car data covers only ${Math.round(coverage * 100)}% of ${label}'s lap; the missing part is left empty rather than estimated.`);
    }
  });

  // ---- state changes
  const resetPicks = () => {
    setDriverNumA(null);
    setDriverNumB(null);
    setLapChoiceA('best');
    setLapChoiceB('best');
  };
  const changeYear = (nextYear: number) => {
    setYearTouched(true);
    setYear(nextYear);
    setSelectedMeetingKey(null);
    setSelectedSessionKey(null);
    resetPicks();
  };
  const changeMeeting = (key: number) => {
    setSelectedMeetingKey(key);
    setSelectedSessionKey(null);
    resetPicks();
  };
  const changeSession = (key: number) => {
    setSelectedSessionKey(key);
    resetPicks();
  };
  const swapDrivers = () => {
    setDriverNumA(effectiveDriverNumB);
    setDriverNumB(effectiveDriverNumA);
    setLapChoiceA(shownLapChoiceB);
    setLapChoiceB(shownLapChoiceA);
  };

  const xAxis = (
    <XAxis
      type="number"
      dataKey="progress"
      domain={[0, 100]}
      ticks={X_TICKS}
      allowDataOverflow
      tickFormatter={(v) => `${v}%`}
      stroke="#6B7280"
      tick={{ fill: '#9CA3AF', fontSize: 11 }}
    />
  );
  const tooltip = (mode: TooltipMode) => (
    <Tooltip
      content={
        <TelemetryChartTooltip
          labelA={labelA}
          labelB={labelB}
          colorA={colorA}
          colorB={colorB}
          mode={mode}
          axisLabel={axisLabel}
        />
      }
    />
  );
  const grid = <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.07)" />;
  const yTick = { fill: '#9CA3AF', fontSize: 11 };
  const margin = { top: 6, right: 12, left: -12, bottom: 0 };
  const sync = 'lap-telemetry-sync';
  const animate = !reducedMotion;

  const topSpeedText = (label: string, s: DriverTelemetrySummary | null) => (s ? `${label} top speed ${s.topSpeed} km/h` : `${label} no data`);

  const errorBlock = (kind: OpenF1ErrorKind, queries: Array<{ refetch: () => unknown }>) => {
    const copy = errorCopy(kind);
    return <ErrorState title={copy.title} message={copy.message} onRetry={() => retryFailed(queries)} />;
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Lap Telemetry"
        subtitle="Post-session car telemetry comparison (speed, time delta, throttle, brake, gear) via OpenF1"
        icon={Activity}
      />

      {/* Selector control deck */}
      <section aria-label="Session and driver selectors" className="space-y-4 rounded-xl border border-gray-800 bg-surface p-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="md:col-span-2">
            <label htmlFor="tel-year" className={labelClass}>Season</label>
            <select id="tel-year" value={year} onChange={(e) => changeYear(Number(e.target.value))} className={selectClass}>
              {YEARS.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </div>

          <div className="md:col-span-6">
            <label htmlFor="tel-meeting" className={labelClass}>Grand Prix</label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Previous Grand Prix"
                disabled={activeMeetingIndex <= 0}
                onClick={() => activeMeetingIndex > 0 && changeMeeting(meetings[activeMeetingIndex - 1].meeting_key)}
                className={iconButtonClass}
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <select
                id="tel-meeting"
                value={effectiveMeetingKey ?? ''}
                onChange={(e) => changeMeeting(Number(e.target.value))}
                disabled={meetings.length === 0}
                className={selectClass}
              >
                {meetings.length === 0 ? (
                  <option value="">No completed sessions</option>
                ) : (
                  meetings.map((m) => {
                    const isDup = (meetingNameCounts.get(m.meeting_name) ?? 0) > 1;
                    const suffix = isDup && m.date_start ? ` (${m.date_start.slice(0, 10)})` : '';
                    return (
                      <option key={m.meeting_key} value={m.meeting_key}>
                        {`${m.meeting_name}${suffix}`}
                      </option>
                    );
                  })
                )}
              </select>
              <button
                type="button"
                aria-label="Next Grand Prix"
                disabled={activeMeetingIndex === -1 || activeMeetingIndex >= meetings.length - 1}
                onClick={() => activeMeetingIndex >= 0 && activeMeetingIndex < meetings.length - 1 && changeMeeting(meetings[activeMeetingIndex + 1].meeting_key)}
                className={iconButtonClass}
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="md:col-span-4">
            <label htmlFor="tel-session" className={labelClass}>Session</label>
            <select
              id="tel-session"
              value={effectiveSessionKey ?? ''}
              onChange={(e) => changeSession(Number(e.target.value))}
              disabled={sessions.length === 0}
              className={selectClass}
            >
              {sessions.length === 0 ? (
                <option value="">{sessionsQuery.isLoading ? 'Loading…' : 'No finished sessions'}</option>
              ) : (
                sessions.map((s) => (
                  <option key={s.session_key} value={s.session_key}>{s.session_name}</option>
                ))
              )}
            </select>
          </div>
        </div>

        {drivers.length > 0 && (
          <div className="grid grid-cols-1 gap-3 border-t border-gray-800/80 pt-3 lg:grid-cols-[1fr_auto_1fr] lg:items-end">
            <DriverLapPicker
              idPrefix="tel-a"
              tag="Driver 1"
              color={colorA}
              drivers={drivers}
              driverNumber={effectiveDriverNumA}
              onDriver={(n) => {
                setDriverNumA(n);
                setLapChoiceA('best');
              }}
              lapChoice={shownLapChoiceA}
              onLap={setLapChoiceA}
              laps={lapsA}
              bestLap={bestLapA}
              lapsLoading={lapsAQuery.isLoading}
            />
            <div className="flex justify-center">
              <button
                type="button"
                onClick={swapDrivers}
                aria-label="Swap Driver 1 and Driver 2"
                title="Swap drivers"
                className="flex h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-gray-700 bg-gray-900 px-3 text-xs font-semibold uppercase tracking-wider text-gray-300 hover:border-gray-500 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red/60 lg:w-[44px] lg:px-0"
              >
                <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                <span className="lg:hidden">Swap</span>
              </button>
            </div>
            <DriverLapPicker
              idPrefix="tel-b"
              tag="Driver 2"
              color={colorB}
              drivers={drivers}
              driverNumber={effectiveDriverNumB}
              onDriver={(n) => {
                setDriverNumB(n);
                setLapChoiceB('best');
              }}
              lapChoice={shownLapChoiceB}
              onLap={setLapChoiceB}
              laps={lapsB}
              bestLap={bestLapB}
              lapsLoading={lapsBQuery.isLoading}
            />
          </div>
        )}
      </section>

      {/* States */}
      {isLoading ? (
        <div className="flex min-h-[260px] items-center justify-center rounded-xl border border-gray-800 bg-surface">
          <PageLoader message="Loading OpenF1 telemetry..." className="min-h-[200px]" />
        </div>
      ) : blockingFailed.length > 0 ? (
        errorBlock(worstKind(blockingFailed.map((q) => q.error)), blockingFailed)
      ) : meetings.length === 0 ? (
        <EmptyState
          title={`No completed OpenF1 sessions found for ${year}`}
          message="OpenF1 returned no finished Grand Prix weekends for this season."
          action={
            year > FIRST_YEAR ? (
              <button
                type="button"
                onClick={() => changeYear(year - 1)}
                className="min-h-[40px] rounded-lg bg-f1-red px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
              >
                Show {year - 1} instead
              </button>
            ) : (
              <button
                type="button"
                onClick={() => meetingsQuery.refetch()}
                className="min-h-[40px] rounded-lg border border-gray-700 bg-gray-900 px-4 py-2 text-sm font-semibold text-white hover:border-gray-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red/60"
              >
                Retry OpenF1
              </button>
            )
          }
        />
      ) : sessions.length === 0 ? (
        <EmptyState
          title="No finished sessions for this Grand Prix yet"
          message="Telemetry appears once a session has ended. Pick an earlier Grand Prix, or check back later."
        />
      ) : !hasChartData ? (
        softFailed.length > 0 ? (
          errorBlock(worstKind(softFailed.map((q) => q.error)), softFailed)
        ) : (
          <EmptyState
            icon={Activity}
            title="Telemetry samples unavailable for this lap"
            message={
              notices[0] ??
              'Try a different timed lap, another driver, or the Qualifying / Race session for this Grand Prix.'
            }
          />
        )
      ) : (
        <>
          {softFailed.length > 0 && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-900/50 bg-red-950/20 px-4 py-3 text-sm text-red-200">
              <span className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
                {errorCopy(worstKind(softFailed.map((q) => q.error))).title}: part of the data could not be loaded.
              </span>
              <button
                type="button"
                onClick={() => retryFailed(softFailed)}
                className="rounded-lg border border-red-400/40 px-3 py-1.5 text-xs font-semibold text-red-100 hover:bg-red-500/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-300"
              >
                Retry
              </button>
            </div>
          )}

          {notices.length > 0 && (
            <ul className="space-y-1.5 rounded-xl border border-amber-700/40 bg-amber-950/20 px-4 py-3 text-xs text-amber-100" aria-label="Data notes">
              {notices.map((n) => (
                <li key={n} className="flex items-start gap-2">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" aria-hidden="true" />
                  <span>{n}</span>
                </li>
              ))}
            </ul>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <DriverSummaryCard tag="Driver 1" driver={driverA} lap={activeLapA} otherLap={activeLapB} summary={summaryA} color={colorA} gap={lapGapSec} />
            <DriverSummaryCard tag="Driver 2" driver={driverB} lap={activeLapB} otherLap={activeLapA} summary={summaryB} color={colorB} gap={lapGapSec != null ? -lapGapSec : null} />
          </div>

          {/* Axis control: what the horizontal axis of every chart means */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-800 bg-surface px-4 py-3">
            <p className="max-w-xl text-xs text-gray-400">
              {byDistance ? (
                <>
                  <span className="font-semibold text-gray-200">Horizontal axis: lap distance.</span> Both laps are lined up at the same point on track (0% start line, 100% finish line). Distance is estimated by integrating speed, as OpenF1 has no position channel.
                </>
              ) : (
                <>
                  <span className="font-semibold text-gray-200">Horizontal axis: share of lap time.</span> A faster lap reaches each corner earlier, so the same % is not the same spot on track.
                </>
              )}
            </p>
            <SegmentedControl<TelemetryAlignment>
              ariaLabel="Chart alignment"
              value={alignBy}
              onChange={setAlignBy}
              options={[
                { value: 'distance', label: 'Distance' },
                { value: 'time', label: 'Lap time' },
              ]}
            />
          </div>

          <ChartCard
            icon={<Gauge className="h-4 w-4 text-f1-red" aria-hidden="true" />}
            title="Speed trace (km/h)"
            right={<DriverLegend colorA={colorA} colorB={colorB} labelA={labelA} labelB={labelB} />}
            ariaLabel={`Speed trace by ${axisLabel.toLowerCase()}. ${topSpeedText(labelA, summaryA)}. ${topSpeedText(labelB, summaryB)}.`}
            heightClass="h-64 sm:h-72"
          >
            <LineChart data={alignedData} syncId={sync} margin={margin}>
              {grid}
              {xAxis}
              <YAxis stroke="#6B7280" tick={yTick} domain={[40, 'dataMax + 15']} />
              {tooltip('speed')}
              <Line type="monotone" dataKey="speedA" stroke={colorA} strokeWidth={2} dot={false} isAnimationActive={animate} />
              <Line type="monotone" dataKey="speedB" stroke={colorB} strokeWidth={2} dot={false} isAnimationActive={animate} />
            </LineChart>
          </ChartCard>

          {hasTimeDelta && (
            <ChartCard
              icon={<Clock className="h-4 w-4 text-emerald-400" aria-hidden="true" />}
              title={`Time delta (${labelA} vs ${labelB})`}
              right={
                <span className="text-xs text-gray-400">
                  Above 0: {labelB} ahead · Below 0: {labelA} ahead
                </span>
              }
              ariaLabel={`Cumulative time gap between ${labelA} and ${labelB} around the lap. Final gap ${
                lapGapSec != null ? signedSeconds(lapGapSec) : 'unknown'
              }.`}
              heightClass="h-44"
            >
              <ComposedChart data={alignedData} syncId={sync} margin={margin}>
                {grid}
                {xAxis}
                <YAxis stroke="#6B7280" tick={yTick} tickFormatter={(v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)}s`} />
                <ReferenceLine y={0} stroke="rgba(255,255,255,0.28)" />
                {tooltip('time')}
                <Area type="monotone" dataKey="deltaTime" stroke="#34D399" fill="rgba(52,211,153,0.16)" strokeWidth={1.75} isAnimationActive={animate} />
              </ComposedChart>
            </ChartCard>
          )}

          {hasDelta && (
            <ChartCard
              icon={<Timer className="h-4 w-4 text-sky-400" aria-hidden="true" />}
              title={`Speed difference (${labelA} − ${labelB})`}
              right={<span className="text-xs text-gray-400">Above 0: {labelA} faster · Below 0: {labelB} faster</span>}
              ariaLabel={`Speed difference between ${labelA} and ${labelB} around the lap`}
              heightClass="h-44"
            >
              <ComposedChart data={alignedData} syncId={sync} margin={margin}>
                {grid}
                {xAxis}
                <YAxis stroke="#6B7280" tick={yTick} tickFormatter={(v: number) => `${v > 0 ? `+${v}` : v}`} />
                <ReferenceLine y={0} stroke="rgba(255,255,255,0.28)" />
                {tooltip('delta')}
                <Area type="monotone" dataKey="speedDelta" stroke="#38BDF8" fill="rgba(56,189,248,0.16)" strokeWidth={1.75} isAnimationActive={animate} />
              </ComposedChart>
            </ChartCard>
          )}

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <ChartCard
              icon={<Flame className="h-4 w-4 text-emerald-400" aria-hidden="true" />}
              title={inputChannel === 'throttle' ? 'Throttle (%)' : 'Brake (%)'}
              right={
                <SegmentedControl<'throttle' | 'brake'>
                  ariaLabel="Pedal input trace"
                  value={inputChannel}
                  onChange={setInputChannel}
                  options={[
                    { value: 'throttle', label: 'Throttle' },
                    { value: 'brake', label: 'Brake' },
                  ]}
                />
              }
              ariaLabel={`${inputChannel === 'throttle' ? 'Throttle' : 'Brake'} application around the lap for ${labelA} and ${labelB}`}
              heightClass="h-48"
            >
              <LineChart data={alignedData} syncId={sync} margin={margin}>
                {grid}
                {xAxis}
                <YAxis domain={[0, 100]} stroke="#6B7280" tick={yTick} />
                {tooltip('inputs')}
                <Line type={inputChannel === 'brake' ? 'stepAfter' : 'monotone'} dataKey={inputChannel === 'throttle' ? 'throttleA' : 'brakeA'} stroke={colorA} strokeWidth={1.8} dot={false} isAnimationActive={animate} />
                <Line type={inputChannel === 'brake' ? 'stepAfter' : 'monotone'} dataKey={inputChannel === 'throttle' ? 'throttleB' : 'brakeB'} stroke={colorB} strokeWidth={1.8} dot={false} isAnimationActive={animate} />
              </LineChart>
            </ChartCard>

            <ChartCard
              icon={<Zap className="h-4 w-4 text-amber-400" aria-hidden="true" />}
              title="Gear selection (1–8)"
              right={<span className="text-xs text-gray-400">{activeMeeting?.meeting_name ?? 'Session'}</span>}
              ariaLabel={`Gear selection around the lap for ${labelA} and ${labelB}`}
              heightClass="h-48"
            >
              <LineChart data={alignedData} syncId={sync} margin={margin}>
                {grid}
                {xAxis}
                <YAxis domain={[1, 8]} ticks={[1, 2, 3, 4, 5, 6, 7, 8]} allowDataOverflow stroke="#6B7280" tick={yTick} />
                {tooltip('gear')}
                <Line type="stepAfter" dataKey="gearA" stroke={colorA} strokeWidth={1.8} dot={false} isAnimationActive={animate} />
                <Line type="stepAfter" dataKey="gearB" stroke={colorB} strokeWidth={1.8} dot={false} isAnimationActive={animate} />
              </LineChart>
            </ChartCard>
          </div>
        </>
      )}
    </div>
  );
}
