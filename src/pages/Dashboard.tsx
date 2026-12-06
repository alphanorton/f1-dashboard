import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Trophy, Flag, Zap, Clock3, MapPin, Users, CalendarDays, Hourglass, ArrowUpRight, ChevronRight, Crown } from 'lucide-react';
import { useCachedData } from '@/hooks/useCachedData';
import { FlagImage } from '@/components/ui/FlagImage';
import { DriverAvatar } from '@/components/ui/DriverAvatar';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { getTeamColor2026, getTeamTextColor2026, teamTint } from '@/lib/teamColors';
import { formatShortDate } from '@/lib/utils';
import { getCircuitPhotoForRace, allCircuitPhotos } from '@/lib/circuitPhotos';
import { AnimatedNumber } from '@/components/motion/AnimatedNumber';
import { SectionHeading } from '@/components/dashboard/SectionHeading';
import { SeasonRing } from '@/components/dashboard/SeasonRing';
import { SeasonStrip } from '@/components/dashboard/SeasonStrip';
import { StartLights } from '@/components/dashboard/StartLights';
import { LeaderCard, type LeaderRow } from '@/components/dashboard/LeaderCard';
import { TitleFightCard, computeTitleFight } from '@/components/dashboard/TitleFightCard';
import { ConstructorChampionBanner } from '@/components/standings/ConstructorChampionBanner';
import { computeConstructorTitle } from '@/lib/constructorTitle';
import { revealProps } from '@/lib/reveal';
import { SeasonTimeline } from '@/components/dashboard/SeasonTimeline';
import type { TimelineResults } from '@/lib/seasonTimeline';
import { FormGuideCard, type FormCircuitFacts } from '@/components/dashboard/FormGuideCard';
import { computeFormGuide, type FormResultsData } from '@/lib/formGuide';
import { circuitSlug } from '@/lib/trackPaths';

const NextRaceGlobe = React.lazy(() => import('@/components/grandprix/WorldTourGlobe').then((module) => ({ default: module.NextRaceGlobe })));

interface Race {
  round: number;
  name: string;
  circuit: string;
  country: string;
  locality?: string;
  flag: string;
  date: string;
  weekendDates: string;
  isSprint: boolean;
  status: 'completed' | 'cancelled' | 'upcoming' | 'next';
  winner?: string;
  winnerTeam?: string;
  podium?: string[];
  notes?: string;
}

interface CalendarData {
  season: number;
  races: Race[];
}

interface StandingsData {
  season: number;
  asOfRace?: string;
  asOfRound?: number;
  drivers: Array<{
    position: number;
    name: string;
    code: string;
    driverNumber?: number | null;
    team: string;
    points: number;
    wins?: number;
    podiums?: number;
    gap: number | null;
  }>;
  constructors: Array<{
    position: number;
    name: string;
    shortName: string;
    drivers: string[];
    points: number;
    wins?: number;
    podiums?: number;
    gap: number | null;
  }>;
}

/** Official 2026 lights-out times in each host circuit's local time. */
const RACE_START_TIMES: Array<{ match: RegExp; time: string; timezone: string }> = [
  { match: /australian|albert park/, time: '15:00', timezone: 'AEDT' },
  { match: /chinese|shanghai/, time: '15:00', timezone: 'CST' },
  { match: /japanese|suzuka/, time: '14:00', timezone: 'JST' },
  { match: /bahrain|sakhir/, time: '18:00', timezone: 'AST' },
  { match: /saudi|jeddah/, time: '20:00', timezone: 'AST' },
  { match: /miami/, time: '16:00', timezone: 'EDT' },
  { match: /canadian|montreal/, time: '16:00', timezone: 'EDT' },
  { match: /monaco/, time: '15:00', timezone: 'CEST' },
  { match: /spanish|barcelona|catalunya/, time: '15:00', timezone: 'CEST' },
  { match: /austrian|spielberg|red bull ring/, time: '15:00', timezone: 'CEST' },
  { match: /british|silverstone/, time: '15:00', timezone: 'BST' },
  { match: /belgian|spa-francorchamps/, time: '15:00', timezone: 'CEST' },
  { match: /hungarian|hungaroring|budapest/, time: '15:00', timezone: 'CEST' },
  { match: /dutch|zandvoort|netherlands/, time: '15:00', timezone: 'CEST' },
  { match: /italian|monza/, time: '15:00', timezone: 'CEST' },
  { match: /madrid|madring/, time: '15:00', timezone: 'CEST' },
  { match: /azerbaijan|baku/, time: '15:00', timezone: 'AZT' },
  { match: /singapore|marina bay/, time: '20:00', timezone: 'SGT' },
  { match: /united states|austin|cota|circuit of the americas/, time: '15:00', timezone: 'CDT' },
  { match: /mexico|hermanos rodr[ií]guez/, time: '14:00', timezone: 'CST' },
  { match: /brazil|s[aã]o paulo|interlagos/, time: '14:00', timezone: 'BRT' },
  { match: /las vegas/, time: '20:00', timezone: 'PST' },
  { match: /qatar|lusail/, time: '19:00', timezone: 'AST' },
  { match: /abu dhabi|yas marina|uae/, time: '17:00', timezone: 'GST' },
];

