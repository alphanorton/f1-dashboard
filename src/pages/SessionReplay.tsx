import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  ArrowRight,
  CloudSun,
  FastForward,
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
import {
  classifyRaceControlMessage,
  PIT_WALL_MINI_SEGMENT_BG,
  PIT_WALL_SECTOR_TEXT,
  PitWallTyreBadge,
  RACE_CONTROL_ROW_STYLE,
} from '@/components/pitwall/pitWallPrimitives';
import { PitWallLiveTrackMap } from '@/components/pitwall/PitWallLiveTrackMap';
import { pickReplayOutlineLapCandidates } from '@/lib/openf1Location';
import { PitWallCircleOfDoom } from '@/components/pitwall/PitWallCircleOfDoom';
import {
  computeReplayRowTones,
  computeReplaySessionBest,
  extractReplayEvents,
  findNextReplayEvent,
  type ReplayEventKind,
} from '@/components/pitwall/replayPitWall';
import { cn } from '@/lib/utils';

const FLAG_BADGE_CLASS: Record<string, string> = {
  GREEN: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
  YELLOW: 'bg-yellow-500/20 text-yellow-200 border-yellow-500/40',
  'DOUBLE YELLOW': 'bg-yellow-500/30 text-yellow-100 border-yellow-400/50',
  RED: 'bg-red-500/25 text-red-200 border-red-500/50',
  CHEQUERED: 'bg-white/20 text-white border-white/40',
};

