import { useEffect, useMemo, useState } from 'react';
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
  RotateCcw,
  Timer,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { EmptyState } from '@/components/ui/EmptyState';
import { isReducedMotionActive, subscribeReducedMotion } from '@/lib/motionPrefs';
import { useAppStore } from '@/hooks/useAppStore';
import type { OpenF1ErrorKind } from '@/lib/openf1Client';
import {
  buildAxisTicks,
  compareTelemetry,
  computeLapTimeWindow,
  formatAxisTick,
  pickBestLap,
  sectorDeltaSummary,
  sliceTelemetryRange,
  summarizeTelemetry,
  type DriverTelemetrySummary,
  type TelemetryAlignment,
} from '@/lib/telemetry';
import {
  errorCopy,
  fetchTelemetryDrivers,
  fetchTelemetryMeetings,
  fetchTelemetrySessions,
  FIRST_YEAR,
  formatShortDriver,
  ICON_BUTTON_CLASS,
  IMMUTABLE_STALE_MS,
  LABEL_CLASS,
  normalizeTeamColor,
  orEmpty,
  pickSecondaryColor,
  retryPolicy,
  SELECT_CLASS,
  sessionPriority,
  signedSeconds,
  STALE_MS,
  useCarDataWithSource,
  useLaps,
  worstKind,
  YEARS,
  type OpenF1Driver,
  type TooltipMode,
} from '@/components/telemetry/telemetryHelpers';
import {
  ChartCard,
  DriverLapPicker,
  DriverLegend,
  DriverSummaryCard,
  DrsIndicatorStrip,
  SegmentedControl,
  TelemetryChartTooltip,
} from '@/components/telemetry/TelemetryWidgets';
import { TelemetryShowcaseHero } from '@/components/telemetry/TelemetryShowcaseHero';

type InputChannel = 'both' | 'throttle' | 'brake';

const MIN_ZOOM_SPAN = 2;

