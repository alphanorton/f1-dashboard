import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  Ban,
  Calendar as CalendarIcon,
  CalendarPlus,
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
import { CalendarSkeleton } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { FlagImage } from '@/components/ui/FlagImage';
import { StartLights } from '@/components/dashboard/StartLights';
import { TrackLoop } from '@/components/track/TrackLoop';
import { TrackGhost } from '@/components/track/TrackGhost';
import { Link, useSearchParams } from 'react-router-dom';
import { SeasonOverview } from '@/components/grandprix/SeasonOverview';
import { RaceReport } from '@/components/grandprix/RaceReport';
import { findFastestLapForRace, type ReportFastestLap } from '@/components/grandprix/raceReport';
import { getSeasonBundle } from '@/lib/seasonData';
import { buildRaceWeekendPath } from '@/lib/raceWeekend';
import { RaceDetailDialog } from '@/components/grandprix/RaceDetailDialog';
import { CalendarSubscribeDialog } from '@/components/grandprix/CalendarSubscribeDialog';
import { WorldTourGlobe } from '@/components/grandprix/WorldTourGlobe';
import { fetchCachedGlobeJson } from '@/components/grandprix/worldTour/geoMath';
import '@/styles/grand-prix-redesign.css';
import { logger } from '@/lib/logger';
import { getGrandPrixCalendar, getRaceResults } from '@/services/f1DataService';
import {
  summarizeCalendarCounts,
  type GrandPrixCalendar,
  type GrandPrixRace,
  type RaceResults,
} from '@/models/grandPrix';
import { getFlagUrl } from '@/lib/flags';
import { getCircuitPhotoForRace } from '@/lib/circuitPhotos';
import { useTilt } from '@/hooks/useTilt';
import { useAppStore } from '@/hooks/useAppStore';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import { isReducedMotionActive, subscribeReducedMotion } from '@/lib/motionPrefs';

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => { finished?: Promise<unknown> };
};

const GP_HERO_TRANSITION = 'gp-hero-photo';