function getRaceStartTime(race: Race) {
  const description = `${race.name} ${race.circuit} ${race.locality ?? ''}`.toLowerCase();
  return RACE_START_TIMES.find((entry) => entry.match.test(description));
}

/** "Max Verstappen (Red Bull Racing)" -> { name, team }. Falls back to the whole string as the name. */
function parseEntry(value: string | undefined | null): { name: string; team: string } | null {
  if (!value) return null;
  const m = value.match(/^(.*?)\s*\((.*)\)\s*$/);
  return m ? { name: m[1].trim(), team: m[2].trim() } : { name: value.trim(), team: '' };
}

function localDateKey(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const SHORT_WEEKDAY_FMT = new Intl.DateTimeFormat('en', { weekday: 'short' });
const LONG_DATE_FMT = new Intl.DateTimeFormat('en', { weekday: 'long', day: 'numeric', month: 'long' });
const SHORT_MONTH_FMT = new Intl.DateTimeFormat('en', { month: 'short' });

/** The three days of the weekend, ending on race day. */
function weekendDays(race: Race) {
  const raceDay = new Date(`${race.date}T12:00:00`);
  const today = localDateKey(new Date());
  return [2, 1, 0].map((back) => {
    const d = new Date(raceDay);
    d.setDate(raceDay.getDate() - back);
    const key = localDateKey(d);
    return {
      back,
      weekday: SHORT_WEEKDAY_FMT.format(d),
      day: d.getDate(),
      isToday: key === today,
      isPast: key < today,
    };
  });
}

const FlagImg = React.memo(function FlagImg({ country, className }: { country: string; className: string }) {
  return <FlagImage country={country} decorative className={className} />;
});

const SprintBadge = React.memo(function SprintBadge({ label = 'Sprint' }: { label?: string }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-xs font-bold text-amber-400">
      <Zap className="h-3 w-3" aria-hidden="true" /> {label}
    </span>
  );
});

const DeferredNextRaceGlobe = React.memo(function DeferredNextRaceGlobe({ race, season }: { race: Race; season: number }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [nearViewport, setNearViewport] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    if (typeof IntersectionObserver === 'undefined') {
      setNearViewport(true);
      return;
    }

    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setNearViewport(true);
        observer.disconnect();
      }
    }, { rootMargin: '280px 0px' });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={containerRef} className="h-full min-h-[250px] min-w-0">
      {nearViewport ? (
        <React.Suspense fallback={<div className="h-full min-h-[250px] rounded-xl border border-white/10 bg-white/[0.035]" aria-label="Loading next race globe" />}>
          <NextRaceGlobe race={race} season={season} />
        </React.Suspense>
      ) : (
        <div aria-hidden="true" className="flex h-full min-h-[250px] items-center justify-center rounded-xl border border-white/10 bg-[radial-gradient(circle_at_38%_48%,rgba(35,78,102,0.24),transparent_46%),linear-gradient(135deg,#0b121b,#070b11)]">
          <span className="h-20 w-20 rounded-full border border-slate-400/20 border-t-[#ff4b55] shadow-[0_0_24px_rgba(255,75,85,0.08)]" />
        </div>
      )}
    </div>
  );
});