export function LapTelemetry() {
  const selectedSeason = useAppStore((s) => s.selectedSeason);
  const triggerIntroReplay = useAppStore((s) => s.triggerIntroReplay);
  const [year, setYear] = useState<number>(() => Math.max(FIRST_YEAR, Math.min(YEARS[0], selectedSeason)));
  const [yearTouched, setYearTouched] = useState(false);
  const [selectedMeetingKey, setSelectedMeetingKey] = useState<number | null>(null);
  const [selectedSessionKey, setSelectedSessionKey] = useState<number | null>(null);
  const [driverNumA, setDriverNumA] = useState<number | null>(null);
  const [driverNumB, setDriverNumB] = useState<number | null>(null);
  const [lapChoiceA, setLapChoiceA] = useState<'best' | number>('best');
  const [lapChoiceB, setLapChoiceB] = useState<'best' | number>('best');
  const [inputChannel, setInputChannel] = useState<InputChannel>('both');
  const [alignBy, setAlignBy] = useState<TelemetryAlignment>('distance');
  const [zoomRange, setZoomRange] = useState<[number, number] | null>(null);
  const [dragStart, setDragStart] = useState<number | null>(null);
  const [dragEnd, setDragEnd] = useState<number | null>(null);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => isReducedMotionActive());
  const [revealRun, setRevealRun] = useState(0);

  useEffect(() => {
    const clamped = Math.max(FIRST_YEAR, Math.min(YEARS[0], selectedSeason));
    setYear(clamped);
    setYearTouched(false);
    setSelectedMeetingKey(null);
    setSelectedSessionKey(null);
    setDriverNumA(null);
    setDriverNumB(null);
    setZoomRange(null);
    setDragStart(null);
    setDragEnd(null);
  }, [selectedSeason]);

  useEffect(() => {
    setReducedMotion(isReducedMotionActive());
    return subscribeReducedMotion(setReducedMotion);
  }, []);

  const meetingsQuery = useQuery({
    queryKey: ['telemetry', 'meetings', year],
    staleTime: STALE_MS,
    retry: retryPolicy,
    queryFn: async ({ signal }) => {
      const list = await fetchTelemetryMeetings(year, { signal });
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
    for (const m of meetings) counts.set(m.meeting_name, (counts.get(m.meeting_name) ?? 0) + 1);
    return counts;
  }, [meetings]);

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

  const sessionsQuery = useQuery({
    queryKey: ['telemetry', 'sessions', effectiveMeetingKey],
    enabled: effectiveMeetingKey != null,
    staleTime: STALE_MS,
    retry: retryPolicy,
    queryFn: async ({ signal }) => {
      const list = await fetchTelemetrySessions(effectiveMeetingKey as number, { signal });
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

  const driversQuery = useQuery({
    queryKey: ['telemetry', 'drivers', effectiveSessionKey],
    enabled: effectiveSessionKey != null,
    staleTime: IMMUTABLE_STALE_MS,
    gcTime: IMMUTABLE_STALE_MS,
    retry: retryPolicy,
    queryFn: async ({ signal }) => {
      const list = await fetchTelemetryDrivers(effectiveSessionKey as number, { signal });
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

  const lapsAQuery = useLaps(effectiveSessionKey, effectiveDriverNumA);
  const lapsBQuery = useLaps(effectiveSessionKey, effectiveDriverNumB);
  const lapsA = orEmpty(lapsAQuery.data);
  const lapsB = orEmpty(lapsBQuery.data);
  const bestLapA = useMemo(() => pickBestLap(lapsA), [lapsA]);
  const bestLapB = useMemo(() => pickBestLap(lapsB), [lapsB]);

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

  const carDataAQuery = useCarDataWithSource(effectiveSessionKey, effectiveDriverNumA, activeLapA?.lap_number ?? null, winA);
  const carDataBQuery = useCarDataWithSource(effectiveSessionKey, effectiveDriverNumB, activeLapB?.lap_number ?? null, winB);
  const samplesA = orEmpty(carDataAQuery.data?.samples);
  const samplesB = orEmpty(carDataBQuery.data?.samples);
  const sourceA = carDataAQuery.data?.source ?? null;
  const sourceB = carDataBQuery.data?.source ?? null;

  const comparison = useMemo(
    () => compareTelemetry(samplesA, samplesB, activeLapA, activeLapB, { alignBy, resolution: 'full' }),
    [samplesA, samplesB, activeLapA, activeLapB, alignBy],
  );
  const alignedData = comparison.points;
  const hasChartData = alignedData.some((p) => p.speedA != null || p.speedB != null);
  const byDistance = comparison.alignment === 'distance';
  const distanceAvailable = comparison.distanceAvailable ?? byDistance;
  const hasDelta = alignedData.some((p) => p.speedDelta != null);
  const hasTimeDelta = byDistance && alignedData.some((p) => p.deltaTime != null);
  const axisLabel = byDistance ? 'Lap distance' : 'Lap time';

  const summaryA = useMemo(() => summarizeTelemetry(samplesA, winA), [samplesA, winA]);
  const summaryB = useMemo(() => summarizeTelemetry(samplesB, winB), [samplesB, winB]);
  const hasRpm = alignedData.some((p) => (p.rpmA != null && p.rpmA > 0) || (p.rpmB != null && p.rpmB > 0));

  const zoomStart = zoomRange ? zoomRange[0] : 0;
  const zoomEnd = zoomRange ? zoomRange[1] : 100;
  const zoomSpan = Math.max(MIN_ZOOM_SPAN, zoomEnd - zoomStart);
  const isZoomed = zoomRange != null && (zoomStart > 0.05 || zoomEnd < 99.95);
  const visibleData = useMemo(
    () => sliceTelemetryRange(alignedData, zoomStart, zoomEnd),
    [alignedData, zoomStart, zoomEnd],
  );
  const xTicks = useMemo(() => buildAxisTicks(zoomStart, zoomEnd, 5), [zoomStart, zoomEnd]);

  const applyZoom = (nextStart: number, nextEnd: number) => {
    const lo = Math.max(0, Math.min(100 - MIN_ZOOM_SPAN, Math.round(nextStart * 10) / 10));
    const hi = Math.max(lo + MIN_ZOOM_SPAN, Math.min(100, Math.round(nextEnd * 10) / 10));
    if (lo <= 0.05 && hi >= 99.95) {
      setZoomRange(null);
    } else {
      setZoomRange([lo, hi]);
    }
    setDragStart(null);
    setDragEnd(null);
  };
  const zoomIn = () => {
    const center = (zoomStart + zoomEnd) / 2;
    const half = Math.max(MIN_ZOOM_SPAN / 2, zoomSpan * 0.25);
    applyZoom(center - half, center + half);
  };
  const zoomOut = () => {
    const center = (zoomStart + zoomEnd) / 2;
    const half = zoomSpan;
    applyZoom(center - half, center + half);
  };
  const resetZoom = () => {
    setZoomRange(null);
    setDragStart(null);
    setDragEnd(null);
  };

  const colorA = normalizeTeamColor(driverA?.team_colour, '#E10600');
  const colorB = pickSecondaryColor(colorA, driverB?.team_colour);
  const labelA = formatShortDriver(driverA, 'Driver 1');
  const labelB = formatShortDriver(driverB, 'Driver 2');

  const lapGapSec =
    activeLapA?.lap_duration != null && activeLapB?.lap_duration != null
      ? activeLapA.lap_duration - activeLapB.lap_duration
      : null;

  const blockingQueries = [meetingsQuery, sessionsQuery, driversQuery];
  const softQueries = [lapsAQuery, lapsBQuery, carDataAQuery, carDataBQuery];
  const blockingFailed = blockingQueries.filter((q) => q.isError);
  const softFailed = softQueries.filter((q) => q.isError);
  const isLoading = [...blockingQueries, ...softQueries].some((q) => q.isLoading);
  const retryFailed = (queries: Array<{ refetch: () => unknown }>) => queries.forEach((q) => q.refetch());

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
  if (hasChartData && !distanceAvailable) {
    notices.push(
      'Distance alignment is unavailable because these car data samples have gaps over 2s or cover less than 90% of the lap, so this comparison uses share of lap time instead.',
    );
  }
  if (hasChartData && (sourceA === 'snapshot' || sourceB === 'snapshot')) {
    const snapParts = [
      sourceA === 'snapshot' ? `${labelA}: ${samplesA.length}` : null,
      sourceB === 'snapshot' ? `${labelB}: ${samplesB.length}` : null,
    ].filter(Boolean);
    notices.push(
      `Bundled snapshot preset loaded (${snapParts.join(' · ')} pre-downsampled samples). Choose another driver or lap to fetch full raw ~3.7 Hz OpenF1 car_data.`,
    );
  }
  if (comparison.decimated) {
    notices.push(
      `Display capped to ${alignedData.length} points with peak-preserving decimation (from ${samplesA.length} / ${samplesB.length} raw samples); speed peaks and brake/gear/DRS transitions are preserved.`,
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

  const sectorSummary = useMemo(
    () => sectorDeltaSummary(activeLapA, activeLapB, labelA, labelB),
    [activeLapA, activeLapB, labelA, labelB],
  );

  const resetPicks = () => {
    setDriverNumA(null);
    setDriverNumB(null);
    setLapChoiceA('best');
    setLapChoiceB('best');
    resetZoom();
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
  const changeAlignBy = (next: TelemetryAlignment) => {
    setAlignBy(next);
    resetZoom();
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
      domain={[zoomStart, zoomEnd]}
      ticks={xTicks}
      allowDataOverflow
      tickFormatter={(v) => formatAxisTick(Number(v), zoomSpan)}
      stroke="#6B7280"
      tick={{ fill: '#9CA3AF', fontSize: 11 }}
    />
  );
  const tooltip = (mode: TooltipMode) => (
    <Tooltip
      content={
        <TelemetryChartTooltip labelA={labelA} labelB={labelB} colorA={colorA} colorB={colorB} mode={mode} axisLabel={axisLabel} />
      }
    />
  );
  const grid = <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.07)" />;
  const yTick = { fill: '#9CA3AF', fontSize: 11 };
  const margin = { top: 6, right: 12, left: -12, bottom: 0 };
  const sync = 'lap-telemetry-sync';
  const animate = !reducedMotion;
  // Disable Recharts path morph animations on dense full-res traces for smooth weak-phone rendering.
  const animateCharts = animate && visibleData.length <= 220;

  const chartControlBtnClass =
    'inline-flex min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-[32px] items-center justify-center gap-1 rounded-md border border-gray-700/80 bg-gray-900/80 px-2 text-[11px] font-semibold text-gray-200 hover:border-gray-500 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red/60 disabled:cursor-not-allowed disabled:opacity-40';

  const handleDragStart = (state: { activeLabel?: string | number } | null) => {
    const val = Number(state?.activeLabel);
    if (Number.isFinite(val)) {
      setDragStart(val);
      setDragEnd(val);
    }
  };
  const handleDragMove = (state: { activeLabel?: string | number } | null) => {
    if (dragStart == null) return;
    const val = Number(state?.activeLabel);
    if (Number.isFinite(val)) setDragEnd(val);
  };
  const handleDragEnd = () => {
    if (dragStart != null && dragEnd != null && Math.abs(dragEnd - dragStart) >= MIN_ZOOM_SPAN) {
      applyZoom(Math.min(dragStart, dragEnd), Math.max(dragStart, dragEnd));
    } else {
      setDragStart(null);
      setDragEnd(null);
    }
  };

  const topSpeedText = (label: string, s: DriverTelemetrySummary | null) =>
    s ? `${label} top speed ${s.topSpeed} km/h` : `${label} no data`;

  const errorBlock = (kind: OpenF1ErrorKind, queries: Array<{ refetch: () => unknown }>) => {
    const copy = errorCopy(kind);
    return <ErrorState title={copy.title} message={copy.message} onRetry={() => retryFailed(queries)} />;
  };

  const activeSession = sessions.find((s) => s.session_key === effectiveSessionKey) ?? null;

  const jumpTo = (sectionId: string) => {
    const el = document.getElementById(sectionId);
    el?.scrollIntoView({ behavior: animate ? 'smooth' : 'auto', block: 'start' });
  };

  return (
    <div
      className="telemetry-page tel-crimson-stage relative space-y-6 overflow-x-clip"
      data-tel-animate={animate ? 'true' : 'false'}
    >
      <div key={animate ? `aura-${revealRun}` : 'aura'} aria-hidden="true" className="tel-crimson-aura" />
      {animate && <div key={`beam-${revealRun}`} aria-hidden="true" className="tel-beam-sweep" />}

      <TelemetryShowcaseHero
        meetingName={activeMeeting?.meeting_name}
        sessionName={activeSession?.session_name}
        year={year}
        labelA={labelA}
        labelB={labelB}
        colorA={colorA}
        colorB={colorB}
        summaryA={summaryA}
        summaryB={summaryB}
        lapGapSec={lapGapSec}
        coverageA={comparison.coverageA}
        coverageB={comparison.coverageB}
        alignedData={alignedData}
        hasChartData={hasChartData}
        isLoading={isLoading}
        animate={animate}
        revealRun={revealRun}
        onReplay={() => {
          setRevealRun((n) => n + 1);
          triggerIntroReplay();
        }}
        onJumpTo={jumpTo}
      />

      <div
        id="tel-controls-section"
        key={animate ? `ws-${revealRun}` : 'ws'}
        className="telemetry-workspace-grid tel-rise"
        style={{ '--tel-step': 5.6 } as React.CSSProperties}
      >
        <section className="telemetry-command" aria-label="Telemetry comparison context">
          <div><span className="gp-control-kicker">Telemetry lab</span><strong>{activeMeeting?.meeting_name ?? 'Select a Grand Prix'}</strong><small>{sessions.length ? `${sessions.length} finished sessions available` : 'Waiting for completed session data'}</small></div>
          <div className="telemetry-driver-pair">
            <span style={{'--driver-accent': colorA} as React.CSSProperties}><i />{driverA?.full_name || driverA?.broadcast_name || 'Driver 1'}</span>
            <b>VS</b>
            <span style={{'--driver-accent': colorB} as React.CSSProperties}><i />{driverB?.full_name || driverB?.broadcast_name || 'Driver 2'}</span>
          </div>
        </section>
  
        <section aria-label="Session and driver selectors" className="telemetry-selector-panel space-y-4 rounded-xl border border-gray-800 bg-surface p-4">
          <div className="telemetry-session-grid grid grid-cols-1 gap-3 md:grid-cols-12">
            <div className="md:col-span-2">
              <label htmlFor="tel-year" className={LABEL_CLASS}>Season</label>
              <select id="tel-year" value={year} onChange={(e) => changeYear(Number(e.target.value))} className={SELECT_CLASS}>
                {YEARS.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>
  
            <div className="md:col-span-6">
              <label htmlFor="tel-meeting" className={LABEL_CLASS}>Grand Prix</label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Previous Grand Prix"
                  disabled={activeMeetingIndex <= 0}
                  onClick={() => activeMeetingIndex > 0 && changeMeeting(meetings[activeMeetingIndex - 1].meeting_key)}
                  className={ICON_BUTTON_CLASS}
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </button>
                <select
                  id="tel-meeting"
                  value={effectiveMeetingKey ?? ''}
                  onChange={(e) => changeMeeting(Number(e.target.value))}
                  disabled={meetings.length === 0}
                  className={SELECT_CLASS}
                >
                  {meetings.length === 0 ? (
                    <option value="">No completed sessions</option>
                  ) : (
                    meetings.map((m) => {
                      const isDup = (meetingNameCounts.get(m.meeting_name) ?? 0) > 1;
                      const isTest = /pre-season|testing/i.test(`${m.meeting_name} ${m.meeting_official_name ?? ''}`);
                      const suffix = `${isTest ? ' · pre-season testing (not a race)' : ''}${isDup && m.date_start ? ` (${m.date_start.slice(0, 10)})` : ''}`;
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
                  onClick={() =>
                    activeMeetingIndex >= 0 &&
                    activeMeetingIndex < meetings.length - 1 &&
                    changeMeeting(meetings[activeMeetingIndex + 1].meeting_key)
                  }
                  className={ICON_BUTTON_CLASS}
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
  
            <div className="md:col-span-4">
              <label htmlFor="tel-session" className={LABEL_CLASS}>Session</label>
              <select
                id="tel-session"
                value={effectiveSessionKey ?? ''}
                onChange={(e) => changeSession(Number(e.target.value))}
                disabled={sessions.length === 0}
                className={SELECT_CLASS}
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
            <div className="telemetry-driver-grid grid grid-cols-1 gap-3 border-t border-gray-800/80 pt-3 lg:grid-cols-[1fr_auto_1fr] lg:items-end">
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
      </div>

      <p className="rounded-xl border border-white/10 bg-black/20 px-3.5 py-3 text-xs leading-relaxed text-gray-400">
        <strong className="text-gray-200">Why 2023 onwards here, when the rest of the dashboard covers 2021–{YEARS[0]}?</strong>{' '}
        Lap and car telemetry come from OpenF1&apos;s historical archive, which starts in 2023. Earlier
        seasons have results and standings, but no free telemetry source. Finished sessions are served
        from bundled snapshots in this site first (including the default pair&apos;s best-lap traces);
        the OpenF1 API is only used for practice sessions or other drivers/laps. OpenF1 free access is
        also restricted while a session is running, so this page is post-session analysis — not live timing.
        {selectedSeason < FIRST_YEAR ? ` You selected ${selectedSeason} elsewhere, so this page starts at ${FIRST_YEAR}.` : ''}
      </p>

      {isLoading ? (
        <div className="rounded-xl border border-white/10 bg-[#120e14]/75 p-5 sm:p-6">
          <TableSkeleton rows={5} message="Loading lap telemetry..." />
        </div>
      ) : blockingFailed.length > 0 ? (
        errorBlock(worstKind(blockingFailed.map((q) => q.error)), blockingFailed)
      ) : meetings.length === 0 ? (
        <EmptyState
          title={`No completed telemetry sessions found for ${year}`}
          message="No finished Grand Prix sessions have telemetry for this season."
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
                Retry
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
            message={notices[0] ?? 'Try a different timed lap, another driver, or the Qualifying / Race session for this Grand Prix.'}
          />
        )
      ) : (
        <div key={animate ? `data-${revealRun}` : 'data'} className="space-y-6">
          {softFailed.length > 0 && (
            <div role="alert" className="tel-rise flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-900/50 bg-red-950/20 px-4 py-3 text-sm text-red-200" style={{ '--tel-step': 2 } as React.CSSProperties}>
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
            <ul className="tel-rise space-y-1.5 rounded-xl border border-amber-700/40 bg-amber-950/20 px-4 py-3 text-xs text-amber-100" style={{ '--tel-step': 2 } as React.CSSProperties} aria-label="Data notes">
              {notices.map((n) => (
                <li key={n} className="flex items-start gap-2">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" aria-hidden="true" />
                  <span>{n}</span>
                </li>
              ))}
            </ul>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <DriverSummaryCard tag="Driver 1" driver={driverA} lap={activeLapA} otherLap={activeLapB} summary={summaryA} color={colorA} gap={lapGapSec} step={6.1} />
            <DriverSummaryCard tag="Driver 2" driver={driverB} lap={activeLapB} otherLap={activeLapA} summary={summaryB} color={colorB} gap={lapGapSec != null ? -lapGapSec : null} step={6.5} />
          </div>

          {sectorSummary.summary && (
            <section
              aria-label="Where time was lost by sector"
              className="tel-rise rounded-xl border border-white/10 bg-surface px-4 py-3"
              style={{ '--tel-step': 6.7 } as React.CSSProperties}
            >
              <h2 className="text-xs font-bold uppercase tracking-wider text-white">Where time was lost</h2>
              <p className="mt-1 text-sm leading-relaxed text-gray-200">{sectorSummary.summary}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {sectorSummary.sectors.map((sector) => (
                  <span
                    key={sector.sector}
                    className={
                      sector.sector === sectorSummary.biggestLossSector
                        ? 'rounded-lg border border-f1-red/60 bg-f1-red/10 px-2.5 py-1 font-mono text-[11px] font-bold text-white tabular-nums'
                        : 'rounded-lg border border-gray-700/60 bg-black/20 px-2.5 py-1 font-mono text-[11px] text-gray-300 tabular-nums'
                    }
                  >
                    S{sector.sector}: {labelA} {sector.timeA != null ? `${sector.timeA.toFixed(3)}s` : '—'} · {labelB}{' '}
                    {sector.timeB != null ? `${sector.timeB.toFixed(3)}s` : '—'}
                    {sector.deltaSec != null ? ` · Δ ${signedSeconds(sector.deltaSec)}` : ''}
                  </span>
                ))}
              </div>
              <p className="mt-2 text-[11px] text-gray-400">
                Sector times from OpenF1 for the two selected laps; Δ is {labelA} minus {labelB}, so a
                positive Δ means {labelB} was quicker in that sector. Missing sectors are shown as —, never estimated.
              </p>
            </section>
          )}

          <div
            className="tel-rise tel-crimson-surface space-y-3 rounded-xl border border-rose-300/15 bg-surface px-4 py-3"
            style={{ '--tel-step': 6.9 } as React.CSSProperties}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs text-gray-300">
                  <span className="font-semibold text-white">Horizontal axis:</span>{' '}
                  {byDistance ? 'Estimated lap distance' : 'Share of lap time'}
                  <span className="ml-2 font-mono text-[11px] text-gray-400 tabular-nums">
                    · {visibleData.length} pts{isZoomed ? ` · Showing ${zoomStart.toFixed(1)}%–${zoomEnd.toFixed(1)}%` : ' · Full lap'}
                  </span>
                </p>
              </div>
              <SegmentedControl<TelemetryAlignment>
                ariaLabel="Chart alignment"
                value={distanceAvailable ? comparison.alignment : 'time'}
                onChange={(next) => {
                  if (next === 'distance' && !distanceAvailable) return;
                  changeAlignBy(next);
                }}
                options={[
                  {
                    value: 'distance',
                    label: distanceAvailable ? 'Distance' : 'Distance (N/A)',
                    disabled: !distanceAvailable,
                    title: distanceAvailable
                      ? 'Align by estimated lap distance'
                      : 'Unavailable: requires continuous car data with no gaps over 2s and at least 90% lap coverage',
                  },
                  { value: 'time', label: 'Lap time' },
                ]}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-800/70 pt-2.5" aria-label="Telemetry zoom controls">
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-300">
                <label className="inline-flex items-center gap-1.5">
                  <span className="uppercase tracking-wider text-gray-400">From</span>
                  <input
                    type="number"
                    aria-label="Zoom range start percent"
                    min={0}
                    max={Math.max(0, Math.round((zoomEnd - MIN_ZOOM_SPAN) * 10) / 10)}
                    step={1}
                    value={Math.round(zoomStart * 10) / 10}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val)) applyZoom(val, zoomEnd);
                    }}
                    className="min-h-[44px] w-16 rounded-md border border-gray-700 bg-gray-900 px-2 font-mono text-xs text-white tabular-nums focus:border-f1-red focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red/60 sm:min-h-[32px]"
                  />
                  <span className="text-gray-400">%</span>
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <span className="uppercase tracking-wider text-gray-400">To</span>
                  <input
                    type="number"
                    aria-label="Zoom range end percent"
                    min={Math.min(100, Math.round((zoomStart + MIN_ZOOM_SPAN) * 10) / 10)}
                    max={100}
                    step={1}
                    value={Math.round(zoomEnd * 10) / 10}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val)) applyZoom(zoomStart, val);
                    }}
                    className="min-h-[44px] w-16 rounded-md border border-gray-700 bg-gray-900 px-2 font-mono text-xs text-white tabular-nums focus:border-f1-red focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red/60 sm:min-h-[32px]"
                  />
                  <span className="text-gray-400">%</span>
                </label>
                <span className="hidden text-[11px] text-gray-400 md:inline">Drag across the speed trace to zoom</span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={zoomIn}
                  disabled={zoomSpan <= MIN_ZOOM_SPAN + 0.1}
                  aria-label="Zoom in"
                  className={chartControlBtnClass}
                >
                  <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Zoom in</span>
                </button>
                <button
                  type="button"
                  onClick={zoomOut}
                  disabled={!isZoomed}
                  aria-label="Zoom out"
                  className={chartControlBtnClass}
                >
                  <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Zoom out</span>
                </button>
                <button
                  type="button"
                  onClick={resetZoom}
                  disabled={!isZoomed}
                  aria-label="Reset zoom"
                  className={`${chartControlBtnClass} ${isZoomed ? 'border-f1-red/60 text-white hover:border-f1-red' : ''}`}
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reset zoom</span>
                </button>
              </div>
            </div>
          </div>

          <div id="tel-speed-section">
            <ChartCard
              icon={<Gauge className="h-4 w-4 text-rose-400" aria-hidden="true" />}
              title="Speed trace (km/h)"
              right={<DriverLegend colorA={colorA} colorB={colorB} labelA={labelA} labelB={labelB} />}
              ariaLabel={`Speed trace by ${axisLabel.toLowerCase()}. ${topSpeedText(labelA, summaryA)}. ${topSpeedText(labelB, summaryB)}.${isZoomed ? ` Zoomed to ${zoomStart.toFixed(1)}%–${zoomEnd.toFixed(1)}%.` : ''}`}
              heightClass="h-64 sm:h-72"
              step={7.4}
              footer={
                <DrsIndicatorStrip
                  points={alignedData}
                  zoomStart={zoomStart}
                  zoomEnd={zoomEnd}
                  labelA={labelA}
                  labelB={labelB}
                  colorA={colorA}
                  colorB={colorB}
                  hasDrsA={summaryA?.hasDrs === true}
                  hasDrsB={summaryB?.hasDrs === true}
                />
              }
            >
              <LineChart
                data={visibleData}
                syncId={sync}
                margin={margin}
                onMouseDown={handleDragStart}
                onMouseMove={handleDragMove}
                onMouseUp={handleDragEnd}
                onMouseLeave={handleDragEnd}
              >
                {grid}
                {xAxis}
                <YAxis stroke="#6B7280" tick={yTick} domain={[40, 'dataMax + 15']} />
                {tooltip('speed')}
                <Line type="monotone" dataKey="speedA" stroke={colorA} strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={animateCharts} />
                <Line type="monotone" dataKey="speedB" stroke={colorB} strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={animateCharts} />
                {dragStart != null && dragEnd != null && Math.abs(dragEnd - dragStart) > 0 && (
                  <ReferenceArea
                    x1={Math.min(dragStart, dragEnd)}
                    x2={Math.max(dragStart, dragEnd)}
                    stroke="#E10600"
                    strokeOpacity={0.6}
                    fill="rgba(225, 6, 0, 0.16)"
                  />
                )}
              </LineChart>
            </ChartCard>
          </div>

          {hasTimeDelta && (
            <div id="tel-delta-section">
              <ChartCard
                icon={<Clock className="h-4 w-4 text-rose-400" aria-hidden="true" />}
                title={`Time delta (${labelA} vs ${labelB})`}
                right={<span className="text-xs text-gray-400">Above 0: {labelB} ahead · Below 0: {labelA} ahead</span>}
                ariaLabel={`Cumulative time gap between ${labelA} and ${labelB} around the lap. Final gap ${lapGapSec != null ? signedSeconds(lapGapSec) : 'unknown'}.`}
                heightClass="h-44"
                step={8.0}
              >
                <ComposedChart data={visibleData} syncId={sync} margin={margin}>
                  {grid}
                  {xAxis}
                  <YAxis stroke="#6B7280" tick={yTick} tickFormatter={(v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)}s`} />
                  <ReferenceLine y={0} stroke="rgba(255,255,255,0.28)" />
                  {tooltip('time')}
                  <Area type="monotone" dataKey="deltaTime" stroke="#d96b76" fill="rgba(205, 86, 98, 0.16)" strokeWidth={1.9} connectNulls={false} isAnimationActive={animateCharts} />
                </ComposedChart>
              </ChartCard>
            </div>
          )}

          {hasDelta && (
            <ChartCard
              icon={<Timer className="h-4 w-4 text-rose-300" aria-hidden="true" />}
              title={`Speed difference (${labelA} − ${labelB})`}
              right={<span className="text-xs text-gray-400">Above 0: {labelA} faster · Below 0: {labelB} faster</span>}
              ariaLabel={`Speed difference between ${labelA} and ${labelB} around the lap`}
              heightClass="h-44"
              step={8.6}
            >
              <ComposedChart data={visibleData} syncId={sync} margin={margin}>
                {grid}
                {xAxis}
                <YAxis stroke="#6B7280" tick={yTick} tickFormatter={(v: number) => `${v > 0 ? `+${v}` : v}`} />
                <ReferenceLine y={0} stroke="rgba(255,255,255,0.28)" />
                {tooltip('delta')}
                <Area type="monotone" dataKey="speedDelta" stroke="#e4939c" fill="rgba(228, 147, 156, 0.13)" strokeWidth={1.75} connectNulls={false} isAnimationActive={animateCharts} />
              </ComposedChart>
            </ChartCard>
          )}

          <div id="tel-inputs-section" className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <div className="xl:col-span-2">
              <ChartCard
                icon={<Flame className="h-4 w-4 text-rose-400" aria-hidden="true" />}
                title={
                  inputChannel === 'both'
                    ? 'Throttle & Brake (%)'
                    : inputChannel === 'throttle'
                      ? 'Throttle (%)'
                      : 'Brake (%)'
                }
                right={
                  <SegmentedControl<InputChannel>
                    ariaLabel="Pedal input trace"
                    value={inputChannel}
                    onChange={setInputChannel}
                    options={[
                      { value: 'both', label: 'Both' },
                      { value: 'throttle', label: 'Throttle' },
                      { value: 'brake', label: 'Brake' },
                    ]}
                  />
                }
                ariaLabel={`${inputChannel === 'both' ? 'Throttle and brake' : inputChannel === 'throttle' ? 'Throttle' : 'Brake'} application around the lap for ${labelA} and ${labelB}`}
                heightClass="h-52"
                step={9.1}
                footer={
                  inputChannel !== 'throttle' ? (
                    <p className="mt-2.5 border-t border-gray-800/70 pt-2 text-[11px] text-gray-400">
                      {inputChannel === 'both'
                        ? 'Solid lines show throttle (0–100%). Dashed shaded steps show brake — OpenF1 reports brake as discrete on/off (0 or 100), never modulated pressure.'
                        : 'OpenF1 car_data reports brake as discrete on/off (0 or 100), not modulated pedal pressure.'}
                    </p>
                  ) : undefined
                }
              >
                <ComposedChart data={visibleData} syncId={sync} margin={margin}>
                  {grid}
                  {xAxis}
                  <YAxis domain={[0, 100]} stroke="#6B7280" tick={yTick} />
                  {tooltip('inputs')}
                  {(inputChannel === 'both' || inputChannel === 'brake') && (
                    <>
                      <Area
                        type="stepAfter"
                        dataKey="brakeA"
                        stroke={colorA}
                        strokeWidth={1.4}
                        strokeDasharray={inputChannel === 'both' ? '4 3' : undefined}
                        fill={colorA}
                        fillOpacity={inputChannel === 'both' ? 0.14 : 0.18}
                        dot={false}
                        connectNulls={false}
                        isAnimationActive={animateCharts}
                      />
                      <Area
                        type="stepAfter"
                        dataKey="brakeB"
                        stroke={colorB}
                        strokeWidth={1.4}
                        strokeDasharray={inputChannel === 'both' ? '4 3' : undefined}
                        fill={colorB}
                        fillOpacity={inputChannel === 'both' ? 0.12 : 0.15}
                        dot={false}
                        connectNulls={false}
                        isAnimationActive={animateCharts}
                      />
                    </>
                  )}
                  {(inputChannel === 'both' || inputChannel === 'throttle') && (
                    <>
                      <Line
                        type="monotone"
                        dataKey="throttleA"
                        stroke={colorA}
                        strokeWidth={1.9}
                        dot={false}
                        connectNulls={false}
                        isAnimationActive={animateCharts}
                      />
                      <Line
                        type="monotone"
                        dataKey="throttleB"
                        stroke={colorB}
                        strokeWidth={1.9}
                        dot={false}
                        connectNulls={false}
                        isAnimationActive={animateCharts}
                      />
                    </>
                  )}
                </ComposedChart>
              </ChartCard>
            </div>

            {hasRpm ? (
              <ChartCard
                icon={<Activity className="h-4 w-4 text-sky-400" aria-hidden="true" />}
                title="Engine RPM"
                right={<DriverLegend colorA={colorA} colorB={colorB} labelA={labelA} labelB={labelB} />}
                ariaLabel={`Engine RPM around the lap for ${labelA} and ${labelB}`}
                heightClass="h-48"
                step={9.35}
              >
                <LineChart data={visibleData} syncId={sync} margin={margin}>
                  {grid}
                  {xAxis}
                  <YAxis
                    stroke="#6B7280"
                    tick={yTick}
                    domain={['dataMin - 500', 'dataMax + 400']}
                    tickFormatter={(v: number) => `${Math.round(v / 1000)}k`}
                  />
                  {tooltip('rpm')}
                  <Line type="monotone" dataKey="rpmA" stroke={colorA} strokeWidth={1.8} dot={false} connectNulls={false} isAnimationActive={animateCharts} />
                  <Line type="monotone" dataKey="rpmB" stroke={colorB} strokeWidth={1.8} dot={false} connectNulls={false} isAnimationActive={animateCharts} />
                </LineChart>
              </ChartCard>
            ) : (
              <section
                aria-label="Engine RPM unavailable"
                className="tel-rise tel-crimson-surface flex min-w-0 flex-col justify-between rounded-xl border border-rose-300/15 bg-surface p-4"
                style={{ '--tel-step': 9.35 } as React.CSSProperties}
              >
                <div className="mb-3 flex items-center gap-2">
                  <Activity className="h-4 w-4 text-sky-400" aria-hidden="true" />
                  <h3 className="font-f1 text-sm font-bold uppercase tracking-wider text-white">Engine RPM</h3>
                </div>
                <div className="flex h-48 items-center justify-center rounded-lg border border-dashed border-gray-700/70 bg-black/20 px-4 text-center">
                  <p className="max-w-xs text-xs leading-relaxed text-gray-400">
                    RPM data is unavailable in the returned OpenF1 car_data samples for these laps. Missing values are left blank rather than estimated.
                  </p>
                </div>
              </section>
            )}

            <ChartCard
              icon={<Zap className="h-4 w-4 text-amber-300" aria-hidden="true" />}
              title="Gear selection (1–8)"
              right={<span className="text-xs text-gray-400">{activeMeeting?.meeting_name ?? 'Session'}</span>}
              ariaLabel={`Gear selection around the lap for ${labelA} and ${labelB}`}
              heightClass="h-48"
              step={9.5}
            >
              <LineChart data={visibleData} syncId={sync} margin={margin}>
                {grid}
                {xAxis}
                <YAxis domain={[1, 8]} ticks={[1, 2, 3, 4, 5, 6, 7, 8]} allowDataOverflow stroke="#6B7280" tick={yTick} />
                {tooltip('gear')}
                <Line type="stepAfter" dataKey="gearA" stroke={colorA} strokeWidth={1.8} dot={false} connectNulls={false} isAnimationActive={animateCharts} />
                <Line type="stepAfter" dataKey="gearB" stroke={colorB} strokeWidth={1.8} dot={false} connectNulls={false} isAnimationActive={animateCharts} />
              </LineChart>
            </ChartCard>
          </div>
        </div>
      )}
    </div>
  );
}
