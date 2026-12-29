import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import clsx from 'clsx';
import { ChevronLeft, ChevronRight, CircleDot, Flag, RotateCcw, TrendingUp } from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { EmptyState } from '@/components/ui/EmptyState';
import { FlagImage } from '@/components/ui/FlagImage';
import { useAppStore } from '@/hooks/useAppStore';
import { isReducedMotionActive, subscribeReducedMotion } from '@/lib/motionPrefs';
import tyreHeaderImg from '@/assets/images/f1_tyre_header_1797417684630.webp';
import {
  TYRE_COMPOUND_ORDER,
  tyreDefaultMeetingKey,
  tyreDefaultRaceSessionKey,
  tyreIsPreSeasonTest,
  tyreIsRaceLikeSession,
  tyreLatestMeetingWithSource,
  tyreMeetingRaceNumber,
  tyreRaceMeetings,
  type TyreCompoundKey,
} from './TireStrategy.helpers';
import { findTyreAllocation2026, TYRE_ALLOCATIONS_2026 } from '@/lib/tyreAllocations2026';
import {
  COMPOUND_META,
  FIRST_TYRE_YEAR,
  YEARS,
  buildDriverRows,
  calendarMatchesMeeting,
  fetchCalendarRaces,
  fetchClassification,
  fetchDrivers,
  fetchJolpicaPitStops,
  fetchMeetings,
  fetchSessions,
  fetchStints,
  formatSessionDate,
  type TyreQueryError,
} from '@/lib/tyreStrategyApi';
import {
  CurrentTyreAllocationCard,
  SeasonAllocationsDrawer,
  type AllocationTierFilter,
} from '@/components/tyres/TyreAllocationsDrawer';
import { PitStopFallbackSection } from '@/components/tyres/PitStopFallbackSection';
import { RacePaceSection } from '@/components/tyres/RacePaceSection';
import {
  CompoundSummarySection,
  DriverStintTimelineSection,
  DriverStrategyComparison,
  SelectedDriverStintsCard,
} from '@/components/tyres/StintTimelineSection';

