import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  ArrowRight,
  CloudSun,
  Flag,
  Info,
  Loader2,
  Pause,
  Play,
  PlayCircle,
  RotateCcw,
  SkipBack,
  SkipForward,
  Timer,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { useAppStore } from '@/hooks/useAppStore';
import { isSupportedSeason, SUPPORTED_SEASONS, useSeasonBundle } from '@/lib/seasonData';
import { buildDriverProfilePath, buildTeamProfilePath } from '@/lib/profiles';
import { buildRaceWeekendPath } from '@/lib/raceWeekend';
import {
  advanceReplayClock,
  clampElapsedMs,
  computeReplayFrame,
  formatReplayClock,
  loadSessionReplayDataset,
  REPLAY_SESSION_TYPES,
  REPLAY_SKIP_MS_TIMESTAMPED,
  REPLAY_SPEEDS,
  seekReplayProgress,
  type ReplayDataset,
  type ReplaySessionType,
  type ReplaySpeed,
} from '@/lib/sessionReplay';
import { cn } from '@/lib/utils';

const COMPOUND_CLASS: Record<string, string> = {
  SOFT: 'bg-red-500 text-white',
  MEDIUM: 'bg-yellow-400 text-black',
  HARD: 'bg-gray-100 text-black',
  INTERMEDIATE: 'bg-green-500 text-white',
  WET: 'bg-blue-500 text-white',
};

const FLAG_BADGE_CLASS: Record<string, string> = {
  GREEN: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
  YELLOW: 'bg-amber-500/20 text-amber-200 border-amber-500/40',
  'DOUBLE YELLOW': 'bg-amber-500/30 text-amber-100 border-amber-400/50',
  RED: 'bg-red-500/25 text-red-200 border-red-500/50',
  CHEQUERED: 'bg-white/20 text-white border-white/40',
};

const UI_THROTTLE_MS = 200; // Coalesce React updates to ~5 Hz to avoid re-render storms

function parseSessionParam(raw: string | null): ReplaySessionType {
  if (!raw) return 'Race';
  const match = REPLAY_SESSION_TYPES.find((s) => s.toLowerCase() === raw.toLowerCase());
  return match ?? 'Race';
}

