import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Calendar,
  CloudRain,
  CloudSun,
  Flag,
  Gauge,
  PlayCircle,
  Radio,
  Thermometer,
  Timer,
  TriangleAlert,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import {
  applyLiveEvent,
  extendLiveAttempt,
  latestFinalClassification,
  liveDisplayState,
  liveRetryDelayMs,
  sectorTone,
  sessionPhase,
  startLiveAttempt,
  timingRows,
  trackStatusLabel,
  LIVE_FAILURES_BEFORE_UNAVAILABLE,
  LIVE_STALL_TIMEOUT_MS,
  type FinalClassification,
  type LiveClientEvent,
  type LiveConnectionState,
  type LiveSessionInfo,
  type LiveState,
  type LiveTimingLine,
} from '@/lib/liveTiming';
import {
  classifyRaceControlMessage,
  miniSegmentBarClass,
  PIT_WALL_SECTOR_TEXT,
  PitWallTyreBadge,
  RACE_CONTROL_ROW_STYLE,
  type PitWallSectorTone,
} from '@/components/pitwall/pitWallPrimitives';
import { PitWallLiveTrackMap } from '@/components/pitwall/PitWallLiveTrackMap';
import {
  resolveTrackFlagMode,
  type TrackFlagMode,
} from '@/components/pitwall/PitWallTrackSvg';
import { parseGapSeconds } from '@/components/pitwall/replayPitWall';
import { cn } from '@/lib/utils';

/**
 * /live — live timing tower from the anonymous Formula 1 feed, bridged by
 * /api/live/stream (SSE). Off-session it shows a designed standby deck with
 * next-session countdown + latest session summary alongside any final timing,
 * never presenting stale data as live.
 */

type RaceControlFilter = 'all' | 'flags' | 'sc' | 'other';

interface CalendarRace {
  round: number;
  name: string;
  circuit: string;
  country: string;
  date: string;
  status?: string;
  winner?: string;
  podium?: string[];
}

interface SpeedTrapLine extends LiveTimingLine {
  Speeds?: {
    ST?: {
      Value?: string;
      OverallFastest?: boolean;
      PersonalFastest?: boolean;
    };
  };
}

function useLiveFeed() {
  const [state, setState] = useState<LiveState>({});
  const [connection, setConnection] = useState<LiveConnectionState>('connecting');
  const [everConnected, setEverConnected] = useState(false);
  const everConnectedRef = useRef(false);
  const failuresRef = useRef(0);

  useEffect(() => {
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;
    let closeCurrent: (() => void) | null = null;

    const scheduleRetry = () => {
      if (disposed) return;
      failuresRef.current += 1;
      // Stay in one coherent state while retrying: "connecting" until the
      // failure budget is spent, then "unavailable" (retries continue in
      // the background and recover automatically). Never flap between
      // "no session" and "connecting" the way the old 4.5s timeout did —
      // it fired before the server's up-to-10s negotiate could finish.
      setConnection(
        failuresRef.current >= LIVE_FAILURES_BEFORE_UNAVAILABLE
          ? 'unavailable'
          : everConnectedRef.current
            ? 'reconnecting'
            : 'connecting',
      );
      retryTimer = setTimeout(connect, liveRetryDelayMs(failuresRef.current));
    };

    const connect = () => {
      if (disposed) return;
      const source = new EventSource('/api/live/stream');
      let attempt = startLiveAttempt(Date.now());
      let gotSnapshot = false;
      let settled = false;
      let deadlineTimer: ReturnType<typeof setTimeout> | null = null;

      const clearDeadline = () => {
        if (deadlineTimer) {
          clearTimeout(deadlineTimer);
          deadlineTimer = null;
        }
      };
      const fail = () => {
        if (settled || disposed) return;
        settled = true;
        clearDeadline();
        source.close();
        scheduleRetry();
      };
      const armDeadline = (ms: number) => {
        clearDeadline();
        deadlineTimer = setTimeout(fail, Math.max(0, ms));
      };
      closeCurrent = () => {
        settled = true;
        clearDeadline();
        source.close();
      };

      armDeadline(attempt.deadline - Date.now());

      source.onmessage = (message) => {
        if (disposed || settled) return;
        let event: LiveClientEvent;
        try {
          event = JSON.parse(message.data) as LiveClientEvent;
        } catch {
          return;
        }
        if (event.kind === 'connecting' || (event.kind === 'ping' && !gotSnapshot)) {
          // Bridge heartbeat: negotiation is under way, so extend the
          // deadline (capped per attempt in extendLiveAttempt).
          attempt = extendLiveAttempt(attempt, Date.now());
          armDeadline(attempt.deadline - Date.now());
        } else if (event.kind === 'ping') {
          armDeadline(LIVE_STALL_TIMEOUT_MS);
        } else if (event.kind === 'snapshot' || event.kind === 'update') {
          gotSnapshot = true;
          failuresRef.current = 0;
          everConnectedRef.current = true;
          setEverConnected(true);
          setConnection('connected');
          armDeadline(LIVE_STALL_TIMEOUT_MS);
          setState((previous) => applyLiveEvent(previous, event));
        } else if (event.kind === 'rotate') {
          // Planned server-side rotation: reconnect immediately for a
          // fresh snapshot without flickering the connection state.
          settled = true;
          clearDeadline();
          source.close();
          connect();
        } else if (event.kind === 'error') {
          fail();
        }
      };
      source.onerror = fail;
    };

    connect();
    return () => {
      disposed = true;
      if (retryTimer) clearTimeout(retryTimer);
      closeCurrent?.();
    };
  }, []);

  return { state, connection, everConnected };
}

