import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  Ban,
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
import { SeasonOverview } from '@/components/grandprix/SeasonOverview';
import { RaceDetailDialog } from '@/components/grandprix/RaceDetailDialog';
import '@/styles/grand-prix-redesign.css';
import { logger } from '@/lib/logger';
import { getGrandPrixCalendar, getRaceResults } from '@/services/f1DataService';
import type { GrandPrixCalendar, GrandPrixRace, RaceResults } from '@/models/grandPrix';
import { getFlagUrl } from '@/lib/flags';
import { getCircuitPhotoForRace } from '@/lib/circuitPhotos';
import { useTilt } from '@/hooks/useTilt';
import { useAppStore } from '@/hooks/useAppStore';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import { isReducedMotionActive } from '@/lib/motionPrefs';

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => { finished?: Promise<unknown> };
};

const GP_HERO_TRANSITION = 'gp-hero-photo';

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
  const [transitionOrigin, setTransitionOrigin] = useState<{ round: number; source: 'card' | 'hero' } | null>(null);
  const [activeView, setActiveView] = useState<'calendar' | 'world'>('calendar');

  const [reloadTick, setReloadTick] = useState(0);
  const retryLoad = useCallback(() => setReloadTick((t) => t + 1), []);

  const dialogRef = useRef<HTMLDivElement>(null);

  const openDetail = useCallback(
    (race: GrandPrixRace, source: 'card' | 'hero' = 'card') => {
      const seasonYear = data?.season ?? selectedSeason;
      const hasPhoto = race.status !== 'cancelled' && Boolean(getCircuitPhotoForRace(race, seasonYear));
      const doc = typeof document !== 'undefined' ? (document as ViewTransitionDocument) : null;
      if (!hasPhoto || isReducedMotionActive() || typeof doc?.startViewTransition !== 'function') {
        setTransitionOrigin(null);
        setSelectedRace(race);
        return;
      }
      flushSync(() => {
        setTransitionOrigin({ round: race.round, source });
      });
      try {
        doc.startViewTransition(() => {
          flushSync(() => {
            setSelectedRace(race);
          });
        });
      } catch {
        setTransitionOrigin(null);
        setSelectedRace(race);
      }
    },
    [data?.season, selectedSeason],
  );

  const closeDetail = useCallback(() => {
    const doc = typeof document !== 'undefined' ? (document as ViewTransitionDocument) : null;
    if (!transitionOrigin || isReducedMotionActive() || typeof doc?.startViewTransition !== 'function') {
      setSelectedRace(null);
      setTransitionOrigin(null);
      return;
    }
    const closingRound = transitionOrigin.round;
    try {
      const vt = doc.startViewTransition(() => {
        flushSync(() => {
          setSelectedRace(null);
        });
      });
      Promise.resolve(vt?.finished)
        .catch(() => undefined)
        .finally(() => {
          setTransitionOrigin((cur) => (cur?.round === closingRound ? null : cur));
        });
    } catch {
      setSelectedRace(null);
      setTransitionOrigin(null);
    }
  }, [transitionOrigin]);

  useDialogA11y(selectedRace !== null, dialogRef, closeDetail);

  useEffect(() => {
    setSelectedRace(null);
    setTransitionOrigin(null);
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

      <SeasonOverview season={data.season} races={races} onSelectRace={(race) => openDetail(race, 'card')} />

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
          <div className="gp-featured-layout gp-featured-solo">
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
                          style={
                            selectedRace === null &&
                            transitionOrigin?.source === 'hero' &&
                            transitionOrigin.round === nextRace.round
                              ? { viewTransitionName: GP_HERO_TRANSITION }
                              : undefined
                          }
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
                            onClick={() => openDetail(nextRace, 'hero')}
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
                <div className="gp-race-grid grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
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
                  data-status={race.status}
                  aria-label={`Open ${race.name} details`}
                  onClick={() => openDetail(race, 'card')}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      openDetail(race, 'card');
                    }
                  }}
                  className={`gp-race-card gpc-card fx-tilt group relative flex cursor-pointer flex-col overflow-hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red focus-visible:ring-offset-2 focus-visible:ring-offset-gray-950 motion-reduce:transition-none ${
                    isNext ? 'gpc-card-next' : isCancel ? 'gpc-card-cancelled' : isDone ? 'gpc-card-done' : 'gpc-card-upcoming'
                  }`}
                >
                  <span className="fx-glare" aria-hidden="true" />
                  <span className="gpc-top-rim" aria-hidden="true" />

                  {cardPhoto && !isCancel && (
                    <div className="gpc-media">
                      <img
                        src={cardPhoto.src}
                        alt={`${race.circuit} photo`}
                        className="gpc-media-img h-full w-full object-cover transition-transform duration-700 group-hover:scale-105 motion-reduce:transform-none motion-reduce:transition-none"
                        loading="lazy"
                        decoding="async"
                        style={
                          selectedRace === null &&
                          transitionOrigin?.source === 'card' &&
                          transitionOrigin.round === race.round
                            ? { viewTransitionName: GP_HERO_TRANSITION }
                            : undefined
                        }
                      />
                      <div aria-hidden="true" className="gpc-media-scrim" />
                      <div className="gpc-hud">
                        <div className="gpc-hud-left">
                          <span className="gpc-round-chip tabular-nums">
                            R{race.round.toString().padStart(2, '0')}
                          </span>
                          {race.isSprint && (
                            <span className="gpc-sprint-chip">
                              <Zap className="h-3 w-3" aria-hidden="true" />
                              Sprint
                            </span>
                          )}
                        </div>
                        <span
                          className={`gpc-status-chip ${
                            isNext ? 'gpc-status-next' : isDone ? 'gpc-status-done' : 'gpc-status-upcoming'
                          }`}
                        >
                          {isNext ? (
                            <>
                              <i className="gpc-live-dot" aria-hidden="true" />
                              Next Race
                            </>
                          ) : isDone ? (
                            <>
                              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                              Completed
                            </>
                          ) : (
                            <>
                              <Clock className="h-3 w-3" aria-hidden="true" />
                              {countdown ?? 'Upcoming'}
                            </>
                          )}
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="gpc-body">
                    {!isCancel && <TrackGhost circuit={race.circuit} className="fx-ghost-track gpc-ghost" />}

                    {(!cardPhoto || isCancel) && (
                      <div className="gpc-hud gpc-hud-inline">
                        <div className="gpc-hud-left">
                          <span className="gpc-round-chip tabular-nums">
                            R{race.round.toString().padStart(2, '0')}
                          </span>
                          {race.isSprint && (
                            <span className="gpc-sprint-chip">
                              <Zap className="h-3 w-3" aria-hidden="true" />
                              Sprint
                            </span>
                          )}
                        </div>
                        {isCancel ? (
                          <span className="gpc-status-chip gpc-status-cancelled">
                            <Ban className="h-3 w-3" aria-hidden="true" />
                            Cancelled
                          </span>
                        ) : (
                          <span
                            className={`gpc-status-chip ${
                              isNext ? 'gpc-status-next' : isDone ? 'gpc-status-done' : 'gpc-status-upcoming'
                            }`}
                          >
                            {isNext ? (
                              <>
                                <i className="gpc-live-dot" aria-hidden="true" />
                                Next Race
                              </>
                            ) : isDone ? (
                              <>
                                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                Completed
                              </>
                            ) : (
                              <>
                                <Clock className="h-3 w-3" aria-hidden="true" />
                                {countdown ?? 'Upcoming'}
                              </>
                            )}
                          </span>
                        )}
                      </div>
                    )}

                    <div className="gpc-identity">
                      {getFlagUrl(race.country) ? (
                        <FlagImage
                          country={race.country}
                          className="gpc-flag"
                        />
                      ) : (
                        <span className="gpc-flag gpc-flag-fallback">
                          <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                        </span>
                      )}
                      <div className="gpc-titles">
                        <span className="gpc-country">{race.country}</span>
                        <h3 className="gpc-title">{race.name}</h3>
                        <p className="gpc-circuit">{race.circuit}</p>
                      </div>
                    </div>

                    <div className="gpc-footer">
                      <div className="gpc-footer-meta">
                        <div className="gpc-meta-datum tabular-nums">
                          <CalendarIcon className="h-3.5 w-3.5 shrink-0 text-red-400" aria-hidden="true" />
                          <span>{race.weekendDates}</span>
                        </div>
                        <div className="gpc-meta-place">
                          <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                          <span className="truncate">{race.locality}</span>
                        </div>
                      </div>

                      {isDone && race.winner ? (
                        <div className="gpc-footer-action gpc-winner-bar">
                          <Trophy className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
                          <span className="gpc-winner-tag">P1</span>
                          <span className="gpc-winner-name">{race.winner}</span>
                          <ChevronRight className="gpc-arrow h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        </div>
                      ) : isNext ? (
                        <div className="gpc-footer-action gpc-next-bar">
                          <span>Race weekend &amp; circuit</span>
                          <ChevronRight className="gpc-arrow h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        </div>
                      ) : isCancel ? (
                        <div className="gpc-footer-action gpc-cancel-bar">
                          <Ban className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">{race.notes || 'Race cancelled'}</span>
                        </div>
                      ) : (
                        <div className="gpc-footer-action gpc-upcoming-bar">
                          <span>Circuit details</span>
                          <ChevronRight className="gpc-arrow h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        </div>
                      )}
                    </div>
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

          {/* Race Detail Dialog */}
          {selectedRace && (
            <RaceDetailDialog
              race={selectedRace}
              season={data.season}
              result={selectedRaceResult}
              photoSrc={selectedRacePhoto?.src ?? null}
              heroTransitionName={transitionOrigin?.round === selectedRace.round ? GP_HERO_TRANSITION : undefined}
              dialogRef={dialogRef}
              onClose={closeDetail}
            />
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
