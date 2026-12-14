import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronRight,
  Clock,
  Flag,
  Globe2,
  MapPin,
  RotateCcw,
  Search,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/PageHeader';
import { PageLoader } from '@/components/ui/PageLoader';
import { ErrorState } from '@/components/ui/ErrorState';
import { FlagImage } from '@/components/ui/FlagImage';
import { StartLights } from '@/components/dashboard/StartLights';
import { TrackLoop } from '@/components/track/TrackLoop';
import { TrackGhost } from '@/components/track/TrackGhost';
import { SprintClassification } from '@/components/grandprix/SprintClassification';
import { logger } from '@/lib/logger';
import { getGrandPrixCalendar, getRaceResults } from '@/services/f1DataService';
import type { GrandPrixCalendar, GrandPrixRace, RaceResults } from '@/models/grandPrix';
import { getFlagUrl } from '@/lib/flags';
import { getCircuitPhotoForRace } from '@/lib/circuitPhotos';
import { useTilt } from '@/hooks/useTilt';
import { useAppStore } from '@/hooks/useAppStore';
import { useDialogA11y } from '@/hooks/useDialogA11y';

const WorldTourGlobe = lazy(() =>
  import('@/components/grandprix/WorldTourGlobe').then((module) => ({ default: module.WorldTourGlobe })),
);

function daysUntil(dateStr: string): number | null {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((new Date(y, m - 1, d).getTime() - today) / 86400000);
}

function formatCountdownBadge(days: number | null): string | null {
  if (days === null || days < 0) return null;
  if (days === 0) return 'Race Day!';
  if (days <= 3) return `${days}d away`;
  return `In ${days}d`;
}

type RaceFilter = 'all' | 'upcoming' | 'completed' | 'sprint' | 'cancelled';