export function SessionReplay() {
  const [searchParams, setSearchParams] = useSearchParams();
  const storeSeason = useAppStore((s) => s.selectedSeason);
  const setStoreSeason = useAppStore((s) => s.setSelectedSeason);

  const paramSeason = Number.parseInt(searchParams.get('season') ?? '', 10);
  const season = isSupportedSeason(paramSeason) ? paramSeason : storeSeason;
  const paramRound = Number.parseInt(searchParams.get('round') ?? '', 10);
  const paramSession = parseSessionParam(searchParams.get('session'));

  const {
    data: bundle,
    isLoading: bundleLoading,
    error: bundleError,
    refetch: refetchBundle,
  } = useSeasonBundle(season);

  const allRaces = useMemo(() => bundle?.calendar?.races ?? [], [bundle]);
  const completedRaces = useMemo(
    () => allRaces.filter((r) => r.status === 'completed'),
    [allRaces],
  );

  const initialRound = useMemo(() => {
    if (Number.isFinite(paramRound) && completedRaces.some((r) => r.round === paramRound)) {
      return paramRound;
    }
    return completedRaces.length > 0 ? completedRaces[completedRaces.length - 1].round : null;
  }, [completedRaces, paramRound]);

  const [selectedRound, setSelectedRound] = useState<number | null>(initialRound);
  const [sessionType, setSessionType] = useState<ReplaySessionType>(paramSession);

  useEffect(() => {
    if (initialRound != null) {
      setSelectedRound((prev) =>
        prev != null && completedRaces.some((r) => r.round === prev) && !Number.isFinite(paramRound)
          ? prev
          : initialRound,
      );
    } else {
      setSelectedRound(null);
    }
  }, [initialRound, completedRaces, paramRound]);

  const selectedRace = useMemo(
    () => completedRaces.find((r) => r.round === selectedRound) ?? null,
    [completedRaces, selectedRound],
  );

  const raceResults = useMemo(
    () => (selectedRace ? bundle?.results?.races?.[String(selectedRace.round)]?.results ?? [] : []),
    [bundle, selectedRace],
  );

  const updateUrlParams = useCallback(
    (nextSeason: number, nextRound: number | null, nextSession: ReplaySessionType) => {
      const next = new URLSearchParams();
      if (nextSeason !== 2026) next.set('season', String(nextSeason));
      if (nextRound != null && nextRound > 0) next.set('round', String(nextRound));
      if (nextSession !== 'Race') next.set('session', nextSession);
      setSearchParams(next, { replace: true });
    },
    [setSearchParams],
  );

  const handleSeasonChange = (nextSeason: number) => {
    if (!isSupportedSeason(nextSeason)) return;
    setStoreSeason(nextSeason);
    setSelectedRound(null);
    updateUrlParams(nextSeason, null, sessionType);
  };

  const handleRoundChange = (nextRound: number) => {
    setSelectedRound(nextRound);
    updateUrlParams(season, nextRound, sessionType);
  };

  const handleSessionChange = (nextSession: ReplaySessionType) => {
    setSessionType(nextSession);
    updateUrlParams(season, selectedRound, nextSession);
  };

  const replayQuery = useQuery<ReplayDataset | null>({
    queryKey: ['session-replay', season, selectedRace?.round, sessionType],
    queryFn: ({ signal }) =>
      loadSessionReplayDataset({
        season,
        race: selectedRace!,
        allRaces,
        sessionType,
        raceResults,
        signal,
      }),
    enabled: Boolean(selectedRace),
    staleTime: 1000 * 60 * 30,
  });

  const dataset = replayQuery.data ?? null;
  const durationMs = dataset?.durationMs ?? 0;

  // ---- High-performance throttled playback clock ----
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<ReplaySpeed>(10);
  const [displayElapsedMs, setDisplayElapsedMs] = useState(0);

  const elapsedRef = useRef(0);
  const lastFrameRef = useRef<number | null>(null);
  const lastCommitRef = useRef<number>(0);

  // Reset clock cleanly when dataset changes
  useEffect(() => {
    setIsPlaying(false);
    elapsedRef.current = 0;
    lastFrameRef.current = null;
    lastCommitRef.current = 0;
    setDisplayElapsedMs(0);
  }, [dataset?.season, dataset?.round, dataset?.sessionName, dataset?.granularity]);

  const commitElapsed = useCallback(
    (nextMs: number) => {
      const clamped = clampElapsedMs(nextMs, durationMs);
      elapsedRef.current = clamped;
      lastCommitRef.current = performance.now();
      setDisplayElapsedMs(clamped);
    },
    [durationMs],
  );

  useEffect(() => {
    if (!isPlaying || !dataset || durationMs <= 0) {
      lastFrameRef.current = null;
      return;
    }

    let rafId = 0;
    const tick = (now: number) => {
      if (lastFrameRef.current == null) {
        lastFrameRef.current = now;
      }
      const deltaWall = now - lastFrameRef.current;
      lastFrameRef.current = now;

      const next = advanceReplayClock(elapsedRef.current, deltaWall, speed, durationMs);
      elapsedRef.current = next.elapsedMs;

      if (next.ended) {
        setDisplayElapsedMs(next.elapsedMs);
        setIsPlaying(false);
        return;
      }

      if (now - lastCommitRef.current >= UI_THROTTLE_MS) {
        lastCommitRef.current = now;
        setDisplayElapsedMs(next.elapsedMs);
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [dataset, durationMs, isPlaying, speed]);

  const togglePlay = useCallback(() => {
    if (!dataset || durationMs <= 0) return;
    if (!isPlaying && elapsedRef.current >= durationMs) {
      commitElapsed(0);
    }
    setIsPlaying((prev) => !prev);
  }, [commitElapsed, dataset, durationMs, isPlaying]);

  const skipStepMs = useMemo(() => {
    if (!dataset) return REPLAY_SKIP_MS_TIMESTAMPED;
    if (dataset.granularity === 'lap-by-lap' && dataset.totalLaps && dataset.totalLaps > 0) {
      return Math.round(dataset.durationMs / dataset.totalLaps);
    }
    return REPLAY_SKIP_MS_TIMESTAMPED;
  }, [dataset]);

  const skipBy = useCallback(
    (deltaMs: number) => {
      commitElapsed(elapsedRef.current + deltaMs);
    },
    [commitElapsed],
  );

  const resetReplay = useCallback(() => {
    setIsPlaying(false);
    commitElapsed(0);
  }, [commitElapsed]);

  // Keyboard shortcuts (Space: play/pause, ArrowLeft/ArrowRight: skip)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'select' || tag === 'textarea' || tag === 'button') return;
      if (!dataset) return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        skipBy(-skipStepMs);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        skipBy(skipStepMs);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dataset, skipBy, skipStepMs, togglePlay]);

  const frame = useMemo(
    () => (dataset ? computeReplayFrame(dataset, displayElapsedMs) : null),
    [dataset, displayElapsedMs],
  );

  const seekValue = durationMs > 0 ? Math.round((displayElapsedMs / durationMs) * 1000) : 0;
  const skipLabel = dataset?.granularity === 'lap-by-lap' ? '1 lap' : '30s';

  return (
    <div className="space-y-4">
      <PageHeader
        title="Session Replay"
        subtitle="Replay finished Grand Prix sessions using historical timing data"
        icon={PlayCircle}
        actions={
          selectedRace ? (
            <Link
              to={buildRaceWeekendPath(season, selectedRace.round)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-gray-700/70 bg-gray-900/70 px-3.5 text-sm font-semibold text-gray-200 transition-colors hover:border-rose-300/40 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
            >
              <span>Weekend Hub</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          ) : undefined
        }
      />

      {/* Selectors */}
      <section
        aria-label="Replay session selectors"
        className="flex flex-col gap-3 rounded-xl border border-gray-700/60 bg-gray-900/60 p-4 sm:flex-row sm:flex-wrap sm:items-end"
      >
        <div className="flex flex-col gap-1">
          <label htmlFor="replay-season-select" className="text-xs font-semibold uppercase tracking-wider text-gray-400">
            Season
          </label>
          <select
            id="replay-season-select"
            value={season}
            onChange={(e) => handleSeasonChange(Number.parseInt(e.target.value, 10))}
            className="min-h-[40px] rounded-lg border border-gray-700 bg-gray-950 px-3 text-sm font-semibold text-white focus:border-f1-red focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
          >
            {SUPPORTED_SEASONS.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-1 sm:max-w-sm">
          <label htmlFor="replay-race-select" className="text-xs font-semibold uppercase tracking-wider text-gray-400">
            Grand Prix
          </label>
          <select
            id="replay-race-select"
            value={selectedRound ?? ''}
            onChange={(e) => handleRoundChange(Number.parseInt(e.target.value, 10))}
            disabled={completedRaces.length === 0}
            className="min-h-[40px] w-full rounded-lg border border-gray-700 bg-gray-950 px-3 text-sm font-semibold text-white focus:border-f1-red focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red disabled:opacity-50"
          >
            {completedRaces.length === 0 ? (
              <option value="">No finished races</option>
            ) : (
              completedRaces.map((r) => (
                <option key={r.round} value={r.round}>
                  R{r.round} — {r.name}
                </option>
              ))
            )}
          </select>
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="replay-session-select" className="text-xs font-semibold uppercase tracking-wider text-gray-400">
            Session
          </label>
          <select
            id="replay-session-select"
            value={sessionType}
            onChange={(e) => handleSessionChange(e.target.value as ReplaySessionType)}
            className="min-h-[40px] rounded-lg border border-gray-700 bg-gray-950 px-3 text-sm font-semibold text-white focus:border-f1-red focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
          >
            {REPLAY_SESSION_TYPES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        {dataset && (
          <div className="sm:ml-auto">
            <span
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold uppercase tracking-wider',
                dataset.granularity === 'timestamped'
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-amber-500/40 bg-amber-500/15 text-amber-200',
              )}
            >
              <span
                className={cn(
                  'h-2 w-2 rounded-full',
                  dataset.granularity === 'timestamped' ? 'bg-emerald-400' : 'bg-amber-300',
                )}
                aria-hidden="true"
              />
              {dataset.granularity === 'timestamped'
                ? 'Timestamped · OpenF1'
                : 'Lap-by-Lap · Jolpica'}
            </span>
          </div>
        )}
      </section>

      {/* Bundle Loading / Error */}
      {bundleLoading && (
        <div className="space-y-3" role="status" aria-label={`Loading ${season} calendar`}>
          <p className="flex items-center gap-2 text-sm text-gray-300">
            <Loader2 className="h-4 w-4 animate-spin text-f1-red" aria-hidden="true" />
            <span>Loading {season} calendar…</span>
          </p>
          <Skeleton className="h-28 rounded-2xl bg-gray-800/60" aria-hidden="true" />
          <Skeleton className="h-72 rounded-2xl bg-gray-800/40" aria-hidden="true" />
        </div>
      )}

      {bundleError && !bundleLoading && (
        <ErrorState
          title={`Could not load ${season} calendar`}
          message={bundleError instanceof Error ? bundleError.message : 'Unable to load season schedule.'}
          onRetry={() => refetchBundle()}
        />
      )}

      {!bundleLoading && !bundleError && completedRaces.length === 0 && (
        <EmptyState
          icon={PlayCircle}
          title="No finished races yet"
          message={`There are no completed Grand Prix sessions to replay for ${season}.`}
        />
      )}

      {/* Replay Loading / Error / Empty */}
      {!bundleLoading && !bundleError && selectedRace && replayQuery.isLoading && (
        <div className="space-y-3" role="status" aria-label="Loading replay data">
          <p className="flex items-center gap-2 text-sm text-gray-300">
            <Loader2 className="h-4 w-4 animate-spin text-f1-red" aria-hidden="true" />
            <span>Loading replay data for {selectedRace.name} ({sessionType})…</span>
          </p>
          <Skeleton className="h-32 rounded-2xl bg-gray-800/60" aria-hidden="true" />
          <div className="space-y-2 rounded-2xl border border-white/10 bg-white/[0.03] p-4" aria-hidden="true">
            {Array.from({ length: 8 }).map((_, i) => (
              <Skeleton key={i} className="h-8 rounded-lg bg-gray-800/60" />
            ))}
          </div>
        </div>
      )}

      {!bundleLoading && !bundleError && selectedRace && replayQuery.isError && (
        <ErrorState
          title="Replay data unavailable"
          message={replayQuery.error instanceof Error ? replayQuery.error.message : 'Could not fetch historical timing data.'}
          onRetry={() => replayQuery.refetch()}
        />
      )}

      {!bundleLoading &&
        !bundleError &&
        selectedRace &&
        !replayQuery.isLoading &&
        !replayQuery.isError &&
        !dataset && (
          <EmptyState
            icon={PlayCircle}
            title="No replay data for this session"
            message={
              sessionType !== 'Race'
                ? `OpenF1 historical replay data was not available for ${selectedRace.name} (${sessionType}). Try selecting the Race session for Jolpica lap-by-lap replay.`
                : `Neither OpenF1 nor Jolpica returned timing data for ${selectedRace.name} (${season}).`
            }
          />
        )}

      {/* Active Replay Workspace */}
      {dataset && frame && (
        <>
          {/* Granularity Disclosure */}
          <div
            role="note"
            aria-label="Replay data granularity"
            className="flex items-start gap-2.5 rounded-xl border border-sky-500/30 bg-sky-950/20 px-4 py-2.5 text-xs text-sky-100/90"
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-300" aria-hidden="true" />
            <p className="leading-relaxed">
              <strong className="font-semibold text-white">{dataset.sourceLabel}:</strong>{' '}
              {dataset.note}
            </p>
          </div>

          {/* Session Status + Playback Controls */}
          <section
            aria-label="Playback controls"
            className="sticky top-2 z-20 space-y-4 rounded-2xl border border-white/10 bg-gray-950/85 p-4 shadow-xl shadow-black/40 backdrop-blur-md"
          >
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span
                className={cn(
                  'inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-black uppercase tracking-wider',
                  isPlaying ? 'bg-f1-red text-white' : 'border border-white/15 text-gray-300',
                )}
              >
                {isPlaying && <span className="h-2 w-2 animate-pulse rounded-full bg-white" aria-hidden="true" />}
                {isPlaying ? 'Replaying' : displayElapsedMs >= durationMs ? 'Finished' : 'Paused'}
              </span>

              <h2 className="text-base font-bold text-white sm:text-lg">
                {dataset.raceName} <span className="text-gray-400">· {dataset.sessionName}</span>
              </h2>

              {frame.totalLaps != null && (
                <span className="inline-flex items-center gap-1 text-sm text-gray-200 tabular-nums">
                  <Flag className="h-4 w-4 text-gray-400" aria-hidden="true" />
                  Lap {frame.currentLap ?? 0} / {frame.totalLaps}
                </span>
              )}

              <span className="inline-flex items-center gap-1.5 text-sm font-bold text-white tabular-nums">
                <Timer className="h-4 w-4 text-f1-red-text" aria-hidden="true" />
                <span>{formatReplayClock(frame.elapsedMs)}</span>
                <span className="font-normal text-gray-400">/ {formatReplayClock(dataset.durationMs)}</span>
              </span>

              {frame.trackFlag && (
                <span
                  className={cn(
                    'rounded border px-2 py-0.5 text-xs font-black uppercase tracking-wider',
                    FLAG_BADGE_CLASS[frame.trackFlag.toUpperCase()] ?? 'border-gray-600 bg-gray-800 text-gray-200',
                  )}
                >
                  {frame.trackFlag}
                </span>
              )}
            </div>

            {/* Seek Slider */}
            <div className="space-y-1">
              <input
                type="range"
                min={0}
                max={1000}
                step={1}
                value={seekValue}
                onChange={(e) => {
                  const progress = Number.parseInt(e.target.value, 10) / 1000;
                  commitElapsed(seekReplayProgress(progress, durationMs));
                }}
                aria-label="Seek replay position"
                aria-valuetext={`${formatReplayClock(frame.elapsedMs)} of ${formatReplayClock(dataset.durationMs)}`}
                className="h-2.5 w-full cursor-pointer appearance-none rounded-full accent-f1-red focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
                style={{
                  background: `linear-gradient(to right, #E10600 0%, #E10600 ${seekValue / 10}%, #374151 ${seekValue / 10}%, #374151 100%)`,
                }}
              />
              <div className="flex items-center justify-between text-[11px] tabular-nums text-gray-400">
                <span>{formatReplayClock(frame.elapsedMs)}</span>
                <span className="hidden sm:inline">Space: play/pause · ←/→: skip {skipLabel}</span>
                <span>{formatReplayClock(dataset.durationMs)}</span>
              </div>
            </div>

            {/* Transport & Speed Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={resetReplay}
                  aria-label="Reset replay to start"
                  className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-gray-700 bg-gray-950 text-gray-200 transition-colors hover:border-gray-500 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() => skipBy(-skipStepMs)}
                  aria-label={`Skip back ${skipLabel}`}
                  className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-gray-700 bg-gray-950 px-2.5 text-xs font-semibold text-gray-200 transition-colors hover:border-gray-500 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
                >
                  <SkipBack className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden sm:inline">-{skipLabel}</span>
                </button>

                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={isPlaying ? 'Pause replay' : 'Play replay'}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-f1-red px-5 text-sm font-bold text-white shadow-lg shadow-red-950/50 transition-all hover:bg-red-700 active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  {isPlaying ? (
                    <Pause className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Play className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>{isPlaying ? 'Pause' : 'Play'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => skipBy(skipStepMs)}
                  aria-label={`Skip forward ${skipLabel}`}
                  className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-gray-700 bg-gray-950 px-2.5 text-xs font-semibold text-gray-200 transition-colors hover:border-gray-500 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
                >
                  <span className="hidden sm:inline">+{skipLabel}</span>
                  <SkipForward className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1 rounded-xl border border-gray-800 bg-gray-950/70 p-1" role="group" aria-label="Playback speed">
                <span className="mr-1 text-xs font-semibold uppercase tracking-wider text-gray-400">Speed</span>
                {REPLAY_SPEEDS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSpeed(s)}
                    aria-pressed={speed === s}
                    className={cn(
                      'min-h-[36px] min-w-[40px] rounded-md border px-2 text-xs font-bold tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red',
                      speed === s
                        ? 'border-f1-red bg-f1-red/25 text-white'
                        : 'border-gray-700 bg-gray-950 text-gray-300 hover:border-gray-500 hover:text-white',
                    )}
                  >
                    {s}x
                  </button>
                ))}
              </div>
            </div>

            {frame.weather && (
              <p className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-300">
                <CloudSun className="h-4 w-4 text-sky-300" aria-hidden="true" />
                {frame.weather.airTemp != null && <span>Air {frame.weather.airTemp.toFixed(1)}°C</span>}
                {frame.weather.trackTemp != null && <span>Track {frame.weather.trackTemp.toFixed(1)}°C</span>}
                {frame.weather.humidity != null && <span>Humidity {frame.weather.humidity.toFixed(0)}%</span>}
                {frame.weather.windSpeed != null && <span>Wind {frame.weather.windSpeed.toFixed(1)} m/s</span>}
                <span>{frame.weather.rainfall ? 'Wet' : 'Dry'}</span>
              </p>
            )}
          </section>

          {/* Timing Tower */}
          <section
            aria-label="Replay timing tower"
            className="overflow-x-auto rounded-2xl border border-white/10 bg-white/[0.03]"
          >
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead>
                <tr className="sticky top-0 z-[1] border-b border-white/10 bg-gray-950 text-xs uppercase tracking-wider text-gray-400">
                  <th className="px-3 py-2.5 font-semibold">Pos</th>
                  <th className="px-3 py-2.5 font-semibold">Driver</th>
                  <th className="px-3 py-2.5 font-semibold">Gap</th>
                  <th className="px-3 py-2.5 font-semibold">Interval</th>
                  <th className="px-3 py-2.5 font-semibold">Last lap</th>
                  <th className="px-3 py-2.5 font-semibold">Best</th>
                  {dataset.capabilities.hasSectors && (
                    <>
                      <th className="px-3 py-2.5 font-semibold">S1</th>
                      <th className="px-3 py-2.5 font-semibold">S2</th>
                      <th className="px-3 py-2.5 font-semibold">S3</th>
                    </>
                  )}
                  {dataset.capabilities.hasTyres && (
                    <th className="px-3 py-2.5 font-semibold">Tyre</th>
                  )}
                  {dataset.capabilities.hasPitStops && (
                    <th className="px-3 py-2.5 font-semibold">Pits</th>
                  )}
                  <th className="px-3 py-2.5 font-semibold">Lap</th>
                </tr>
              </thead>
              <tbody>
                {frame.rows.map((row) => (
                  <tr
                    key={row.key}
                    className={cn(
                      'border-b border-white/5 text-gray-200 transition-colors hover:bg-white/[0.04]',
                      row.position === 1 && 'bg-f1-red/10 shadow-[inset_3px_0_0_#E10600] hover:bg-f1-red/15',
                    )}
                  >
                    <td className="px-3 py-2 font-black tabular-nums text-white">
                      <span
                        className={cn(
                          'inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1 text-xs',
                          row.position === 1
                            ? 'bg-f1-red text-white'
                            : row.position != null && row.position <= 3
                              ? 'bg-gray-700 text-white'
                              : 'text-gray-200',
                        )}
                      >
                        {row.position ?? '–'}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <span className="inline-flex items-center gap-2">
                        <span
                          className="h-4 w-1 shrink-0 rounded-full"
                          style={{ backgroundColor: row.teamColor }}
                          aria-hidden="true"
                        />
                        <Link
                          to={buildDriverProfilePath(row.code, season)}
                          className="font-bold text-white hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                        >
                          {row.code}
                        </Link>
                        <span className="hidden text-gray-400 xl:inline">{row.name}</span>
                        {row.team && (
                          <Link
                            to={buildTeamProfilePath(row.team, season)}
                            className="hidden text-xs text-gray-500 hover:text-gray-300 hover:underline lg:inline"
                          >
                            {row.team}
                          </Link>
                        )}
                      </span>
                    </td>
                    <td className="px-3 py-2 tabular-nums">{row.gap || '—'}</td>
                    <td className="px-3 py-2 tabular-nums">{row.interval || '—'}</td>
                    <td className="px-3 py-2 tabular-nums">{row.lastLap || '—'}</td>
                    <td className="px-3 py-2 tabular-nums text-gray-300">{row.bestLap || '—'}</td>
                    {dataset.capabilities.hasSectors && (
                      <>
                        <td className="px-3 py-2 tabular-nums text-gray-300">{row.s1 || '—'}</td>
                        <td className="px-3 py-2 tabular-nums text-gray-300">{row.s2 || '—'}</td>
                        <td className="px-3 py-2 tabular-nums text-gray-300">{row.s3 || '—'}</td>
                      </>
                    )}
                    {dataset.capabilities.hasTyres && (
                      <td className="px-3 py-2">
                        {row.compound ? (
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className={cn(
                                'inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-black',
                                COMPOUND_CLASS[row.compound] ?? 'bg-gray-600 text-white',
                              )}
                              title={row.compound}
                            >
                              {row.compound.charAt(0)}
                            </span>
                            {row.stintAge != null && (
                              <span className="tabular-nums text-xs text-gray-400">{row.stintAge}L</span>
                            )}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                    )}
                    {dataset.capabilities.hasPitStops && (
                      <td className="px-3 py-2 tabular-nums">{row.pitStops ?? '—'}</td>
                    )}
                    <td className="px-3 py-2 tabular-nums text-gray-300">
                      {row.lap ?? '—'}
                      {row.inPit && (
                        <span className="ml-1.5 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-sky-200">PIT OUT</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {/* Race Control Messages */}
          <section
            aria-label="Replay race control messages"
            className="rounded-2xl border border-white/10 bg-white/[0.03] p-4"
          >
            <h3 className="mb-3 inline-flex items-center gap-2 text-sm font-black uppercase tracking-wider text-white">
              <Activity className="h-4 w-4" aria-hidden="true" /> Race control
            </h3>
            {!dataset.capabilities.hasRaceControl ? (
              <p className="text-sm text-gray-400">
                Race control messages are only available when OpenF1 session data is loaded.
              </p>
            ) : frame.raceControl.length === 0 ? (
              <p className="text-sm text-gray-400">
                No race control messages at {formatReplayClock(frame.elapsedMs)} yet.
              </p>
            ) : (
              <ul className="max-h-64 space-y-2 overflow-y-auto pr-1 text-sm">
                {frame.raceControl.map((msg, idx) => (
                  <li
                    key={`${msg.timeMs}-${idx}`}
                    className={cn(
                      'flex flex-wrap gap-x-3 gap-y-0.5 rounded-lg border-b border-white/5 px-2 py-1.5 text-gray-300',
                      idx === frame.raceControl.length - 1 && 'bg-amber-500/10 text-amber-50',
                    )}
                  >
                    {msg.lap != null && (
                      <span className="font-bold tabular-nums text-gray-500">Lap {msg.lap}</span>
                    )}
                    {msg.flag && (
                      <span className="font-bold text-amber-200">{msg.flag}</span>
                    )}
                    <span>{msg.message}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
