import React, { lazy, Suspense, useState, useEffect, useCallback, useDeferredValue, useMemo, useRef } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PageHeader } from '@/components/ui/PageHeader';
import { ErrorState } from '@/components/ui/ErrorState';
import { Skeleton, StandingsSkeleton } from '@/components/ui/Skeleton';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Trophy, Award, TrendingUp, Car, Zap, ChevronRight, Medal, Search, X, Crown } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAppStore } from '@/hooks/useAppStore';
import { useSeasonBundle } from '@/lib/seasonData';
import { buildDriverProfilePath, buildTeamProfilePath } from '@/lib/profiles';
import { getTeamColor, getTeamTextColor } from '@/lib/teamColors';
import { ExportCsvButton, CsvAttributionNote } from '@/components/ui/ExportCsvButton';
import { buildCsvFilename, exportToCsv, JOLPICA_CSV_ATTRIBUTION } from '@/lib/csvExport';
import { Podium, type PodiumEntry } from '@/components/standings/Podium';
import { BarChartRace } from '@/components/standings/BarChartRace';
import type { ResultsFile } from '@/lib/teammates';

const TeammateBattle = lazy(() => import('@/components/standings/TeammateBattle').then((m) => ({ default: m.TeammateBattle })));
const ConstructorComparison = lazy(() => import('@/components/standings/ConstructorComparison').then((m) => ({ default: m.ConstructorComparison })));
const DriverComparison = lazy(() => import('@/components/standings/DriverComparison').then((m) => ({ default: m.DriverComparison })));
const PointsProgressionChart = lazy(() => import('@/components/standings/PointsProgressionChart').then((m) => ({ default: m.PointsProgressionChart })));
import { ConstructorChampionBanner } from '@/components/standings/ConstructorChampionBanner';
import { computeConstructorTitle } from '@/lib/constructorTitle';
import { revealProps } from '@/lib/reveal';
import { ChampionHero } from '@/components/standings/ChampionHero';
import { computeTitleFight } from '@/components/dashboard/TitleFightCard';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { DriverAvatar } from '@/components/ui/DriverAvatar';
import { StandingsEntranceHero } from '@/components/standings/StandingsEntranceHero';
import { findClinchRound } from '@/lib/titleClinch';
import { isReducedMotionActive, subscribeReducedMotion } from '@/lib/motionPrefs';
import { leaderGapLabel, seasonDriverNumber } from '@/lib/points';

interface Constructor {
  position: number;
  name: string;
  shortName: string;
  carName: string | null;
  engine: string | null;
  powerUnit: string | null;
  drivers: string[];
  points: number;
  wins: number | null;
  podiums: number | null;
  gap: number | null;
  updates: string[];
}

// A column that the season table does not carry is shown as an em dash rather than guessed at.
// Returns null when no entry has a value, so the summary cards can say so instead of rendering NaN.
function leaderBy<T>(rows: T[], pick: (row: T) => number | null): { row: T; value: number } | null {
  let best: { row: T; value: number } | null = null;
  for (const row of rows) {
    const value = pick(row);
    if (value === null || value === undefined) continue;
    if (!best || value > best.value) best = { row, value };
  }
  return best;
}

