import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, CloudSun, Flag, PlayCircle, Radio, Timer, TriangleAlert, Wifi, WifiOff } from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import {
  applyLiveEvent,
  sectorTone,
  sessionPhase,
  timingRows,
  trackStatusLabel,
  type LiveClientEvent,
  type LiveSessionInfo,
  type LiveState,
  type SectorTone,
} from '@/lib/liveTiming';

/**
 * /live — live timing tower from the anonymous Formula 1 feed, bridged by
 * /api/live/stream (SSE). Off-session it shows the latest finished session's
 * final timing, clearly labelled, plus the next race from the bundled
 * calendar. It never presents stale data as live, and if the feed is down it
 * says so instead of crashing. The whole feature is isolated to this page,
 * src/lib/liveTiming.ts and api/live/* so it can be removed cleanly.
 */

type ConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'unavailable';

interface CalendarRace {
  round: number;
  name: string;
  circuit: string;
  country: string;
  date: string;
  status?: string;
}

const SECTOR_TONE_CLASS: Record<SectorTone, string> = {
  purple: 'text-purple-300',
  green: 'text-emerald-300',
  yellow: 'text-amber-200',
  none: 'text-gray-400',
};

const COMPOUND_CLASS: Record<string, string> = {
  SOFT: 'bg-red-500 text-white',
  MEDIUM: 'bg-yellow-400 text-black',
  HARD: 'bg-gray-100 text-black',
  INTERMEDIATE: 'bg-green-500 text-white',
  WET: 'bg-blue-500 text-white',
};

function useLiveFeed() {
  const [state, setState] = useState<LiveState>({});
  const [connection, setConnection] = useState<ConnectionState>('connecting');
  const [everConnected, setEverConnected] = useState(false);
  const failuresRef = useRef(0);

  useEffect(() => {
    let source: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      source = new EventSource('/api/live/stream');
      source.onmessage = (message) => {
        let event: LiveClientEvent;
        try {
          event = JSON.parse(message.data) as LiveClientEvent;
        } catch {
          return;
        }
        if (event.kind === 'snapshot' || event.kind === 'update') {
          failuresRef.current = 0;
          setEverConnected(true);
          setConnection('connected');
          setState((previous) => applyLiveEvent(previous, event));
        } else if (event.kind === 'rotate') {
          // Server rotates the stream inside its duration budget; reconnect
          // immediately for a fresh snapshot.
          source?.close();
          connect();
        } else if (event.kind === 'error') {
          source?.close();
          scheduleRetry();
        }
      };
      source.onerror = () => {
        source?.close();
        scheduleRetry();
      };
    };

    const scheduleRetry = () => {
      if (disposed) return;
      failuresRef.current += 1;
      setConnection(failuresRef.current >= 3 ? 'unavailable' : 'reconnecting');
      const delay = Math.min(30000, 2000 * 2 ** Math.min(failuresRef.current, 4));
      retryTimer = setTimeout(connect, delay);
    };

    connect();
    return () => {
      disposed = true;
      if (retryTimer) clearTimeout(retryTimer);
      source?.close();
    };
  }, []);

  return { state, connection, everConnected };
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