export function TireStrategy() {
  const [searchParams] = useSearchParams();
  const requestedRoundParam = searchParams.get('round');
  const [appliedRoundParam, setAppliedRoundParam] = useState<string | null>(null);
  const selectedSeason = useAppStore((s) => s.selectedSeason);
  const introReplayTick = useAppStore((s) => s.introReplayTick);
  const triggerIntroReplay = useAppStore((s) => s.triggerIntroReplay);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => isReducedMotionActive());

  useEffect(() => {
    setReducedMotion(isReducedMotionActive());
    return subscribeReducedMotion(setReducedMotion);
  }, []);

  const [year, setYear] = useState<number>(() => Math.max(FIRST_TYRE_YEAR, Math.min(YEARS[0], selectedSeason)));
  const [meetingKey, setMeetingKey] = useState<number | null>(null);
  const [selectedSessionKey, setSelectedSessionKey] = useState<number | null>(null);
  const [selectedDriverNumber, setSelectedDriverNumber] = useState<number | null>(null);
  const [driverTouched, setDriverTouched] = useState(false);
  const [expandedStintKey, setExpandedStintKey] = useState<string | null>(null);

  useEffect(() => {
    const clamped = Math.max(FIRST_TYRE_YEAR, Math.min(YEARS[0], selectedSeason));
    setYear(clamped);
    setMeetingKey(null);
    setSelectedSessionKey(null);
    setSelectedDriverNumber(null);
    setDriverTouched(false);
    setExpandedStintKey(null);
    setDriverSearch('');
    setCompoundFilter('ALL');
    setPitSearch('');
  }, [selectedSeason]);

  const [driverSearch, setDriverSearch] = useState('');
  const [compoundFilter, setCompoundFilter] = useState<'ALL' | TyreCompoundKey>('ALL');
  const [allocationTierFilter, setAllocationTierFilter] = useState<AllocationTierFilter>('all');
  const [pitSearch, setPitSearch] = useState('');
  const [heroImgFailed, setHeroImgFailed] = useState(false);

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
    const list = meetingsQuery.data?.meetings ?? [];
    return [...list].sort((a, b) => {
      const da = a.date_start ? new Date(a.date_start).getTime() : 0;
      const db = b.date_start ? new Date(b.date_start).getTime() : 0;
      return da - db || a.meeting_key - b.meeting_key;
    });
  }, [meetingsQuery.data]);

  const openF1LiveLocked = Boolean(meetingsQuery.data?.openF1LiveLocked);

  const now = useMemo(() => Date.now(), []);
  const effectiveMeetingKey = useMemo(
    () => meetingKey ?? tyreDefaultMeetingKey(meetings, now),
    [meetingKey, meetings, now],
  );

  const activeMeetingIndex = useMemo(
    () => meetings.findIndex((m) => m.meeting_key === effectiveMeetingKey),
    [meetings, effectiveMeetingKey],
  );

  // Pre-season testing is listed separately and never numbered as a race,
  // so a 24-race season counts 1-24 (not 1-25 with testing as event 01).
  const raceMeetings = useMemo(() => tyreRaceMeetings(meetings), [meetings]);
  const activeRaceNumber = useMemo(
    () => (effectiveMeetingKey != null ? tyreMeetingRaceNumber(meetings, effectiveMeetingKey) : null),
    [meetings, effectiveMeetingKey],
  );

  useEffect(() => {
    if (!requestedRoundParam || requestedRoundParam === appliedRoundParam || meetings.length === 0) return;
    const targetRound = Number.parseInt(requestedRoundParam, 10);
    if (!Number.isFinite(targetRound)) return;
    const calRace = (calendarQuery.data ?? []).find((r) => r.round === targetRound);
    const byNegativeKey = meetings.find((m) => m.meeting_key === -Math.abs(targetRound));
    const byCalendarMatch = calRace
      ? meetings.find((m) => calendarMatchesMeeting(calRace, m))
      : undefined;
    const match = byCalendarMatch ?? byNegativeKey;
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
  const defaultSessionKey = useMemo(() => tyreDefaultRaceSessionKey(sessions, now), [sessions, now]);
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

  // Finishing classification (winner first). Non-blocking: rows reorder when
  // it arrives, and the default selection/comparison follow until the user picks.
  const classificationQuery = useQuery({
    queryKey: ['tyre', 'classification', sessionKey],
    queryFn: () => fetchClassification(sessionKey as number),
    enabled: sessionKey != null,
    staleTime: 30 * 60 * 1000,
    retry: false,
  });

  const driverRows = useMemo(
    () => buildDriverRows(stintsQuery.data ?? [], driversQuery.data ?? [], classificationQuery.data ?? []),
    [stintsQuery.data, driversQuery.data, classificationQuery.data],
  );

  // Default to the race winner (first in classification order) until the
  // user picks a driver themselves. Derived rather than an effect, so a
  // click that lands while classification is still loading is never
  // overridden by a queued effect afterwards.
  const effectiveSelectedDriverNumber =
    driverTouched && selectedDriverNumber != null && driverRows.some((r) => r.driverNumber === selectedDriverNumber)
      ? selectedDriverNumber
      : driverRows[0]?.driverNumber ?? null;

  const deferredDriverSearch = useDeferredValue(driverSearch);

  const filteredDriverRows = useMemo(() => {
    const q = deferredDriverSearch.trim().toLowerCase();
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
  }, [driverRows, deferredDriverSearch, compoundFilter]);

  const selectedDriverRow = useMemo(() => {
    if (filteredDriverRows.length === 0) return null;
    return (
      filteredDriverRows.find((r) => r.driverNumber === effectiveSelectedDriverNumber) ??
      filteredDriverRows[0] ??
      null
    );
  }, [filteredDriverRows, effectiveSelectedDriverNumber]);

  const timelineMaxLap = useMemo(
    () => driverRows.reduce((acc, r) => Math.max(acc, r.maxLap), 0),
    [driverRows],
  );

  const timelineTicks = useMemo(() => {
    if (timelineMaxLap <= 0) return [] as number[];
    const step = [5, 10, 20, 25, 50].find((n) => timelineMaxLap / n <= 8) ?? 100;
    const ticks: number[] = [];
    for (let lap = step; lap < timelineMaxLap; lap += step) ticks.push(lap);
    ticks.push(timelineMaxLap);
    return ticks;
  }, [timelineMaxLap]);

  const usedCompounds = useMemo(() => {
    const seen = new Set<TyreCompoundKey>();
    for (const row of driverRows) {
      for (const stint of row.stints) {
        if (stint.compoundKey !== 'UNKNOWN') seen.add(stint.compoundKey);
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
        if (stint.compoundKey === 'UNKNOWN') continue;
        const item = byKey.get(stint.compoundKey);
        if (!item) continue;
        item.stints += 1;
        item.laps +=
          stint.lapCount ?? (stint.lapEnd != null ? Math.max(0, stint.lapEnd - stint.lapStart + 1) : 0);
      }
    }
    return stats.filter((item) => item.stints > 0).sort((a, b) => b.laps - a.laps);
  }, [driverRows]);

  const verifiedStintCount = driverRows.reduce(
    (total, row) => total + row.stints.filter((s) => s.compoundKey !== 'UNKNOWN').length,
    0,
  );
  const unconfirmedStintCount = driverRows.reduce(
    (total, row) => total + row.stints.filter((s) => s.compoundKey === 'UNKNOWN').length,
    0,
  );
  const sourceStintCount = stintsQuery.data?.length ?? 0;
  const omittedStintCount = Math.max(unconfirmedStintCount, sourceStintCount - verifiedStintCount);
  const totalVerifiedLaps = compoundStats.reduce((total, item) => total + item.laps, 0);

  useEffect(() => {
    if (meetingKey == null && meetings.length > 0) {
      setMeetingKey(tyreDefaultMeetingKey(meetings, now));
    }
  }, [meetings, meetingKey, now]);

  useEffect(() => {
    if (selectedSessionKey != null && !raceSessions.some((s) => s.session_key === selectedSessionKey)) {
      setSelectedSessionKey(null);
    }
  }, [raceSessions, selectedSessionKey]);


  const handleSelectDriver = (driverNumber: number | null) => {
    setDriverTouched(true);
    setSelectedDriverNumber(driverNumber);
  };

  const changeYear = (next: number) => {
    setYear(next);
    setMeetingKey(null);
    setSelectedSessionKey(null);
    setSelectedDriverNumber(null);
    setDriverTouched(false);
    setExpandedStintKey(null);
    setDriverSearch('');
    setCompoundFilter('ALL');
    setPitSearch('');
  };

  const changeMeeting = (key: number) => {
    setMeetingKey(key);
    setSelectedSessionKey(null);
    setSelectedDriverNumber(null);
    setDriverTouched(false);
    setExpandedStintKey(null);
    setDriverSearch('');
    setCompoundFilter('ALL');
    setPitSearch('');
  };

  const changeSession = (key: number) => {
    setSelectedSessionKey(key);
    setSelectedDriverNumber(null);
    setDriverTouched(false);
    setExpandedStintKey(null);
  };

  const stepMeeting = (delta: -1 | 1) => {
    if (activeMeetingIndex === -1) return;
    const next = meetings[activeMeetingIndex + delta];
    if (next) changeMeeting(next.meeting_key);
  };

  const handleInspectStint = (driverNumber: number, stintKey: string) => {
    setDriverTouched(true);
    setSelectedDriverNumber(driverNumber);
    setExpandedStintKey((prev) => (prev === stintKey && effectiveSelectedDriverNumber === driverNumber ? null : stintKey));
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

  const firstError =
    (meetingsQuery.error as TyreQueryError) ||
    (sessionsQuery.error as TyreQueryError) ||
    (driversQuery.error as TyreQueryError) ||
    (stintsQuery.error as TyreQueryError) ||
    null;

  const activeMeeting = meetings.find((m) => m.meeting_key === effectiveMeetingKey) ?? null;
  // Pirelli allocation nominations are bundled for 2026 only; other seasons
  // show no allocation card rather than reusing another year's compounds.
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
    return calendarQuery.data.find((r) => calendarMatchesMeeting(r, activeMeeting)) ?? null;
  }, [activeMeeting, calendarQuery.data]);

  const isFutureMeeting = activeMeeting?.date_start
    ? new Date(activeMeeting.date_start).getTime() > Date.now()
    : false;

  const officialJolpicaRound = useMemo(() => {
    if (activeCalendarRace) {
      if (activeCalendarRace.status === 'cancelled' || activeCalendarRace.status === 'next' || activeCalendarRace.status === 'upcoming') {
        return null;
      }
      if (typeof activeCalendarRace.officialRound === 'number') return activeCalendarRace.officialRound;
      const officialCount = (calendarQuery.data ?? []).filter(
        (r) => r.round <= activeCalendarRace.round && r.status !== 'cancelled',
      ).length;
      return officialCount > 0 ? officialCount : null;
    }
    if (!isFutureMeeting && activeMeeting && !tyreIsPreSeasonTest(activeMeeting)) {
      const racingMeetings = meetings.filter((m) => !tyreIsPreSeasonTest(m));
      const racingIndex = racingMeetings.findIndex((m) => m.meeting_key === activeMeeting.meeting_key);
      return racingIndex >= 0 ? racingIndex + 1 : null;
    }
    return null;
  }, [activeCalendarRace, calendarQuery.data, isFutureMeeting, activeMeeting, meetings]);

  const shouldFetchPitStops =
    status === 'empty' &&
    !isFutureMeeting &&
    tyreAllocation?.status !== 'cancelled' &&
    officialJolpicaRound != null;

  const pitStopsQuery = useQuery({
    queryKey: ['tyre', 'jolpica-pitstops', year, officialJolpicaRound, activeCalendarRace?.round ?? null, activeCalendarRace?.circuit ?? activeMeeting?.circuit_short_name ?? null],
    queryFn: () =>
      fetchJolpicaPitStops(
        year,
        officialJolpicaRound as number,
        activeCalendarRace?.round ?? null,
        activeCalendarRace?.circuit ?? activeMeeting?.circuit_short_name ?? null,
      ),
    enabled: shouldFetchPitStops,
    staleTime: 15 * 60 * 1000,
  });

  const pitStops = useMemo(() => pitStopsQuery.data ?? [], [pitStopsQuery.data]);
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

  const latestDataMeetingKey = useMemo(() => tyreLatestMeetingWithSource(meetings, now), [meetings, now]);
  const canJumpToLatest = latestDataMeetingKey != null && latestDataMeetingKey !== effectiveMeetingKey;
  const latestDataMeeting = meetings.find((m) => m.meeting_key === latestDataMeetingKey) ?? null;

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

  const animate = !reducedMotion;
  const specLabel =
    tyreAllocation?.status === 'confirmed'
      ? `${tyreAllocation.hard} – ${tyreAllocation.soft}`
      : activeSession?.session_name ?? 'Race Strategy';
  const specDetail =
    driverRows.length > 0
      ? `${driverRows.length} drivers · ${verifiedStintCount} stints`
      : tyreAllocation?.status === 'cancelled'
        ? 'Round cancelled'
        : activeSession
          ? activeSession.session_type ?? 'Session timing'
          : `${year} Grand Prix`;

  return (
    <div
      key={animate ? `tyre-${year}-${introReplayTick}` : 'tyre-static'}
      className="tyre-strategy-page tyre-crimson-stage relative min-w-0 max-w-full space-y-6 overflow-x-clip pb-16"
      data-tyre-animate={animate ? 'true' : 'false'}
    >
      <div aria-hidden="true" className="rc-crimson-aura" />
      {animate && <div aria-hidden="true" className="rc-beam-sweep" />}

      <section className="dx-hero tyre-hero-header rc-rise relative overflow-hidden rounded-2xl border border-[rgba(214,112,122,0.24)] shadow-[0_18px_48px_-24px_rgba(0,0,0,0.85)]" style={{ '--rc-step': 0.2 } as React.CSSProperties}>
        {!heroImgFailed && (
          <img
            src={tyreHeaderImg}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            decoding="async"
            {...({ fetchpriority: 'high' } as React.ImgHTMLAttributes<HTMLImageElement>)}
            onError={() => setHeroImgFailed(true)}
            className="pointer-events-none absolute inset-0 h-full w-full object-cover object-[78%_54%] opacity-60 sm:object-[72%_52%] sm:opacity-75"
          />
        )}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(96deg,rgba(10,9,14,0.96)_0%,rgba(15,10,16,0.82)_44%,rgba(15,10,16,0.32)_74%,rgba(56,12,20,0.52)_100%),linear-gradient(180deg,rgba(10,9,14,0.18)_0%,rgba(10,9,14,0)_42%,rgba(10,9,14,0.72)_100%)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 z-20 h-px bg-gradient-to-r from-transparent via-rose-300/50 to-transparent"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-px bg-gradient-to-r from-transparent via-white/[0.08] to-transparent"
        />
        <div className="relative z-10 flex min-h-[124px] flex-col justify-end p-4 sm:min-h-[150px] sm:p-5">
          <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.22em] text-rose-200/80">
            Pirelli Compound Analysis · {year}
          </p>
          <PageHeader
            title="Tyre Strategy"
            icon={TrendingUp}
            actions={
              <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2.5">
                <div className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-xl border border-white/10 bg-black/50 p-1 backdrop-blur-sm">
                  {YEARS.map((y) => (
                    <button
                      key={y}
                      type="button"
                      onClick={() => changeYear(y)}
                      aria-pressed={year === y}
                      className={clsx(
                        'min-h-11 rounded-lg px-3.5 py-2 font-f1 text-sm font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red sm:px-4',
                        year === y
                          ? 'bg-f1-red text-white shadow-[0_6px_18px_-6px_rgba(225,6,0,0.65)]'
                          : 'text-gray-300 hover:bg-white/[0.07] hover:text-white',
                      )}
                    >
                      {y}
                    </button>
                  ))}
                </div>
                {animate && (
                  <button
                    type="button"
                    onClick={triggerIntroReplay}
                    className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-rose-300/25 bg-black/50 px-3.5 py-2 text-xs font-medium text-gray-200 backdrop-blur-sm transition-colors hover:border-rose-300/45 hover:bg-rose-950/40 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
                  >
                    <RotateCcw className="h-3.5 w-3.5 text-[#FF5A5A]" aria-hidden="true" />
                    Replay intro
                  </button>
                )}
              </div>
            }
          />
        </div>
      </section>

      {openF1LiveLocked && (
        <div
          role="status"
          className="flex min-w-0 items-start gap-2.5 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3.5 py-3 text-xs leading-relaxed text-amber-100"
        >
          <CircleDot className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <p className="min-w-0 break-words">
            A session is currently running and OpenF1 restricts its free historical access until it ends —
            showing bundled and pit-stop data already available. Full stint data appears after the session.
            Live timing is on the Live page; this analysis fills in after sessions.
          </p>
        </div>
      )}

      {meetingsQuery.data?.openF1TimedOut && (
        <div
          role="status"
          className="flex min-w-0 items-start gap-2.5 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3.5 py-3 text-xs leading-relaxed text-amber-100"
        >
          <CircleDot className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <p className="min-w-0 break-words">
            The OpenF1 request timed out, so this list may only show bundled races.{' '}
            <button type="button" onClick={() => void meetingsQuery.refetch()} className="font-bold underline underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-200">
              Retry
            </button>
          </p>
        </div>
      )}

      <p className="rounded-xl border border-white/10 bg-black/20 px-3.5 py-3 text-xs leading-relaxed text-gray-400">
        <strong className="text-gray-200">Why {FIRST_TYRE_YEAR}–{YEARS[0]} here, when the rest of the dashboard covers 2021–{YEARS[0]}?</strong>{' '}
        Tyre stints and lap telemetry come from OpenF1&apos;s historical archive, which starts in {FIRST_TYRE_YEAR}.
        Earlier seasons have results and standings from Jolpica and bundled snapshots, but no free
        stint/telemetry source — so they are not shown here rather than guessed. Finished races are
        served from bundled snapshots in this site first; OpenF1 is only used for races not bundled yet.
        {selectedSeason < FIRST_TYRE_YEAR ? ` You selected ${selectedSeason} elsewhere, so this page starts at ${FIRST_TYRE_YEAR}.` : ''}
      </p>

      {/* Quick Race Selector */}
      <section className="tyre-event-selector tyre-race-control-panel rc-rise min-w-0 overflow-hidden rounded-2xl border p-4 shadow-lg sm:p-5" style={{ '--rc-step': 0.6 } as React.CSSProperties}>
        <div className="space-y-4">
          <div className="min-w-0">
            <div className="mb-3 flex min-w-0 flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-f1-red/15 text-f1-redText">
                  <Flag className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs uppercase tracking-[0.2em] text-f1-redText">Race selector</p>
                  <h2 className="truncate font-f1 text-base font-bold text-white">Choose a Grand Prix</h2>
                </div>
              </div>
              {meetings.length > 0 && activeMeetingIndex >= 0 && (
                <span className="shrink-0 font-mono text-xs text-gray-400 tabular-nums">
                  {activeRaceNumber != null
                    ? `Race ${activeRaceNumber} / ${raceMeetings.length}`
                    : 'Pre-season testing · not a race'}
                </span>
              )}
            </div>

            <label htmlFor="tyre-meeting-select" className="mb-2 block text-xs font-semibold text-gray-400">
              Season {year} · Grand Prix
            </label>
            <div className="flex min-w-0 items-center gap-2">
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
                className="h-11 w-full min-w-0 max-w-full flex-1 truncate rounded-xl border border-gray-700 bg-surface px-3 text-sm font-semibold text-white outline-none transition focus:border-f1-red focus:ring-2 focus:ring-f1-red/20 disabled:opacity-50 sm:px-4"
              >
                {meetings.length === 0 && (
                  <option value="">
                    {meetingsQuery.isLoading || meetingsQuery.isFetching
                      ? `Loading ${year} events…`
                      : 'No events available'}
                  </option>
                )}
                {meetings.map((m) => {
                  const raceNumber = tyreMeetingRaceNumber(meetings, m.meeting_key);
                  const prefix = raceNumber != null ? String(raceNumber).padStart(2, '0') : 'TEST';
                  const suffix = raceNumber == null ? ' · pre-season testing (not a race)' : '';
                  return (
                    <option key={m.meeting_key} value={m.meeting_key}>
                      {prefix} · {m.meeting_name ?? m.meeting_official_name ?? m.country_name ?? `Meeting ${m.meeting_key}`} ({formatSessionDate(m.date_start)}){suffix}
                    </option>
                  );
                })}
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

          {/* 3-card Event Meta Row using clean tonal surfaces instead of heavy nested borders */}
          <div className="rc-split-grid">
            <div className="rc-split-card rc-rise min-w-0 rounded-xl bg-white/[0.035] p-3.5" style={{ '--rc-step': 0.9 } as React.CSSProperties}>
              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Location</p>
              <p className="mt-1.5 truncate text-sm font-semibold text-white" title={activeMeeting?.location ?? ''}>
                {activeMeeting?.location ?? '—'}
              </p>
            </div>
            <div className="rc-split-card rc-rise min-w-0 rounded-xl bg-white/[0.035] p-3.5" style={{ '--rc-step': 1.15 } as React.CSSProperties}>
              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Country</p>
              <div className="mt-1.5 flex min-w-0 items-center gap-2">
                <FlagImage country={activeMeeting?.country_name} decorative className="h-3.5 w-5 shrink-0 rounded-[2px] object-cover" />
                <p className="truncate text-sm font-semibold text-white" title={activeMeeting?.country_name ?? ''}>
                  {activeMeeting?.country_name ?? '—'}
                </p>
              </div>
            </div>

            <div className="rc-split-gap-slot">
              <div className="rc-split-focal-card flex h-full min-w-0 flex-col justify-between rounded-xl p-3.5">
                <p className="truncate text-[11px] font-bold uppercase tracking-[0.16em] text-rose-100/95">
                  {tyreAllocation?.status === 'confirmed' ? 'Compound Range' : 'Session Spec'}
                </p>
                <p className="mt-1 truncate font-f1 text-sm font-black text-white tabular-nums sm:text-base">
                  {specLabel}
                </p>
                <p className="mt-0.5 truncate text-[11px] text-rose-100/85 tabular-nums">
                  {specDetail}
                </p>
              </div>
            </div>

            <div className="rc-split-card rc-split-card-third rc-rise min-w-0 rounded-xl bg-white/[0.035] p-3.5" style={{ '--rc-step': 1.4 } as React.CSSProperties}>
              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Weekend date</p>
              <p className="mt-1.5 truncate text-sm font-semibold text-white tabular-nums">
                {formatSessionDate(activeMeeting?.date_start ?? null)}
              </p>
            </div>
          </div>
        </div>

        {activeSession && (
          <div className="tyre-selected-session mt-4 flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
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
                      'min-h-11 rounded-lg border px-3 py-1.5 text-xs font-semibold uppercase tracking-wide transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red',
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

      {year === 2026 && tyreAllocation && <CurrentTyreAllocationCard allocation={tyreAllocation} />}

      {year === 2026 && (
        <SeasonAllocationsDrawer
          activeAllocationId={tyreAllocation?.id}
          tierFilter={allocationTierFilter}
          onTierFilterChange={setAllocationTierFilter}
          allocations={filteredAllocations2026}
          onSelectAllocation={jumpToAllocation}
        />
      )}

      {(status === 'loading' || status === 'error') && (
        <section className="rounded-xl border border-white/10 bg-[#120e14]/75 p-6 sm:p-8">
          {status === 'loading' && <TableSkeleton rows={8} message="Loading tyre strategy data..." />}
          {status === 'error' && (
            <ErrorState
              title="Could not load tyre data"
              message={`${firstError?.message ?? 'Request failed'}${firstError?.status ? ` (HTTP ${firstError.status})` : ''}`}
              onRetry={retryAll}
              className="mx-auto max-w-md"
            />
          )}
        </section>
      )}

      {status === 'empty' && (
        <>
          {shouldFetchPitStops && pitStopsQuery.isLoading && (
            <section className="rounded-xl border border-white/10 bg-[#120e14]/75 p-6 sm:p-8">
              <TableSkeleton rows={6} message="Loading pit-stop timing..." />
            </section>
          )}

          {shouldFetchPitStops && pitStopsQuery.isError && (
            <section className="rounded-xl border border-gray-700/50 bg-muted/40 p-6 text-center sm:p-10">
              <ErrorState
                title="Could not load pit-stop timing"
                message={pitStopsQuery.error instanceof Error ? pitStopsQuery.error.message : 'Pit-stop request failed'}
                onRetry={() => void pitStopsQuery.refetch()}
                className="mx-auto max-w-md"
              />
            </section>
          )}

          {shouldFetchPitStops && !pitStopsQuery.isLoading && !pitStopsQuery.isError && pitStops.length > 0 && (
            <PitStopFallbackSection
              meetingName={activeMeeting?.meeting_name}
              year={year}
              tyreAllocation={tyreAllocation}
              pitStops={filteredPitStops}
              totalPitStopsCount={totalPitStopsCount}
              fastestPitStop={fastestPitStop}
              pitSearch={pitSearch}
              onPitSearchChange={setPitSearch}
            />
          )}

          {(!shouldFetchPitStops || (!pitStopsQuery.isLoading && !pitStopsQuery.isError && pitStops.length === 0)) && (
            <section aria-live="polite">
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
                      : 'No stint or pit-stop data available for this session yet.'
                }
                className="mx-auto max-w-xl"
                action={
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {canJumpToLatest && latestDataMeeting && (
                      <button
                        type="button"
                        onClick={() => changeMeeting(latestDataMeeting.meeting_key)}
                        className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-f1-red px-4 text-sm font-bold text-white transition hover:bg-red-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                      >
                        <Flag className="h-4 w-4" aria-hidden="true" />
                        Latest race with data: {latestDataMeeting.meeting_name ?? 'Grand Prix'}
                      </button>
                    )}
                    {activeMeetingIndex > 0 && (
                      <button
                        type="button"
                        onClick={() => stepMeeting(-1)}
                        className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-gray-600/70 px-4 text-sm font-semibold text-gray-200 transition hover:bg-white/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
                      >
                        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                        Previous Grand Prix
                      </button>
                    )}
                  </div>
                }
              />
            </section>
          )}
        </>
      )}

      {status === 'ready' && (
        <CompoundSummarySection
          compoundStats={compoundStats}
          totalVerifiedLaps={totalVerifiedLaps}
          verifiedStintCount={verifiedStintCount}
          omittedStintCount={omittedStintCount}
          compoundFilter={compoundFilter}
          onCompoundFilterChange={setCompoundFilter}
        />
      )}

      {status === 'ready' && timelineMaxLap > 0 && (
        <DriverStintTimelineSection
          meetingTitle={activeMeeting?.meeting_official_name ?? activeMeeting?.meeting_name ?? 'Race'}
          filteredDriverRows={filteredDriverRows}
          timelineMaxLap={timelineMaxLap}
          timelineTicks={timelineTicks}
          driverSearch={driverSearch}
          onDriverSearchChange={setDriverSearch}
          compoundFilter={compoundFilter}
          onCompoundFilterChange={setCompoundFilter}
          compoundLegend={compoundLegend}
          selectedDriverNumber={effectiveSelectedDriverNumber}
          onSelectDriver={handleSelectDriver}
          expandedStintKey={expandedStintKey}
          onInspectStint={handleInspectStint}
        />
      )}

      {status === 'ready' && filteredDriverRows.length > 1 && (
        <DriverStrategyComparison
          // Remount once classification arrives so the default pair becomes
          // winner vs runner-up instead of whoever sorted first before it loaded.
          key={`${sessionKey ?? 'none'}-${classificationQuery.isSuccess ? 'classified' : 'pending'}`}
          meetingTitle={activeMeeting?.meeting_official_name ?? activeMeeting?.meeting_name ?? 'Race'}
          driverRows={filteredDriverRows}
        />
      )}

      {status === 'ready' && sessionKey != null && (
        <RacePaceSection
          key={sessionKey}
          sessionKey={sessionKey}
          meetingTitle={activeMeeting?.meeting_official_name ?? activeMeeting?.meeting_name ?? 'Race'}
          driverRows={driverRows}
          stints={stintsQuery.data ?? []}
        />
      )}

      {status === 'ready' && selectedDriverRow && (
        <SelectedDriverStintsCard
          driver={selectedDriverRow}
          expandedStintKey={expandedStintKey}
          onToggleStint={setExpandedStintKey}
        />
      )}
    </div>
  );
}