const NextRaceCard = React.memo(function NextRaceCard({ race, season }: { race: Race; season: number }) {
  const start = getRaceStartTime(race);
  const raceDate = new Date(`${race.date}T12:00:00`);
  const dateLabel = LONG_DATE_FMT.format(raceDate);
  const days = weekendDays(race);

  return (
    <section className="next-race-card dx-next mo-depth spotlight group relative overflow-hidden rounded-2xl border border-white/10">
      <span aria-hidden="true" className="dx-ghost pointer-events-none absolute -bottom-6 left-3 text-[120px] sm:text-[170px]">
        R{race.round}
      </span>
      <div className="relative grid gap-6 p-5 sm:p-7 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-6">
          <div className="flex flex-wrap items-center gap-2">
            <Flag className="h-4 w-4 text-[#FF5A5A]" aria-hidden="true" />
            <h2 className="font-f1 text-xs font-black uppercase tracking-[0.25em] text-[#FF5A5A]">Next Race</h2>
            <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-xs font-bold uppercase tracking-widest text-gray-300">
              Round {race.round}
            </span>
            {race.isSprint && <SprintBadge label="Sprint weekend" />}
          </div>

          <div className="flex items-start gap-3">
            <FlagImg country={race.country} className="mt-1 h-7 w-10 shrink-0 rounded-sm object-cover shadow-md ring-1 ring-white/10" />
            <div className="min-w-0">
              <p className="text-balance font-f1 text-xl font-black uppercase leading-tight text-white sm:text-2xl lg:text-3xl">{race.name}</p>
              <p className="mt-1.5 flex items-start gap-1.5 text-sm text-gray-400">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {race.circuit}
                  {race.locality ? ` · ${race.locality}` : ''}, {race.country}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
            <div>
              <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.2em] text-gray-400">
                <Clock3 className="h-3.5 w-3.5" aria-hidden="true" /> Grand Prix start
              </p>
              <p className="dx-time mt-1 font-f1 text-4xl font-black tabular-nums text-white sm:text-5xl">
                {start?.time ?? 'TBA'}
                {start && <span className="ml-2 text-sm font-bold text-gray-400">{start.timezone}</span>}
              </p>
              <p className="mt-1 text-xs text-gray-400">{dateLabel} · local circuit time</p>
            </div>
            <StartLights />
          </div>

          <ol className="grid grid-cols-3 gap-2" aria-label="Race weekend days">
            {days.map((d) => (
              <li
                key={d.back}
                className="dx-day"
                data-race={d.back === 0 ? 'true' : undefined}
                data-today={d.isToday ? 'true' : undefined}
                data-past={d.isPast ? 'true' : undefined}
              >
                <span className="text-xs font-bold uppercase tracking-widest">{d.weekday}</span>
                <span className="font-f1 text-xl font-black tabular-nums">{d.day}</span>
                <span className="min-h-[1rem] text-xs font-semibold">{d.back === 0 ? 'Race day' : d.isToday ? 'Today' : ''}</span>
              </li>
            ))}
          </ol>
        </div>

        <div className="min-h-[250px] min-w-0 md:min-h-full">
          <DeferredNextRaceGlobe race={race} season={season} />
        </div>
      </div>
    </section>
  );
});