const preloadedSeasons = new Set<number>();
function preloadWorldTour(season: number) {
  if (preloadedSeasons.has(season) || typeof window === 'undefined') return;
  preloadedSeasons.add(season);
  void fetchCachedGlobeJson('/data/world-countries.geojson').catch(() => undefined);
  void fetchCachedGlobeJson(`/data/world-tour-locations-${season}.json`).catch(() =>
    season !== 2026
      ? fetchCachedGlobeJson('/data/world-tour-locations-2026.json').catch(() => undefined)
      : undefined,
  );
  void fetchCachedGlobeJson('/data/circuits.json').catch(() => undefined);
}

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
  const introReplayTick = useAppStore((s) => s.introReplayTick);
  const triggerIntroReplay = useAppStore((s) => s.triggerIntroReplay);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => isReducedMotionActive());
  const [data, setData] = useState<GrandPrixCalendar | null>(null);
  const [results, setResults] = useState<RaceResults | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [resultsError, setResultsError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  // Phones only: which months are expanded (desktop always shows every month)
  const [openMonths, setOpenMonths] = useState<Record<string, boolean>>({});
  const [filter, setFilter] = useState<RaceFilter>('all');
  const [selectedRace, setSelectedRace] = useState<GrandPrixRace | null>(null);
  const [subscribeOpen, setSubscribeOpen] = useState(false);
  const [transitionOrigin, setTransitionOrigin] = useState<{ round: number; source: 'card' | 'hero' } | null>(null);
  const [activeView, setActiveView] = useState<'calendar' | 'world'>('calendar');
  const [searchParams, setSearchParams] = useSearchParams();
  const reportRoundParam = Number.parseInt(searchParams.get('race') ?? '', 10);
  const reportMode = searchParams.get('report') === '1' && Number.isFinite(reportRoundParam);
  const [reportFastestLap, setReportFastestLap] = useState<ReportFastestLap | null>(null);
  const [reportFastestState, setReportFastestState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [reportFastestTick, setReportFastestTick] = useState(0);

  useEffect(() => {
    setReducedMotion(isReducedMotionActive());
    return subscribeReducedMotion(setReducedMotion);
  }, []);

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

        const [calendarOutcome, resultsOutcome] = await Promise.allSettled([
          getGrandPrixCalendar(selectedSeason),
          getRaceResults(selectedSeason),
        ]);
        if (calendarOutcome.status === 'rejected') throw calendarOutcome.reason;

        if (!cancelled) {
          setData(calendarOutcome.value);
          if (resultsOutcome.status === 'fulfilled') {
            setResults(resultsOutcome.value);
            setResultsError(null);
          } else {
            // Calendar still renders; classifications/reports show their empty
            // state and this banner offers a retry.
            logger.error('Failed to load race results', { error: String(resultsOutcome.reason) });
            setResults(null);
            setResultsError('Race results could not be loaded, so classifications and reports are unavailable.');
          }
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

  const reportRace = reportMode ? (data?.races.find((r) => r.round === reportRoundParam) ?? null) : null;

  useEffect(() => {
    if (!reportMode || !data || !reportRace) return;
    let cancelled = false;
    setReportFastestState('loading');
    getSeasonBundle(data.season)
      .then((bundle) => {
        if (cancelled) return;
        setReportFastestLap(findFastestLapForRace(bundle.fastestLaps?.races ?? [], reportRace));
        setReportFastestState('ready');
      })
      .catch((err) => {
        if (cancelled) return;
        logger.error('Failed to load fastest lap for race report', { error: String(err) });
        setReportFastestLap(null);
        setReportFastestState('error');
      });
    return () => {
      cancelled = true;
    };
    // reportRace identity changes with data; key the fetch on season+round instead.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportMode, data?.season, reportRace?.round, reportRace?.name, reportFastestTick]);

  const closeReport = useCallback(() => {
    const next = new URLSearchParams(searchParams);
    next.delete('race');
    next.delete('report');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  // Warm the World Map chunk & data silently during idle time so switching tabs is instant
  useEffect(() => {
    if (loading || !data) return;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const seasonToWarm = data.season ?? selectedSeason;
    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(() => preloadWorldTour(seasonToWarm), { timeout: 1400 });
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(() => preloadWorldTour(seasonToWarm), 750);
    return () => window.clearTimeout(timer);
  }, [loading, data, selectedSeason]);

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
    return <CalendarSkeleton message={`Loading ${selectedSeason} Grand Prix Calendar...`} />;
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

  const counts = summarizeCalendarCounts(races);
  const activeRaces = races.filter((r) => r.status !== 'cancelled');
  const completedCount = counts.held;
  const upcomingCount = counts.remaining;
  const cancelledCount = counts.cancelled;
  const sprintCount = counts.sprintWeekends;
  const nextRace = races.find((r) => r.status === 'next');
  const lastCompleted = [...activeRaces].reverse().find((r) => r.status === 'completed');
  const spotlightRace = nextRace ?? activeRaces.find((r) => r.status === 'upcoming') ?? lastCompleted ?? activeRaces[0];
  const countriesCount = new Set(activeRaces.map((r) => r.country).filter(Boolean)).size;
  const completionPct = Math.round((completedCount / Math.max(activeRaces.length, 1)) * 100);
  const spotlightDays = spotlightRace ? daysUntil(spotlightRace.date) : null;
  const animate = !reducedMotion;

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

  if (reportMode) {
    return (
      <div className="grand-prix-page gp-crimson-stage relative min-w-0 space-y-6 overflow-x-clip">
        <div aria-hidden="true" className="rc-crimson-aura" />
        <PageHeader title={`${data.season} Grand Prix Calendar`} icon={Flag} />
        {reportRace ? (
          <RaceReport
            race={reportRace}
            season={data.season}
            result={results?.races?.[String(reportRace.round)]}
            fastestLap={reportFastestLap}
            fastestLapState={reportFastestState}
            onRetryFastestLap={() => setReportFastestTick((t) => t + 1)}
            onBack={closeReport}
          />
        ) : (
          <div className="rounded-2xl border border-dashed border-gray-700 bg-gray-900/40 px-5 py-7 text-center sm:py-8">
            <Search className="mx-auto h-8 w-8 text-gray-500" aria-hidden="true" />
            <p className="mt-3 text-base font-semibold text-white">Race not found</p>
            <p className="mt-1 text-sm text-gray-400">
              Round {reportRoundParam} is not on the {data.season} calendar ({counts.scheduled} scheduled
              {counts.cancelled > 0 ? `, ${counts.cancelled} cancelled` : ''}).
            </p>
            <button
              type="button"
              onClick={closeReport}
              className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-lg bg-f1-red px-4 text-sm font-semibold text-white transition-colors hover:bg-red-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              View the {data.season} calendar
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      key={animate ? `gp-${selectedSeason}-${introReplayTick}` : 'gp-static'}
      className="grand-prix-page gp-crimson-stage relative min-w-0 space-y-6 overflow-x-clip"
      data-gp-animate={animate ? 'true' : 'false'}
    >
      <div aria-hidden="true" className="rc-crimson-aura" />
      {animate && <div aria-hidden="true" className="rc-beam-sweep" />}

      <div className="rc-rise" style={{ '--rc-step': 0.25 } as React.CSSProperties}>
        <PageHeader
          title={`${data.season} Grand Prix Calendar`}
          subtitle={
              counts.cancelled > 0
                ? `${counts.held} held · ${counts.remaining} remaining · ${counts.cancelled} cancelled (${counts.scheduled} scheduled)`
                : `${counts.scheduled} Grand Prix scheduled · ${counts.held} held`
            }
          icon={Flag}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSubscribeOpen(true)}
                aria-label={`Add ${data.season} Formula 1 race calendar to your calendar app`}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg bg-f1-red px-3.5 py-1.5 text-xs font-bold text-white shadow-sm shadow-f1-red/25 transition-colors hover:bg-red-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add to calendar</span>
              </button>
              {animate && (
                <button
                  type="button"
                  onClick={triggerIntroReplay}
                  className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg border border-rose-300/20 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-gray-200 transition-colors hover:border-rose-300/40 hover:bg-rose-950/35 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
                >
                  <RotateCcw className="h-3.5 w-3.5 text-[#FF5A5A]" aria-hidden="true" />
                  Replay intro
                </button>
              )}
            </div>
          }
        />
      </div>

      <div className="rc-rise" style={{ '--rc-step': 0.65 } as React.CSSProperties}>
        <SeasonOverview season={data.season} races={races} onSelectRace={(race) => openDetail(race, 'card')} />
      </div>

      {resultsError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          <span className="min-w-0">{resultsError}</span>
          <button
            type="button"
            onClick={retryLoad}
            className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg border border-amber-400/40 px-3 font-semibold text-amber-100 hover:bg-amber-500/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> Retry results
          </button>
        </div>
      )}

      {/* Video-1 3-to-4 Split Showcase: gap opens between 2nd & 3rd card to reveal Featured Round Specs */}
      <section aria-label={`${data.season} season telemetry summary`} className="rc-split-grid">
        {/* Card 1 */}
        <div
          className="rc-split-card rc-rise flex min-w-0 flex-col justify-between rounded-xl border p-4"
          style={{ '--rc-step': 1.1 } as React.CSSProperties}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-gray-400">Completed</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          </div>
          <div className="my-3 flex items-baseline gap-1.5">
            <span className="font-f1 text-3xl font-black text-white tabular-nums">{completedCount}</span>
            <span className="text-xs font-medium text-gray-400">/ {counts.finalCalendar} held or remaining</span>
          </div>
          <div className="space-y-1.5">
            <div className="h-1.5 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
              <div className="h-full rounded-full bg-gradient-to-r from-f1-red to-rose-400" style={{ width: `${completionPct}%` }} />
            </div>
            <p className="truncate text-[11px] text-gray-400">
              {lastCompleted?.winner ? `Latest winner: ${lastCompleted.winner}` : `${completionPct}% season complete`}
            </p>
          </div>
        </div>

        {/* Card 2 */}
        <div
          className="rc-split-card rc-rise flex min-w-0 flex-col justify-between rounded-xl border p-4"
          style={{ '--rc-step': 1.5 } as React.CSSProperties}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-gray-400">Remaining</span>
            <Globe2 className="h-4 w-4 text-rose-300" aria-hidden="true" />
          </div>
          <div className="my-3 flex items-baseline gap-1.5">
            <span className="font-f1 text-3xl font-black text-white tabular-nums">{upcomingCount}</span>
            <span className="text-xs font-medium text-gray-400">{upcomingCount === 1 ? 'race left' : 'races left'}</span>
          </div>
          <p className="truncate text-[11px] text-gray-400 tabular-nums">
            {countriesCount} host countries on the {data.season} tour
          </p>
        </div>

        {/* Expanding Middle Focal Spec Card (opens between 2nd & 3rd card) */}
        <div className="rc-split-gap-slot">
          {spotlightRace ? (
            <button
              type="button"
              onClick={() => openDetail(spotlightRace, 'card')}
              className="rc-split-focal-card flex h-full w-full min-w-0 flex-col justify-between rounded-xl p-4 text-left transition-[filter,border-color] hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[11px] font-bold uppercase tracking-[0.16em] text-rose-100/95">
                  {nextRace ? 'Next Round Specs' : 'Featured Round'}
                </span>
                <span className="shrink-0 rounded-md bg-black/35 px-2 py-0.5 font-mono text-[11px] font-bold text-rose-100 tabular-nums">
                  R{String(spotlightRace.round).padStart(2, '0')}
                </span>
              </div>
              <div className="my-2.5 min-w-0">
                <p className="truncate font-f1 text-base font-black text-white sm:text-lg">{spotlightRace.name}</p>
                <p className="mt-0.5 truncate text-xs text-rose-100/85">{spotlightRace.circuit}</p>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-rose-100/85 tabular-nums">
                <span className="truncate">{spotlightRace.weekendDates}</span>
                <span className="shrink-0 font-semibold text-white">
                  {spotlightDays !== null && spotlightDays >= 0
                    ? spotlightDays === 0
                      ? 'Race Day'
                      : `${spotlightDays}d away`
                    : spotlightRace.isSprint
                      ? 'Sprint'
                      : spotlightRace.country}
                </span>
              </div>
            </button>
          ) : (
            <div className="rc-split-focal-card flex h-full min-w-0 flex-col justify-between rounded-xl p-4">
              <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-rose-100/95">Season Spec</span>
              <p className="font-f1 text-2xl font-black text-white tabular-nums">{data.season}</p>
              <p className="text-[11px] text-rose-100/85">{counts.scheduled} scheduled · {counts.held} held</p>
            </div>
          )}
        </div>

        {/* Card 3 (slides right when gap opens between 2nd & 3rd) */}
        <div
          className="rc-split-card rc-split-card-third rc-rise flex min-w-0 flex-col justify-between rounded-xl border p-4"
          style={{ '--rc-step': 1.9 } as React.CSSProperties}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-gray-400">Sprint Weekends</span>
            <Zap className="h-4 w-4 text-amber-300" aria-hidden="true" />
          </div>
          <div className="my-3 flex items-baseline gap-1.5">
            <span className="font-f1 text-3xl font-black text-white tabular-nums">{sprintCount}</span>
            <span className="text-xs font-medium text-gray-400">formats</span>
          </div>
          <p className="truncate text-[11px] text-gray-400 tabular-nums">
            {cancelledCount > 0
                ? `${counts.scheduled} scheduled · ${counts.cancelled} cancelled · ${counts.finalCalendar} on final calendar`
                : `${counts.scheduled} scheduled Grand Prix`}
          </p>
        </div>
      </section>

      {/* View Switcher */}
      <div
        role="tablist"
        aria-label="Grand Prix views"
        className="rc-rise grid w-full grid-cols-2 gap-1.5 rounded-xl border border-gray-700/60 bg-gray-900/75 p-1 sm:inline-grid sm:w-auto sm:min-w-[290px]"
        style={{ '--rc-step': 2.2 } as React.CSSProperties}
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
          onPointerEnter={() => preloadWorldTour(data.season ?? selectedSeason)}
          onFocus={() => preloadWorldTour(data.season ?? selectedSeason)}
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
                          <Link
                            to={buildRaceWeekendPath(data.season, nextRace.round)}
                            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-f1-red px-5 py-3 text-sm font-bold text-white shadow-lg shadow-f1-red/20 transition-all hover:bg-red-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                          >
                            <span>Race Weekend Hub</span>
                            <ChevronRight className="h-4 w-4" aria-hidden="true" />
                          </Link>
                          <button
                            type="button"
                            onClick={() => openDetail(nextRace, 'hero')}
                            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/20 bg-black/45 px-5 py-3 text-sm font-bold text-white backdrop-blur-sm transition-all hover:border-white/40 hover:bg-black/65 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                          >
                            <span>View Details &amp; Circuit</span>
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
                  className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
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
              ? `Showing all ${counts.scheduled} scheduled Grand Prix (${counts.held} held, ${counts.remaining} remaining${counts.cancelled > 0 ? `, ${counts.cancelled} cancelled` : ''})`
              : `Showing ${filteredRaces.length} of ${counts.scheduled} scheduled Grand Prix`}
          </p>

          {/* Race Cards Grid */}
          <div className="gp-calendar space-y-8">
            {monthGroups.map((group) => {
              // Searching or filtering always reveals the matches
              const isOpen =
                search.trim() !== '' ||
                filter !== 'all' ||
                (openMonths[group.key] ?? group.races.some((r) => r.round === spotlightRace?.round));
              return (
              <section key={group.key} aria-label={`${group.label} Grand Prix`}>
                <div className="gp-month-heading">
                  <h2>{group.label}</h2>
                  <span>{group.races.length} {group.races.length === 1 ? 'race' : 'races'}</span>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-label={`${isOpen ? 'Hide' : 'Show'} ${group.label} races`}
                    onClick={() => setOpenMonths((m) => ({ ...m, [group.key]: !isOpen }))}
                    className="min-h-[44px] shrink-0 rounded-lg border border-white/10 px-4 text-xs font-semibold text-white focus-visible:ring-2 focus-visible:ring-f1-red md:hidden"
                  >
                    {isOpen ? 'Hide' : 'Show'}
                  </button>
                </div>
                <div className={`gp-race-grid ${isOpen ? 'grid' : 'hidden md:grid'} grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3`}>
            {group.races.map((race, raceIdx) => {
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
                  style={{ '--rc-step': Math.min(4.8, 2.5 + raceIdx * 0.25) } as React.CSSProperties}
                  className={`gp-race-card gpc-card rc-rise fx-tilt group relative flex cursor-pointer flex-col overflow-hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red focus-visible:ring-offset-2 focus-visible:ring-offset-gray-950 motion-reduce:transition-none ${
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
                          <span>{race.locality}</span>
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
                          <Ban className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span className="min-w-0 leading-snug">{race.notes || 'Race cancelled'}</span>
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
            );
            })}
          </div>

          {filteredRaces.length === 0 && (
            <div className="rounded-2xl border border-dashed border-gray-700 bg-gray-900/40 px-5 py-7 text-center sm:py-8">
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
        <WorldTourGlobe season={data.season} races={data.races} />
      )}

      <CalendarSubscribeDialog
        open={subscribeOpen}
        season={data.season}
        races={races}
        onClose={() => setSubscribeOpen(false)}
      />
    </div>
  );
}