/**
 * Latest completed race classification from bundled results, used as the
 * final-timing fallback when the feed has no timing to show. Fetched once
 * the page knows it is not live; labelled as final, never as live.
 */
function useFinalClassification(enabled: boolean) {
  const [classification, setClassification] = useState<FinalClassification | null>(null);
  const requestedRef = useRef(false);
  useEffect(() => {
    if (!enabled || requestedRef.current) return;
    requestedRef.current = true;
    fetch('/data/results.json')
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (data) setClassification(latestFinalClassification(data));
      })
      .catch(() => undefined);
  }, [enabled]);
  return classification;
}

function useFallbackSession(enabled: boolean) {
  const [info, setInfo] = useState<LiveSessionInfo | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    fetch('/api/live/session')
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!cancelled && data) setInfo(data as LiveSessionInfo);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [enabled]);
  return info;
}

function useCalendarSummary() {
  const [nextRace, setNextRace] = useState<CalendarRace | null>(null);
  const [latestCompletedRace, setLatestCompletedRace] = useState<CalendarRace | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetch('/data/calendar.json')
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { races?: CalendarRace[] } | null) => {
        if (cancelled) return;
        const races = data?.races ?? [];
        const today = new Date().toISOString().slice(0, 10);
        const next = races.find(
          (r) => r.status !== 'completed' && r.status !== 'cancelled' && r.date >= today,
        );
        const completed = races.filter((r) => r.status === 'completed');
        setNextRace(next ?? null);
        setLatestCompletedRace(completed.length > 0 ? completed[completed.length - 1] : null);
        setLoaded(true);
      })
      .catch(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return { nextRace, latestCompletedRace, loaded };
}

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

function countdownParts(now: number, date: string) {
  const target = new Date(`${date}T00:00:00`).getTime();
  const diff = target - now;
  if (!Number.isFinite(diff) || diff <= 0) {
    return null;
  }
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const minutes = Math.floor((diff % 3600000) / 60000);
  const seconds = Math.floor((diff % 60000) / 1000);
  return { days, hours, minutes, seconds };
}

