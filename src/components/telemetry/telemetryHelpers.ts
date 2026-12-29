import { useQuery } from '@tanstack/react-query';
import { formatLapTime } from '@/lib/motion';
import { fetchOpenF1, OpenF1Error, type OpenF1ErrorKind } from '@/lib/openf1Client';
import {
  isValidTimedLap,
  type TelemetryCarSample,
  type TelemetryLap,
  type TelemetryWindow,
} from '@/lib/telemetry';
import {
  loadOpenF1SnapshotIndex,
  loadSnapshotMeetingByKey,
  loadSnapshotSessionData,
  snapshotDrivers,
  snapshotLaps,
  snapshotTelemetryPreset,
} from '@/lib/openf1Snapshots';

export const FIRST_YEAR = 2023; // OpenF1 history starts in 2023
const CURRENT_YEAR = new Date().getFullYear();
export const YEARS: number[] = Array.from(
  { length: Math.max(1, CURRENT_YEAR - FIRST_YEAR + 1) },
  (_, i) => CURRENT_YEAR - i,
);
export const STALE_MS = 10 * 60 * 1000;
export const IMMUTABLE_STALE_MS = 60 * 60 * 1000;
export const X_TICKS = [0, 25, 50, 75, 100];
const EMPTY: never[] = [];

export const SELECT_CLASS =
  'min-h-[44px] w-full min-w-0 rounded-lg border border-gray-700 bg-gray-900 px-3 text-sm text-white focus:border-f1-red focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red/60 disabled:cursor-not-allowed disabled:opacity-50';
export const LABEL_CLASS = 'mb-1 flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-gray-400';
export const ICON_BUTTON_CLASS =
  'flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-lg border border-gray-700 bg-gray-900 text-gray-300 hover:border-gray-500 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red/60 disabled:cursor-not-allowed disabled:opacity-40';

export interface OpenF1Meeting {
  meeting_key: number;
  meeting_name: string;
  meeting_official_name?: string | null;
  location?: string | null;
  country_name?: string | null;
  date_start?: string | null;
  is_cancelled?: boolean | null;
}

export interface OpenF1Session {
  session_key: number;
  meeting_key: number;
  session_name: string;
  session_type: string;
  date_start?: string | null;
  date_end?: string | null;
}

export interface OpenF1Driver {
  driver_number: number;
  full_name?: string | null;
  broadcast_name?: string | null;
  name_acronym?: string | null;
  team_name?: string | null;
  team_colour?: string | null;
}

export type TooltipMode = 'speed' | 'delta' | 'time' | 'inputs' | 'gear' | 'rpm';

/** Locked access lasts until the running session ends; a network blip deserves one retry. */
export const retryPolicy = (failureCount: number, error: unknown) =>
  error instanceof OpenF1Error && error.kind === 'network' && failureCount < 1;

export const orEmpty = <T,>(list: T[] | undefined): T[] => list ?? (EMPTY as T[]);

export const OPENF1_TIMEOUT_MS = 20_000;

/**
 * fetchOpenF1 with a hard timeout, so a hung request becomes a retryable
 * error state instead of an endless loading spinner. Historical data only:
 * OpenF1's free tier is restricted while a session is running.
 */