export function Standings() {
  const selectedSeason = useAppStore((s) => s.selectedSeason);
  const introReplayTick = useAppStore((s) => s.introReplayTick);
  const seasonQuery = useSeasonBundle(selectedSeason);
  const data = seasonQuery.data?.standings ?? null;
  const loading = seasonQuery.isLoading;
  const loadStandings = () => {
    void seasonQuery.refetch();
  };
  const [selectedConstructor, setSelectedConstructor] = useState<Constructor | null>(null);
  const [driverSearch, setDriverSearch] = useState('');
  const deferredDriverSearch = useDeferredValue(driverSearch);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => isReducedMotionActive());

  useEffect(() => {
    setReducedMotion(isReducedMotionActive());
    return subscribeReducedMotion(setReducedMotion);
  }, []);

  useEffect(() => {
    setSelectedConstructor(null);
  }, [selectedSeason]);
  const resultsData = (seasonQuery.data?.results ?? null) as unknown as ResultsFile | null;
  const rawResults = seasonQuery.data?.results ?? null;
  const calendarData = seasonQuery.data?.calendar ?? null;
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = ['drivers', 'constructors', 'teammates', 'comparison', 'constructor-comparison'].includes(searchParams.get('tab') ?? '') ? (searchParams.get('tab') as string) : 'drivers';
  const searchRef = useRef<HTMLInputElement | null>(null);
  const changeTab = useCallback((value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value === 'drivers') {
      next.delete('tab');
    } else {
      next.set('tab', value);
    }
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  // UX: "/" jumps to the driver search, like most data tables.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      if (!searchRef.current) return;
      e.preventDefault();
      searchRef.current.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const reserveDrivers = useMemo(() => {
    if (!data || !resultsData?.races) return [];
    const permanent = new Set(data.drivers.map((d) => d.code));
    const map = new Map<string, { code: string; name: string; team: string; points: number; starts: number; bestPos: number | null }>();
    for (const race of Object.values(resultsData.races)) {
      for (const row of race.results) {
        if (permanent.has(row.code)) continue;
        const entry = map.get(row.code) ?? {
          code: row.code,
          name: row.driver,
          team: row.team,
          points: 0,
          starts: 0,
          bestPos: null,
        };
        entry.points += row.points ?? 0;
        if (row.status !== 'DNS') entry.starts += 1;
        if (row.pos != null && (entry.bestPos === null || row.pos < entry.bestPos)) {
          entry.bestPos = row.pos;
        }
        map.set(row.code, entry);
      }
      for (const row of race.sprint ?? []) {
        if (permanent.has(row.code)) continue;
        const entry = map.get(row.code) ?? {
          code: row.code,
          name: row.driver,
          team: row.team,
          points: 0,
          starts: 0,
          bestPos: null,
        };
        entry.points += row.points ?? 0;
        map.set(row.code, entry);
      }
    }
    return [...map.values()].sort((a, b) => b.points - a.points || (a.bestPos ?? 99) - (b.bestPos ?? 99));
  }, [data, resultsData]);

  if (!loading && !data) {
    return (
      <div className="space-y-6">
        <PageHeader title={`${selectedSeason} Championship Standings`} icon={Trophy} />
        <ErrorState
          title="Could not load standings"
          message={`The ${selectedSeason} standings data is unavailable right now.`}
          onRetry={loadStandings}
        />
      </div>
    );
  }

  if (loading || !data) {
    return <StandingsSkeleton message={`Loading ${selectedSeason} standings...`} />;
  }

  const title = calendarData ? computeTitleFight(data.drivers, calendarData.races) : null;
  const champion = title?.clinched ? title.leader : null;
  const clinchInfo = champion && resultsData && calendarData ? findClinchRound(Object.values(resultsData.races), calendarData.races) : null;
  const clinchRound = clinchInfo?.round ?? null;
  const cancelledRounds = (calendarData?.races ?? []).filter((r) => r.status === 'cancelled').map((r) => r.round);
  const ctorTitle = calendarData ? computeConstructorTitle(data.constructors, calendarData.races) : null;
  const ctorChampion = ctorTitle?.clinched ? ctorTitle.leader : null;
  const mostWins = leaderBy(data.drivers, (d) => d.wins);
  const mostPodiums = leaderBy(data.drivers, (d) => d.podiums);
  const mostTeamWins = leaderBy(data.constructors, (c) => c.wins);

  const searchQuery = deferredDriverSearch.trim().toLowerCase();
  const driversHaveWins = data.drivers.some((d) => d.wins != null);
  const driversHavePodiums = data.drivers.some((d) => d.podiums != null);
  const filteredDrivers = searchQuery
    ? data.drivers.filter((d) =>
        d.name.toLowerCase().includes(searchQuery) ||
        d.team.toLowerCase().includes(searchQuery) ||
        d.code.toLowerCase().includes(searchQuery)
      )
    : data.drivers;

  const filteredReserves = searchQuery
    ? reserveDrivers.filter((d) =>
        d.name.toLowerCase().includes(searchQuery) ||
        d.team.toLowerCase().includes(searchQuery) ||
        d.code.toLowerCase().includes(searchQuery)
      )
    : reserveDrivers;

  const maxDriverPoints = Math.max(0, ...data.drivers.map((driver) => driver.points));
  const maxConstructorPoints = Math.max(0, ...data.constructors.map((team) => team.points));

  const driverPodium: PodiumEntry[] = data.drivers.slice(0, 3).map((d) => ({
    key: d.code,
    position: d.position,
    name: d.name,
    sub: d.team,
    points: d.points,
    color: getTeamColor(d.team),
    textColor: getTeamTextColor(d.team),
    ghost: d.code,
  }));
  const constructorPodium: PodiumEntry[] = data.constructors.slice(0, 3).map((c) => ({
    key: c.shortName,
    position: c.position,
    name: c.shortName,
    sub: c.drivers.join(' · '),
    points: c.points,
    color: getTeamColor(c.shortName),
    textColor: getTeamTextColor(c.shortName),
    ghost: c.shortName.slice(0, 3).toUpperCase(),
  }));

  const openConstructorDialog = (ctor: Constructor) => {
    setSelectedConstructor(ctor);
  };

  const leadDriver = data.drivers[0] ?? null;
  const animate = !reducedMotion;

  return (
    <div
      className="standings-page standings-crimson-stage space-y-4 pb-10 lg:pb-16"
      data-standings-animate={animate ? 'true' : 'false'}
    >
      <StandingsEntranceHero
        season={data.season}
        leadDriver={leadDriver}
        isChampion={Boolean(champion)}
        topDrivers={data.drivers.slice(0, 3)}
        leadConstructor={
          data.constructors[0]
            ? {
                name: data.constructors[0].shortName,
                points: data.constructors[0].points,
                gapToSecond: data.constructors[1]?.gap ?? null,
                isChampion: Boolean(ctorChampion),
              }
            : null
        }
        rounds={
          calendarData
            ? {
                completed: calendarData.races.filter(
                  (r) => r.status !== 'cancelled' && r.status !== 'upcoming' && r.status !== 'next',
                ).length,
                total: calendarData.races.filter((r) => r.status !== 'cancelled').length,
                scheduled: calendarData.races.length,
                cancelled: calendarData.races.filter((r) => r.status === 'cancelled').length,
                finalRound: Math.max(...calendarData.races.map((r) => r.round)),
              }
            : null
        }
        activeTab={tab}
        onSelectTab={changeTab}
        replayTick={introReplayTick}
      />

      {seasonQuery.data?.partial && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-300/30 bg-sky-950/30 px-4 py-3 text-sm text-sky-100">
          <span>Showing core {selectedSeason} standings — some race details are still loading from the free data source.</span>
          <button type="button" onClick={loadStandings} className="inline-flex min-h-[40px] items-center rounded-lg border border-sky-200/40 px-3 py-1.5 text-xs font-bold text-sky-50 transition-colors hover:bg-sky-200/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-200">Load full data</button>
        </div>
      )}

      {seasonQuery.error && data && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300/30 bg-amber-950/30 px-4 py-3 text-sm text-amber-100">
          <span>Showing the last loaded {selectedSeason} standings — refreshing failed.</span>
          <button
            type="button"
            onClick={loadStandings}
            className="inline-flex min-h-[40px] items-center rounded-lg border border-amber-200/40 px-3 py-1.5 text-xs font-bold text-amber-50 transition-colors hover:bg-amber-200/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-200"
          >
            Retry
          </button>
        </div>
      )}


      <Tabs value={tab} onValueChange={changeTab} className="standings-tabs w-full">
        {/* Mobile: even 6-column grid — three standings tabs on row one
            (2 cols each), the two comparison tabs on row two (3 cols each),
            so nothing wraps unevenly or truncates. Desktop keeps the
            original single inline row. */}
        <TabsList aria-label="Standings sections" className="standings-card-rise grid h-auto w-full grid-cols-6 items-stretch gap-1 border border-[rgba(214,112,122,0.2)] bg-[#110d14]/90 lg:inline-flex lg:w-auto lg:flex-wrap lg:items-center lg:justify-start" style={{ '--st-step': 0.5 } as React.CSSProperties}>
          <TabsTrigger value="drivers" className="col-span-2 min-h-[44px] w-full min-w-0 px-1 text-[11px] leading-tight sm:text-sm lg:w-auto lg:shrink-0 lg:px-3 data-[state=active]:bg-f1-red data-[state=active]:text-white">
            Drivers
          </TabsTrigger>
          <TabsTrigger value="constructors" className="col-span-2 min-h-[44px] w-full min-w-0 px-1 text-[11px] leading-tight sm:text-sm lg:w-auto lg:shrink-0 lg:px-3 data-[state=active]:bg-f1-red data-[state=active]:text-white">
            Constructors
          </TabsTrigger>
          <TabsTrigger value="teammates" className="col-span-2 min-h-[44px] w-full min-w-0 px-1 text-[11px] leading-tight sm:text-sm lg:w-auto lg:shrink-0 lg:px-3 data-[state=active]:bg-f1-red data-[state=active]:text-white">
            Teammates
          </TabsTrigger>
          <TabsTrigger value="comparison" className="col-span-3 min-h-[44px] w-full min-w-0 px-1 text-[11px] leading-tight sm:text-sm lg:w-auto lg:shrink-0 lg:px-3 data-[state=active]:bg-f1-red data-[state=active]:text-white">
            Driver Comparison
          </TabsTrigger>
          <TabsTrigger value="constructor-comparison" className="col-span-3 min-h-[44px] w-full min-w-0 px-1 text-[11px] leading-tight sm:text-sm lg:w-auto lg:shrink-0 lg:px-3 data-[state=active]:bg-f1-red data-[state=active]:text-white">
            Team Comparison
          </TabsTrigger>
        </TabsList>

        {/* DRIVERS STANDINGS */}
        <TabsContent value="drivers" key={animate ? `drivers-${introReplayTick}` : 'drivers-static'} className="mt-4">
          {champion ? (
            <ChampionHero drivers={data.drivers} races={calendarData?.races ?? []} results={resultsData} season={data.season} />
          ) : null}
          <Podium title="Drivers' championship podium" entries={driverPodium} className="my-6" leaderLabel="P1" />
          <Card className="standings-card-rise" style={{ '--st-step': 1.8 } as React.CSSProperties}>
            <CardContent className="p-0">
              <div className="border-b border-[rgba(214,112,122,0.16)] p-4">
                <label htmlFor="driver-search" className="sr-only">Search drivers</label>
                <div className="relative max-w-md">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                  <input
                    id="driver-search"
                    ref={searchRef}
                    type="text"
                    inputMode="search"
                    autoComplete="off"
                    placeholder="Search driver, team or code…  ( / )"
                    onKeyDown={(e) => { if (e.key === 'Escape' && driverSearch) { e.preventDefault(); setDriverSearch(''); } }}
                    value={driverSearch}
                    onChange={(e) => setDriverSearch(e.target.value)}
                    className="h-10 w-full rounded-lg border border-gray-700 bg-surface pl-9 pr-9 text-sm text-white placeholder:text-gray-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
                  />
                  {driverSearch && (
                    <button
                      type="button"
                      onClick={() => setDriverSearch('')}
                      aria-label="Clear driver search"
                      className="absolute right-1 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-gray-400 transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <p className="text-xs text-gray-400" role="status" aria-live="polite">
                      {driverSearch.trim() ? `${filteredDrivers.length} of ${data.drivers.length} drivers` : `${data.drivers.length} drivers`}
                    </p>
                    <CsvAttributionNote />
                  </div>
                  <ExportCsvButton
                    ariaLabel={`Export ${data.season} driver standings as CSV`}
                    disabled={filteredDrivers.length === 0}
                    onClick={() => {
                      const headers = [
                        'Position',
                        'Code',
                        'Driver',
                        'Team',
                        'Points',
                        ...(driversHaveWins ? ['Wins'] : []),
                        ...(driversHavePodiums ? ['Podiums'] : []),
                        'Gap',
                      ];
                      const rows = filteredDrivers.map((d) => [
                        d.position,
                        d.code,
                        d.name,
                        d.team,
                        d.points,
                        ...(driversHaveWins ? [d.wins ?? ''] : []),
                        ...(driversHavePodiums ? [d.podiums ?? ''] : []),
                        d.gap ?? '',
                      ]);
                      exportToCsv(
                        buildCsvFilename({
                          season: data.season,
                          dataset: 'driver-standings',
                          qualifier: driverSearch.trim() ? 'filtered' : undefined,
                        }),
                        { headers, rows, attribution: JOLPICA_CSV_ATTRIBUTION },
                      );
                    }}
                  />
                </div>
              </div>
              <div className="hidden sm:block overflow-x-auto max-h-[70vh]">
                <table className="w-full text-sm">
                  <thead className="bg-[#151018]/95 backdrop-blur-sm text-gray-300 text-xs uppercase sticky top-0 z-10 border-b border-white/10">
                    <tr>
                      <th className="py-3 px-4 text-center font-bold">Position</th>
                      <th className="py-3 px-4 text-left font-bold">Driver</th>
                      <th className="py-3 px-4 text-left font-bold hidden md:table-cell">Team</th>
                      <th className="py-3 px-4 text-center font-bold tabular-nums">Points</th>
                      {driversHaveWins && (
                        <th className="py-3 px-4 text-center font-bold tabular-nums hidden sm:table-cell">Wins</th>
                      )}
                      {driversHavePodiums && (
                        <th className="py-3 px-4 text-center font-bold tabular-nums hidden lg:table-cell">Podium finishes</th>
                      )}
                      <th className="py-3 px-4 text-center font-bold tabular-nums hidden sm:table-cell">Gap</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-800/60">
                    {filteredDrivers.map((driver) => {
                      const isTop3 = driver.position <= 3;
                      const isLeader = driver.position === 1;

                      const driverNumber = seasonDriverNumber(data.season, driver.code, driver.driverNumber);
                      return (
                        <tr
                          key={`${data.season}-${driver.code}`}
                          className={`standings-table-row team-row-bar hover:bg-white/[0.04] transition-colors ${
                            isLeader
                              ? champion ? 'champ-row' : 'bg-amber-500/[0.07]'
                              : driver.position === 2
                                ? 'bg-slate-300/[0.03]'
                                : driver.position === 3
                                  ? 'bg-amber-700/[0.04]'
                                  : ''
                          }`}
                          style={{ '--team-color': getTeamColor(driver.team) } as React.CSSProperties}
                        >
                          <td className="py-3 px-4 text-center">
                            <div className="flex items-center justify-center">
                              {isTop3 ? (
                                <span className="dx-pos dx-pos-round" data-p={driver.position}>
                                  {isLeader && champion ? <Crown className="h-3.5 w-3.5" aria-label="Champion" /> : driver.position}
                                </span>
                              ) : (
                                <span className="text-gray-400 font-mono text-sm tabular-nums">{driver.position}</span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2">
                              <DriverAvatar code={driver.code} name={driver.name} team={driver.team} size={36} season={data.season} />
                              <span className="px-2 py-0.5 rounded text-xs font-bold bg-surface text-gray-300 border border-gray-700 font-mono tabular-nums" title={driverNumber != null ? `${driver.name} raced with #${driverNumber} in ${data.season}` : driver.code}>
                                {driverNumber != null ? `#${driverNumber}` : driver.code}
                              </span>
                              <TeamLogo team={driver.team} size={20} className="hidden sm:inline-flex" />
                              <div>
                                <p className="flex items-center gap-1.5 font-bold text-white text-sm">
                                  <Link
                                    to={buildDriverProfilePath(driver.code, data.season)}
                                    className="hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                                  >
                                    {driver.name}
                                  </Link>
                                </p>
                                <p className="text-xs text-gray-400 md:hidden">
                                  <Link
                                    to={buildTeamProfilePath(driver.team, data.season)}
                                    className="hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                                  >
                                    {driver.team}
                                  </Link>
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4 hidden md:table-cell">
                            <Link
                              to={buildTeamProfilePath(driver.team, data.season)}
                              className="text-xs hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                              style={{ color: getTeamTextColor(driver.team) }}
                            >
                              {driver.team}
                            </Link>
                          </td>
                          <td className="min-w-[104px] py-3 px-4 text-center">
                            <span
                              className={`mo-num font-black text-base tabular-nums ${isLeader ? 'text-amber-400' : 'text-white'}`}
                              aria-label={`${driver.name}: ${driver.points} points`}
                              data-points-for={driver.code}
                            >
                              {driver.points}
                              <span className="ml-1 text-[11px] font-semibold uppercase text-gray-400">pts</span>
                            </span>
                            <div
                              className="mx-auto mt-1.5 h-1.5 w-full max-w-[88px] overflow-hidden rounded-full bg-gray-700/70"
                              role="progressbar"
                              aria-label={`Points relative to championship leader: ${driver.name}`}
                              aria-valuemin={0}
                              aria-valuemax={maxDriverPoints}
                              aria-valuenow={driver.points}
                            >
                              <div
                                className="h-full rounded-full transition-[width] duration-500"
                                style={{
                                  width: `${maxDriverPoints > 0 ? (driver.points / maxDriverPoints) * 100 : 0}%`,
                                  backgroundColor: getTeamColor(driver.team),
                                }}
                              />
                            </div>
                          </td>
                          {driversHaveWins && (
                            <td className="py-3 px-4 text-center hidden sm:table-cell">
                              <span className="text-gray-300 font-medium tabular-nums">{driver.wins ?? '—'}</span>
                            </td>
                          )}
                          {driversHavePodiums && (
                            <td className="py-3 px-4 text-center hidden lg:table-cell">
                              <span className="text-gray-400 tabular-nums">{driver.podiums ?? '—'}</span>
                            </td>
                          )}
                          <td className="py-3 px-4 text-center hidden sm:table-cell">
                            {driver.gap === null ? (
                              <span className="text-gray-400 text-xs">—</span>
                            ) : driver.gap === 0 ? (
                              <span className="text-amber-400 text-xs font-bold">{driver.position === 1 ? 'Leader' : 'Level'}</span>
                            ) : (
                              <span className="text-gray-400 text-xs font-mono tabular-nums">-{driver.gap}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {filteredDrivers.length === 0 && (
                      <tr>
                        <td colSpan={5 + (driversHaveWins ? 1 : 0) + (driversHavePodiums ? 1 : 0)} className="px-4 py-6 text-center text-sm text-gray-400">
                          No drivers match “{driverSearch}”.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div className="standings-mobile-list divide-y divide-white/[0.08] sm:hidden">
                {filteredDrivers.map((driver) => {
                  const isLeader = driver.position === 1;
                  const isTop3 = driver.position <= 3;
                  const driverNumber = seasonDriverNumber(data.season, driver.code, driver.driverNumber);
                  return (
                    <article key={`${data.season}-${driver.code}`} className={"standings-mobile-card team-row-bar px-3.5 py-3 " + (isLeader ? "bg-amber-950/20 " : "")} style={{ "--team-color": getTeamColor(driver.team) } as React.CSSProperties}>
                      <div className="flex min-w-0 items-center gap-3">
                        <span className={"flex h-8 w-8 shrink-0 items-center justify-center rounded-full font-mono text-xs font-black tabular-nums " + (isTop3 ? "bg-white/10 text-white" : "text-gray-400")}>
                          {isLeader && champion ? <Crown className="h-3.5 w-3.5" aria-label="Champion" /> : driver.position}
                        </span>
                        <DriverAvatar code={driver.code} name={driver.name} team={driver.team} size={38} season={data.season} />
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                            <Link
                              to={buildDriverProfilePath(driver.code, data.season)}
                              className="truncate text-sm font-bold text-white hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                            >
                              {driver.name}
                            </Link>
                          </div>
                          <p className="truncate text-xs text-gray-400">
                            <Link
                              to={buildTeamProfilePath(driver.team, data.season)}
                              className="hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                            >
                              {driver.team}
                            </Link>
                            {' · '}{driverNumber != null ? `#${driverNumber}` : driver.code}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <strong className={"mo-num text-lg font-black tabular-nums " + (isLeader ? "text-amber-400" : "text-white")} aria-label={`${driver.name}: ${driver.points} points`} data-points-for={driver.code}>{driver.points}</strong>
                          <span className="ml-1 text-[11px] font-semibold uppercase text-gray-400">pts</span>
                        </div>
                      </div>
                      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-gray-800" role="progressbar" aria-label={"Points relative to championship leader: " + driver.name} aria-valuemin={0} aria-valuemax={maxDriverPoints} aria-valuenow={driver.points}>
                        <div className="h-full rounded-full" style={{ width: (maxDriverPoints > 0 ? (driver.points / maxDriverPoints) * 100 : 0) + "%", backgroundColor: getTeamColor(driver.team) }} />
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-gray-400">
                        {driversHaveWins && <span>{driver.wins ?? "—"} wins</span>}
                        {driversHavePodiums && <span>{driver.podiums ?? "—"} podiums</span>}
                        <span className="ml-auto tabular-nums">{driver.gap === null ? "—" : driver.gap === 0 ? (driver.position === 1 ? "Leader" : "Level") : "−" + driver.gap + " pts"}</span>
                      </div>
                    </article>
                  );
                })}
                {filteredDrivers.length === 0 && <p className="px-2 py-6 text-center text-sm text-gray-400">No drivers match “{driverSearch}”.</p>}
              </div>
            </CardContent>
          </Card>

          {filteredReserves.length > 0 && (
            <Card className="mt-4">
              <CardContent className="p-4">
                <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-sm font-bold text-white">Reserve &amp; substitute appearances</h3>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {filteredReserves.map((driver) => (
                    <div
                      key={driver.code}
                      className="flex items-center gap-3 rounded-xl border border-white/10 bg-surface/60 px-3.5 py-2.5"
                    >
                      <DriverAvatar code={driver.code} name={driver.name} team={driver.team} size={34} season={data.season} />
                      <div className="min-w-0 flex-1">
                        <Link
                          to={buildDriverProfilePath(driver.code, data.season)}
                          className="block truncate text-sm font-bold text-white hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                        >
                          {driver.name}
                        </Link>
                        <p className="truncate text-xs text-gray-400">
                          <Link
                            to={buildTeamProfilePath(driver.team, data.season)}
                            className="hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                            style={{ color: getTeamTextColor(driver.team) }}
                          >
                            {driver.team}
                          </Link>
                          {' · '}
                          <span className="tabular-nums">
                            {driver.starts} {driver.starts === 1 ? 'start' : 'starts'}
                            {driver.bestPos != null ? ` · Best P${driver.bestPos}` : ''}
                          </span>
                        </p>
                      </div>
                      <span className="shrink-0 font-f1 text-sm font-black tabular-nums text-white">
                        {driver.points} <span className="text-[11px] font-semibold text-gray-400">pts</span>
                      </span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          <div className={`grid grid-cols-2 gap-4 mt-6 ${driversHavePodiums ? 'md:grid-cols-4' : 'md:grid-cols-3'}`}>
            <div className="standings-stat-card liquid-glass">
              <div className="p-4">
                <div className="flex items-center gap-2 text-amber-400 mb-1">
                  <Trophy className="h-4 w-4" />
                  <span className="text-xs font-medium">{champion ? "Drivers' title winner" : 'Championship leader'}</span>
                </div>
                <p className="text-lg font-black text-white">{data.drivers[0].name}</p>
                <p className="text-xs text-gray-400 mt-0.5 tabular-nums">{data.drivers[0].points} points</p>
              </div>
            </div>

            <div className="standings-stat-card liquid-glass">
              <div className="p-4">
                <div className="flex items-center gap-2 text-emerald-400 mb-1">
                  <Award className="h-4 w-4" />
                  <span className="text-xs font-medium">Most wins</span>
                </div>
                {mostWins ? (
                  <>
                    <p className="text-lg font-black text-white">{mostWins.row.name}</p>
                    <p className="text-xs text-gray-400 mt-0.5 tabular-nums">{mostWins.value} wins</p>
                  </>
                ) : (
                  <p className="text-lg font-black text-gray-400">—</p>
                )}
              </div>
            </div>

            {driversHavePodiums ? (
              <div className="standings-stat-card liquid-glass">
                <div className="p-4">
                  <div className="flex items-center gap-2 text-blue-400 mb-1">
                    <Medal className="h-4 w-4" />
                    <span className="text-xs font-medium">Most podiums</span>
                  </div>
                  {mostPodiums ? (
                    <>
                      <p className="text-lg font-black text-white">{mostPodiums.row.name}</p>
                      <p className="text-xs text-gray-400 mt-0.5 tabular-nums">{mostPodiums.value} podiums</p>
                    </>
                  ) : (
                    <p className="text-lg font-black text-gray-400">—</p>
                  )}
                </div>
              </div>
            ) : null}

            <div className="standings-stat-card liquid-glass">
              <div className="p-4">
                <div className="flex items-center gap-2 text-purple-400 mb-1">
                  <TrendingUp className="h-4 w-4" />
                  <span className="text-xs font-medium">Lead over second place</span>
                </div>
                <p className="mo-num text-lg font-black text-white tabular-nums">
                  {data.drivers[1]?.gap != null ? data.drivers[1].gap : '—'}
                </p>
                <p className="text-xs text-gray-400 mt-0.5">{data.drivers[0].name} is {leaderGapLabel(data.drivers[1]?.gap)}</p>
              </div>
            </div>
          </div>

          <BarChartRace drivers={data.drivers} season={data.season} resultsData={rawResults} />

          <Card className="mo-reveal mt-6" {...revealProps(0)}>
            <CardContent className="p-4">
              <Suspense fallback={<Skeleton className="h-64 w-full rounded-xl" />}>
                <PointsProgressionChart
                  championCode={champion?.code ?? null}
                  clinchRound={clinchRound}
                  cancelledRounds={cancelledRounds}
                  season={data.season}
                  resultsData={rawResults}
                  officialOrder={data.drivers.map((d) => ({ code: d.code, driver: d.name, team: d.team }))}
                />
              </Suspense>
            </CardContent>
          </Card>
        </TabsContent>

        {/* CONSTRUCTORS STANDINGS */}
        <TabsContent value="constructors" key={animate ? `constructors-${introReplayTick}` : 'constructors-static'} className="mt-4 space-y-4">
          {calendarData && <ConstructorChampionBanner constructors={data.constructors} races={calendarData.races} results={resultsData} season={data.season} showChampionPhoto />}
          <Podium title="Constructors' championship podium" entries={constructorPodium} leaderLabel="P1" />
          <Card className="standings-card-rise" style={{ '--st-step': 1.8 } as React.CSSProperties}>
            <CardContent className="p-0">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-800/70 px-4 py-3">
                <CsvAttributionNote />
                <ExportCsvButton
                  ariaLabel={`Export ${data.season} constructor standings as CSV`}
                  disabled={data.constructors.length === 0}
                  onClick={() => {
                    exportToCsv(
                      buildCsvFilename({ season: data.season, dataset: 'constructor-standings' }),
                      {
                        headers: ['Position', 'Constructor', 'Car', 'Drivers', 'Points', 'Wins', 'Podiums', 'Gap'],
                        rows: data.constructors.map((team) => [
                          team.position,
                          team.name,
                          team.carName ?? '',
                          team.drivers.join(' / '),
                          team.points,
                          team.wins ?? '',
                          team.podiums ?? '',
                          team.gap ?? '',
                        ]),
                        attribution: JOLPICA_CSV_ATTRIBUTION,
                      },
                    );
                  }}
                />
              </div>
              <div className="hidden sm:block overflow-x-auto max-h-[70vh]">
                <table className="w-full text-sm">
                  <thead className="bg-[#151018]/95 backdrop-blur-sm text-gray-300 text-xs uppercase sticky top-0 z-10 border-b border-white/10">
                    <tr>
                      <th className="py-3 px-4 text-center font-bold">Position</th>
                      <th className="py-3 px-4 text-left font-bold">Constructor</th>
                      <th className="py-3 px-4 text-left font-bold hidden lg:table-cell">Car</th>
                      <th className="py-3 px-4 text-center font-bold tabular-nums">Points</th>
                      <th className="py-3 px-4 text-center font-bold tabular-nums hidden sm:table-cell">Gap</th>
                      <th className="py-3 px-4 text-center font-bold">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-800/60">
                    {data.constructors.map((team) => {
                      const isTop3 = team.position <= 3;
                      const isLeader = team.position === 1;

                      return (
                        <tr
                          key={`${data.season}-${team.shortName}`}
                          className={`hover:bg-white/[0.04] transition-colors ${
                            isLeader
                              ? ctorChampion ? 'champ-row' : 'bg-amber-500/[0.07]'
                              : team.position === 2
                                ? 'bg-slate-300/[0.03]'
                                : team.position === 3
                                  ? 'bg-amber-700/[0.04]'
                                  : ''
                          }`}
                        >
                          <td className="py-3 px-4 text-center">
                            {isTop3 ? (
                              <span className={`w-7 h-7 rounded-full flex items-center justify-center mx-auto text-xs font-black tabular-nums ${
                                team.position === 1 ? 'bg-amber-500 text-black' :
                                team.position === 2 ? 'bg-gray-300 text-black' :
                                'bg-amber-700 text-white'
                              }`}>
                                {team.position}
                              </span>
                            ) : (
                              <span className="text-gray-400 font-mono text-sm tabular-nums">{team.position}</span>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-3">
                              <TeamLogo team={team.shortName} size={32} />
                              <div>
                                <p className="flex items-center gap-1.5 font-bold text-sm" style={{ color: getTeamTextColor(team.shortName) }}>
                                  <Link
                                    to={buildTeamProfilePath(team.shortName, data.season)}
                                    className="hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                                  >
                                    {team.name}
                                  </Link>
                                </p>
                                <p className="text-xs text-gray-400">{team.shortName}</p>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4 hidden lg:table-cell">
                            <span className="text-gray-300 text-xs font-mono">{team.carName ?? '—'}</span>
                          </td>
                          <td className="min-w-[104px] py-3 px-4 text-center">
                            <span
                              className={`mo-num font-black text-base tabular-nums ${isLeader ? 'text-amber-400' : 'text-white'}`}
                              aria-label={`${team.name}: ${team.points} points`}
                              data-points-for={team.shortName}
                            >
                              {team.points}
                              <span className="ml-1 text-[11px] font-semibold uppercase text-gray-400">pts</span>
                            </span>
                            <div
                              className="mx-auto mt-1.5 h-1.5 w-full max-w-[88px] overflow-hidden rounded-full bg-gray-700/70"
                              role="progressbar"
                              aria-label={`Points relative to championship leader: ${team.name}`}
                              aria-valuemin={0}
                              aria-valuemax={maxConstructorPoints}
                              aria-valuenow={team.points}
                            >
                              <div
                                className="h-full rounded-full transition-[width] duration-500"
                                style={{
                                  width: `${maxConstructorPoints > 0 ? (team.points / maxConstructorPoints) * 100 : 0}%`,
                                  backgroundColor: getTeamColor(team.shortName),
                                }}
                              />
                            </div>
                          </td>
                          <td className="py-3 px-4 text-center hidden sm:table-cell">
                            {team.gap === null ? (
                              <span className="text-gray-400 text-xs">—</span>
                            ) : team.gap === 0 ? (
                              <span className="text-amber-400 text-xs font-bold">{team.position === 1 ? 'Leader' : 'Level'}</span>
                            ) : (
                              <span className="text-gray-400 text-xs font-mono tabular-nums">-{team.gap}</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-center">
                            <button
                              type="button"
                              onClick={() => openConstructorDialog(team)}
                              aria-label={`View details for ${team.name}`}
                              className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-f1-redText hover:text-white hover:bg-f1-red/15 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
                            >
                              <ChevronRight className="h-4 w-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="standings-mobile-list space-y-2 p-3 sm:hidden">
                {data.constructors.map((team) => {
                  const isLeader = team.position === 1;
                  const isTop3 = team.position <= 3;
                  return (
                    <article key={`${data.season}-${team.shortName}`} className={"standings-mobile-card rounded-xl border border-white/10 bg-gray-950/55 p-3 " + (isLeader ? "border-amber-400/35 bg-amber-950/15 " : "")}>
                      <div className="flex min-w-0 items-center gap-3">
                        <span className={"flex h-8 w-8 shrink-0 items-center justify-center rounded-full font-mono text-xs font-black tabular-nums " + (isTop3 ? "bg-white/10 text-white" : "text-gray-400")}>{team.position}</span>
                        <TeamLogo team={team.shortName} size={34} />
                        <div className="min-w-0 flex-1">
                          <Link
                            to={buildTeamProfilePath(team.shortName, data.season)}
                            className="block truncate text-sm font-bold hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                            style={{ color: getTeamTextColor(team.shortName) }}
                          >
                            {team.name}
                          </Link>
                          <p className="truncate text-xs text-gray-400">{team.shortName} · {team.drivers.join(" / ")}</p>
                        </div>
                        <div className="shrink-0 text-right">
                          <strong className={"mo-num text-lg font-black tabular-nums " + (isLeader ? "text-amber-400" : "text-white")} aria-label={`${team.name}: ${team.points} points`} data-points-for={team.shortName}>{team.points}</strong>
                          <span className="ml-1 text-[11px] font-semibold uppercase text-gray-400">pts</span>
                        </div>
                      </div>
                      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-gray-800" role="progressbar" aria-label={"Points relative to championship leader: " + team.name} aria-valuemin={0} aria-valuemax={maxConstructorPoints} aria-valuenow={team.points}>
                        <div className="h-full rounded-full" style={{ width: (maxConstructorPoints > 0 ? (team.points / maxConstructorPoints) * 100 : 0) + "%", backgroundColor: getTeamColor(team.shortName) }} />
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-3">
                        <span className="text-[11px] text-gray-400 tabular-nums">{team.gap === null ? "Gap unavailable" : team.gap === 0 ? "Leader" : "−" + team.gap + " pts"}</span>
                        <button type="button" onClick={() => openConstructorDialog(team)} className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-white/15 px-3 text-xs font-semibold text-gray-200 hover:border-f1-red/50 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red" aria-label={"View details for " + team.name}>
                          Details <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          {/* Constructor Stats — Liquid Glass */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="standings-stat-card liquid-glass">
              <div className="p-4">
                <div className="flex items-center gap-2 text-amber-400 mb-1">
                  <Trophy className="h-4 w-4" />
                  <span className="text-xs font-medium">Championship leader</span>
                </div>
                <p className="text-lg font-black text-white">{data.constructors[0].name}</p>
                <p className="text-xs text-gray-400 mt-0.5 tabular-nums">{data.constructors[0].points} points</p>
              </div>
            </div>

            <div className="standings-stat-card liquid-glass">
              <div className="p-4">
                <div className="flex items-center gap-2 text-emerald-400 mb-1">
                  <Award className="h-4 w-4" />
                  <span className="text-xs font-medium">Most wins</span>
                </div>
                {mostTeamWins ? (
                  <>
                    <p className="text-lg font-black text-white">{mostTeamWins.row.shortName}</p>
                    <p className="text-xs text-gray-400 mt-0.5 tabular-nums">{mostTeamWins.value} wins</p>
                  </>
                ) : (
                  <p className="text-lg font-black text-gray-400">—</p>
                )}
              </div>
            </div>

            <div className="standings-stat-card liquid-glass">
              <div className="p-4">
                <div className="flex items-center gap-2 text-purple-400 mb-1">
                  <TrendingUp className="h-4 w-4" />
                  <span className="text-xs font-medium">Lead over second place</span>
                </div>
                <p className="mo-num text-lg font-black text-white tabular-nums">
                  {data.constructors[1]?.gap != null ? data.constructors[1].gap : '—'}
                </p>
                <p className="text-xs text-gray-400 mt-0.5">{data.constructors[0].shortName} is {leaderGapLabel(data.constructors[1]?.gap)}</p>
              </div>
            </div>

            <div className="standings-stat-card liquid-glass">
              <div className="p-4">
                <div className="flex items-center gap-2 text-blue-400 mb-1">
                  <Car className="h-4 w-4" />
                  <span className="text-xs font-medium">Active teams</span>
                </div>
                <p className="mo-num text-lg font-black text-white tabular-nums">{data.constructors.length}</p>
                <p className="text-xs text-gray-400 mt-0.5">constructors this season</p>
              </div>
            </div>
          </div>
        </TabsContent>

        {/* TEAMMATE BATTLES */}
        <TabsContent value="teammates" className="mt-4">
          {resultsData ? (
            <Suspense fallback={<Skeleton className="h-72 w-full rounded-2xl" />}>
              <TeammateBattle results={resultsData} teamOrder={data.constructors.map((c) => c.shortName)} season={data.season} />
            </Suspense>
          ) : (
            <Skeleton className="h-72 w-full rounded-2xl" />
          )}
        </TabsContent>
        <TabsContent value="comparison" className="mt-4">
          {resultsData ? (
            <Suspense fallback={<Skeleton className="h-72 w-full rounded-2xl" />}>
              <DriverComparison drivers={data.drivers} results={resultsData} season={data.season} />
            </Suspense>
          ) : (
            <Skeleton className="h-72 w-full rounded-2xl" />
          )}
        </TabsContent>
        <TabsContent value="constructor-comparison" className="mt-4">
          {resultsData ? (
            <Suspense fallback={<Skeleton className="h-72 w-full rounded-2xl" />}>
              <ConstructorComparison constructors={data.constructors} results={resultsData} season={data.season} />
            </Suspense>
          ) : (
            <Skeleton className="h-72 w-full rounded-2xl" />
          )}
        </TabsContent>
      </Tabs>

      {/* Constructor Detail Dialog */}
      <Dialog open={selectedConstructor != null} onOpenChange={(open) => { if (!open) setSelectedConstructor(null); }}>
        <DialogContent data-standings-dialog className="max-w-2xl w-full max-h-[90vh] overflow-y-auto" aria-label={selectedConstructor ? `${selectedConstructor.name} details` : 'Constructor details'}>
          {selectedConstructor && (
            <>
              <DialogHeader>
                <DialogTitle className="text-2xl font-black text-white">{selectedConstructor.name}</DialogTitle>
                <DialogDescription>{selectedConstructor.shortName}</DialogDescription>
              </DialogHeader>

              {/* Car & Engine Details */}
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-surface p-3 rounded-lg border border-gray-700/50">
                  <div className="flex items-center gap-1.5 text-red-400 mb-1">
                    <Car className="h-4 w-4" />
                    <span className="text-xs font-medium">Car</span>
                  </div>
                  <span className="text-white font-bold font-mono">{selectedConstructor.carName ?? '—'}</span>
                </div>
                <div className="bg-surface p-3 rounded-lg border border-gray-700/50">
                  <div className="flex items-center gap-1.5 text-blue-400 mb-1">
                    <Zap className="h-4 w-4" />
                    <span className="text-xs font-medium">Power unit</span>
                  </div>
                  <span className="text-white font-medium text-sm">{selectedConstructor.powerUnit ?? '—'}</span>
                </div>
              </div>

              <div className="bg-surface p-3 rounded-lg border border-gray-700/50">
                <span className="text-xs text-gray-400 block mb-1">Engine specification:</span>
                <span className="text-xs text-gray-300">{selectedConstructor.engine ?? '—'}</span>
              </div>

              {/* Drivers */}
              <div className="bg-surface border border-gray-700/50 p-4 rounded-xl">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400">Drivers</h4>
                  <Link
                    to={buildTeamProfilePath(selectedConstructor.shortName, data.season)}
                    onClick={() => setSelectedConstructor(null)}
                    className="inline-flex items-center gap-1 text-xs font-bold text-red-400 hover:text-red-300 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                  >
                    Open team profile <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
                <div className="flex flex-wrap gap-2">
                  {selectedConstructor.drivers.map((driver, idx) => {
                    const matchedDriver = data.drivers.find(
                      (d) => d.name.toLowerCase() === driver.toLowerCase() || d.code.toLowerCase() === driver.toLowerCase(),
                    );
                    return matchedDriver ? (
                      <Link
                        key={idx}
                        to={buildDriverProfilePath(matchedDriver.code, data.season)}
                        onClick={() => setSelectedConstructor(null)}
                        className="px-3 py-1 bg-muted border border-gray-700 rounded-lg text-sm text-white transition-colors hover:border-f1-red/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
                      >
                        {driver}
                      </Link>
                    ) : (
                      <span key={idx} className="px-3 py-1 bg-muted border border-gray-700 rounded-lg text-sm text-white">
                        {driver}
                      </span>
                    );
                  })}
                </div>
              </div>

              {/* Stats */}
              <div className="grid grid-cols-3 gap-3">
                <div className="bg-surface p-3 rounded-lg border border-gray-700/50 text-center">
                  <span className="text-xs text-gray-400 block mb-1">Total points</span>
                  <span className="text-xl font-black text-amber-400 tabular-nums">{selectedConstructor.points}</span>
                </div>
                <div className="bg-surface p-3 rounded-lg border border-gray-700/50 text-center">
                  <span className="text-xs text-gray-400 block mb-1">Wins</span>
                  <span className="text-xl font-black text-emerald-400 tabular-nums">{selectedConstructor.wins ?? '—'}</span>
                </div>
                <div className="bg-surface p-3 rounded-lg border border-gray-700/50 text-center">
                  <span className="text-xs text-gray-400 block mb-1">Podium finishes</span>
                  <span className="text-xl font-black text-blue-400 tabular-nums">{selectedConstructor.podiums ?? '—'}</span>
                </div>
              </div>

              {/* Technical Updates */}
              <div className="bg-surface border border-gray-700/50 p-4 rounded-xl">
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-3 flex items-center gap-1.5">
                  <Zap className="h-4 w-4 text-amber-400" />
                  {data.season} technical updates
                </h4>
                {selectedConstructor.updates.length > 0 ? (
                  <ul className="space-y-2">
                    {selectedConstructor.updates.map((update, idx) => (
                      <li key={idx} className="flex items-start gap-2 text-xs text-gray-300">
                        <span className="text-amber-400 mt-0.5">▸</span>
                        <span>{update}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-gray-400 italic">No technical updates announced yet</p>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