const EVENT_MARKER_CLASS: Record<ReplayEventKind, string> = {
  'red-flag': 'bg-red-500 border-red-200',
  'safety-car': 'bg-amber-400 border-amber-100',
  'yellow-flag': 'bg-yellow-400 border-yellow-100',
  pit: 'bg-sky-400 border-sky-100',
  flag: 'bg-emerald-400 border-emerald-100',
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
  // True once the user picks a season/race themselves: the automatic
  // step-back to an earlier race with data must never override their choice.
  const manualSelectionRef = useRef(false);
  const stepBackAttemptsRef = useRef(0);
  const [autoFallbackNotice, setAutoFallbackNotice] = useState<string | null>(null);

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
    manualSelectionRef.current = false;
    stepBackAttemptsRef.current = 0;
    setAutoFallbackNotice(null);
    setStoreSeason(nextSeason);
    setSelectedRound(null);
    updateUrlParams(nextSeason, null, sessionType);
  };

  const handleRoundChange = (nextRound: number) => {
    manualSelectionRef.current = true;
    setAutoFallbackNotice(null);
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
    // The loader already tries bundled snapshot -> OpenF1 -> Jolpica; an
    // automatic retry would mostly re-hit a rate-limited API. The error
    // state offers a manual retry instead.
    retry: false,
  });

  // Default view = latest completed race *with data*: if the newest finished
  // race has no replay data yet (snapshot/API lag) and the user did not pick
  // a round explicitly, step back to the previous completed race (max 3).
  useEffect(() => {
    if (
      manualSelectionRef.current ||
      Number.isFinite(paramRound) ||
      !selectedRace ||
      !replayQuery.isSuccess ||
      replayQuery.data != null ||
      stepBackAttemptsRef.current >= 3
    ) {
      return;
    }
    const idx = completedRaces.findIndex((r) => r.round === selectedRace.round);
    const previous = idx > 0 ? completedRaces[idx - 1] : null;
    if (!previous) return;
    stepBackAttemptsRef.current += 1;
    setAutoFallbackNotice(
      `No replay data for ${selectedRace.name} yet — showing ${previous.name}, the latest completed race with data.`,
    );
    setSelectedRound(previous.round);
  }, [completedRaces, paramRound, replayQuery.data, replayQuery.isSuccess, selectedRace]);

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

  const replayEvents = useMemo(
    () => (dataset ? extractReplayEvents(dataset) : []),
    [dataset],
  );

  const nextEvent = useMemo(
    () => findNextReplayEvent(replayEvents, displayElapsedMs),
    [replayEvents, displayElapsedMs],
  );

  const rowTones = useMemo(
    () =>
      dataset && frame
        ? computeReplayRowTones(dataset, frame.currentTimeMs, frame.rows)
        : {},
    [dataset, frame],
  );

  const sessionBest = useMemo(
    () => (dataset && frame ? computeReplaySessionBest(dataset, frame.currentTimeMs) : null),
    [dataset, frame],
  );

  const jumpToNextEvent = useCallback(() => {
    if (!nextEvent) return;
    commitElapsed(nextEvent.elapsedMs);
  }, [commitElapsed, nextEvent]);

  const getLiveElapsedMs = useCallback(() => elapsedRef.current, []);

  const outlineCandidates = useMemo(
    () => (dataset ? pickReplayOutlineLapCandidates(dataset) : []),
    [dataset],
  );

  const mapDrivers = useMemo(
    () =>
      (frame?.rows ?? []).map((r) => ({
        driverNumber: r.number,
        code: r.code,
        teamColor: r.teamColor,
        position: r.position,
        inPit: r.inPit,
      })),
    [frame?.rows],
  );

  const seekValue = durationMs > 0 ? Math.round((displayElapsedMs / durationMs) * 1000) : 0;
  const skipLabel = dataset?.granularity === 'lap-by-lap' ? '1 lap' : '30s';

  return (
    <div className="min-w-0 space-y-4 overflow-x-clip">
      <PageHeader
        title="Session Replay"
        context="Session status"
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
        className="flex flex-col gap-3 rounded-xl border border-white/10 bg-[#0b0d14]/90 rc-crimson-surface p-3.5 sm:flex-row sm:flex-wrap sm:items-end"
      >
        <div className="flex flex-col gap-1">
          <label htmlFor="replay-season-select" className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
            Season
          </label>
          <select
            id="replay-season-select"
            value={season}
            onChange={(e) => handleSeasonChange(Number.parseInt(e.target.value, 10))}
            className="min-h-[40px] rounded-lg border border-gray-700 bg-gray-950 px-3 font-mono text-sm font-semibold text-white focus:border-f1-red focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
          >
            {SUPPORTED_SEASONS.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-1 sm:max-w-sm">
          <label htmlFor="replay-race-select" className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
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
          <label htmlFor="replay-session-select" className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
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
                'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 font-mono text-xs font-bold uppercase tracking-wider',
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
            <span>Loading replay data for {selectedRace.name} ({sessionType}) — bundled snapshot first, then OpenF1/Jolpica…</span>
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
                : `Neither the bundled snapshot, OpenF1, nor Jolpica returned timing data for ${selectedRace.name} (${season}). It may not be published yet.`
            }
          />
        )}

      {autoFallbackNotice && dataset && (
        <div
          role="note"
          aria-label="Latest race with replay data"
          className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-950/20 px-4 py-2.5 text-xs text-amber-100/90"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
          <p className="leading-relaxed">{autoFallbackNotice}</p>
        </div>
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
            className="sticky top-2 z-20 space-y-3 rounded-xl border border-white/10 bg-[#0b0d14]/95 p-3.5 shadow-xl shadow-black/50 backdrop-blur-md"
          >
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span
                className={cn(
                  'inline-flex items-center gap-2 rounded-full px-3 py-1 font-mono text-xs font-black uppercase tracking-wider',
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
                <span className="inline-flex items-center gap-1 font-mono text-sm text-gray-200 tabular-nums">
                  <Flag className="h-4 w-4 text-gray-400" aria-hidden="true" />
                  Lap {frame.currentLap ?? 0}/{frame.totalLaps}
                </span>
              )}

              <span className="inline-flex items-center gap-1.5 font-mono text-sm font-bold text-white tabular-nums">
                <Timer className="h-4 w-4 text-f1-redText" aria-hidden="true" />
                <span>{formatReplayClock(frame.elapsedMs)}</span>
                <span className="font-normal text-gray-400">/ {formatReplayClock(dataset.durationMs)}</span>
              </span>

              {frame.trackFlag && (
                <span
                  className={cn(
                    'rounded border px-2 py-0.5 font-mono text-xs font-black uppercase tracking-wider',
                    FLAG_BADGE_CLASS[frame.trackFlag.toUpperCase()] ?? 'border-gray-600 bg-gray-800 text-gray-200',
                  )}
                >
                  {frame.trackFlag}
                </span>
              )}
            </div>

            {/* Event Markers + Seek Slider */}
            <div className="space-y-1.5">
              {replayEvents.length > 0 && (
                <div
                  aria-label="Replay timeline event markers"
                  className="relative h-5 w-full rounded bg-white/[0.03] border border-white/5"
                >
                  {replayEvents.map((ev) => (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => commitElapsed(ev.elapsedMs)}
                      title={ev.label}
                      aria-label={`Jump to ${ev.label}`}
                      className="group absolute top-1/2 -translate-x-1/2 -translate-y-1/2 p-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                      style={{ left: `${Math.min(99, Math.max(1, ev.progress01 * 100))}%` }}
                    >
                      <span
                        className={cn(
                          'block h-2.5 w-1.5 rounded-sm border transition-transform group-hover:scale-125',
                          EVENT_MARKER_CLASS[ev.kind],
                        )}
                        aria-hidden="true"
                      />
                    </button>
                  ))}
                </div>
              )}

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
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums text-gray-400">
                <span>{formatReplayClock(frame.elapsedMs)}</span>
                <span className="hidden font-sans sm:inline">
                  Space: play/pause · ←/→: skip {skipLabel}
                  {replayEvents.length > 0 ? ` · ${replayEvents.length} timeline events` : ''}
                </span>
                <span>{formatReplayClock(dataset.durationMs)}</span>
              </div>
            </div>

            {/* Transport, Jump to Next Event & Speed Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2">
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
                  className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-gray-700 bg-gray-950 px-2.5 font-mono text-xs font-semibold text-gray-200 transition-colors hover:border-gray-500 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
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
                  className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-gray-700 bg-gray-950 px-2.5 font-mono text-xs font-semibold text-gray-200 transition-colors hover:border-gray-500 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
                >
                  <span className="hidden sm:inline">+{skipLabel}</span>
                  <SkipForward className="h-4 w-4" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={jumpToNextEvent}
                  disabled={!nextEvent}
                  aria-label="Jump to next race event"
                  title={nextEvent ? `Jump to ${nextEvent.label}` : 'No later pit/flag events'}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 text-xs font-bold text-sky-200 transition-colors hover:bg-sky-500/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <FastForward className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Next Event</span>
                  {nextEvent && (
                    <span className="hidden font-mono text-[10px] text-sky-300 md:inline">
                      {nextEvent.lap != null ? `L${nextEvent.lap}` : formatReplayClock(nextEvent.elapsedMs)}
                    </span>
                  )}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1 rounded-xl border border-gray-800 bg-gray-950/70 p-1" role="group" aria-label="Playback speed">
                <span className="mr-1 px-1 text-[11px] font-bold uppercase tracking-wider text-gray-400">Speed</span>
                {REPLAY_SPEEDS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSpeed(s)}
                    aria-pressed={speed === s}
                    className={cn(
                      'min-h-[40px] min-w-[40px] rounded-md border px-2 font-mono text-xs font-bold tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red',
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
              <p className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs text-gray-300">
                <CloudSun className="h-4 w-4 text-sky-300" aria-hidden="true" />
                {frame.weather.airTemp != null && <span>Air {frame.weather.airTemp.toFixed(1)}°C</span>}
                {frame.weather.trackTemp != null && <span>Track {frame.weather.trackTemp.toFixed(1)}°C</span>}
                {frame.weather.humidity != null && <span>Humidity {frame.weather.humidity.toFixed(0)}%</span>}
                {frame.weather.windSpeed != null && <span>Wind {frame.weather.windSpeed.toFixed(1)} m/s</span>}
                <span>{frame.weather.rainfall ? 'Wet' : 'Dry'}</span>
              </p>
            )}
          </section>

          {/* 2-Column Pit-Wall Layout: Timing Tower Left, Circuit Map + Circle of Doom + Race Control Right */}
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(340px,1fr)]">
            {/* Left Column: Pit-Wall Timing Tower */}
            <section
              aria-label="Replay timing tower"
              className="min-w-0 w-full overflow-hidden rounded-xl border border-white/10 bg-[#0b0d14]/90 rc-crimson-surface"
            >
              <div className="space-y-2 border-b border-white/10 bg-gray-950/90 px-3 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-gray-300">
                    Timing Tower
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
                  </div>
                </div>

                {sessionBest && (sessionBest.bestLap || sessionBest.s1 || sessionBest.s2 || sessionBest.s3) && (
                  <div
                    aria-label="Session purple benchmarks so far"
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-purple-500/25 bg-purple-500/[0.08] px-2.5 py-1.5 font-mono text-[11px] tabular-nums"
                  >
                    <span className="text-[10px] font-bold uppercase tracking-wider text-purple-300">
                      Session Best:
                    </span>
                    {sessionBest.bestLap && (
                      <span className="text-purple-200">
                        Lap <strong className="font-bold text-purple-100">{sessionBest.bestLap.valueLabel}</strong>{' '}
                        <span className="text-purple-300/80">
                          ({sessionBest.bestLap.driverCode} L{sessionBest.bestLap.lap})
                        </span>
                      </span>
                    )}
                    {sessionBest.s1 && (
                      <span className="text-purple-200">
                        S1 <strong className="font-bold text-purple-100">{sessionBest.s1.valueLabel}</strong>{' '}
                        <span className="text-purple-300/80">
                          ({sessionBest.s1.driverCode} L{sessionBest.s1.lap})
                        </span>
                      </span>
                    )}
                    {sessionBest.s2 && (
                      <span className="text-purple-200">
                        S2 <strong className="font-bold text-purple-100">{sessionBest.s2.valueLabel}</strong>{' '}
                        <span className="text-purple-300/80">
                          ({sessionBest.s2.driverCode} L{sessionBest.s2.lap})
                        </span>
                      </span>
                    )}
                    {sessionBest.s3 && (
                      <span className="text-purple-200">
                        S3 <strong className="font-bold text-purple-100">{sessionBest.s3.valueLabel}</strong>{' '}
                        <span className="text-purple-300/80">
                          ({sessionBest.s3.driverCode} L{sessionBest.s3.lap})
                        </span>
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div
                tabIndex={0}
                role="region"
                aria-label="Timing tower"
                className="w-full max-w-full overflow-x-auto overscroll-x-contain [touch-action:pan-x_pan-y] focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
              >
                <table className="responsive-card-table w-full min-w-[600px] text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="sticky top-0 z-[1] border-b border-white/10 bg-gray-950 text-[11px] uppercase tracking-wider text-gray-400">
                      <th className="px-1.5 py-2 font-semibold sm:px-2">Pos</th>
                      <th className="px-1.5 py-2 font-semibold sm:px-2">Driver</th>
                      <th className="px-1.5 py-2 text-right font-semibold sm:px-2">Gap</th>
                      <th className="px-1.5 py-2 text-right font-semibold sm:px-2">Int</th>
                      <th className="px-1.5 py-2 text-right font-semibold sm:px-2">Last</th>
                      <th className="px-1.5 py-2 text-right font-semibold sm:px-2">Best</th>
                      {dataset.capabilities.hasSectors && (
                        <>
                          <th className="px-1.5 py-2 text-right font-semibold">S1</th>
                          <th className="px-1.5 py-2 text-right font-semibold">S2</th>
                          <th className="px-1.5 py-2 text-right font-semibold">S3</th>
                          <th className="px-1.5 py-2 text-center font-semibold">Sectors</th>
                        </>
                      )}
                      {dataset.capabilities.hasTyres && (
                        <th className="px-1.5 py-2 font-semibold sm:px-2">Tyre</th>
                      )}
                      {dataset.capabilities.hasPitStops && (
                        <th className="px-1.5 py-2 text-center font-semibold">Pits</th>
                      )}
                      <th className="px-1.5 py-2 text-right font-semibold sm:px-2">Lap</th>
                    </tr>
                  </thead>
                  <tbody>
                    {frame.rows.map((row) => {
                      const tones = rowTones[row.key];
                      return (
                        <tr
                          key={row.key}
                          className={cn(
                            'team-row-bar border-b border-white/[0.05] text-gray-200 transition-colors hover:bg-white/[0.04]',
                            row.position === 1 && 'bg-f1-red/[0.08] hover:bg-f1-red/[0.12]',
                          )}
                          style={{ '--team-color': row.teamColor } as CSSProperties}
                        >
                          <td data-label="Pos" className="px-1.5 py-1.5 font-mono font-black tabular-nums text-white sm:px-2">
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
                          <td data-label="Driver" className="px-1.5 py-1.5 sm:px-2">
                            <span className="inline-flex flex-wrap items-center gap-1.5">
                              <Link
                                to={buildDriverProfilePath(row.code, season)}
                                className="font-mono font-bold text-white hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                              >
                                {row.code}
                              </Link>
                              <span className="text-xs text-gray-300 sm:hidden 2xl:inline">{row.name}</span>
                              {row.team && (
                                <Link
                                  to={buildTeamProfilePath(row.team, season)}
                                  className="text-[11px] text-gray-400 hover:text-gray-200 hover:underline sm:hidden xl:inline"
                                >
                                  {row.team}
                                </Link>
                              )}
                            </span>
                          </td>
                          <td data-label="Gap" className="whitespace-nowrap px-1.5 py-1.5 text-right font-mono tabular-nums sm:px-2">{row.gap || '—'}</td>
                          <td data-label="Interval" className="whitespace-nowrap px-1.5 py-1.5 text-right font-mono tabular-nums text-gray-300 sm:px-2">{row.interval || '—'}</td>
                          <td
                            data-label="Last lap"
                            className={cn(
                              'whitespace-nowrap px-1.5 py-1.5 text-right font-mono tabular-nums sm:px-2',
                              tones ? PIT_WALL_SECTOR_TEXT[tones.lastLap] : 'text-gray-200',
                            )}
                          >
                            {row.lastLap || '—'}
                          </td>
                          <td
                            data-label="Best lap"
                            className={cn(
                              'whitespace-nowrap px-1.5 py-1.5 text-right font-mono tabular-nums sm:px-2',
                              tones && tones.bestLap === 'purple' ? PIT_WALL_SECTOR_TEXT.purple : 'text-gray-300',
                            )}
                          >
                            {row.bestLap || '—'}
                          </td>
                          {dataset.capabilities.hasSectors && (
                            <>
                              <td data-label="Sector 1" className={cn('whitespace-nowrap px-1.5 py-1.5 text-right font-mono tabular-nums', tones ? PIT_WALL_SECTOR_TEXT[tones.s1] : 'text-gray-300')}>
                                {row.s1 || '—'}
                              </td>
                              <td data-label="Sector 2" className={cn('whitespace-nowrap px-1.5 py-1.5 text-right font-mono tabular-nums', tones ? PIT_WALL_SECTOR_TEXT[tones.s2] : 'text-gray-300')}>
                                {row.s2 || '—'}
                              </td>
                              <td data-label="Sector 3" className={cn('whitespace-nowrap px-1.5 py-1.5 text-right font-mono tabular-nums', tones ? PIT_WALL_SECTOR_TEXT[tones.s3] : 'text-gray-300')}>
                                {row.s3 || '—'}
                              </td>
                              <td data-label="Sectors" className="px-1.5 py-1.5">
                                <div
                                  className="flex w-11 sm:mx-auto items-center gap-0.5"
                                  aria-label={`Sector colour summary for ${row.code}`}
                                >
                                  {(['s1', 's2', 's3'] as const).map((sk) => (
                                    <span
                                      key={sk}
                                      className={cn(
                                        'h-1.5 flex-1 rounded-sm',
                                        PIT_WALL_MINI_SEGMENT_BG[tones?.[sk] ?? 'none'],
                                      )}
                                      title={`${sk.toUpperCase()}: ${tones?.[sk] ?? 'none'}`}
                                    />
                                  ))}
                                </div>
                              </td>
                            </>
                          )}
                          {dataset.capabilities.hasTyres && (
                            <td data-label="Tyre" className="whitespace-nowrap px-1.5 py-1.5 sm:px-2">
                              <PitWallTyreBadge compound={row.compound} age={row.stintAge} />
                            </td>
                          )}
                          {dataset.capabilities.hasPitStops && (
                            <td data-label="Pit stops" className="px-1.5 py-1.5 text-center font-mono tabular-nums">{row.pitStops ?? '—'}</td>
                          )}
                          <td data-label="Lap" className="whitespace-nowrap px-1.5 py-1.5 text-right font-mono tabular-nums text-gray-300 sm:px-2">
                            {row.lap ?? '—'}
                            {row.inPit && (
                              <span className="ml-1 rounded bg-sky-500/20 px-1 py-0.5 text-[10px] font-bold uppercase tracking-wide text-sky-200">
                                PIT OUT
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Right Column: Live Car-Position Track Map + Circle of Doom + Colour-Coded Race Control */}
            <div className="min-w-0 space-y-4">
              <PitWallLiveTrackMap
                mode="replay"
                circuitName={selectedRace?.circuit}
                flagRaw={frame.trackFlag}
                drivers={mapDrivers}
                season={dataset.season}
                sessionKey={dataset.openF1SessionKey}
                sessionStartMs={dataset.startTimeMs}
                sessionEndMs={dataset.endTimeMs}
                elapsedMs={displayElapsedMs}
                getLiveElapsedMs={getLiveElapsedMs}
                isPlaying={isPlaying}
                outlineLapWindow={outlineCandidates[0] ?? null}
                outlineCandidates={outlineCandidates}
              />

              <PitWallCircleOfDoom rows={frame.rows} />

              <section
                aria-label="Replay race control messages"
                className="rounded-xl border border-white/10 bg-[#0b0d14]/90 rc-crimson-surface p-3.5"
              >
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <h3 className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-wider text-white">
                    <Activity className="h-4 w-4 text-f1-redText" aria-hidden="true" />
                    Race control
                  </h3>
                  {dataset.capabilities.hasRaceControl && (
                    <span className="font-mono text-[11px] tabular-nums text-gray-400">
                      {frame.raceControl.length} msg{frame.raceControl.length === 1 ? '' : 's'}
                    </span>
                  )}
                </div>

                {!dataset.capabilities.hasRaceControl ? (
                  <p className="text-sm text-gray-400">
                    Race control messages are only available when OpenF1 session data is loaded.
                  </p>
                ) : frame.raceControl.length === 0 ? (
                  <p className="text-sm text-gray-400">
                    No race control messages at {formatReplayClock(frame.elapsedMs)} yet.
                  </p>
                ) : (
                  <ul className="max-h-64 space-y-1.5 overflow-y-auto overscroll-contain pr-1 text-xs">
                    {frame.raceControl.map((msg, idx) => {
                      const severity = classifyRaceControlMessage(msg);
                      const styles = RACE_CONTROL_ROW_STYLE[severity];
                      return (
                        <li
                          key={`${msg.timeMs}-${idx}`}
                          className={cn(
                            'flex flex-wrap items-baseline gap-x-2.5 gap-y-1 rounded-lg border px-2.5 py-1.5',
                            styles.row,
                          )}
                        >
                          <span className={cn('rounded px-1.5 py-0.5 font-mono text-[10px] font-black uppercase', styles.badge)}>
                            {styles.label}
                          </span>
                          {msg.lap != null && (
                            <span className="font-mono font-bold tabular-nums opacity-75">Lap {msg.lap}</span>
                          )}
                          {msg.flag && (
                            <span className="font-mono font-bold">{msg.flag}</span>
                          )}
                          <span className="leading-snug">{msg.message}</span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