function useNextRace() {
  const [race, setRace] = useState<CalendarRace | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetch('/data/calendar.json')
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { races?: CalendarRace[] } | null) => {
        if (cancelled) return;
        const today = new Date().toISOString().slice(0, 10);
        const next = (data?.races ?? []).find(
          (r) => r.status !== 'completed' && r.status !== 'cancelled' && r.date >= today,
        );
        setRace(next ?? null);
        setLoaded(true);
      })
      .catch(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return { race, loaded };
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

function countdownLabel(now: number, date: string): string {
  const target = new Date(`${date}T00:00:00`).getTime();
  const diff = target - now;
  if (diff <= 0) return 'this weekend';
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const minutes = Math.floor((diff % 3600000) / 60000);
  const seconds = Math.floor((diff % 60000) / 1000);
  return `${days}d ${hours}h ${minutes}m ${seconds}s`;
}

export function LiveTiming() {
  const { state, connection, everConnected } = useLiveFeed();
  const fallbackInfo = useFallbackSession(connection === 'unavailable' && !everConnected);
  const { race: nextRace, loaded: calendarLoaded } = useNextRace();
  const phase = sessionPhase(state);
  const isLive = phase === 'live' && connection === 'connected';
  const now = useNow(Boolean(nextRace) && !isLive);

  const rows = useMemo(() => timingRows(state), [state]);
  const info = state.SessionInfo ?? fallbackInfo ?? undefined;
  const meetingName = info?.Meeting?.Name ?? 'Formula 1';
  const sessionName = info?.Name ?? info?.Type ?? '';
  const trackStatus = trackStatusLabel(state);
  const weather = state.WeatherData;
  const messages = useMemo(
    () => [...(state.RaceControlMessages?.Messages ?? [])].reverse().slice(0, 30),
    [state],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="Live Timing"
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

      <section
        aria-label="Session status"
        className="rounded-2xl border border-white/10 bg-[#120e14]/80 p-4 shadow-lg"
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {isLive ? (
            <span className="inline-flex items-center gap-2 rounded-full bg-f1-red px-3 py-1 text-xs font-black uppercase tracking-wider text-white">
              <span className="h-2 w-2 animate-pulse rounded-full bg-white" aria-hidden="true" />
              Live
            </span>
          ) : (
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 px-3 py-1 text-xs font-black uppercase tracking-wider text-gray-300">
              No live session
            </span>
          )}
          <h2 className="text-lg font-bold text-white">
            {meetingName}
            {sessionName ? <span className="text-gray-400"> · {sessionName}</span> : null}
          </h2>
          {state.LapCount?.TotalLaps ? (
            <span className="inline-flex items-center gap-1 text-sm text-gray-300">
              <Flag className="h-4 w-4" aria-hidden="true" />
              Lap {state.LapCount.CurrentLap ?? '–'} / {state.LapCount.TotalLaps}
            </span>
          ) : null}
          {state.ExtrapolatedClock?.Remaining && phase === 'live' ? (
            <span className="inline-flex items-center gap-1 text-sm text-gray-300">
              <Timer className="h-4 w-4" aria-hidden="true" />
              {state.ExtrapolatedClock.Remaining}
            </span>
          ) : null}
          {trackStatus ? (
            <span className="text-sm font-semibold text-amber-200">{trackStatus}</span>
          ) : null}
          <span className="ml-auto inline-flex items-center gap-1 text-xs text-gray-400">
            {connection === 'connected' ? (
              <>
                <Wifi className="h-4 w-4 text-emerald-300" aria-hidden="true" /> Feed connected
              </>
            ) : connection === 'unavailable' ? (
              <>
                <WifiOff className="h-4 w-4 text-red-300" aria-hidden="true" /> Feed unavailable
              </>
            ) : (
              <>
                <Radio className="h-4 w-4 animate-pulse" aria-hidden="true" /> Connecting to feed…
              </>
            )}
          </span>
        </div>

        {!isLive && phase === 'finished' ? (
          <p className="mt-2 text-sm text-gray-400">
            Showing the final timing from the most recent session. The tower updates live as soon
            as the next session starts.
          </p>
        ) : null}
        {connection === 'unavailable' && !everConnected ? (
          <p className="mt-2 inline-flex items-start gap-2 text-sm text-red-200">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            The live feed could not be reached right now. This can happen between sessions or if
            the feed is temporarily closed; the rest of the dashboard is unaffected and this page
            keeps retrying.
          </p>
        ) : null}

        {weather && (weather.AirTemp || weather.TrackTemp) ? (
          <p className="mt-2 inline-flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-300">
            <CloudSun className="h-4 w-4" aria-hidden="true" />
            {weather.AirTemp ? <span>Air {weather.AirTemp}°C</span> : null}
            {weather.TrackTemp ? <span>Track {weather.TrackTemp}°C</span> : null}
            {weather.Humidity ? <span>Humidity {weather.Humidity}%</span> : null}
            {weather.WindSpeed ? <span>Wind {weather.WindSpeed} m/s</span> : null}
            <span>{weather.Rainfall === '1' ? 'Rain' : 'Dry'}</span>
          </p>
        ) : null}

        {!isLive && calendarLoaded ? (
          <p className="mt-2 text-sm text-gray-300">
            {nextRace ? (
              <>
                Next race: <strong className="text-white">{nextRace.name}</strong> ·{' '}
                {nextRace.circuit}, {nextRace.country} · {nextRace.date} · in{' '}
                <span className="tabular-nums">{countdownLabel(now, nextRace.date)}</span>
              </>
            ) : (
              'The bundled calendar has no upcoming race; the next season schedule will appear here once published.'
            )}
          </p>
        ) : null}
      </section>

      <section
        aria-label="Timing tower"
        className="max-h-[70vh] overflow-auto rounded-2xl border border-white/10 bg-[#120e14]/80 shadow-lg"
      >
        {rows.length === 0 ? (
          <p className="p-6 text-sm text-gray-300">
            {connection === 'unavailable'
              ? 'No timing data available while the feed is unreachable.'
              : 'Waiting for timing data…'}
          </p>
        ) : (
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="sticky top-0 z-10 border-b border-white/10 bg-[#151018]/95 backdrop-blur-sm">
              <tr className="text-xs uppercase tracking-wider text-gray-300">
                <th className="px-3 py-2.5 font-semibold">Pos</th>
                <th className="px-3 py-2.5 font-semibold">Driver</th>
                <th className="px-3 py-2.5 font-semibold">Gap</th>
                <th className="px-3 py-2.5 font-semibold">Interval</th>
                <th className="px-3 py-2.5 font-semibold">Last lap</th>
                <th className="px-3 py-2.5 font-semibold">Best</th>
                <th className="px-3 py-2.5 font-semibold">S1</th>
                <th className="px-3 py-2.5 font-semibold">S2</th>
                <th className="px-3 py-2.5 font-semibold">S3</th>
                <th className="px-3 py-2.5 font-semibold">Tyre</th>
                <th className="px-3 py-2.5 font-semibold">Pits</th>
                <th className="px-3 py-2.5 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.racingNumber}
                  className={`border-b border-white/5 text-gray-200 transition-colors hover:bg-white/[0.04] ${
                    row.position === 1
                      ? 'bg-amber-500/[0.06]'
                      : row.position === 2
                        ? 'bg-slate-300/[0.03]'
                        : row.position === 3
                          ? 'bg-amber-700/[0.04]'
                          : ''
                  }`}
                >
                  <td className="px-3 py-2.5 font-black tabular-nums text-white">
                    {row.position ?? '–'}
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="inline-flex items-center gap-2">
                      <span
                        className="h-4 w-1 shrink-0 rounded-full"
                        style={{ backgroundColor: row.teamColour }}
                        aria-hidden="true"
                      />
                      <span className="font-bold text-white">{row.tla}</span>
                      <span className="hidden text-gray-300 xl:inline">{row.name}</span>
                      <span className="hidden text-xs text-gray-400 lg:inline">{row.team}</span>
                    </span>
                  </td>
                  <td className="px-3 py-2 tabular-nums">{row.gap || '—'}</td>
                  <td className="px-3 py-2 tabular-nums">
                    {row.interval || '—'}
                    {row.catching ? <span className="text-emerald-300"> ↓</span> : null}
                  </td>
                  <td
                    className={`px-3 py-2 tabular-nums ${
                      row.lastLapFastest
                        ? 'text-purple-300'
                        : row.lastLapPersonalBest
                          ? 'text-emerald-300'
                          : ''
                    }`}
                  >
                    {row.lastLap || '—'}
                  </td>
                  <td className="px-3 py-2 tabular-nums">{row.bestLap || '—'}</td>
                  {[0, 1, 2].map((index) => (
                    <td
                      key={index}
                      className={`px-3 py-2 tabular-nums ${SECTOR_TONE_CLASS[sectorTone(row.sectors[index])]}`}
                    >
                      {row.sectors[index]?.Value || '—'}
                    </td>
                  ))}
                  <td className="px-3 py-2">
                    {row.compound ? (
                      <span className="inline-flex items-center gap-1">
                        <span
                          className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-black ${
                            COMPOUND_CLASS[row.compound] ?? 'bg-gray-600 text-white'
                          }`}
                          title={`${row.compound}${row.tyreNew ? ' (new)' : ' (used)'}`}
                        >
                          {row.compound.charAt(0)}
                        </span>
                        {row.tyreAge !== null ? (
                          <span className="tabular-nums text-gray-400">{row.tyreAge} laps</span>
                        ) : null}
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="px-3 py-2 tabular-nums">{row.pitStops ?? '—'}</td>
                  <td className="px-3 py-2 text-xs font-semibold">
                    {row.retired ? (
                      <span className="text-red-300">OUT</span>
                    ) : row.inPit ? (
                      <span className="text-amber-200">IN PIT</span>
                    ) : row.pitOut ? (
                      <span className="text-sky-200">PIT OUT</span>
                    ) : row.stopped ? (
                      <span className="text-red-300">STOPPED</span>
                    ) : (
                      <span className="text-gray-400">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section
        aria-label="Race control"
        className="rounded-2xl border border-white/10 bg-[#120e14]/80 p-4 shadow-lg"
      >
        <h3 className="mb-3 inline-flex items-center gap-2 text-sm font-black uppercase tracking-wider text-white">
          <Activity className="h-4 w-4 text-f1-redText" aria-hidden="true" /> Race control
        </h3>
        {messages.length === 0 ? (
          <p className="text-sm text-gray-300">No race control messages for this session yet.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {messages.map((message, index) => (
              <li
                key={`${message.Utc ?? index}-${message.Message ?? index}`}
                className="flex flex-wrap gap-x-3 gap-y-0.5 border-b border-white/5 pb-2 text-gray-200"
              >
                {typeof message.Lap === 'number' ? (
                  <span className="font-bold tabular-nums text-gray-400">Lap {message.Lap}</span>
                ) : null}
                {message.Flag ? (
                  <span className="font-bold text-amber-200">{message.Flag}</span>
                ) : null}
                <span>{message.Message}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
