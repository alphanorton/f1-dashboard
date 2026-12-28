import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Flag, Loader2, RefreshCw, TriangleAlert } from 'lucide-react';
import { OpenF1Error } from '@/lib/openf1Client';
import type { LiveSessionInfo, SessionPhase } from '@/lib/liveTiming';
import {
  extractYearFromLiveSession,
  fetchLatestLocationWindow,
  fetchLocationChunk,
  fetchOutlineLapCandidatesForSession,
  fetchSingleLapOutlineWithFallback,
  getCachedLocationChunk,
  getCachedTrackOutline,
  getChunksForPlayback,
  interpolateDriverPosition,
  layoutCarMarkers,
  LIVE_LOCATION_POLL_MS,
  LIVE_LOCATION_WINDOW_MS,
  LOCATION_CHUNK_MS,
  locationChunkCacheKey,
  mergeDownsampledSeries,
  projectLocationToSvg,
  resolveOpenF1SessionForLive,
  type CarMarkerInput,
  type LocationSample,
  type OutlineLapWindow,
  type PlottedCarMarker,
  type SessionLocationChunk,
  type TrackOutlineGeometry,
} from '@/lib/openf1Location';
import { PitWallTrackSvg, resolveTrackFlagMode, type TrackFlagMode } from '@/components/pitwall/PitWallTrackSvg';
import { cn } from '@/lib/utils';

export interface PitWallLiveTrackMapProps {
  mode: 'replay' | 'live';
  circuitName?: string | null;
  flagRaw?: string | null;
  sectorFlags?: Record<number, TrackFlagMode>;
  drivers: CarMarkerInput[];
  className?: string;

  // Replay mode props
  season?: number;
  sessionKey?: number;
  sessionStartMs?: number;
  sessionEndMs?: number;
  elapsedMs?: number;
  getLiveElapsedMs?: () => number;
  isPlaying?: boolean;
  outlineLapWindow?: OutlineLapWindow | null;
  outlineCandidates?: OutlineLapWindow[];

  // Live mode props
  liveSessionInfo?: LiveSessionInfo;
  heartbeatUtc?: string;
  isLive?: boolean;
  phase?: SessionPhase;
}

const HONEST_MAP_DISCLOSURE =
  'Approximate car positions from OpenF1 (~1 Hz downsampled & interpolated); no lateral (left/right) track placement. Available for 2023+ sessions only.';

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

function describeLocationError(err: unknown): string {
  if (err instanceof OpenF1Error) {
    if (err.kind === 'rate_limited') {
      return 'OpenF1 rate limit reached while fetching car positions. Wait a moment and retry.';
    }
    if (err.kind === 'locked') {
      return 'OpenF1 location data is access-restricted for this session right now.';
    }
    if (err.kind === 'timeout') {
      return 'OpenF1 location request timed out.';
    }
    return err.message;
  }
  return err instanceof Error ? err.message : 'Unable to load OpenF1 car positions.';
}