export function GrandPrix() {
  useTilt();
  const selectedSeason = useAppStore((s) => s.selectedSeason);
  const [data, setData] = useState<GrandPrixCalendar | null>(null);
  const [results, setResults] = useState<RaceResults | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<RaceFilter>('all');
  const [selectedRace, setSelectedRace] = useState<GrandPrixRace | null>(null);
  const [activeView, setActiveView] = useState<'calendar' | 'world'>('calendar');

  const [reloadTick, setReloadTick] = useState(0);
  const retryLoad = useCallback(() => setReloadTick((t) => t + 1), []);

  const dialogRef = useRef<HTMLDivElement>(null);
  const closeDetail = useCallback(() => setSelectedRace(null), []);
  useDialogA11y(selectedRace !== null, dialogRef, closeDetail);

  useEffect(() => {
    setSelectedRace(null);
    setFilter('all');
    setSearch('');
  }, [selectedSeason]);

  const resetFilters = useCallback(() => {
    setSearch('');
    setFilter('all');
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadData() {
      try {
        setLoading(true);
        setError(null);

        const [calendarData, resultsData] = await Promise.all([
          getGrandPrixCalendar(selectedSeason),
          getRaceResults(selectedSeason),
        ]);

        if (!cancelled) {
          setData(calendarData);
          setResults(resultsData);
          setLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          logger.error('Failed to load Grand Prix data', { error: String(err) });
          setError(err instanceof Error ? err.message : 'Failed to load data');
          setLoading(false);
        }
      }
    }

    loadData();

    return () => {
      cancelled = true;
    };
  }, [selectedSeason, reloadTick]);

  const races = useMemo(() => data?.races ?? [], [data]);
  const query = search.trim().toLowerCase();

  const filteredRaces = useMemo(() => {
    return races.filter((race) => {
      const matchesSearch =
        !query ||
        race.name.toLowerCase().includes(query) ||
        race.circuit.toLowerCase().includes(query) ||
        race.country.toLowerCase().includes(query) ||
        race.locality.toLowerCase().includes(query);

      if (!matchesSearch) return false;
      if (filter === 'upcoming') return race.status === 'upcoming' || race.status === 'next';
      if (filter === 'completed') return race.status === 'completed';
      if (filter === 'sprint') return race.isSprint;
      if (filter === 'cancelled') return race.status === 'cancelled';
      return true;
    });
  }, [races, query, filter]);

  if (loading) {
    return <PageLoader message={`Loading ${selectedSeason} Grand Prix Calendar...`} />;
  }

  if (error || !data) {
    return (
      <div className="space-y-6">
        <PageHeader title={`${selectedSeason} Grand Prix Calendar`} icon={Flag} />
        <ErrorState
          title="Failed to load Grand Prix calendar"
          message={error || `The ${selectedSeason} calendar is unavailable right now.`}
          onRetry={retryLoad}
        />
      </div>
    );
  }

  const completedCount = races.filter((r) => r.status === 'completed').length;
  const upcomingCount = races.filter((r) => r.status === 'upcoming' || r.status === 'next').length;
  const cancelledCount = races.filter((r) => r.status === 'cancelled').length;
  const sprintCount = races.filter((r) => r.isSprint).length;
  const nextRace = races.find((r) => r.status === 'next');

  const filterOptions: Array<{ id: RaceFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: races.length },
    { id: 'upcoming', label: 'Upcoming', count: upcomingCount },
    { id: 'completed', label: 'Completed', count: completedCount },
    { id: 'sprint', label: 'Sprint', count: sprintCount },
    ...(cancelledCount > 0 ? [{ id: 'cancelled' as const, label: 'Cancelled', count: cancelledCount }] : []),
  ];

  const onFilterKeyDown = (event: React.KeyboardEvent) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const index = filterOptions.findIndex((o) => o.id === filter);
    const next = filterOptions[(index + step + filterOptions.length) % filterOptions.length];
    setFilter(next.id);
    requestAnimationFrame(() => document.getElementById(`gp-filter-${next.id}`)?.focus());
  };

  const monthGroups = filteredRaces.reduce<Array<{ key: string; label: string; races: GrandPrixRace[] }>>((groups, race) => {
    const date = new Date(`${race.date}T00:00:00Z`);
    const valid = !Number.isNaN(date.getTime());
    const key = valid ? `${date.getUTCFullYear()}-${String(date.getUTCMonth()).padStart(2, '0')}` : 'tbc';
    const label = valid ? date.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' }) : 'Date to be confirmed';
    const group = groups.find((g) => g.key === key);
    if (group) group.races.push(race);
    else groups.push({ key, label, races: [race] });
    return groups;
  }, []);

  const selectedRaceResult = selectedRace ? results?.races?.[String(selectedRace.round)] : undefined;
  const selectedRacePhoto = selectedRace ? getCircuitPhotoForRace(selectedRace, data.season) : null;

  return (
    <div className="grand-prix-page min-w-0 space-y-6 overflow-x-clip">
      <PageHeader
        title={`${data.season} Grand Prix Calendar`}
        subtitle={`${data.totalRounds} Grand Prix across the globe`}
        icon={Flag}
      />

      <section className="gp-season-control" aria-label="Season calendar overview">
        <div className="gp-season-control-intro">
          <span className="gp-control-kicker">Season control</span>
          <strong>{data.season} <span>·</span> Race calendar</strong>
          <small>{nextRace ? `Next stop: ${nextRace.name}` : 'Season archive and race history'}</small>
        </div>
        <div className="gp-season-progress" aria-label={`Season completion: ${completedCount} of ${data.totalRounds} rounds`}>
          <div className="mb-1.5 flex items-center justify-between gap-3 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
            <span>Season progress</span>
            <span className="font-mono tabular-nums">{completedCount}/{data.totalRounds} completed</span>
          </div>
          <div
            className="h-2 overflow-hidden rounded-full bg-gray-800"
            role="progressbar"
            aria-label="Completed Grand Prix"
            aria-valuemin={0}
            aria-valuemax={data.totalRounds}
            aria-valuenow={completedCount}
          >
            <div
              className="h-full rounded-full bg-f1-red transition-[width] duration-500"
              style={{ width: `${data.totalRounds > 0 ? (completedCount / data.totalRounds) * 100 : 0}%` }}
            />
          </div>
        </div>
      </section>

      {/* View Switcher */}
      <div
        role="tablist"
        aria-label="Grand Prix views"
        className="grid w-full grid-cols-2 gap-1.5 rounded-xl border border-gray-700/60 bg-gray-900/75 p-1 sm:inline-grid sm:w-auto sm:min-w-[290px]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeView === 'calendar'}
          onClick={() => setActiveView('calendar')}
          className={`flex min-h-[42px] items-center justify-center gap-2 whitespace-nowrap rounded-lg px-4 text-xs font-bold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red ${
            activeView === 'calendar'
              ? 'bg-f1-red text-white shadow-lg shadow-red-950/30'
              : 'text-gray-300 hover:bg-white/[0.06] hover:text-white'
          }`}
        >
          <CalendarIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Calendar View</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeView === 'world'}
          onClick={() => {
            setSelectedRace(null);
            setActiveView('world');
          }}
          className={`flex min-h-[42px] items-center justify-center gap-2 whitespace-nowrap rounded-lg px-4 text-xs font-bold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red ${
            activeView === 'world'
              ? 'bg-f1-red text-white shadow-lg shadow-red-950/30'
              : 'text-gray-300 hover:bg-white/[0.06] hover:text-white'
          }`}
        >
          <Globe2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>World Map</span>
        </button>
      </div>

      {activeView === 'calendar' ? (
        <>
          <div className="gp-featured-layout">
            {/* Hero Next Race Card */}
            {nextRace &&
              (() => {
                const heroPhoto = getCircuitPhotoForRace(nextRace, data.season);
                const nextDays = daysUntil(nextRace.date);
                return (
                  <div className="gp-hero relative overflow-hidden rounded-2xl border border-f1-red/30 bg-gradient-to-br from-red-950/45 via-gray-900 to-gray-950 p-5 shadow-2xl sm:p-6">
                    {heroPhoto && (
                      <>
                        <img
                          src={heroPhoto.src}
                          alt={`${nextRace.circuit} photo`}
                          className="gp-hero-photo pointer-events-none absolute inset-0 h-full w-full object-cover"
                          loading="eager"
                          decoding="async"
                        />
                        <div aria-hidden="true" className="gp-hero-photo-scrim pointer-events-none absolute inset-0" />
                      </>
                    )}
                    <div className="gp-hero-glow pointer-events-none absolute right-0 top-0 h-96 w-96 rounded-full bg-red-600/15 blur-3xl" />
                    <span className="fx-hero-flash" aria-hidden="true" />
  
                    <div className="relative z-10 flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
                      <div className="min-w-0 space-y-4">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full bg-f1-red px-3 py-1 font-f1 text-xs font-bold uppercase tracking-wider text-white">
                            Next Grand Prix
                          </span>
                          <span className="rounded-full border border-white/15 bg-black/50 px-3 py-1 font-mono text-xs font-bold text-white backdrop-blur-sm">
                            Round {nextRace.round}
                          </span>
                          <span className="rounded-full border border-white/15 bg-black/50 px-3 py-1 text-xs font-semibold text-gray-200 backdrop-blur-sm">
                            {nextRace.weekendDates}
                          </span>
                          {nextRace.isSprint && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-500/20 px-3 py-1 text-xs font-bold text-amber-200 backdrop-blur-sm">
                              <Zap className="h-3 w-3" aria-hidden="true" />
                              Sprint
                            </span>
                          )}
                        </div>
  
                        <div>
                          <h2 className="flex items-center gap-3 text-2xl font-black text-white sm:text-3xl lg:text-4xl">
                            {getFlagUrl(nextRace.country) ? (
                              <FlagImage
                                country={nextRace.country}
                                className="h-7 w-10 shrink-0 rounded-sm object-cover shadow-md"
                              />
                            ) : (
                              <span className="flex h-7 w-10 shrink-0 items-center justify-center rounded-sm bg-gray-800 text-gray-300">
                                <Flag className="h-4 w-4" aria-hidden="true" />
                              </span>
                            )}
                            <span className="text-balance">{nextRace.name}</span>
                          </h2>
                          <p className="mt-2 flex items-center gap-2 text-sm text-gray-300 sm:text-base">
                            <MapPin className="h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
                            <span className="truncate">
                              {nextRace.circuit} — {nextRace.locality}, {nextRace.country}
                            </span>
                          </p>
                        </div>
  
                        {nextRace.notes && (
                          <p className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-200 backdrop-blur-sm">
                            <span>📌 {nextRace.notes}</span>
                          </p>
                        )}
  
                        {nextDays !== null && nextDays >= 0 && (
                          <div className="flex flex-wrap items-center gap-3">
                            <StartLights />
                            <span className="dx-time font-f1 text-xs font-bold uppercase tracking-[0.2em] text-[#FF5A5A] tabular-nums">
                              {nextDays === 0 ? 'Race day' : `${nextDays} day${nextDays === 1 ? '' : 's'} to lights out`}
                            </span>
                          </div>
                        )}
  
                        <div className="flex flex-col gap-3 pt-1 sm:flex-row">
                          <button
                            type="button"
                            onClick={() => setSelectedRace(nextRace)}
                            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-f1-red px-5 py-3 text-sm font-bold text-white shadow-lg shadow-f1-red/20 transition-all hover:bg-red-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                          >
                            <span>View Details &amp; Circuit</span>
                            <ChevronRight className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
  
                      <TrackLoop
                        circuit={nextRace.circuit}
                        className="fx-hero-track h-auto w-full max-w-[260px] shrink-0 self-center sm:max-w-[300px] lg:max-w-[280px]"
                      />
                    </div>
                  </div>
                );
              })()}
  
            {/* KPI Stats Overview */}
            <div className="gp-kpi-grid grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
              <div className="gp-stat-card liquid-glass">
                <div className="flex items-center justify-between p-4 sm:p-5">
                  <div>
                    <p className="text-xs font-medium text-gray-300">Total Grand Prix</p>
                    <p className="mt-1 text-2xl font-black text-white tabular-nums lg:text-3xl">{data.totalRounds}</p>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-white/5 p-2.5 text-gray-200 sm:p-3">
                    <Flag className="h-5 w-5 text-red-400 sm:h-6 sm:w-6" aria-hidden="true" />
                  </div>
                </div>
              </div>
  
              <div className="gp-stat-card liquid-glass">
                <div className="flex items-center justify-between p-4 sm:p-5">
                  <div>
                    <p className="text-xs font-medium text-gray-300">Completed</p>
                    <p className="mt-1 text-2xl font-black text-emerald-400 tabular-nums lg:text-3xl">
                      {completedCount}
                    </p>
                  </div>
                  <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-2.5 text-emerald-300 sm:p-3">
                    <CheckCircle2 className="h-5 w-5 sm:h-6 sm:w-6" aria-hidden="true" />
                  </div>
                </div>
              </div>
  
              <div className="gp-stat-card liquid-glass">
                <div className="flex items-center justify-between p-4 sm:p-5">
                  <div>
                    <p className="text-xs font-medium text-gray-300">Upcoming</p>
                    <p className="mt-1 text-2xl font-black text-sky-400 tabular-nums lg:text-3xl">{upcomingCount}</p>
                  </div>
                  <div className="rounded-xl border border-sky-500/20 bg-sky-500/10 p-2.5 text-sky-300 sm:p-3">
                    <Clock className="h-5 w-5 sm:h-6 sm:w-6" aria-hidden="true" />
                  </div>
                </div>
              </div>
  
              <div className="gp-stat-card liquid-glass">
                <div className="flex items-center justify-between p-4 sm:p-5">
                  <div>
                    <p className="text-xs font-medium text-gray-300">Sprint Races</p>
                    <p className="mt-1 text-2xl font-black text-amber-400 tabular-nums lg:text-3xl">{sprintCount}</p>
                  </div>
                  <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 p-2.5 text-amber-300 sm:p-3">
                    <Zap className="h-5 w-5 sm:h-6 sm:w-6" aria-hidden="true" />
                  </div>
                </div>
              </div>
            </div>
  
  
          </div>

          {/* Filters & Search */}
          <div className="gp-filter-toolbar flex flex-col gap-3 rounded-xl border border-gray-700/50 bg-muted/40 p-3.5 sm:p-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative min-w-0 flex-1 lg:max-w-md">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400"
                aria-hidden="true"
              />
              <Input
                type="search"
                aria-label="Search Grand Prix, country or circuit"
                placeholder="Search Grand Prix, country or circuit..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="border-gray-700 bg-gray-800/80 pl-9 pr-10 text-sm text-white placeholder:text-gray-400 focus-visible:ring-red-500 [&::-webkit-search-cancel-button]:hidden"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <div
              role="tablist"
              aria-label="Filter races"
              onKeyDown={onFilterKeyDown}
              className="gp-filter-list flex min-w-0 items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0"
            >
              {filterOptions.map((option) => {
                const active = filter === option.id;
                return (
                  <button
                    key={option.id}
                    id={`gp-filter-${option.id}`}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    tabIndex={active ? 0 : -1}
                    onClick={() => setFilter(option.id)}
                    className={`min-h-[44px] whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red ${
                      active
                        ? 'bg-f1-red text-white shadow-sm shadow-f1-red/30'
                        : 'border border-gray-700/60 bg-surface text-gray-300 hover:border-gray-600 hover:text-white'
                    }`}
                  >
                    {option.label} ({option.count})
                  </button>
                );
              })}
            </div>
          </div>

          <p role="status" aria-live="polite" className="-mt-2 text-xs text-gray-400 tabular-nums">
            {filteredRaces.length === races.length
              ? `Showing all ${races.length} Grand Prix`
              : `Showing ${filteredRaces.length} of ${races.length} Grand Prix`}
          </p>

          {/* Race Cards Grid */}
          <div className="gp-calendar space-y-8">
            {monthGroups.map((group) => (
              <section key={group.key} aria-label={`${group.label} Grand Prix`}>
                <div className="gp-month-heading">
                  <h2>{group.label}</h2>
                  <span>{group.races.length} {group.races.length === 1 ? 'race' : 'races'}</span>
                </div>
                <div className="gp-race-grid grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {group.races.map((race) => {
              const isNext = race.status === 'next';
              const isDone = race.status === 'completed';
              const isCancel = race.status === 'cancelled';
              const cardPhoto = getCircuitPhotoForRace(race, data.season);
              const countdown = isNext || race.status === 'upcoming' ? formatCountdownBadge(daysUntil(race.date)) : null;

              return (
                <div
                  key={race.round}
                  role="button"
                  tabIndex={0}
                  aria-label={`Open ${race.name} details`}
                  onClick={() => setSelectedRace(race)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      setSelectedRace(race);
                    }
                  }}
                  className={`gp-race-card fx-tilt group relative flex cursor-pointer flex-col overflow-hidden rounded-2xl border transition-all duration-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red focus-visible:ring-offset-2 focus-visible:ring-offset-gray-950 motion-reduce:transition-none ${
                    isNext
                      ? 'border-f1-red/75 bg-gray-900 shadow-xl shadow-red-950/35 ring-1 ring-f1-red/35'
                      : isCancel
                        ? 'border-gray-800/60 bg-gray-900/45 opacity-70'
                        : 'border-gray-800 bg-gray-900/85 hover:border-gray-700'
                  }`}
                >
                  <span className="fx-glare" aria-hidden="true" />

                  {cardPhoto && !isCancel && (
                    <div className="relative h-28 w-full shrink-0 overflow-hidden">
                      <img
                        src={cardPhoto.src}
                        alt={`${race.circuit} photo`}
                        className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105 motion-reduce:transform-none motion-reduce:transition-none"
                        loading="lazy"
                        decoding="async"
                      />
                      <div
                        aria-hidden="true"
                        className="absolute inset-0 bg-gradient-to-b from-black/20 via-black/60 to-[#090B10]"
                      />
                      <div className="absolute left-3 right-3 top-3 z-10 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded-full border border-white/20 bg-black/75 px-2.5 py-0.5 font-mono text-xs font-black text-white shadow-md backdrop-blur-md tabular-nums">
                            R{race.round.toString().padStart(2, '0')}
                          </span>
                          {race.isSprint && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-500/20 px-2.5 py-0.5 text-xs font-bold text-amber-200 backdrop-blur-md">
                              <Zap className="h-3 w-3" aria-hidden="true" />
                              Sprint
                            </span>
                          )}
                        </div>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-bold backdrop-blur-md ${
                            isNext
                              ? 'bg-f1-red text-white shadow-lg shadow-red-600/30'
                              : isDone
                                ? 'border border-emerald-500/40 bg-emerald-950/80 text-emerald-300'
                                : 'border border-sky-500/40 bg-sky-950/80 text-sky-200'
                          }`}
                        >
                          {isNext ? '🔥 Next Race' : isDone ? '✅ Completed' : countdown ?? '⏳ Upcoming'}
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="relative flex flex-1 flex-col justify-between p-4 sm:p-5">
                    {!isCancel && <TrackGhost circuit={race.circuit} className="fx-ghost-track" />}

                    {(!cardPhoto || isCancel) && (
                      <div className="mb-3 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="rounded-full border border-gray-700 bg-gray-800 px-2.5 py-0.5 font-mono text-xs font-bold text-gray-200 tabular-nums">
                            R{race.round.toString().padStart(2, '0')}
                          </span>
                          {race.isSprint && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-xs font-bold text-amber-300">
                              <Zap className="h-3 w-3" aria-hidden="true" />
                              Sprint
                            </span>
                          )}
                        </div>
                        {isCancel ? (
                          <span className="rounded-full border border-rose-800/50 bg-rose-950/60 px-2.5 py-0.5 text-xs font-semibold text-rose-300">
                            Cancelled
                          </span>
                        ) : (
                          <span className="text-xs font-semibold text-sky-300">
                            {isNext ? '🔥 Next Race' : isDone ? '✅ Completed' : countdown ?? '⏳ Upcoming'}
                          </span>
                        )}
                      </div>
                    )}

                    <div className="relative z-10 flex items-start gap-3">
                      {getFlagUrl(race.country) ? (
                        <FlagImage
                          country={race.country}
                          className="h-6 w-9 shrink-0 select-none rounded-sm object-cover shadow-md ring-1 ring-white/10"
                        />
                      ) : (
                        <span className="flex h-6 w-9 shrink-0 items-center justify-center rounded-sm bg-gray-800 text-gray-300">
                          <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <h3 className="truncate text-base font-bold text-white transition-colors group-hover:text-red-400">
                          {race.name}
                        </h3>
                        <p className="mt-0.5 truncate text-xs font-medium text-gray-300">{race.circuit}</p>
                      </div>
                    </div>

                    <div className="relative z-10 mt-4 flex items-center justify-between gap-2 border-t border-gray-800/80 pt-3 text-xs text-gray-300">
                      <div className="flex items-center gap-1.5 tabular-nums">
                        <CalendarIcon className="h-3.5 w-3.5 shrink-0 text-red-400" aria-hidden="true" />
                        <span>{race.weekendDates}</span>
                      </div>
                      <div className="flex min-w-0 items-center gap-1.5 font-mono text-xs text-gray-400">
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden="true" />
                        <span className="truncate">{race.locality}</span>
                      </div>
                    </div>

                    {isDone && race.winner && (
                      <div className="relative z-10 mt-2.5 flex items-center gap-1.5 border-t border-gray-800/60 pt-2.5 text-xs text-emerald-400">
                        <Trophy className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
                        <span className="text-gray-400">Winner:</span>
                        <span className="truncate font-semibold text-emerald-300">{race.winner}</span>
                      </div>
                    )}

                    {isCancel && (
                      <div className="relative z-10 mt-2.5 flex items-center gap-1.5 border-t border-gray-800/60 pt-2 text-xs text-rose-300/90">
                        <span className="truncate">⚠️ {race.notes || 'Race cancelled'}</span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
                </div>
              </section>
            ))}
          </div>

          {filteredRaces.length === 0 && (
            <div className="rounded-2xl border border-dashed border-gray-700 bg-gray-900/40 px-6 py-12 text-center">
              <Search className="mx-auto h-8 w-8 text-gray-500" aria-hidden="true" />
              <p className="mt-3 text-base font-semibold text-white">No Grand Prix match your search</p>
              <p className="mt-1 text-sm text-gray-400">
                Try another name, country or circuit, or clear the filters.
              </p>
              <button
                type="button"
                onClick={resetFilters}
                className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-lg bg-f1-red px-4 text-sm font-semibold text-white transition-colors hover:bg-red-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Clear filters
              </button>
            </div>
          )}

          {/* Race Detail Modal */}
          {selectedRace && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md animate-in fade-in"
              onClick={closeDetail}
            >
              <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby="gp-dialog-title"
                tabIndex={-1}
                className="relative max-h-[90vh] max-h-[90dvh] w-full max-w-xl space-y-5 overflow-y-auto rounded-2xl border border-gray-700/80 bg-gray-900 p-6 shadow-2xl focus:outline-none"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="sticky top-0 z-10 -mx-6 -mt-6 flex items-start justify-between gap-3 border-b border-gray-800 bg-gray-900/95 px-6 pb-4 pt-6 backdrop-blur">
                  <div className="flex min-w-0 items-center gap-3">
                    {getFlagUrl(selectedRace.country) ? (
                      <FlagImage
                        country={selectedRace.country}
                        className="h-7 w-10 shrink-0 rounded-sm object-cover shadow-md"
                      />
                    ) : (
                      <span className="flex h-7 w-10 shrink-0 items-center justify-center rounded-sm bg-gray-800 text-gray-300">
                        <Flag className="h-4 w-4" aria-hidden="true" />
                      </span>
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="rounded bg-f1-red px-2 py-0.5 font-mono font-bold text-white tabular-nums">
                          Round {selectedRace.round}
                        </span>
                        {selectedRace.isSprint && (
                          <span className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-2 py-0.5 font-semibold text-amber-300">
                            <Zap className="h-3 w-3" aria-hidden="true" />
                            Sprint Weekend
                          </span>
                        )}
                      </div>
                      <h2 id="gp-dialog-title" className="mt-1 break-words text-xl font-black text-white sm:text-2xl">
                        {selectedRace.name}
                      </h2>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={closeDetail}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-gray-800 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
                    aria-label="Close"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                {selectedRacePhoto && (
                  <div className="relative overflow-hidden rounded-xl border border-gray-700/60 shadow-lg">
                    <img
                      src={selectedRacePhoto.src}
                      alt={`${selectedRace.circuit} photo`}
                      className="h-44 w-full object-cover"
                      loading="lazy"
                      decoding="async"
                    />
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 bg-gradient-to-b from-transparent via-black/35 to-[#090B10]/95"
                    />
                    <p className="absolute bottom-2.5 left-3 text-[11px] font-bold uppercase tracking-[0.18em] text-gray-200">
                      {selectedRace.circuit}
                    </p>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                  <div className="rounded-lg border border-gray-700/60 bg-gray-800/60 p-3">
                    <span className="block text-xs text-gray-400">Circuit</span>
                    <span className="font-medium text-white">{selectedRace.circuit}</span>
                  </div>
                  <div className="rounded-lg border border-gray-700/60 bg-gray-800/60 p-3">
                    <span className="block text-xs text-gray-400">Location</span>
                    <span className="font-medium text-white">{selectedRace.locality}</span>
                    <span className="block text-xs text-gray-400">{selectedRace.country}</span>
                  </div>
                  <div className="rounded-lg border border-gray-700/60 bg-gray-800/60 p-3">
                    <span className="block text-xs text-gray-400">Weekend Dates</span>
                    <span className="font-medium text-white tabular-nums">
                      {selectedRace.weekendDates} {data.season}
                    </span>
                  </div>
                  <div className="rounded-lg border border-gray-700/60 bg-gray-800/60 p-3">
                    <span className="block text-xs text-gray-400">Race Status</span>
                    <span className="font-medium text-white">
                      {selectedRace.status === 'completed'
                        ? '✅ Completed'
                        : selectedRace.status === 'next'
                          ? '🔥 Next Race'
                          : selectedRace.status === 'cancelled'
                            ? '❌ Cancelled'
                            : '⏳ Upcoming'}
                    </span>
                  </div>
                </div>

                {selectedRace.status === 'completed' && selectedRace.podium && selectedRace.podium.length > 0 && (
                  <div className="rounded-xl border border-gray-800 bg-gray-800/40 p-4">
                    <h4 className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-gray-400">
                      <Trophy className="h-4 w-4 text-amber-400" aria-hidden="true" />
                      Race Podium
                    </h4>
                    <div className="space-y-2">
                      {selectedRace.podium.map((p, idx) => {
                        const roundResults = selectedRaceResult?.results ?? [];
                        const fallbackPts = [25, 18, 15];
                        const matched = roundResults.find((entry) => entry.pos === idx + 1);
                        const pts = matched ? matched.points : (fallbackPts[idx] ?? 0);
                        return (
                          <div
                            key={idx}
                            className="flex items-center justify-between gap-2 rounded-lg border border-gray-800 bg-gray-900/60 px-3 py-2"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span
                                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums ${
                                  idx === 0
                                    ? 'bg-amber-500 text-black'
                                    : idx === 1
                                      ? 'bg-gray-300 text-black'
                                      : 'bg-amber-700 text-white'
                                }`}
                              >
                                {idx + 1}
                              </span>
                              <span className="truncate text-sm font-medium text-white">{p}</span>
                            </div>
                            <span className="shrink-0 font-mono text-xs text-gray-400 tabular-nums">
                              +{pts} {pts === 1 ? 'pt' : 'pts'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {selectedRace.status === 'completed' && selectedRaceResult && selectedRaceResult.results.length > 0 && (
                  <div className="rounded-xl border border-gray-800 bg-gray-800/40 p-4">
                    <h4 className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-gray-400">
                      <Award className="h-4 w-4 text-red-400" aria-hidden="true" />
                      Full Classification · {selectedRaceResult.results.length} Entries
                    </h4>
                    <div className="max-h-72 space-y-1 overflow-y-auto pr-1">
                      {selectedRaceResult.results.map((r, idx) => {
                        const isDNF = r.status === 'DNF';
                        const isNC = r.status === 'NC' || r.status === 'NC/DNS';
                        const isDNS = r.status === 'DNS';
                        return (
                          <div
                            key={`${r.code}-${idx}`}
                            className={`flex items-center justify-between rounded-md border px-3 py-1.5 ${
                              isDNF
                                ? 'border-red-900/40 bg-red-950/30'
                                : isNC
                                  ? 'border-gray-800/40 bg-gray-900/20 opacity-60'
                                  : isDNS
                                    ? 'border-gray-800/40 bg-gray-900/20 opacity-50'
                                    : r.pos === 1
                                      ? 'border-amber-500/30 bg-amber-500/10'
                                      : r.pos !== null && r.pos <= 3
                                        ? 'border-gray-700 bg-gray-900/70'
                                        : 'border-gray-800/60 bg-gray-900/40'
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span
                                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded font-mono text-xs font-bold tabular-nums ${
                                  isDNF
                                    ? 'bg-red-900/60 text-red-400'
                                    : isNC || isDNS
                                      ? 'bg-gray-800/60 text-gray-400'
                                      : r.pos === 1
                                        ? 'bg-amber-500 text-black'
                                        : r.pos === 2
                                          ? 'bg-gray-300 text-black'
                                          : r.pos === 3
                                            ? 'bg-amber-700 text-white'
                                            : 'bg-gray-800 text-gray-300'
                                }`}
                              >
                                {r.pos ?? '—'}
                              </span>
                              <div className="min-w-0">
                                <span
                                  className={`block truncate text-sm font-medium ${
                                    isDNS || isNC ? 'text-gray-400' : 'text-white'
                                  }`}
                                >
                                  {r.driver}
                                </span>
                                <span className="block truncate text-xs text-gray-400">{r.team}</span>
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              {(isDNF || isNC || isDNS) && (
                                <span
                                  className={`rounded border px-1.5 py-0.5 text-xs font-bold ${
                                    isDNF
                                      ? 'border-red-800/50 bg-red-900/50 text-red-400'
                                      : 'border-gray-700 bg-gray-800 text-gray-400'
                                  }`}
                                >
                                  {r.status}
                                </span>
                              )}
                              <div className="text-right font-mono tabular-nums">
                                {r.gap && <p className="text-xs text-gray-300">{r.gap}</p>}
                                <p className="text-xs text-gray-400">
                                  {r.points > 0 ? `+${r.points} pts` : '—'}
                                </p>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {selectedRace.status === 'completed' && (
                  <SprintClassification
                    raceName={selectedRace.name}
                    sprint={selectedRaceResult?.sprint}
                  />
                )}

                {selectedRace.notes && (
                  <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-3 text-xs text-amber-200">
                    📌 {selectedRace.notes}
                  </div>
                )}

                <div className="flex justify-end pt-2">
                  <button
                    type="button"
                    onClick={closeDetail}
                    className="min-h-11 rounded-lg bg-f1-red px-5 text-sm font-semibold text-white transition-colors hover:bg-red-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      ) : (
        <Suspense fallback={<PageLoader message="Loading F1 World Tour..." />}>
          <WorldTourGlobe season={data.season} races={data.races} />
        </Suspense>
      )}
    </div>
  );
}