const ResultCard = React.memo(function ResultCard({ race }: { race: Race }) {
  const entries = (race.podium && race.podium.length > 0 ? race.podium : race.winner ? [race.winner] : [])
    .slice(0, 3)
    .map(parseEntry)
    .filter((e): e is { name: string; team: string } => e !== null);
  const winner = entries[0];
  const winnerTeam = winner?.team || race.winnerTeam || '';
  const color = getTeamColor2026(winnerTeam);
  const photo = getCircuitPhotoForRace(race);

  return (
    <Link
      to="/grand-prix"
      className="dx-result lift group relative flex w-full flex-col overflow-hidden rounded-2xl border border-white/10 bg-surface/80 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
    >
      {photo && (
        <div className="relative h-24 w-full overflow-hidden">
          <img
            src={photo.src}
            alt={`${race.circuit} photo`}
            className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
            loading="lazy"
            decoding="async"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0"
            style={{ background: 'linear-gradient(180deg, rgba(11,13,18,0.15) 0%, rgba(11,13,18,0.55) 62%, rgba(11,13,18,0.96) 100%)' }}
          />
        </div>
      )}
      <div className="flex items-center gap-2 px-4 pt-4">
        <FlagImg country={race.country} className="h-4 w-6 shrink-0 rounded-sm object-cover" />
        <span className="rounded-md border border-white/10 bg-white/5 px-1.5 py-0.5 text-xs font-bold tabular-nums text-gray-300">R{race.round}</span>
        {race.isSprint && <SprintBadge />}
        <span className="ml-auto text-xs tabular-nums text-gray-400">{formatShortDate(race.date)}</span>
      </div>
      <div className="px-4 pt-2">
        <p className="truncate text-sm font-bold text-white">{race.name}</p>
        <p className="truncate text-xs text-gray-400">{race.circuit}</p>
      </div>

      {winner ? (
        <>
          <div
            className="relative mt-3 px-4 py-4"
            style={{ backgroundImage: `linear-gradient(90deg, ${teamTint(color, 0.26)}, transparent 85%)` }}
          >
            <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1" style={{ background: color }} />
            <div className="flex items-center gap-3">
              <span className="dx-pos dx-pos-round dx-pos-lg" data-p="1">
                <Trophy className="h-4 w-4" aria-hidden="true" />
                <span className="sr-only">Winner</span>
              </span>
              <div className="min-w-0">
                <p className="truncate font-f1 text-base font-black uppercase text-white">{winner.name}</p>
                {winnerTeam && (
                  <p className="truncate text-xs font-semibold" style={{ color: getTeamTextColor2026(winnerTeam) }}>
                    {winnerTeam}
                  </p>
                )}
              </div>
            </div>
          </div>
          {entries.length > 1 && (
            <ul className="divide-y divide-white/5 pb-1">
              {entries.slice(1).map((e, i) => (
                <li key={e.name} className="flex items-center gap-3 px-4 py-2.5">
                  <span className="dx-pos dx-pos-round" data-p={i + 2}>
                    {i + 2}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-100">{e.name}</span>
                  {e.team && (
                    <span className="flex shrink-0 items-center gap-1.5 text-xs text-gray-400">
                      <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: getTeamColor2026(e.team) }} />
                      <span className="hidden max-w-[110px] truncate sm:inline">{e.team}</span>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <p className="px-4 py-6 text-sm text-gray-400">Result not available</p>
      )}
    </Link>
  );
});

const UpcomingTile = React.memo(function UpcomingTile({ race }: { race: Race }) {
  const d = new Date(`${race.date}T12:00:00`);
  const day = d.getDate();
  const month = SHORT_MONTH_FMT.format(d);
  const photo = getCircuitPhotoForRace(race);
  return (
    <Link
      to="/grand-prix"
      className="dx-up lift group flex items-stretch overflow-hidden rounded-xl border border-white/10 bg-surface/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
    >
      <div className="flex w-16 shrink-0 flex-col items-center justify-center border-r border-white/10 bg-white/[0.03] py-3">
        <span className="font-f1 text-2xl font-black tabular-nums text-white">{day}</span>
        <span className="text-xs font-bold uppercase tracking-widest text-[#FF5A5A]">{month}</span>
      </div>
      <div className="min-w-0 flex-1 p-3.5">
        <div className="flex items-center gap-2">
          <FlagImg country={race.country} className="h-4 w-6 shrink-0 rounded-sm object-cover" />
          <p className="min-w-0 flex-1 truncate text-sm font-bold text-white">{race.name}</p>
          {race.isSprint && <SprintBadge />}
        </div>
        <p className="mt-1 truncate text-xs text-gray-400">{race.circuit}</p>
        <p className="mt-2 flex items-center gap-1.5 text-xs tabular-nums text-gray-400">
          <CalendarDays className="h-3 w-3" aria-hidden="true" />
          {race.weekendDates} · Round {race.round}
        </p>
      </div>
      {photo && (
        <div className="relative hidden w-14 shrink-0 overflow-hidden sm:block">
          <img
            src={photo.src}
            alt={`${race.circuit} photo`}
            className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-110"
            loading="lazy"
            decoding="async"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0"
            style={{ background: 'linear-gradient(90deg, rgba(11,13,18,0.92) 0%, rgba(11,13,18,0.35) 60%, rgba(11,13,18,0.2) 100%)' }}
          />
        </div>
      )}
      <ChevronRight className="mr-2 h-4 w-4 shrink-0 self-center text-gray-400 transition-transform duration-200 group-hover:translate-x-1" aria-hidden="true" />
    </Link>
  );
});

function DashboardSkeleton() {
  return (
    <div className="space-y-6" aria-hidden="true">
      <Skeleton className="h-64 w-full rounded-2xl" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-72 w-full rounded-2xl" />
        <Skeleton className="h-72 w-full rounded-2xl" />
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Skeleton className="h-52 w-full rounded-2xl" />
        <Skeleton className="h-52 w-full rounded-2xl" />
        <Skeleton className="h-52 w-full rounded-2xl" />
      </div>
    </div>
  );
}

function CircuitGallery() {
  const photos = allCircuitPhotos();
  if (photos.length === 0) return null;
  return (
    <section className="dashboard-section dashboard-stagger-5">
      <SectionHeading
        title="Circuit Aerial Views"
        kicker={`${photos.length} verified photographs across the 2026 calendar`}
        action={{ to: '/grand-prix', label: 'Full calendar' }}
      />
      <div className="stagger-group grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
        {photos.map((photo, i) => (
          <Link
            key={photo.circuit}
            to="/grand-prix"
            style={{ '--i': i } as React.CSSProperties}
            className="dx-up group relative aspect-[16/9] overflow-hidden rounded-xl border border-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
          >
            <img
              src={photo.src}
              alt={`${photo.circuit} photo`}
              className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-110"
              loading="lazy"
              decoding="async"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0"
              style={{ background: 'linear-gradient(180deg, rgba(11,13,18,0.15) 0%, rgba(11,13,18,0.35) 45%, rgba(11,13,18,0.95) 100%)' }}
            />
            <div className="absolute inset-x-0 bottom-0 p-2.5">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-gray-400">Round {photo.round}</p>
              <p className="truncate text-sm font-bold text-white">{photo.circuit}</p>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}

export function Dashboard() {
  const { data: calendarData, loading, error } = useCachedData<CalendarData>('calendar', '/data/calendar.json');
  const { data: standingsData, loading: standingsLoading } = useCachedData<StandingsData>('standings', '/data/standings.json');
  const { data: resultsData } = useCachedData<FormResultsData>('results', '/data/results.json');
  const { data: circuitsData } = useCachedData<{ circuits: Array<FormCircuitFacts & { id: string }> }>('circuits', '/data/circuits.json');

  const calendar = calendarData?.races ?? [];
  const activeRaces = useMemo(() => calendar.filter((r) => r.status !== 'cancelled'), [calendar]);
  const completedRaces = useMemo(() => calendar.filter((r) => r.status === 'completed'), [calendar]);
  const upcomingRaces = useMemo(
    () => calendar.filter((r) => r.status === 'upcoming' || r.status === 'next'),
    [calendar]
  );
  const nextRace = useMemo(
    () => calendar.find((r) => r.status === 'next') ?? upcomingRaces[0],
    [calendar, upcomingRaces]
  );
  const sprintCount = useMemo(() => activeRaces.filter((r) => r.isSprint).length, [activeRaces]);
  const laterRaces = useMemo(() => upcomingRaces.filter((r) => r !== nextRace), [upcomingRaces, nextRace]);

  // Form guide: the top of the championship, read straight from the results data (no projection).
  const formGuide = useMemo(() => {
    if (!standingsData || !resultsData || calendar.length === 0) return null;
    return computeFormGuide({ drivers: standingsData.drivers, results: resultsData, calendar });
  }, [standingsData, resultsData, calendar]);
  const nextCircuit = useMemo(() => {
    if (!formGuide?.nextRace || !circuitsData) return null;
    const slug = circuitSlug(formGuide.nextRace.circuit);
    return slug ? circuitsData.circuits.find((c) => circuitSlug(c.name) === slug) ?? null : null;
  }, [formGuide, circuitsData]);

  const driverRows: LeaderRow[] = useMemo(
    () =>
      (standingsData?.drivers ?? []).slice(0, 3).map((d) => ({
        key: d.code,
        position: d.position,
        name: d.name,
        sub: d.team,
        points: d.points,
        gap: d.gap,
        color: getTeamColor2026(d.team),
        textColor: getTeamTextColor2026(d.team),
        ghost: d.code,
      })),
    [standingsData]
  );
  const constructorRows: LeaderRow[] = useMemo(
    () =>
      (standingsData?.constructors ?? []).slice(0, 3).map((t) => ({
        key: t.name,
        position: t.position,
        name: t.name,
        points: t.points,
        gap: t.gap,
        color: getTeamColor2026(t.name),
        textColor: getTeamTextColor2026(t.name),
        ghost: t.name.slice(0, 3).toUpperCase(),
      })),
    [standingsData]
  );
  const recentCompletedRaces = useMemo(
    () => completedRaces.slice(-3).reverse(),
    [completedRaces]
  );
  const driverLeaderLabel = useMemo(
    () => (computeTitleFight(standingsData?.drivers ?? [], calendar)?.clinched ? 'Champion' : 'Leader'),
    [standingsData?.drivers, calendar]
  );
  const constructorLeaderLabel = useMemo(
    () => (standingsData && computeConstructorTitle(standingsData.constructors, calendar)?.clinched ? 'Champion' : 'Leader'),
    [standingsData, calendar]
  );
  const stats = useMemo(
    () => [
      { label: 'Completed', value: completedRaces.length, icon: Flag, accent: false },
      { label: 'Remaining', value: upcomingRaces.length, icon: Hourglass, accent: false },
      { label: 'Sprints', value: sprintCount, icon: Zap, accent: true },
      { label: 'Grand Prix Rounds', value: activeRaces.length, icon: CalendarDays, accent: false },
    ],
    [completedRaces.length, upcomingRaces.length, sprintCount, activeRaces.length]
  );

  const lastCompletedRace = completedRaces[completedRaces.length - 1] ?? null;
  const lastWinner = useMemo(
    () => parseEntry(lastCompletedRace?.podium?.[0] ?? lastCompletedRace?.winner),
    [lastCompletedRace]
  );
  const heroPhoto = useMemo(
    () => getCircuitPhotoForRace(nextRace ?? lastCompletedRace),
    [nextRace, lastCompletedRace]
  );
  const leadDriver = standingsData?.drivers?.[0] ?? null;
  const secondDriver = standingsData?.drivers?.[1] ?? null;
  const driverMargin = leadDriver && secondDriver ? leadDriver.points - secondDriver.points : null;
  const leadConstructor = standingsData?.constructors?.[0] ?? null;
  const secondConstructor = standingsData?.constructors?.[1] ?? null;
  const constructorMargin = leadConstructor && secondConstructor ? leadConstructor.points - secondConstructor.points : null;

  if (error && !calendarData) {
    return (
      <div className="space-y-6">
        <ErrorState title="Could not load the dashboard" message="The 2026 calendar is unavailable right now." />
      </div>
    );
  }

  if (loading) {
    return <DashboardSkeleton />;
  }

  if (calendar.length === 0) {
    return (
      <div className="space-y-6">
        <EmptyState icon={Flag} title="No races this season" message="The 2026 calendar has no races yet." />
      </div>
    );
  }

  const season = calendarData?.season ?? 2026;
  const seasonProgress = Math.round((completedRaces.length / Math.max(activeRaces.length, 1)) * 100);
  const lastRound = lastCompletedRace?.round;

  return (
    <div className="mo-stage space-y-8">
      {/* Hero */}
      <section
        aria-labelledby="dashboard-hero-heading"
        className="dashboard-hero dx-hero relative overflow-hidden rounded-2xl border border-white/10"
      >
        {heroPhoto && (
          <>
            <img
              src={heroPhoto.src}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              decoding="async"
              className="dx-hero-photo pointer-events-none absolute inset-0 h-full w-full object-cover"
            />
            <div aria-hidden="true" className="dx-hero-scrim pointer-events-none absolute inset-0" />
          </>
        )}

        <div className="relative z-10 p-5 sm:p-6">
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.28fr)_minmax(0,1fr)] lg:items-center lg:gap-7">
            <div className="min-w-0 space-y-3">
              <div className="space-y-1.5">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-semibold">
                  <span className="font-f1 uppercase tracking-[0.22em] text-[#FF5A5A]">Formula 1</span>
                  <span aria-hidden="true" className="text-white/30">·</span>
                  <span className="text-gray-300">{season} World Championship</span>
                  {lastRound && (
                    <>
                      <span aria-hidden="true" className="text-white/30">·</span>
                      <span className="tabular-nums text-gray-400">Round {lastRound} of {activeRaces.length}</span>
                    </>
                  )}
                </p>

                <h1
                  id="dashboard-hero-heading"
                  className="text-balance font-f1 text-2xl font-black tracking-tight text-white sm:text-3xl lg:text-[2rem]"
                >
                  {season} Season Overview
                </h1>

                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-gray-300">
                  {lastCompletedRace && (
                    <span>
                      Latest: <span className="font-semibold text-white">{lastCompletedRace.name}</span>
                    </span>
                  )}
                  {lastCompletedRace && nextRace && <span aria-hidden="true" className="text-white/30">·</span>}
                  {nextRace ? (
                    <span>
                      Up next: <span className="font-semibold text-white">{nextRace.name}</span> ({formatShortDate(nextRace.date)})
                    </span>
                  ) : (
                    <span>Season calendar complete</span>
                  )}
                </p>
              </div>

              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold tracking-wide text-gray-300">Season progress</span>
                  <span className="tabular-nums text-gray-400">
                    {completedRaces.length} of {activeRaces.length} races run
                  </span>
                </div>
                <SeasonStrip races={activeRaces} nextRound={nextRace?.round} />
              </div>
            </div>

            <div className="flex items-center gap-5 border-t border-white/10 pt-4 lg:border-t-0 lg:border-l lg:border-white/10 lg:pt-0 lg:pl-7">
              <SeasonRing percent={seasonProgress} className="h-[88px] w-[88px] shrink-0 sm:h-[104px] sm:w-[104px]" />

              <dl className="grid flex-1 grid-cols-2 gap-x-5 gap-y-3">
                {stats.map(({ label, value, accent }) => (
                  <div key={label} className="min-w-0">
                    <dt className="truncate text-xs font-medium text-gray-400">{label}</dt>
                    <dd className={`mt-0.5 font-f1 text-xl font-black tabular-nums sm:text-2xl ${accent ? 'text-amber-400' : 'text-white'}`}>
                      <AnimatedNumber value={value} />
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>

          {(leadDriver || leadConstructor || lastCompletedRace || nextRace) && (
            <div className="mt-5 grid grid-cols-1 divide-y divide-white/10 border-t border-white/10 pt-2 md:grid-cols-3 md:divide-x md:divide-y-0 md:pt-4">
              {leadDriver && (
                <Link
                  to="/standings"
                  className="group flex min-h-[56px] items-center gap-3 py-3 transition-colors hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red md:py-0 md:pr-5"
                >
                  <DriverAvatar code={leadDriver.code} name={leadDriver.name} team={leadDriver.team} size={38} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-medium text-gray-400">
                      Drivers&apos; leader{leadDriver.wins != null ? ` · ${leadDriver.wins} wins` : ''}
                    </p>
                    <p className="truncate text-sm font-bold text-white transition-colors group-hover:text-[#FF5A5A]">
                      {leadDriver.name}
                    </p>
                    <p className="truncate text-xs font-medium" style={{ color: getTeamTextColor2026(leadDriver.team) }}>
                      {leadDriver.team}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-f1 text-base font-black tabular-nums text-white">{leadDriver.points} <span className="text-[11px] font-semibold text-gray-400">pts</span></p>
                    {driverMargin !== null && driverMargin > 0 && (
                      <p className="text-[11px] font-semibold tabular-nums text-emerald-400">+{driverMargin} ahead</p>
                    )}
                  </div>
                </Link>
              )}

              {leadConstructor && (
                <Link
                  to="/standings"
                  className="group flex min-h-[56px] items-center gap-3 py-3 transition-colors hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red md:px-5 md:py-0"
                >
                  <TeamLogo team={leadConstructor.shortName || leadConstructor.name} size={36} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-medium text-gray-400">
                      Constructors&apos; leader{leadConstructor.wins != null ? ` · ${leadConstructor.wins} wins` : ''}
                    </p>
                    <p className="truncate text-sm font-bold text-white transition-colors group-hover:text-[#FF5A5A]">
                      {leadConstructor.shortName || leadConstructor.name}
                    </p>
                    <p className="truncate text-xs text-gray-400">
                      {leadConstructor.drivers.join(' · ')}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-f1 text-base font-black tabular-nums text-white">{leadConstructor.points} <span className="text-[11px] font-semibold text-gray-400">pts</span></p>
                    {constructorMargin !== null && constructorMargin > 0 && (
                      <p className="text-[11px] font-semibold tabular-nums text-emerald-400">+{constructorMargin} ahead</p>
                    )}
                  </div>
                </Link>
              )}

              {(lastCompletedRace || nextRace) && (
                <Link
                  to="/grand-prix"
                  className="group flex min-h-[56px] items-center gap-3 py-3 transition-colors hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red md:py-0 md:pl-5"
                >
                  <FlagImg
                    country={(lastCompletedRace ?? nextRace)!.country}
                    className="h-6 w-9 shrink-0 rounded-sm object-cover ring-1 ring-white/10"
                  />
                  <div className="min-w-0 flex-1">
                    {lastCompletedRace && lastWinner ? (
                      <>
                        <p className="truncate text-[11px] font-medium text-gray-400">
                          Latest winner · R{lastCompletedRace.round} {lastCompletedRace.country}
                        </p>
                        <p className="truncate text-sm font-bold text-white transition-colors group-hover:text-[#FF5A5A]">
                          {lastWinner.name}
                        </p>
                        <p className="truncate text-xs text-gray-400">
                          {lastWinner.team || lastCompletedRace.name}
                        </p>
                      </>
                    ) : nextRace ? (
                      <>
                        <p className="truncate text-[11px] font-medium text-gray-400">
                          Next Grand Prix · Round {nextRace.round}
                        </p>
                        <p className="truncate text-sm font-bold text-white transition-colors group-hover:text-[#FF5A5A]">
                          {nextRace.name}
                        </p>
                        <p className="truncate text-xs text-gray-400">
                          {nextRace.circuit}
                        </p>
                      </>
                    ) : null}
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-gray-400 transition-transform duration-200 group-hover:translate-x-1" aria-hidden="true" />
                </Link>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Season timeline: every round, coloured by the winning team. */}
      {calendar.length > 0 && <SeasonTimeline calendar={calendar} results={resultsData as unknown as TimelineResults | null} />}

      {/* Form guide (Liquid Glass): real recent results, no prediction. */}
      {formGuide && <FormGuideCard guide={formGuide} circuit={nextCircuit} />}

      {/* Next race */}
      {nextRace ? (
        <NextRaceCard race={nextRace} season={calendarData?.season ?? 2026} />
      ) : (
        <EmptyState icon={Flag} title="No upcoming races" message="All races this season are finished or cancelled." />
      )}

      {/* Championship leaders */}
      <div className="mo-reveal dashboard-section dashboard-stagger-champ" {...revealProps(0)}>
        <SectionHeading
          title="Championship"
          kicker={standingsData?.asOfRace ? `After the ${standingsData.asOfRace}` : 'World drivers & constructors title fight'}
          action={{ to: '/standings', label: 'Full standings' }}
        />
        <TitleFightCard drivers={standingsData?.drivers ?? []} races={calendar} />
        {standingsData && (
          <ConstructorChampionBanner
            constructors={standingsData.constructors}
            races={calendar}
            results={resultsData as unknown as Parameters<typeof ConstructorChampionBanner>[0]['results']}
            onlyWhenDecided
          />
        )}
        {standingsLoading ? (
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <Skeleton className="h-72 w-full rounded-2xl" />
            <Skeleton className="h-72 w-full rounded-2xl" />
          </div>
        ) : driverRows.length === 0 ? (
          <div className="mt-4">
            <EmptyState icon={Trophy} title="No standings yet" message="Championship data will appear after the first race." />
          </div>
        ) : (
          <div className="stagger-group mt-4 grid gap-4 lg:grid-cols-2">
            <LeaderCard title="Drivers" icon={Crown} rows={driverRows} index={0} leaderLabel={driverLeaderLabel} />
            <LeaderCard title="Constructors" icon={Users} rows={constructorRows} index={1} leaderLabel={constructorLeaderLabel} />
          </div>
        )}
      </div>

      {/* Recent results */}
      <section className="mo-reveal dashboard-section dashboard-stagger-2" {...revealProps(1)}>
        <SectionHeading title="Recent results" kicker="Podiums from the last three Grands Prix" />
        {recentCompletedRaces.length === 0 ? (
          <EmptyState icon={Trophy} title="No results yet" message="Results appear after the first race of the season." />
        ) : (
          <div className="stagger-group grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {recentCompletedRaces.map((race, i) => (
              <div key={race.round} style={{ '--i': i } as React.CSSProperties} className={i === 0 ? 'flex md:col-span-2 xl:col-span-1' : 'flex'}>
                <ResultCard race={race} />
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Upcoming */}
      <section className="mo-reveal dashboard-section dashboard-stagger-3" {...revealProps(2)}>
        <SectionHeading title="Upcoming races" kicker="After this weekend" action={{ to: '/grand-prix', label: 'Full calendar' }} />
        {laterRaces.length === 0 ? (
          <EmptyState icon={CalendarDays} title="Nothing left to race" message="All remaining rounds are finished or cancelled." />
        ) : (
          <div className="stagger-group grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {laterRaces.slice(0, 5).map((race, i) => (
              <div key={race.round} style={{ '--i': i } as React.CSSProperties} className="flex [&>a]:w-full">
                <UpcomingTile race={race} />
              </div>
            ))}
            <div style={{ '--i': 5 } as React.CSSProperties} className="flex [&>a]:w-full">
              <Link
                to="/grand-prix"
                className="dx-up group flex min-h-[88px] items-center justify-center gap-2 rounded-xl border border-dashed border-white/20 text-sm font-bold text-gray-300 transition-colors hover:border-f1-red/60 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
              >
                Open the full calendar
                <ArrowUpRight className="h-4 w-4 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />
              </Link>
            </div>
          </div>
        )}
      </section>

      {/* Replica parts showcase */}
      <section className="mo-reveal dashboard-section dashboard-stagger-4" {...revealProps(3)}>
        <div className="relative overflow-hidden rounded-2xl border border-white/10">
          <img
            src="/hero-parts.webp"
            alt="F1 Engineering Components"
            className="h-[260px] w-full object-cover object-center md:h-[300px]"
            loading="lazy"
            decoding="async"
            {...({ fetchpriority: 'low' } as React.ImgHTMLAttributes<HTMLImageElement>)}
            style={{ objectPosition: '60% center' }}
          />
        </div>
      </section>
    </div>
  );
}