function formatUtcClock(utcRaw?: string): string | null {
  if (!utcRaw) return null;
  const d = new Date(utcRaw);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.toISOString().slice(11, 19)} UTC`;
}

export function LiveTiming() {
  const { state, connection, everConnected } = useLiveFeed();
  const fallbackInfo = useFallbackSession(connection === 'unavailable');
  const { nextRace, latestCompletedRace, loaded: calendarLoaded } = useCalendarSummary();
  const phase = sessionPhase(state);
  // Exactly one coherent state drives the badge, feed status and notes.
  const displayState = liveDisplayState(connection, phase);
  const isLive = displayState === 'live';
  const finalClassification = useFinalClassification(!isLive);
  const now = useNow(Boolean(nextRace) && !isLive);

  const [rcFilter, setRcFilter] = useState<RaceControlFilter>('all');

  const rows = useMemo(() => timingRows(state), [state]);

  // Track live position deltas across SSE updates when GridPos is not provided
  const initialPosMapRef = useRef<Record<string, number>>({});
  useEffect(() => {
    if (rows.length === 0) return;
    const map = initialPosMapRef.current;
    for (const r of rows) {
      if (r.position != null && map[r.racingNumber] == null) {
        map[r.racingNumber] = r.position;
      }
    }
  }, [rows]);

  const positionDeltas = useMemo(() => {
    const appLines = state.TimingAppData?.Lines ?? {};
    const out: Record<string, number> = {};
    for (const row of rows) {
      if (row.position == null) continue;
      const gridRaw = appLines[row.racingNumber]?.GridPos;
      const gridPos = gridRaw ? Number.parseInt(gridRaw, 10) : Number.NaN;
      if (Number.isFinite(gridPos) && gridPos > 0) {
        out[row.racingNumber] = gridPos - row.position;
      } else if (initialPosMapRef.current[row.racingNumber] != null) {
        out[row.racingNumber] = initialPosMapRef.current[row.racingNumber] - row.position;
      }
    }
    return out;
  }, [rows, state.TimingAppData]);

  // Extract optional Speeds.ST speed trap data directly from TimingData lines when present
  const speedTrapByNumber = useMemo(() => {
    const lines = (state.TimingData?.Lines ?? {}) as Record<string, SpeedTrapLine>;
    const map: Record<string, { value: string; tone: PitWallSectorTone }> = {};
    for (const [key, line] of Object.entries(lines)) {
      const num = line.RacingNumber ?? key;
      const st = line.Speeds?.ST;
      if (st?.Value && st.Value.trim()) {
        map[num] = {
          value: st.Value.trim(),
          tone: st.OverallFastest ? 'purple' : st.PersonalFastest ? 'green' : 'none',
        };
      }
    }
    return map;
  }, [state.TimingData]);

  const hasSpeedTrap = Object.keys(speedTrapByNumber).length > 0;

  const info = state.SessionInfo ?? fallbackInfo ?? undefined;
  const showFinalFallback = rows.length === 0 && !isLive && finalClassification !== null;
  const meetingName =
    info?.Meeting?.Name ??
    (showFinalFallback ? finalClassification.name : undefined) ??
    'Formula 1';
  const sessionName =
    info?.Name ?? info?.Type ?? (showFinalFallback ? 'Final classification' : '');
  const trackStatus = trackStatusLabel(state);
  const weather = state.WeatherData;

  const sessionClock =
    (phase === 'live' && state.ExtrapolatedClock?.Remaining ? state.ExtrapolatedClock.Remaining : null) ||
    formatUtcClock(state.Heartbeat?.Utc) ||
    state.ExtrapolatedClock?.Remaining ||
    null;

  // Screen-edge glow mode based on TrackStatus
  const flagGlowMode = useMemo<'red' | 'yellow' | 'none'>(() => {
    const status = state.TrackStatus?.Status;
    if (status === '5') return 'red';
    if (status === '2' || status === '4' || status === '6' || status === '7') return 'yellow';
    return 'none';
  }, [state.TrackStatus?.Status]);

  // Marshal sector flag overrides for the live circuit schematic
  const marshalSectorFlags = useMemo(() => {
    const msgs = state.RaceControlMessages?.Messages ?? [];
    const map: Record<number, TrackFlagMode> = {};
    for (const msg of msgs) {
      if (msg.Scope?.toUpperCase() === 'SECTOR' && typeof msg.Sector === 'number') {
        const mode = resolveTrackFlagMode(msg.Flag ?? msg.Message);
        if (mode === 'clear') {
          delete map[msg.Sector];
        } else {
          // Map marshal sectors (1..18+) cleanly into track schematic sectors 1..3
          const sectorBucket = Math.min(3, Math.max(1, Math.ceil(msg.Sector / 6)));
          map[sectorBucket] = mode;
        }
      }
    }
    return map;
  }, [state.RaceControlMessages]);

  const messages = useMemo(
    () => [...(state.RaceControlMessages?.Messages ?? [])].reverse().slice(0, 40),
    [state],
  );

  const filteredMessages = useMemo(() => {
    if (rcFilter === 'all') return messages;
    return messages.filter((m) => {
      const sev = classifyRaceControlMessage({
        flag: m.Flag,
        category: m.Category,
        message: m.Message,
      });
      if (rcFilter === 'flags') return sev === 'red' || sev === 'yellow' || sev === 'green' || sev === 'chequered';
      if (rcFilter === 'sc') return sev === 'sc';
      return sev === 'info';
    });
  }, [messages, rcFilter]);

  // Gap-to-leader chart rows (only from real numeric gaps)
  const gapChartData = useMemo(() => {
    const items: Array<{
      racingNumber: string;
      label: string;
      teamColour: string;
      gapSec: number;
      gapFormatted: string;
    }> = [];
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      const parsed = i === 0 ? 0 : parseGapSeconds(r.gap);
      if (parsed == null) continue;
      items.push({
        racingNumber: r.racingNumber,
        label: `#${r.racingNumber} · ${r.name}`,
        teamColour: r.teamColour,
        gapSec: parsed,
        gapFormatted: i === 0 ? 'LEADER' : `+${parsed.toFixed(3)}s`,
      });
    }
    const maxGap = items.reduce((m, it) => (it.gapSec > m ? it.gapSec : m), 0);
    return { items: items.slice(0, 12), maxGap: maxGap > 0 ? maxGap : 1 };
  }, [rows]);

  const countdown = nextRace ? countdownParts(now, nextRace.date) : null;
  const fastestDriverRow = useMemo(
    () => rows.find((r) => r.lastLapFastest) ?? rows.find((r) => Boolean(r.bestLap)) ?? null,
    [rows],
  );
  const trackCircuitName =
    info?.Meeting?.Circuit?.ShortName ?? info?.Meeting?.Location ?? nextRace?.circuit ?? null;

  const mapDrivers = useMemo(
    () =>
      rows.map((r) => ({
        driverNumber: r.racingNumber,
        code: r.tla,
        teamColor: r.teamColour,
        position: r.position,
        inPit: r.inPit,
      })),
    [rows],
  );

  return (
    <div className="relative min-w-0 space-y-4 overflow-x-clip">
      {/* Screen-Edge Flag Glow */}
      <div
        aria-hidden="true"
        data-flag-glow={flagGlowMode}
        className={cn(
          'pointer-events-none fixed inset-0 z-30 transition-shadow duration-500',
          flagGlowMode === 'red' && 'shadow-[inset_0_0_64px_rgba(239,68,68,0.5)] ring-2 ring-inset ring-red-500/45',
          flagGlowMode === 'yellow' && 'shadow-[inset_0_0_64px_rgba(250,204,21,0.38)] ring-2 ring-inset ring-yellow-400/35',
        )}
      />

      <PageHeader
        title="Live Timing"
        context="Session status"
        icon={Radio}
        subtitle="Timing tower, sectors, tyres and race control from the official live feed"
        actions={
          <Link
            to="/replay"
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-white/15 bg-white/[0.04] px-3.5 text-sm font-semibold text-white transition-colors hover:border-rose-300/40 hover:bg-white/[0.08] focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
          >
            <PlayCircle className="h-4 w-4 text-f1-redText" aria-hidden="true" />
            <span>Session Replay</span>
          </Link>
        }
      />

      {/* Pit-Wall Top Status Bar */}
      <section
        aria-label="Session status"
        className={cn(
          'rounded-xl border bg-[#0b0d14]/95 rc-crimson-surface p-3.5 shadow-lg transition-colors',
          flagGlowMode === 'red'
            ? 'border-red-500/60'
            : flagGlowMode === 'yellow'
              ? 'border-yellow-400/50'
              : 'border-white/10',
        )}
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {displayState === 'live' ? (
            <span className="inline-flex items-center gap-2 rounded-full bg-f1-red px-3 py-1 font-mono text-xs font-black uppercase tracking-wider text-white">
              <span className="h-2 w-2 animate-pulse rounded-full bg-white" aria-hidden="true" />
              Live
            </span>
          ) : displayState === 'connecting' ? (
            <span className="inline-flex items-center gap-2 rounded-full border border-sky-400/40 bg-sky-400/10 px-3 py-1 font-mono text-xs font-black uppercase tracking-wider text-sky-200">
              <Radio className="h-3.5 w-3.5 animate-pulse" aria-hidden="true" />
              {everConnected ? 'Reconnecting to feed…' : 'Connecting to feed…'}
            </span>
          ) : displayState === 'unavailable' ? (
            <span className="inline-flex items-center gap-2 rounded-full border border-red-400/40 bg-red-400/10 px-3 py-1 font-mono text-xs font-black uppercase tracking-wider text-red-200">
              <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
              Feed unavailable
            </span>
          ) : (
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 px-3 py-1 font-mono text-xs font-black uppercase tracking-wider text-gray-300">
              No live session
            </span>
          )}

          <h2 className="text-base font-bold text-white sm:text-lg">
            {meetingName}
            {sessionName ? <span className="text-gray-400"> · {sessionName}</span> : null}
          </h2>

          {state.LapCount?.TotalLaps ? (
            <span className="inline-flex items-center gap-1 font-mono text-xs text-gray-200 tabular-nums sm:text-sm">
              <Flag className="h-3.5 w-3.5 text-gray-400" aria-hidden="true" />
              Lap {state.LapCount.CurrentLap ?? '–'}/{state.LapCount.TotalLaps}
            </span>
          ) : null}

          <span
            className={cn(
              'inline-flex items-center gap-1 font-mono text-xs tabular-nums sm:text-sm',
              sessionClock ? 'font-semibold text-white' : 'text-gray-400',
            )}
          >
            <Timer className="h-3.5 w-3.5 text-f1-redText" aria-hidden="true" />
            {sessionClock ?? 'Clock: Unavailable'}
          </span>

          {trackStatus ? (
            <span
              className={cn(
                'inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-xs font-bold uppercase',
                flagGlowMode === 'red'
                  ? 'bg-red-600 text-white'
                  : flagGlowMode === 'yellow'
                    ? 'bg-yellow-400 text-gray-950'
                    : 'border border-emerald-500/35 bg-emerald-500/15 text-emerald-300',
              )}
            >
              {trackStatus}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded border border-white/10 bg-white/[0.03] px-2 py-0.5 font-mono text-xs text-gray-400">
              Flag: Unavailable
            </span>
          )}

          <span className="inline-flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-xs text-gray-300">
            <span className={cn('inline-flex items-center gap-1', !weather?.TrackTemp && 'text-gray-400')}>
              <Thermometer className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
              {weather?.TrackTemp ? `Track ${weather.TrackTemp}°C` : 'Track Temp: Unavailable'}
              {weather?.AirTemp ? ` · Air ${weather.AirTemp}°C` : ''}
            </span>
            <span className={cn('inline-flex items-center gap-1', weather?.Rainfall == null && 'text-gray-400')}>
              {weather?.Rainfall === '1' ? (
                <CloudRain className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
              ) : (
                <CloudSun className="h-3.5 w-3.5 text-gray-400" aria-hidden="true" />
              )}
              {weather?.Rainfall === '1'
                ? 'Rain'
                : weather?.Rainfall === '0'
                  ? 'Dry'
                  : 'Rainfall: Unavailable'}
            </span>
            {weather?.Humidity ? <span>Hum {weather.Humidity}%</span> : null}
            {weather?.WindSpeed ? <span>Wind {weather.WindSpeed} m/s</span> : null}
          </span>

          {connection === 'connected' ? (
            <span className="ml-auto inline-flex items-center gap-1.5 font-mono text-xs text-gray-400">
              <Wifi className="h-4 w-4 text-emerald-300" aria-hidden="true" /> Feed connected
            </span>
          ) : connection === 'unavailable' ? (
            <span className="ml-auto inline-flex items-center gap-1.5 font-mono text-xs text-gray-400">
              <Radio className="h-4 w-4 animate-pulse" aria-hidden="true" /> Retrying automatically
            </span>
          ) : null}
        </div>

        {displayState === 'no-session' && phase === 'finished' && rows.length > 0 ? (
          <p className="mt-2 text-xs text-gray-400 sm:text-sm">
            Showing the final timing from the most recent session. The tower updates live as soon as the next session starts.
          </p>
        ) : null}

        {displayState === 'unavailable' ? (
          <p className="mt-2 inline-flex items-start gap-2 text-sm text-red-200">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              The live feed could not be reached right now. This can happen between sessions or if the feed is temporarily closed; the rest of the dashboard is unaffected and this page keeps retrying.
              {rows.length > 0
                ? ' The tower below shows the last timing received before the connection dropped.'
                : showFinalFallback
                  ? ' The tower below shows the final classification of the latest completed race.'
                  : ''}
            </span>
          </p>
        ) : null}
      </section>

      {/* Designed No-Live-Session Standby Deck */}
      {!isLive && (
        <section
          aria-label="Off-session standby summary"
          className="grid grid-cols-1 gap-4 lg:grid-cols-2"
        >
          {/* Next Session Countdown Card */}
          <div className="rounded-xl border border-white/10 bg-[#0b0d14]/90 rc-crimson-surface p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-f1-redText">
                <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                Next Scheduled Grand Prix
              </p>
              <Link
                to="/grand-prix"
                className="inline-flex min-h-[32px] items-center gap-1 text-xs font-semibold text-gray-300 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
              >
                <span>Schedule</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>

            {!calendarLoaded ? (
              <div className="mt-3 grid grid-cols-4 gap-2" aria-label="Loading next race schedule">
                {['Days', 'Hrs', 'Min', 'Sec'].map((unit) => (
                  <div key={unit} className="rounded-lg border border-white/10 bg-gray-950/80 px-2 py-2 text-center">
                    <p className="font-mono text-xl font-black tabular-nums text-gray-500">--</p>
                    <p className="font-mono text-[10px] uppercase tracking-wider text-gray-500">{unit}</p>
                  </div>
                ))}
              </div>
            ) : nextRace ? (
              <div className="mt-2 space-y-3">
                <div>
                  <h3 className="text-lg font-bold text-white">
                    R{nextRace.round} · {nextRace.name}
                  </h3>
                  <p className="text-xs text-gray-400">
                    {nextRace.circuit}, {nextRace.country} · {nextRace.date}
                  </p>
                </div>

                {countdown ? (
                  <div className="grid grid-cols-4 gap-2" aria-label="Countdown to next Grand Prix">
                    {[
                      { val: countdown.days, unit: 'Days' },
                      { val: countdown.hours, unit: 'Hrs' },
                      { val: countdown.minutes, unit: 'Min' },
                      { val: countdown.seconds, unit: 'Sec' },
                    ].map((tile) => (
                      <div
                        key={tile.unit}
                        className="rounded-lg border border-white/10 bg-gray-950/80 px-2 py-2 text-center"
                      >
                        <p className="font-mono text-xl font-black tabular-nums text-white">
                          {String(tile.val).padStart(2, '0')}
                        </p>
                        <p className="font-mono text-[10px] uppercase tracking-wider text-gray-400">
                          {tile.unit}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="rounded-lg border border-f1-red/40 bg-f1-red/10 px-3 py-2 font-mono text-xs font-bold uppercase text-white">
                    Race weekend active — feed standby
                  </p>
                )}
              </div>
            ) : (
              <div className="mt-2 space-y-3">
                <div className="grid grid-cols-4 gap-2" aria-label="Countdown unavailable — no upcoming race">
                  {['Days', 'Hrs', 'Min', 'Sec'].map((unit) => (
                    <div
                      key={unit}
                      className="rounded-lg border border-white/10 bg-gray-950/80 px-2 py-2 text-center"
                    >
                      <p className="font-mono text-xl font-black tabular-nums text-gray-500">--</p>
                      <p className="font-mono text-[10px] uppercase tracking-wider text-gray-400">{unit}</p>
                    </div>
                  ))}
                </div>
                <p className="text-xs text-gray-400">
                  No upcoming race in the bundled calendar; countdown tiles activate once the next schedule is published.
                </p>
              </div>
            )}
          </div>

          {/* Latest Session Summary Card */}
          <div className="rounded-xl border border-white/10 bg-[#0b0d14]/90 rc-crimson-surface p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-400">
                <Activity className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
                Latest Session Summary
              </p>
              <Link
                to="/replay"
                className="inline-flex min-h-[32px] items-center gap-1 text-xs font-semibold text-gray-300 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
              >
                <span>Open Replay</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>

            {rows.length > 0 || info ? (
              <div className="mt-2 grid grid-cols-2 gap-2.5">
                <div className="min-w-0 rounded-lg border border-white/5 bg-white/[0.02] p-2.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Session</p>
                  <p className="mt-0.5 break-words font-mono text-sm font-bold leading-snug text-white">
                    {sessionName || 'Finished'}
                  </p>
                  <p className="mt-0.5 break-words text-[11px] leading-snug text-gray-400">
                    {info?.Meeting?.Location ?? 'Classified'}
                  </p>
                </div>

                <div className="min-w-0 rounded-lg border border-white/5 bg-white/[0.02] p-2.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Distance</p>
                  <p className="mt-0.5 break-words font-mono text-sm font-bold leading-snug tabular-nums text-white">
                    {state.LapCount?.TotalLaps
                      ? `${state.LapCount.CurrentLap ?? state.LapCount.TotalLaps}/${state.LapCount.TotalLaps}L`
                      : rows.length > 0
                        ? `${rows.length} cars`
                        : 'Unavailable'}
                  </p>
                  <p className="mt-0.5 break-words text-[11px] leading-snug text-gray-400">{trackStatus ?? 'Off-session'}</p>
                </div>

                <div className="min-w-0 rounded-lg border border-white/5 bg-white/[0.02] p-2.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Top Entry</p>
                  <p className="mt-0.5 break-words font-mono text-sm font-bold leading-snug text-white">
                    {rows[0] ? `#${rows[0].racingNumber} ${rows[0].name}` : latestCompletedRace?.winner ?? 'Unavailable'}
                  </p>
                  <p className="mt-0.5 break-words text-[11px] leading-snug text-gray-400">
                    {rows[0]?.team || (latestCompletedRace ? `R${latestCompletedRace.round} Winner` : 'No timing snapshot')}
                  </p>
                </div>

                <div className="min-w-0 rounded-lg border border-white/5 bg-white/[0.02] p-2.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Best Lap</p>
                  <p className="mt-0.5 break-words font-mono text-sm font-bold leading-snug tabular-nums text-purple-300">
                    {fastestDriverRow?.bestLap || fastestDriverRow?.lastLap || '—'}
                  </p>
                  <p className="mt-0.5 break-words text-[11px] leading-snug text-gray-400">
                    {fastestDriverRow ? `#${fastestDriverRow.racingNumber} ${fastestDriverRow.name}` : 'No live lap time'}
                  </p>
                </div>
              </div>
            ) : latestCompletedRace ? (
              <div className="mt-2 space-y-2">
                <div className="grid grid-cols-2 gap-2.5" aria-label="Latest completed session tiles">
                  <div className="min-w-0 rounded-lg border border-white/5 bg-white/[0.02] p-2.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Latest GP</p>
                    <p className="mt-0.5 break-words font-mono text-sm font-bold leading-snug text-white">
                      R{latestCompletedRace.round} · {latestCompletedRace.name}
                    </p>
                    <p className="mt-0.5 break-words text-[11px] leading-snug text-gray-400">{latestCompletedRace.date}</p>
                  </div>

                  <div className="min-w-0 rounded-lg border border-white/5 bg-white/[0.02] p-2.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Circuit</p>
                    <p className="mt-0.5 break-words font-mono text-sm font-bold leading-snug text-white">
                      {latestCompletedRace.circuit}
                    </p>
                    <p className="mt-0.5 break-words text-[11px] leading-snug text-gray-400">{latestCompletedRace.country}</p>
                  </div>

                  <div className="min-w-0 rounded-lg border border-white/5 bg-white/[0.02] p-2.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Winner</p>
                    <p className="mt-0.5 break-words font-mono text-sm font-bold leading-snug text-white">
                      {latestCompletedRace.winner ?? 'Unavailable'}
                    </p>
                    <p className="mt-0.5 break-words text-[11px] leading-snug text-gray-400">Bundled race result</p>
                  </div>

                  <div className="min-w-0 rounded-lg border border-white/5 bg-white/[0.02] p-2.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Live Telemetry</p>
                    <p className="mt-0.5 break-words font-mono text-sm font-bold leading-snug text-gray-400">
                      Unavailable
                    </p>
                    <p className="mt-0.5 break-words text-[11px] leading-snug text-gray-400">View sector replay</p>
                  </div>
                </div>
              </div>
            ) : (
              <p className="mt-3 text-sm text-gray-400">
                {displayState === 'connecting'
                  ? 'Checking live feed and bundled calendar…'
                  : 'Latest session telemetry is unavailable off-session. Open Session Replay for completed Grands Prix.'}
              </p>
            )}
          </div>
        </section>
      )}

      {/* 2-Column Pit-Wall Workspace: Timing Tower Left, Track Map + Gap Chart + Race Control Right */}
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(340px,1fr)]">
        {/* Left: Full Pit-Wall Timing Tower */}
        <section
          aria-label="Timing tower"
          className="min-w-0 w-full overflow-hidden rounded-xl border border-white/10 bg-[#0b0d14]/90 rc-crimson-surface shadow-lg"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-gray-950/90 px-3.5 py-2.5">
            <span className="text-xs font-bold uppercase tracking-wider text-gray-300">
              {showFinalFallback ? 'Final Classification' : 'Timing Tower'}
            </span>
            <div className="flex flex-wrap items-center gap-3 font-mono text-[10px] text-gray-400">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-sm bg-purple-400" aria-hidden="true" />
                Session Best
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-sm bg-emerald-400" aria-hidden="true" />
                Personal Best
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-sm bg-yellow-400" aria-hidden="true" />
                Slower
              </span>
              {hasSpeedTrap && (
                <span className="inline-flex items-center gap-1 text-sky-300">
                  <Gauge className="h-3 w-3" aria-hidden="true" />
                  Speed Trap Active
                </span>
              )}
            </div>
          </div>

          {rows.length === 0 && showFinalFallback ? (
            <div>
              <p className="border-b border-white/10 px-3.5 py-2.5 text-xs text-gray-300 sm:text-sm">
                Final classification — R{finalClassification.round} {finalClassification.name}
                {finalClassification.circuit ? ` · ${finalClassification.circuit}` : ''}
                {finalClassification.date ? ` · ${finalClassification.date}` : ''}
                {finalClassification.winnerTime
                  ? ` · Winner ${finalClassification.winnerTime}`
                  : ''}
                . Latest completed race from bundled results, not live timing.
              </p>
              <div className="max-h-[74vh] overflow-auto">
                <table
                  className="responsive-card-table w-full min-w-[520px] text-left text-xs sm:text-sm"
                  aria-label="Final classification of the latest completed race"
                >
                  <thead className="sticky top-0 z-10 border-b border-white/10 bg-[#0d1018]/95 backdrop-blur-sm">
                    <tr className="text-[11px] uppercase tracking-wider text-gray-400">
                      <th className="px-2.5 py-2.5 font-semibold">Pos</th>
                      <th className="px-2.5 py-2.5 font-semibold">Driver</th>
                      <th className="px-2.5 py-2.5 font-semibold">Team</th>
                      <th className="px-2.5 py-2.5 font-semibold">Status</th>
                      <th className="px-2.5 py-2.5 text-right font-semibold">Pts</th>
                    </tr>
                  </thead>
                  <tbody>
                    {finalClassification.rows.map((row) => (
                      <tr
                        key={`${row.code || row.driver}-${row.position ?? 'nc'}`}
                        className={cn(
                          'border-b border-white/[0.05] text-gray-200 transition-colors hover:bg-white/[0.04]',
                          row.position === 1 && 'bg-f1-red/[0.07]',
                        )}
                      >
                        <td data-label="Pos" className="px-2.5 py-2 font-mono font-black tabular-nums text-white">
                          {row.position ?? 'NC'}
                        </td>
                        <td data-label="Driver" className="px-2.5 py-2">
                          <span className="inline-flex flex-wrap items-center gap-2">
                            {row.code ? (
                              <span className="font-mono font-bold text-white">{row.code}</span>
                            ) : null}
                            <span className="text-gray-300">{row.driver}</span>
                          </span>
                        </td>
                        <td data-label="Team" className="px-2.5 py-2 text-gray-300">{row.team || '—'}</td>
                        <td data-label="Status" className="px-2.5 py-2 font-mono text-xs text-gray-300">
                          {row.status || '—'}
                        </td>
                        <td data-label="Points" className="px-2.5 py-2 text-right font-mono tabular-nums">
                          {row.points ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : rows.length === 0 ? (
            <p className="p-6 text-sm text-gray-300">
              {displayState === 'unavailable'
                ? 'Live timing data is unavailable off-session or while the feed is closed. Replay completed sessions on the Session Replay page.'
                : displayState === 'no-session'
                  ? 'No timing data for the latest session yet. Replay completed sessions on the Session Replay page.'
                  : 'Connecting to live timing stream…'}
            </p>
          ) : (
            <div className="max-h-[74vh] overflow-auto">
              <table className="responsive-card-table w-full min-w-[780px] text-left text-xs sm:text-sm">
                <thead className="sticky top-0 z-10 border-b border-white/10 bg-[#0d1018]/95 backdrop-blur-sm">
                  <tr className="text-[11px] uppercase tracking-wider text-gray-400">
                    <th className="px-2.5 py-2.5 font-semibold">Pos</th>
                    <th className="px-2.5 py-2.5 font-semibold">Driver</th>
                    <th className="px-2.5 py-2.5 text-right font-semibold">Gap</th>
                    <th className="px-2.5 py-2.5 text-right font-semibold">Int</th>
                    <th className="px-2.5 py-2.5 text-right font-semibold">Last</th>
                    <th className="px-2.5 py-2.5 text-right font-semibold">Best</th>
                    <th className="px-2 py-2.5 text-right font-semibold">S1</th>
                    <th className="px-2 py-2.5 text-right font-semibold">S2</th>
                    <th className="px-2 py-2.5 text-right font-semibold">S3</th>
                    {hasSpeedTrap && (
                      <th className="px-2.5 py-2.5 text-right font-semibold">Trap</th>
                    )}
                    <th className="px-2.5 py-2.5 font-semibold">Tyre</th>
                    <th className="px-2 py-2.5 text-center font-semibold">Pits</th>
                    <th className="px-2.5 py-2.5 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const delta = positionDeltas[row.racingNumber] ?? 0;
                    const speedTrap = speedTrapByNumber[row.racingNumber];

                    return (
                      <tr
                        key={row.racingNumber}
                        className={cn(
                          'team-row-bar border-b border-white/[0.05] text-gray-200 transition-colors hover:bg-white/[0.04]',
                          row.position === 1 && 'bg-f1-red/[0.07]',
                        )}
                        style={{ '--team-color': row.teamColour } as CSSProperties}
                      >
                        <td data-label="Pos" className="px-2.5 py-2 font-mono font-black tabular-nums text-white">
                          <div className="inline-flex items-center gap-1.5">
                            <span>{row.position ?? '–'}</span>
                            {delta > 0 ? (
                              <span
                                className="inline-flex items-center text-[10px] font-bold text-emerald-300"
                                title={`Up ${delta} from start`}
                              >
                                <ArrowUp className="h-2.5 w-2.5" aria-hidden="true" />
                                {delta}
                              </span>
                            ) : delta < 0 ? (
                              <span
                                className="inline-flex items-center text-[10px] font-bold text-red-400"
                                title={`Down ${Math.abs(delta)} from start`}
                              >
                                <ArrowDown className="h-2.5 w-2.5" aria-hidden="true" />
                                {Math.abs(delta)}
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td data-label="Driver" className="px-2.5 py-2">
                          <span className="inline-flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-white">{row.tla}</span>
                            <span className="text-xs text-gray-300 sm:hidden 2xl:inline">{row.name}</span>
                            <span className="text-[11px] text-gray-400 sm:hidden lg:inline">{row.team}</span>
                          </span>
                        </td>
                        <td data-label="Gap" className="px-2.5 py-2 text-right font-mono tabular-nums">{row.gap || '—'}</td>
                        <td data-label="Interval" className="px-2.5 py-2 text-right font-mono tabular-nums text-gray-300">
                          {row.interval || '—'}
                          {row.catching ? <span className="text-emerald-300"> ↓</span> : null}
                        </td>
                        <td
                          data-label="Last lap"
                          className={cn(
                            'px-2.5 py-2 text-right font-mono tabular-nums',
                            row.lastLapFastest
                              ? PIT_WALL_SECTOR_TEXT.purple
                              : row.lastLapPersonalBest
                                ? PIT_WALL_SECTOR_TEXT.green
                                : 'text-gray-200',
                          )}
                        >
                          {row.lastLap || '—'}
                        </td>
                        <td data-label="Best lap" className="px-2.5 py-2 text-right font-mono tabular-nums text-gray-300">
                          {row.bestLap || '—'}
                        </td>
                        {[0, 1, 2].map((index) => {
                          const sector = row.sectors[index];
                          const tone = sectorTone(sector);
                          const segments = sector?.Segments ?? [];
                          return (
                            <td
                              key={index}
                              data-label={`Sector ${index + 1}`}
                              className={cn('px-2 py-2 text-right font-mono tabular-nums', PIT_WALL_SECTOR_TEXT[tone])}
                            >
                              <div>{sector?.Value || '—'}</div>
                              {segments.length > 0 && (
                                <div
                                  className="mt-1 flex justify-end gap-0.5"
                                  aria-label={`Sector ${index + 1} mini-sectors for ${row.tla}`}
                                >
                                  {segments.map((seg, segIdx) => (
                                    <span
                                      key={segIdx}
                                      className={cn('h-1 w-1.5 rounded-[1px]', miniSegmentBarClass(seg.Status))}
                                    />
                                  ))}
                                </div>
                              )}
                            </td>
                          );
                        })}
                        {hasSpeedTrap && (
                          <td
                            data-label="Speed trap"
                            className={cn(
                              'px-2.5 py-2 text-right font-mono tabular-nums',
                              speedTrap ? PIT_WALL_SECTOR_TEXT[speedTrap.tone] : 'text-gray-500',
                            )}
                          >
                            {speedTrap ? `${speedTrap.value}` : '—'}
                          </td>
                        )}
                        <td data-label="Tyre" className="px-2.5 py-2">
                          <PitWallTyreBadge
                            compound={row.compound}
                            age={row.tyreAge}
                            isNew={row.tyreNew}
                          />
                        </td>
                        <td data-label="Pit stops" className="px-2 py-2 text-center font-mono tabular-nums">{row.pitStops ?? '—'}</td>
                        <td data-label="Status" className="px-2.5 py-2 font-mono text-xs font-semibold">
                          {row.retired ? (
                            <span className="text-red-300">OUT</span>
                          ) : row.inPit ? (
                            <span className="text-yellow-300">IN PIT</span>
                          ) : row.pitOut ? (
                            <span className="text-sky-300">PIT OUT</span>
                          ) : row.stopped ? (
                            <span className="text-red-300">STOPPED</span>
                          ) : (
                            <span className="text-gray-500">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Right Side Panel: Live Track Map + Gap Chart + Filterable Race Control */}
        <div className="min-w-0 space-y-4">
          <PitWallLiveTrackMap
            mode="live"
            circuitName={trackCircuitName}
            flagRaw={trackStatus}
            sectorFlags={marshalSectorFlags}
            drivers={mapDrivers}
            liveSessionInfo={info}
            heartbeatUtc={state.Heartbeat?.Utc}
            isLive={isLive}
            phase={phase}
          />

          {/* Gap-to-Leader Chart */}
          <section
            aria-label="Gap to leader chart"
            className="rounded-xl border border-white/10 bg-[#0b0d14]/90 rc-crimson-surface p-3.5"
          >
            <div className="mb-2.5 flex items-baseline justify-between gap-2">
              <h3 className="text-xs font-black uppercase tracking-wider text-white">
                Gap to Leader
              </h3>
              <span className="font-mono text-[11px] tabular-nums text-gray-400">
                {gapChartData.items.length} timed gap{gapChartData.items.length === 1 ? '' : 's'}
              </span>
            </div>

            {gapChartData.items.length === 0 ? (
              <p className="text-xs text-gray-400">
                Numeric time gaps appear once timed intervals to the race leader are published.
              </p>
            ) : (
              <div className="space-y-1.5">
                {gapChartData.items.map((item, idx) => {
                  const widthPct =
                    idx === 0
                      ? 4
                      : Math.max(6, Math.min(100, (item.gapSec / gapChartData.maxGap) * 100));
                  return (
                    <div
                      key={item.racingNumber}
                      className="grid grid-cols-[minmax(0,112px)_minmax(0,1fr)_64px] items-center gap-2 text-xs"
                    >
                      <span className="truncate font-mono text-[11px] font-semibold text-gray-200">
                        {item.label}
                      </span>
                      <div className="h-3 overflow-hidden rounded bg-white/[0.04]">
                        <div
                          className="h-full rounded-r transition-[width] duration-300"
                          style={{ width: `${widthPct}%`, backgroundColor: item.teamColour }}
                          aria-hidden="true"
                        />
                      </div>
                      <span className="text-right font-mono text-[11px] tabular-nums text-gray-300">
                        {item.gapFormatted}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Filterable Race Control Messages */}
          <section
            aria-label="Race control"
            className="rounded-xl border border-white/10 bg-[#0b0d14]/90 rc-crimson-surface p-3.5 shadow-lg"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-wider text-white">
                <Activity className="h-4 w-4 text-f1-redText" aria-hidden="true" /> Race control
              </h3>

              <div className="flex flex-wrap gap-1" role="group" aria-label="Filter race control messages">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'flags', label: 'Flags' },
                    { id: 'sc', label: 'SC / VSC' },
                    { id: 'other', label: 'Other' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setRcFilter(item.id)}
                    aria-pressed={rcFilter === item.id}
                    className={cn(
                      'min-h-[40px] rounded-lg border px-2.5 font-mono text-[11px] font-bold uppercase transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red',
                      rcFilter === item.id
                        ? 'border-f1-red bg-f1-red/25 text-white'
                        : 'border-gray-700 bg-gray-950 text-gray-300 hover:border-gray-500 hover:text-white',
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredMessages.length === 0 ? (
              <p className="text-sm text-gray-300">
                {messages.length === 0
                  ? 'No race control messages for this session yet.'
                  : 'No race control messages match the selected filter.'}
              </p>
            ) : (
              <ul className="max-h-64 space-y-1.5 overflow-y-auto pr-1 text-xs">
                {filteredMessages.map((message, index) => {
                  const severity = classifyRaceControlMessage({
                    flag: message.Flag,
                    category: message.Category,
                    message: message.Message,
                  });
                  const styles = RACE_CONTROL_ROW_STYLE[severity];
                  return (
                    <li
                      key={`${message.Utc ?? index}-${message.Message ?? index}`}
                      className={cn(
                        'flex flex-wrap items-baseline gap-x-2.5 gap-y-1 rounded-lg border px-2.5 py-1.5',
                        styles.row,
                      )}
                    >
                      <span className={cn('rounded px-1.5 py-0.5 font-mono text-[10px] font-black uppercase', styles.badge)}>
                        {styles.label}
                      </span>
                      {typeof message.Lap === 'number' ? (
                        <span className="font-mono font-bold tabular-nums opacity-75">Lap {message.Lap}</span>
                      ) : null}
                      {message.Flag ? (
                        <span className="font-mono font-bold">{message.Flag}</span>
                      ) : null}
                      <span className="leading-snug">{message.Message}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