export function PitWallLiveTrackMap({
  mode,
  circuitName,
  flagRaw,
  sectorFlags,
  drivers,
  className,
  season,
  sessionKey,
  sessionStartMs = 0,
  sessionEndMs = 0,
  elapsedMs = 0,
  getLiveElapsedMs,
  isPlaying = false,
  outlineLapWindow = null,
  outlineCandidates,
  liveSessionInfo,
  heartbeatUtc,
  isLive = false,
  phase = 'unknown',
}: PitWallLiveTrackMapProps) {
  const [retryNonce, setRetryNonce] = useState(0);

  // ---- Resolved OpenF1 session (direct in replay, resolved in live) ----
  const [liveSessionKey, setLiveSessionKey] = useState<number | null>(null);
  const [liveSessionStartMs, setLiveSessionStartMs] = useState<number | null>(null);
  const [liveSessionEndMs, setLiveSessionEndMs] = useState<number | null>(null);
  const [liveOutlineCandidates, setLiveOutlineCandidates] = useState<OutlineLapWindow[]>([]);
  const [liveResolveDone, setLiveResolveDone] = useState(false);

  const [outline, setOutline] = useState<TrackOutlineGeometry | null>(null);
  const [outlineLoading, setOutlineLoading] = useState(false);
  const [outlineExhausted, setOutlineExhausted] = useState(false);
  const [activeChunk, setActiveChunk] = useState<SessionLocationChunk | null>(null);
  const [chunkLoading, setChunkLoading] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);

  // Live sliding buffer
  const [liveSamples, setLiveSamples] = useState<Map<string, LocationSample[]>>(() => new Map());
  const liveBufferRef = useRef<Map<string, LocationSample[]>>(new Map());
  const lastLivePollEndRef = useRef<number | null>(null);
  const [latestLiveSampleMs, setLatestLiveSampleMs] = useState<number | null>(null);

  // Active & prefetch controllers so seek/session-change aborts stale requests cleanly
  const activeChunkReqRef = useRef<{ key: string; controller: AbortController } | null>(null);
  const prefetchReqRef = useRef<{
    key: string;
    controller: AbortController;
    promise: Promise<SessionLocationChunk>;
  } | null>(null);

  const liveYear = mode === 'live' ? extractYearFromLiveSession(liveSessionInfo, heartbeatUtc) : season ?? null;
  const effectiveSessionKey = mode === 'replay' ? (sessionKey ?? null) : liveSessionKey;
  const replayCandidates = useMemo(() => {
    if (outlineCandidates && outlineCandidates.length > 0) return outlineCandidates;
    return outlineLapWindow ? [outlineLapWindow] : [];
  }, [outlineCandidates, outlineLapWindow]);
  const effectiveCandidates = mode === 'replay' ? replayCandidates : liveOutlineCandidates;

  const eligibility = useMemo<{ eligible: boolean; unavailableNote: string | null }>(() => {
    if (mode === 'replay') {
      if ((season ?? 0) < 2023) {
        return {
          eligible: false,
          unavailableNote:
            'Car positions from OpenF1 are available for 2023+ sessions only. Showing bundled circuit outline.',
        };
      }
      if (!sessionKey) {
        return {
          eligible: false,
          unavailableNote:
            'OpenF1 location data is unavailable for this replay source (available for 2023+ OpenF1 timestamped sessions only). Showing bundled circuit outline.',
        };
      }
      if (outlineExhausted && !outline && !outlineLoading && !locationError) {
        return {
          eligible: false,
          unavailableNote:
            'No complete reference lap found in the searched short OpenF1 location windows; showing bundled circuit outline.',
        };
      }
      return { eligible: true, unavailableNote: null };
    }

    // Live mode
    if (liveYear != null && liveYear < 2023) {
      return {
        eligible: false,
        unavailableNote:
          'Car positions from OpenF1 are available for 2023+ sessions only. Showing bundled circuit outline.',
      };
    }
    if (drivers.length === 0 || (!isLive && phase !== 'finished')) {
      return {
        eligible: false,
        unavailableNote:
          'Live car positions from OpenF1 appear when a 2023+ session is active or recently finalised; showing bundled circuit outline.',
      };
    }
    if (liveResolveDone && !liveSessionKey) {
      return {
        eligible: false,
        unavailableNote:
          'No matching 2023+ OpenF1 session was found for this feed; showing bundled circuit outline.',
      };
    }
    if (liveResolveDone && liveSessionKey && outlineExhausted && !outline && !outlineLoading && !locationError) {
      return {
        eligible: false,
        unavailableNote:
          'Waiting for a complete OpenF1 reference lap to build the track outline; showing bundled circuit outline.',
      };
    }
    return { eligible: true, unavailableNote: null };
  }, [
    drivers.length,
    isLive,
    liveResolveDone,
    liveSessionKey,
    liveYear,
    locationError,
    mode,
    outline,
    outlineExhausted,
    outlineLoading,
    phase,
    season,
    sessionKey,
  ]);

  const liveMeetingSignature = useMemo(() => {
    if (mode !== 'live') return '';
    return [
      liveSessionInfo?.Meeting?.Name ?? '',
      liveSessionInfo?.Meeting?.Location ?? '',
      liveSessionInfo?.Name ?? liveSessionInfo?.Type ?? '',
      liveSessionInfo?.StartDate ?? '',
      isLive ? 'live' : phase,
    ].join('|');
  }, [isLive, liveSessionInfo, mode, phase]);

  // ---- Reset session state when replay session or live meeting changes ----
  useEffect(() => {
    activeChunkReqRef.current?.controller.abort();
    activeChunkReqRef.current = null;
    prefetchReqRef.current?.controller.abort();
    prefetchReqRef.current = null;
    setActiveChunk(null);
    setOutline(null);
    setOutlineExhausted(false);
    setLiveOutlineCandidates([]);
    setLiveSessionStartMs(null);
    setLocationError(null);
    liveBufferRef.current = new Map();
    lastLivePollEndRef.current = null;
    setLiveSamples(new Map());
    setLatestLiveSampleMs(null);
  }, [sessionKey, mode, liveMeetingSignature]);

  // ---- Live mode: resolve OpenF1 session_key + bounded lap candidates ----
  const driverNumbersList = useMemo(
    () => drivers.map((d) => d.driverNumber).filter((n) => /^\d+$/.test(n)),
    [drivers],
  );
  const driverNumbersKey = useMemo(() => driverNumbersList.slice(0, 6).join(','), [driverNumbersList]);
  const replayCurrentTimeMs = sessionStartMs + elapsedMs;
  const fallbackAnchorMsRef = useRef<number>(replayCurrentTimeMs);
  fallbackAnchorMsRef.current = replayCurrentTimeMs;

  useEffect(() => {
    if (mode !== 'live') return;
    if ((liveYear != null && liveYear < 2023) || drivers.length === 0 || (!isLive && phase !== 'finished')) {
      setLiveSessionKey(null);
      setLiveOutlineCandidates([]);
      setLiveResolveDone(false);
      return;
    }

    const controller = new AbortController();
    let cancelled = false;
    setLiveResolveDone(false);
    setLocationError(null);

    (async () => {
      try {
        const resolved = await resolveOpenF1SessionForLive({
          info: liveSessionInfo,
          heartbeatUtc,
          isLive,
          signal: controller.signal,
        });
        if (cancelled) return;
        if (!resolved) {
          setLiveSessionKey(null);
          setLiveOutlineCandidates([]);
          setLiveResolveDone(true);
          return;
        }
        setLiveSessionKey(resolved.session_key);
        const parsedStart = resolved.date_start ? Date.parse(resolved.date_start) : NaN;
        const parsedEnd = resolved.date_end ? Date.parse(resolved.date_end) : NaN;
        setLiveSessionStartMs(Number.isFinite(parsedStart) ? parsedStart : null);
        setLiveSessionEndMs(Number.isFinite(parsedEnd) ? parsedEnd : null);

        const cachedOutline = getCachedTrackOutline(resolved.session_key);
        if (cachedOutline) {
          setOutline(cachedOutline);
          setLiveOutlineCandidates([
            {
              driverNumber: cachedOutline.driverNumber,
              lapNumber: cachedOutline.lapNumber,
              startMs: 0,
              endMs: 1,
            },
          ]);
          setLiveResolveDone(true);
          return;
        }

        const lapCandidates = await fetchOutlineLapCandidatesForSession({
          sessionKey: resolved.session_key,
          driverNumbers: driverNumbersKey ? driverNumbersKey.split(',') : [],
          signal: controller.signal,
        });
        if (cancelled) return;
        setLiveOutlineCandidates(lapCandidates);
        setLiveResolveDone(true);
      } catch (err) {
        if (cancelled || isAbortError(err)) return;
        setLocationError(describeLocationError(err));
        setLiveResolveDone(true);
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [driverNumbersKey, drivers.length, heartbeatUtc, isLive, liveMeetingSignature, liveSessionInfo, liveYear, mode, phase, retryNonce]);

  // ---- Build & cache single-lap SVG circuit outline per session (with bounded multi-lap fallback) ----
  useEffect(() => {
    if (!eligibility.eligible || !effectiveSessionKey) return;
    if (mode === 'live' && !liveResolveDone) return;

    const cached = getCachedTrackOutline(effectiveSessionKey);
    if (cached) {
      setOutline(cached);
      setOutlineLoading(false);
      setOutlineExhausted(false);
      return;
    }

    const driverNums = driverNumbersKey ? driverNumbersKey.split(',') : [];
    const fallbackStartMs = mode === 'replay' ? sessionStartMs : liveSessionStartMs ?? undefined;
    const fallbackEndMs =
      mode === 'replay'
        ? sessionEndMs
        : liveSessionEndMs ?? (heartbeatUtc ? Date.parse(heartbeatUtc) : undefined);

    const controller = new AbortController();
    let cancelled = false;
    setOutlineLoading(true);
    setOutlineExhausted(false);
    setLocationError(null);

    fetchSingleLapOutlineWithFallback({
      sessionKey: effectiveSessionKey,
      candidates: effectiveCandidates,
      driverNumbers: driverNums,
      sessionStartMs: fallbackStartMs,
      sessionEndMs: Number.isFinite(fallbackEndMs) ? fallbackEndMs : undefined,
      fallbackAnchorMs: mode === 'replay' ? fallbackAnchorMsRef.current : undefined,
      signal: controller.signal,
    })
      .then((built) => {
        if (cancelled) return;
        setOutline(built);
        setOutlineLoading(false);
        setOutlineExhausted(!built);
      })
      .catch((err) => {
        if (cancelled || isAbortError(err)) return;
        setOutlineLoading(false);
        setLocationError(describeLocationError(err));
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    driverNumbersKey,
    effectiveCandidates,
    effectiveSessionKey,
    eligibility.eligible,
    heartbeatUtc,
    liveResolveDone,
    liveSessionEndMs,
    liveSessionStartMs,
    mode,
    retryNonce,
    sessionEndMs,
    sessionStartMs,
  ]);

  // ---- Replay mode: chunked location fetch + prefetch next chunk while playing ----
  const replayPlan = useMemo(() => {
    if (mode !== 'replay' || !effectiveSessionKey) return null;
    return getChunksForPlayback(replayCurrentTimeMs, sessionStartMs, sessionEndMs, isPlaying, LOCATION_CHUNK_MS);
  }, [effectiveSessionKey, isPlaying, mode, replayCurrentTimeMs, sessionEndMs, sessionStartMs]);

  const currentChunkIndex = replayPlan?.current.chunkIndex ?? null;
  const currentChunkStartMs = replayPlan?.current.startMs ?? 0;
  const currentChunkEndMs = replayPlan?.current.endMs ?? 0;
  const prefetchChunkIndex = replayPlan?.prefetch?.chunkIndex ?? null;
  const prefetchChunkStartMs = replayPlan?.prefetch?.startMs ?? 0;
  const prefetchChunkEndMs = replayPlan?.prefetch?.endMs ?? 0;

  useEffect(() => {
    if (mode !== 'replay' || !eligibility.eligible || !effectiveSessionKey || !outline || currentChunkIndex == null) {
      return;
    }

    const neededKey = locationChunkCacheKey(effectiveSessionKey, currentChunkIndex);
    const cached = getCachedLocationChunk(effectiveSessionKey, currentChunkIndex);

    if (cached) {
      if (activeChunkReqRef.current && activeChunkReqRef.current.key !== neededKey) {
        activeChunkReqRef.current.controller.abort();
        activeChunkReqRef.current = null;
      }
      setActiveChunk(cached);
      setChunkLoading(false);
      setLocationError(null);
      return;
    }

    let cancelled = false;

    // Promote an already in-flight prefetch for this chunk instead of aborting & duplicating
    if (prefetchReqRef.current && prefetchReqRef.current.key === neededKey) {
      const promoted = prefetchReqRef.current;
      prefetchReqRef.current = null;
      activeChunkReqRef.current?.controller.abort();
      activeChunkReqRef.current = { key: promoted.key, controller: promoted.controller };
      setChunkLoading(true);
      setLocationError(null);

      promoted.promise
        .then((chunk) => {
          if (cancelled) return;
          if (activeChunkReqRef.current?.key === neededKey) activeChunkReqRef.current = null;
          setActiveChunk(chunk);
          setChunkLoading(false);
        })
        .catch((err) => {
          if (cancelled || isAbortError(err)) return;
          if (activeChunkReqRef.current?.key === neededKey) activeChunkReqRef.current = null;
          setChunkLoading(false);
          setLocationError(describeLocationError(err));
        });

      return () => {
        cancelled = true;
      };
    }

    // If the same chunk is already actively loading, let it continue
    if (activeChunkReqRef.current?.key === neededKey) {
      return;
    }

    // Abort any stale chunk request on seek/change
    activeChunkReqRef.current?.controller.abort();
    const controller = new AbortController();
    activeChunkReqRef.current = { key: neededKey, controller };
    setChunkLoading(true);
    setLocationError(null);

    fetchLocationChunk({
      sessionKey: effectiveSessionKey,
      chunk: {
        chunkIndex: currentChunkIndex,
        startMs: currentChunkStartMs,
        endMs: currentChunkEndMs,
      },
      signal: controller.signal,
    })
      .then((chunk) => {
        if (cancelled) return;
        if (activeChunkReqRef.current?.key === neededKey) activeChunkReqRef.current = null;
        setActiveChunk(chunk);
        setChunkLoading(false);
      })
      .catch((err) => {
        if (cancelled || isAbortError(err)) return;
        if (activeChunkReqRef.current?.key === neededKey) activeChunkReqRef.current = null;
        setChunkLoading(false);
        setLocationError(describeLocationError(err));
      });

    return () => {
      cancelled = true;
    };
  }, [
    currentChunkEndMs,
    currentChunkIndex,
    currentChunkStartMs,
    effectiveSessionKey,
    eligibility.eligible,
    mode,
    outline,
    retryNonce,
  ]);

  // Prefetch next chunk in background while playing
  useEffect(() => {
    if (
      mode !== 'replay' ||
      !eligibility.eligible ||
      !effectiveSessionKey ||
      !outline ||
      !isPlaying ||
      prefetchChunkIndex == null
    ) {
      return;
    }

    const prefetchKey = locationChunkCacheKey(effectiveSessionKey, prefetchChunkIndex);
    if (
      getCachedLocationChunk(effectiveSessionKey, prefetchChunkIndex) ||
      activeChunkReqRef.current?.key === prefetchKey ||
      prefetchReqRef.current?.key === prefetchKey
    ) {
      return;
    }

    prefetchReqRef.current?.controller.abort();
    const controller = new AbortController();
    const promise = fetchLocationChunk({
      sessionKey: effectiveSessionKey,
      chunk: {
        chunkIndex: prefetchChunkIndex,
        startMs: prefetchChunkStartMs,
        endMs: prefetchChunkEndMs,
      },
      signal: controller.signal,
    });
    prefetchReqRef.current = { key: prefetchKey, controller, promise };

    promise
      .then(() => {
        if (prefetchReqRef.current?.key === prefetchKey) {
          prefetchReqRef.current = null;
        }
      })
      .catch(() => {
        if (prefetchReqRef.current?.key === prefetchKey) {
          prefetchReqRef.current = null;
        }
      });
  }, [
    effectiveSessionKey,
    eligibility.eligible,
    isPlaying,
    mode,
    outline,
    prefetchChunkEndMs,
    prefetchChunkIndex,
    prefetchChunkStartMs,
  ]);

  // ---- Live mode: poll only the newest short window every few seconds (or 1 short end-window when finalised) ----
  useEffect(() => {
    if (mode !== 'live' || !eligibility.eligible || !effectiveSessionKey || !outline) {
      return;
    }

    let cancelled = false;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    let controller: AbortController | null = null;

    const pollOnce = async () => {
      if (cancelled) return;
      controller?.abort();
      controller = new AbortController();

      const heartbeatMs = heartbeatUtc ? Date.parse(heartbeatUtc) : NaN;
      const fallbackEndMs = liveSessionEndMs ?? (liveSessionInfo?.EndDate ? Date.parse(liveSessionInfo.EndDate) : NaN);
      const anchorMs = isLive
        ? (Number.isFinite(heartbeatMs) ? heartbeatMs : Date.now())
        : (Number.isFinite(fallbackEndMs) ? fallbackEndMs : Number.isFinite(heartbeatMs) ? heartbeatMs : Date.now());

      const prevEnd = lastLivePollEndRef.current;
      const windowStartMs =
        isLive && prevEnd != null
          ? Math.max(anchorMs - LIVE_LOCATION_WINDOW_MS, prevEnd - 6_000)
          : anchorMs - LIVE_LOCATION_WINDOW_MS;
      const windowEndMs = anchorMs + 4_000;

      setChunkLoading(liveBufferRef.current.size === 0);
      try {
        const incoming = await fetchLatestLocationWindow({
          sessionKey: effectiveSessionKey,
          startMs: windowStartMs,
          endMs: windowEndMs,
          signal: controller.signal,
        });
        if (cancelled) return;

        lastLivePollEndRef.current = windowEndMs;
        const merged = mergeDownsampledSeries(
          liveBufferRef.current,
          incoming,
          anchorMs - 300_000,
        );
        liveBufferRef.current = merged;
        setLiveSamples(merged);

        let maxT = -Infinity;
        for (const list of merged.values()) {
          const last = list[list.length - 1];
          if (last && last.timeMs > maxT) maxT = last.timeMs;
        }
        if (Number.isFinite(maxT)) {
          setLatestLiveSampleMs(maxT);
        }
        setChunkLoading(false);
        setLocationError(null);
      } catch (err) {
        if (cancelled || isAbortError(err)) return;
        setChunkLoading(false);
        setLocationError(describeLocationError(err));
      }

      if (!cancelled && isLive) {
        pollTimer = setTimeout(pollOnce, LIVE_LOCATION_POLL_MS);
      }
    };

    pollOnce();

    return () => {
      cancelled = true;
      if (pollTimer) clearTimeout(pollTimer);
      controller?.abort();
    };
  }, [effectiveSessionKey, eligibility.eligible, heartbeatUtc, isLive, liveSessionEndMs, liveSessionInfo?.EndDate, mode, outline, retryNonce]);

  // ---- Smooth ~24fps interpolation timestamp for SVG car markers ----
  const [animTimeMs, setAnimTimeMs] = useState<number>(() =>
    mode === 'replay' ? sessionStartMs + elapsedMs : latestLiveSampleMs ?? 0,
  );
  const liveAnimClockRef = useRef<{ anchorSampleMs: number; anchorWallMs: number } | null>(null);

  useEffect(() => {
    if (mode === 'replay') {
      setAnimTimeMs(sessionStartMs + elapsedMs);
    }
  }, [elapsedMs, mode, sessionStartMs]);

  useEffect(() => {
    if (mode !== 'live' || latestLiveSampleMs == null) return;
    if (!isLive) {
      setAnimTimeMs(latestLiveSampleMs);
      return;
    }
    const targetMs = latestLiveSampleMs - 1_500;
    liveAnimClockRef.current = {
      anchorSampleMs: targetMs,
      anchorWallMs: Date.now(),
    };
    setAnimTimeMs(targetMs);
  }, [isLive, latestLiveSampleMs, mode]);

  useEffect(() => {
    if (!outline) return;
    if (mode === 'replay' && !isPlaying) return;
    if (mode === 'live' && (!isLive || latestLiveSampleMs == null)) return;

    let rafId = 0;
    let lastDraw = 0;
    const step = (now: number) => {
      if (now - lastDraw >= 40) {
        lastDraw = now;
        if (mode === 'replay') {
          const liveElapsed = getLiveElapsedMs ? getLiveElapsedMs() : elapsedMs;
          setAnimTimeMs(sessionStartMs + liveElapsed);
        } else if (liveAnimClockRef.current && latestLiveSampleMs != null) {
          const delta = Math.max(0, Date.now() - liveAnimClockRef.current.anchorWallMs);
          const next = Math.min(latestLiveSampleMs, liveAnimClockRef.current.anchorSampleMs + delta);
          setAnimTimeMs(next);
        }
      }
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [elapsedMs, getLiveElapsedMs, isLive, isPlaying, latestLiveSampleMs, mode, outline, sessionStartMs]);

  // ---- Compute projected SVG car markers ----
  const plottedMarkers = useMemo<PlottedCarMarker[]>(() => {
    if (!outline) return [];

    const resolveSamples = (driverNumber: string): LocationSample[] => {
      if (mode === 'live') {
        return liveSamples.get(driverNumber) ?? [];
      }
      if (!effectiveSessionKey) return [];
      const curSamples = activeChunk?.byDriver.get(driverNumber) ?? [];
      if (curSamples.length > 0) return curSamples;
      if (currentChunkIndex != null) {
        const prev = getCachedLocationChunk(effectiveSessionKey, currentChunkIndex - 1);
        const prevSamples = prev?.byDriver.get(driverNumber);
        if (prevSamples?.length) return prevSamples;
      }
      return [];
    };

    const markers: PlottedCarMarker[] = [];
    for (const driver of drivers) {
      const samples = resolveSamples(driver.driverNumber);
      if (samples.length === 0) continue;
      const pos = interpolateDriverPosition(samples, animTimeMs);
      if (!pos) continue;
      const svgPt = projectLocationToSvg(pos, outline.transform);
      markers.push({
        ...driver,
        x: svgPt.x,
        y: svgPt.y,
      });
    }

    // Draw backmarkers first so leaders (P1..P3) remain clearly visible on top
    markers.sort((a, b) => (b.position ?? 999) - (a.position ?? 999));
    return markers;
  }, [activeChunk, animTimeMs, currentChunkIndex, drivers, effectiveSessionKey, liveSamples, mode, outline]);

  const positionedMarkers = useMemo(
    () => (outline ? layoutCarMarkers(plottedMarkers, outline.unitScale, outline.viewBoxBounds) : []),
    [outline, plottedMarkers],
  );

  const handleRetry = useCallback(() => {
    setLocationError(null);
    setOutlineExhausted(false);
    setRetryNonce((n) => n + 1);
  }, []);

  const flagMode = resolveTrackFlagMode(flagRaw);

  // ---- Fallback to existing bundled PitWallTrackSvg when ineligible or no OpenF1 outline ----
  const showOpenF1Outline = Boolean(eligibility.eligible && outline);
  if (!showOpenF1Outline) {
    const fallbackNote = locationError
      ? `${locationError} Showing bundled circuit outline.`
      : eligibility.unavailableNote ??
        (outlineLoading
          ? 'Loading OpenF1 single-lap circuit outline…'
          : 'OpenF1 car positions unavailable; showing bundled circuit outline.');

    return (
      <div className={cn('min-w-0 space-y-2', className)}>
        <PitWallTrackSvg
          circuitName={circuitName}
          flagRaw={flagRaw}
          sectorFlags={sectorFlags}
          disclosure={fallbackNote}
        />
        {locationError && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-950/20 px-3 py-2 text-xs text-amber-100"
          >
            <span className="inline-flex items-center gap-1.5">
              <TriangleAlert className="h-3.5 w-3.5 shrink-0 text-amber-300" aria-hidden="true" />
              {locationError}
            </span>
            <button
              type="button"
              onClick={handleRetry}
              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-md border border-amber-400/40 bg-amber-500/15 px-2.5 font-mono text-[11px] font-bold uppercase text-amber-100 transition-colors hover:bg-amber-500/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              Retry
            </button>
          </div>
        )}
      </div>
    );
  }

  // ---- Active OpenF1 Single-Lap Track Outline + Interpolated Car Dots ----
  const activeTrackStroke =
    flagMode === 'red'
      ? '#EF4444'
      : flagMode === 'yellow' || flagMode === 'sc'
        ? '#FACC15'
        : '#38BDF8';

  const noChunkPositionsYet = !chunkLoading && !locationError && plottedMarkers.length === 0;

  return (
    <section
      aria-label="Live car-position track map"
      className={cn(
        'min-w-0 w-full overflow-hidden rounded-xl border border-white/10 bg-[#0b0d14]/90 p-3.5',
        flagMode === 'red' && 'border-red-500/50 bg-red-950/15',
        (flagMode === 'yellow' || flagMode === 'sc') && 'border-yellow-400/40 bg-yellow-950/10',
        className,
      )}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
            Track Map · OpenF1 Location
          </p>
          <p className="truncate text-sm font-bold text-white">
            {circuitName || 'Circuit outline'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-emerald-300">
            {plottedMarkers.length}/{drivers.length} cars
          </span>
          {flagRaw && (
            <span
              className={cn(
                'inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[11px] font-bold uppercase',
                flagMode === 'red'
                  ? 'bg-red-600 text-white'
                  : flagMode === 'sc' || flagMode === 'yellow'
                    ? 'bg-yellow-400 text-gray-950'
                    : 'border border-emerald-500/35 bg-emerald-500/20 text-emerald-300',
              )}
            >
              <Flag className="h-3 w-3" aria-hidden="true" />
              {flagRaw}
            </span>
          )}
        </div>
      </div>

      <div className="relative w-full overflow-hidden rounded-lg border border-white/5 bg-[#07090f] p-2">
        {chunkLoading && (
          <div
            aria-live="polite"
            className="absolute right-3 top-3 z-10 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#0b0d14]/90 px-2.5 py-1 font-mono text-[10px] font-semibold text-gray-300"
          >
            <Loader2 className="h-3 w-3 animate-spin text-f1-redText" aria-hidden="true" />
            <span>Loading window…</span>
          </div>
        )}

        {(() => {
          const u = Math.max(0.65, outline!.unitScale);
          return (
            <svg
              viewBox={outline!.viewBox}
              preserveAspectRatio="xMidYMid meet"
              style={{ aspectRatio: `${outline!.width} / ${outline!.height}` }}
              className="block w-full max-w-full max-h-[280px] sm:max-h-[360px]"
              role="img"
              aria-label={`${circuitName ?? 'Circuit'} live car-position map from OpenF1`}
            >
              {/* Base asphalt outline from single-lap OpenF1 trace */}
              <path
                d={outline!.pathD}
                fill="none"
                stroke="rgba(255,255,255,0.12)"
                strokeWidth={11 * u}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              <path
                d={outline!.pathD}
                fill="none"
                stroke="#0E121D"
                strokeWidth={7.5 * u}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              <path
                d={outline!.pathD}
                fill="none"
                stroke={activeTrackStroke}
                strokeWidth={2.5 * u}
                strokeOpacity={0.85}
                strokeLinejoin="round"
                strokeLinecap="round"
              />

              {/* Start / Finish marker */}
              {outline!.startPoint && (
                <circle
                  cx={outline!.startPoint.x}
                  cy={outline!.startPoint.y}
                  r={4.5 * u}
                  fill="#FFFFFF"
                  stroke="#E10600"
                  strokeWidth={1.8 * u}
                >
                  <title>Start / Finish</title>
                </circle>
              )}

              {/* Interpolated driver markers with dark pills & overlap avoidance */}
              <g aria-label="Car positions on circuit">
                {positionedMarkers.map((car) => {
                  const isLeader = car.position === 1;
                  return (
                    <g key={car.driverNumber} data-driver-marker={car.code}>
                      <title>
                        {`${car.position != null ? `P${car.position} · ` : ''}${car.code}${car.inPit ? ' (IN PIT)' : ''}`}
                      </title>
                      {car.displaced && (
                        <line
                          x1={car.x}
                          y1={car.y}
                          x2={car.labelX}
                          y2={car.labelY}
                          stroke={car.teamColor}
                          strokeOpacity={0.65}
                          strokeWidth={1.1 * u}
                        />
                      )}
                      <circle
                        cx={car.x}
                        cy={car.y}
                        r={car.dotR}
                        fill={car.teamColor}
                        stroke={isLeader ? '#FFFFFF' : '#07090F'}
                        strokeWidth={(isLeader ? 1.9 : 1.5) * u}
                      />
                      <rect
                        x={car.labelX - car.pillW / 2}
                        y={car.labelY - car.pillH / 2}
                        width={car.pillW}
                        height={car.pillH}
                        rx={3.2 * u}
                        fill="rgba(7, 9, 15, 0.92)"
                        stroke={car.teamColor}
                        strokeWidth={1.1 * u}
                        style={{ pointerEvents: 'none' }}
                      />
                      <text
                        x={car.labelX}
                        y={car.labelY}
                        dominantBaseline="central"
                        textAnchor="middle"
                        fontSize={car.fontSize}
                        fontWeight={800}
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                        fill="#F9FAFB"
                        style={{ pointerEvents: 'none' }}
                      >
                        {car.code}
                      </text>
                    </g>
                  );
                })}
              </g>
            </svg>
          );
        })()}

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-white/5 pt-2 text-[11px] text-gray-400">
          <div className="flex flex-wrap items-center gap-3 font-mono">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full border border-f1-red bg-white" aria-hidden="true" />
              S/F
            </span>
            <span>
              Outline: #{outline!.driverNumber}
              {outline!.lapNumber != null ? ` L${outline!.lapNumber}` : ''}
            </span>
          </div>
          <span className="font-mono text-[10px] text-gray-500">
            2023+ · 1 Hz approx
          </span>
        </div>
      </div>

      {locationError && (
        <div
          role="status"
          className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-950/20 px-3 py-2 text-xs text-amber-100"
        >
          <span className="inline-flex items-center gap-1.5">
            <TriangleAlert className="h-3.5 w-3.5 shrink-0 text-amber-300" aria-hidden="true" />
            {locationError}
          </span>
          <button
            type="button"
            onClick={handleRetry}
            className="inline-flex min-h-[32px] items-center gap-1.5 rounded-md border border-amber-400/40 bg-amber-500/15 px-2.5 font-mono text-[11px] font-bold uppercase text-amber-100 transition-colors hover:bg-amber-500/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            Retry
          </button>
        </div>
      )}

      {noChunkPositionsYet && (
        <p className="mt-2 text-[11px] text-amber-200/90">
          No OpenF1 location points were returned for this time window.
        </p>
      )}

      <p className="mt-2 text-[11px] leading-relaxed text-gray-400">
        {HONEST_MAP_DISCLOSURE}
      </p>
    </section>
  );
}