export async function fetchOpenF1WithTimeout<T>(
  pathAndQuery: string,
  options: { signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<T[]> {
  const timeoutMs = options.timeoutMs ?? OPENF1_TIMEOUT_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      fetchOpenF1<T>(pathAndQuery, { signal: options.signal }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new OpenF1Error('network', `OpenF1 request timed out after ${Math.round(timeoutMs / 1000)}s`)),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Bundled-first telemetry data. The OpenF1 API is only a refresh/fallback:
 * meetings refresh when the current-season snapshot is over 48h old (a race
 * may have been held since the last sync), and sessions/drivers/laps/car
 * data fall back to the API only when they are not in the bundle (practice
 * sessions, non-preset drivers/laps). Bundled failures never throw here;
 * API failures keep the existing typed OpenF1Error behaviour.
 */
export async function fetchTelemetryMeetings(
  year: number,
  options: { signal?: AbortSignal } = {},
): Promise<OpenF1Meeting[]> {
  const index = await loadOpenF1SnapshotIndex(year).catch(() => null);
  if (!index) {
    return fetchOpenF1WithTimeout<OpenF1Meeting>(`/meetings?year=${year}`, options);
  }
  const bundled: OpenF1Meeting[] = index.meetings.map((m) => ({
    meeting_key: m.meeting_key,
    meeting_name: m.meeting_name ?? `Meeting ${m.meeting_key}`,
    meeting_official_name: m.meeting_official_name,
    location: m.location,
    country_name: m.country_name,
    date_start: m.date_start,
    is_cancelled: m.is_cancelled,
  }));
  const generatedMs = index.generatedAt ? Date.parse(index.generatedAt) : NaN;
  const snapshotStale =
    year === new Date().getFullYear() &&
    (!Number.isFinite(generatedMs) || Date.now() - generatedMs > 48 * 3600_000);
  if (!snapshotStale) return bundled;
  try {
    const remote = await fetchOpenF1WithTimeout<OpenF1Meeting>(`/meetings?year=${year}`, options);
    const bundledKeys = new Set(bundled.map((m) => m.meeting_key));
    return [...bundled, ...remote.filter((m) => !bundledKeys.has(m.meeting_key))];
  } catch {
    return bundled; // Refresh failed (e.g. live lock): bundled data still works.
  }
}

export async function fetchTelemetrySessions(
  meetingKey: number,
  options: { signal?: AbortSignal } = {},
): Promise<OpenF1Session[]> {
  const snapshotMeeting = await loadSnapshotMeetingByKey(meetingKey).catch(() => null);
  if (snapshotMeeting) {
    const index = await loadOpenF1SnapshotIndex(snapshotMeeting.season).catch(() => null);
    const meta = index?.meetings.find((m) => m.meeting_key === meetingKey);
    if (meta && meta.sessions.length > 0) {
      return meta.sessions
        .filter((session) => !session.is_cancelled)
        .map((session) => ({
          session_key: session.session_key,
          meeting_key: session.meeting_key,
          session_name: session.session_name ?? `Session ${session.session_key}`,
          session_type: session.session_type ?? '',
          date_start: session.date_start,
          date_end: session.date_end,
        }));
    }
  }
  return fetchOpenF1WithTimeout<OpenF1Session>(`/sessions?meeting_key=${meetingKey}`, options);
}

export async function fetchTelemetryDrivers(
  sessionKey: number,
  options: { signal?: AbortSignal } = {},
): Promise<OpenF1Driver[]> {
  const snapshotData = await loadSnapshotSessionData(sessionKey).catch(() => null);
  const bundled = snapshotDrivers(snapshotData);
  if (bundled) {
    // Default comparison pair first: the bundled telemetry preset drivers
    // (Qualifying P1/P2, Race P1/P2), so the page opens on bundled data.
    const presetOrder = Object.keys(snapshotData?.telemetryPresets ?? {}).map(Number);
    const rank = (driverNumber: number) => {
      const i = presetOrder.indexOf(driverNumber);
      return i === -1 ? presetOrder.length + driverNumber : i;
    };
    return [...bundled].sort((a, b) => rank(a.driver_number) - rank(b.driver_number));
  }
  return fetchOpenF1WithTimeout<OpenF1Driver>(`/drivers?session_key=${sessionKey}`, options);
}

export function useLaps(sessionKey: number | null, driverNumber: number | null) {
  return useQuery({
    queryKey: ['telemetry', 'laps', sessionKey, driverNumber],
    enabled: sessionKey != null && driverNumber != null,
    staleTime: IMMUTABLE_STALE_MS,
    gcTime: IMMUTABLE_STALE_MS,
    retry: retryPolicy,
    queryFn: async ({ signal }) => {
      const bundled = snapshotLaps(
        await loadSnapshotSessionData(sessionKey as number).catch(() => null),
        driverNumber as number,
      );
      if (bundled) {
        return bundled.filter(isValidTimedLap).sort((a, b) => a.lap_number - b.lap_number);
      }
      const list = await fetchOpenF1WithTimeout<TelemetryLap>(
        `/laps?session_key=${sessionKey}&driver_number=${driverNumber}`,
        { signal },
      );
      return list.filter(isValidTimedLap).sort((a, b) => a.lap_number - b.lap_number);
    },
  });
}

export interface CarDataWithSource {
  samples: TelemetryCarSample[];
  source: 'snapshot' | 'openf1';
}

export function useCarDataWithSource(
  sessionKey: number | null,
  driverNumber: number | null,
  lapNumber: number | null,
  win: TelemetryWindow | null,
) {
  return useQuery<CarDataWithSource>({
    queryKey: ['telemetry', 'car_data', sessionKey, driverNumber, lapNumber],
    enabled: sessionKey != null && driverNumber != null && win != null,
    staleTime: IMMUTABLE_STALE_MS,
    gcTime: IMMUTABLE_STALE_MS,
    retry: retryPolicy,
    queryFn: async ({ signal }) => {
      // Bundled preset (default pair's best lap, pre-downsampled at build time)
      // first; any other driver/lap falls back to raw OpenF1 car_data (~3.7 Hz).
      const bundled = snapshotTelemetryPreset(
        await loadSnapshotSessionData(sessionKey as number).catch(() => null),
        driverNumber as number,
        lapNumber,
      );
      if (bundled) return { samples: bundled, source: 'snapshot' };
      const samples = await fetchOpenF1WithTimeout<TelemetryCarSample>(
        `/car_data?session_key=${sessionKey}&driver_number=${driverNumber}` +
          `&date>=${encodeURIComponent(win!.startIso)}&date<=${encodeURIComponent(win!.endIso)}`,
        { signal },
      );
      return { samples, source: 'openf1' };
    },
  });
}

export function useCarData(
  sessionKey: number | null,
  driverNumber: number | null,
  lapNumber: number | null,
  win: TelemetryWindow | null,
) {
  const query = useCarDataWithSource(sessionKey, driverNumber, lapNumber, win);
  return { ...query, data: query.data?.samples };
}

export function normalizeTeamColor(hex: string | null | undefined, fallback = '#E10600'): string {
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

export function pickSecondaryColor(colorA: string, rawColorB: string | null | undefined): string {
  const candidate = normalizeTeamColor(rawColorB, '#38BDF8');
  if (candidate.toUpperCase() === colorA.toUpperCase()) {
    return colorA.toUpperCase() === '#38BDF8' ? '#FBBF24' : '#38BDF8';
  }
  return candidate;
}

export function sessionPriority(session: OpenF1Session): number {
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

export function formatDriverLabel(driver: OpenF1Driver): string {
  const code = driver.name_acronym || `#${driver.driver_number}`;
  const name = driver.full_name || driver.broadcast_name || `Driver #${driver.driver_number}`;
  return `${code} — ${name}`;
}

export function formatShortDriver(driver: OpenF1Driver | null, fallback: string): string {
  if (!driver) return fallback;
  return driver.name_acronym || driver.broadcast_name || `#${driver.driver_number}`;
}

export function lapOptionLabel(lap: TelemetryLap, bestLapNumber: number | undefined): string {
  const flags = [lap.is_pit_out_lap ? 'out lap' : null, lap.lap_number === bestLapNumber ? '★ best' : null]
    .filter(Boolean)
    .join(' · ');
  return `L${lap.lap_number} · ${formatLapTime(lap.lap_duration)}${flags ? ` · ${flags}` : ''}`;
}

export function formatSector(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? `${value.toFixed(3)}s` : '—';
}

export function signedSeconds(value: number, digits = 3): string {
  return `${value > 0 ? '+' : ''}${value.toFixed(digits)}s`;
}

export function errorCopy(kind: OpenF1ErrorKind): { title: string; message: string } {
  switch (kind) {
    case 'locked':
      return {
        title: 'OpenF1 unavailable while a session is running',
        message:
          'OpenF1 restricts its free historical access while a session is running, Try again after the session ends, or pick an older season for post-session telemetry.',
      };
    case 'rate_limited':
      return {
        title: 'OpenF1 rate limit reached',
        message: 'Requests are already paced automatically, but the free limit was still hit. Wait a few seconds, then retry.',
      };
    default:
      return {
        title: 'Could not reach OpenF1',
        message: 'The request failed or timed out. Check your connection and retry; OpenF1 is a community service and can be briefly unavailable.',
      };
  }
}

export function worstKind(errors: unknown[]): OpenF1ErrorKind {
  const kinds = errors.map((e) => (e instanceof OpenF1Error ? e.kind : 'network'));
  if (kinds.includes('locked')) return 'locked';
  if (kinds.includes('rate_limited')) return 'rate_limited';
  return 'network';
}

export function sectorTone(mine: number | null | undefined, other: number | null | undefined): 'faster' | 'neutral' {
  return typeof mine === 'number' && typeof other === 'number' && mine < other ? 'faster' : 'neutral';
}
