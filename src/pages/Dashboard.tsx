import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Trophy, Flag, Zap, Clock3, MapPin, Users, CalendarDays, Hourglass, ArrowUpRight, ChevronRight, Crown, Activity, CircleDot, Gauge, Map, RotateCcw, Heart } from 'lucide-react';
import { useCachedData } from '@/hooks/useCachedData';
import { useAppStore } from '@/hooks/useAppStore';
import { isReducedMotionActive, subscribeReducedMotion } from '@/lib/motionPrefs';
import { seasonDataAvailability, seasonPhaseLabel, useSeasonBundle } from '@/lib/seasonData';
import { FlagImage } from '@/components/ui/FlagImage';
import { DriverAvatar } from '@/components/ui/DriverAvatar';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { getTeamColor2026, getTeamTextColor2026, teamTint } from '@/lib/teamColors';
import { formatShortDate } from '@/lib/utils';
import { getCircuitPhotoForRace } from '@/lib/circuitPhotos';
import { AnimatedNumber } from '@/components/motion/AnimatedNumber';
import { SectionHeading } from '@/components/dashboard/SectionHeading';
import { SeasonRing } from '@/components/dashboard/SeasonRing';
import { SeasonStrip } from '@/components/dashboard/SeasonStrip';
import { StartLights } from '@/components/dashboard/StartLights';
import { LeaderCard, type LeaderRow } from '@/components/dashboard/LeaderCard';
import { TitleFightCard } from '@/components/dashboard/TitleFightCard';
import { ConstructorChampionBanner } from '@/components/standings/ConstructorChampionBanner';
import { SeasonTimeline } from '@/components/dashboard/SeasonTimeline';
import type { TimelineResults } from '@/lib/seasonTimeline';
import { FormGuideCard, type FormCircuitFacts } from '@/components/dashboard/FormGuideCard';
import { computeFormGuide, type FormResultsData } from '@/lib/formGuide';
import { circuitSlug } from '@/lib/trackPaths';
import { NextRaceGlobe } from '@/components/grandprix/worldTour/NextRaceGlobe';
import { NextRaceCountdown, zonedTimeToUtc } from '@/components/dashboard/NextRaceCountdown';
import { FavouritePicker } from '@/components/dashboard/FavouritePicker';
import { heldRaceNumber, seasonCountsLabel, seasonRaceCounts } from '@/lib/points';

const DashboardToolRail = React.memo(function DashboardToolRail() {
  const tools = [
    { label: 'Championship', detail: 'Drivers & teams', to: '/standings', icon: Trophy, tone: 'red' },
    { label: 'Race calendar', detail: 'Rounds & circuits', to: '/grand-prix', icon: CalendarDays, tone: 'cyan' },
    { label: 'Tyre analysis', detail: 'Stints & compounds', to: '/tyres', icon: CircleDot, tone: 'amber' },
    { label: 'Telemetry lab', detail: 'Lap-by-lap data', to: '/telemetry', icon: Activity, tone: 'blue' },
    { label: 'Fastest laps', detail: 'Pace benchmarks', to: '/fastest-laps', icon: Gauge, tone: 'purple' },
    { label: 'Track explorer', detail: 'Circuits worldwide', to: '/track-map', icon: Map, tone: 'green' },
  ];

  return (
    <nav
      className="dashboard-tool-rail dash-rise dash-calm-surface"
      style={{ '--dash-step': 1.35 } as React.CSSProperties}
      aria-label="Explore dashboard analysis"
    >
      <div className="dashboard-tool-rail-heading">
        <span className="dashboard-tool-rail-kicker">Explore the data</span>
        <span className="dashboard-tool-rail-caption">Choose an analysis workspace</span>
      </div>
      <div className="dashboard-tool-grid">
        {tools.map(({ label, detail, to, icon: Icon, tone }, idx) => (
          <Link
            key={to}
            to={to}
            className="dashboard-tool-link dash-tool-rise"
            data-tone={tone}
            style={{ '--tool-idx': idx } as React.CSSProperties}
          >
            <span className="dashboard-tool-icon"><Icon aria-hidden="true" /></span>
            <span className="dashboard-tool-copy">
              <strong>{label}</strong>
              <small>{detail}</small>
            </span>
            <ArrowUpRight aria-hidden="true" className="dashboard-tool-arrow" />
          </Link>
        ))}
      </div>
    </nav>
  );
});

const MiniWorldTourCard = React.lazy(() =>
  import('@/components/grandprix/worldTour/MiniWorldTourCard').then((module) => ({ default: module.MiniWorldTourCard })),
);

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
  officialRound?: number;
  podium?: string[];
  notes?: string;
}

/** Official 2026 lights-out times in each host circuit's local time. */
const RACE_START_TIMES: Array<{ match: RegExp; time: string; timezone: string; zone: string }> = [
  { match: /australian|albert park/, time: '15:00', timezone: 'AEDT', zone: 'Australia/Melbourne' },
  { match: /chinese|shanghai/, time: '15:00', timezone: 'CST', zone: 'Asia/Shanghai' },
  { match: /japanese|suzuka/, time: '14:00', timezone: 'JST', zone: 'Asia/Tokyo' },
  { match: /bahrain|sakhir/, time: '18:00', timezone: 'AST', zone: 'Asia/Bahrain' },
  { match: /saudi|jeddah/, time: '20:00', timezone: 'AST', zone: 'Asia/Riyadh' },
  { match: /miami/, time: '16:00', timezone: 'EDT', zone: 'America/New_York' },
  { match: /canadian|montreal/, time: '16:00', timezone: 'EDT', zone: 'America/Toronto' },
  { match: /monaco/, time: '15:00', timezone: 'CEST', zone: 'Europe/Monaco' },
  { match: /spanish|barcelona|catalunya/, time: '15:00', timezone: 'CEST', zone: 'Europe/Madrid' },
  { match: /austrian|spielberg|red bull ring/, time: '15:00', timezone: 'CEST', zone: 'Europe/Vienna' },
  { match: /british|silverstone/, time: '15:00', timezone: 'BST', zone: 'Europe/London' },
  { match: /belgian|spa-francorchamps/, time: '15:00', timezone: 'CEST', zone: 'Europe/Brussels' },
  { match: /hungarian|hungaroring|budapest/, time: '15:00', timezone: 'CEST', zone: 'Europe/Budapest' },
  { match: /dutch|zandvoort|netherlands/, time: '15:00', timezone: 'CEST', zone: 'Europe/Amsterdam' },
  { match: /italian|monza/, time: '15:00', timezone: 'CEST', zone: 'Europe/Rome' },
  { match: /madrid|madring/, time: '15:00', timezone: 'CEST', zone: 'Europe/Madrid' },
  { match: /azerbaijan|baku/, time: '15:00', timezone: 'AZT', zone: 'Asia/Baku' },
  { match: /singapore|marina bay/, time: '20:00', timezone: 'SGT', zone: 'Asia/Singapore' },
  { match: /united states|austin|cota|circuit of the americas/, time: '15:00', timezone: 'CDT', zone: 'America/Chicago' },
  { match: /mexico|hermanos rodr[ií]guez/, time: '14:00', timezone: 'CST', zone: 'America/Mexico_City' },
  { match: /brazil|s[aã]o paulo|interlagos/, time: '14:00', timezone: 'BRT', zone: 'America/Sao_Paulo' },
  { match: /las vegas/, time: '20:00', timezone: 'PST', zone: 'America/Los_Angeles' },
  { match: /qatar|lusail/, time: '19:00', timezone: 'AST', zone: 'Asia/Qatar' },
  { match: /abu dhabi|yas marina|uae/, time: '17:00', timezone: 'GST', zone: 'Asia/Dubai' },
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
  if (Number.isNaN(raceDay.getTime())) return [];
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
    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-amber-400">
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
    <div ref={containerRef} className="h-full min-h-[210px] min-w-0 sm:min-h-[250px]">
      {nearViewport ? (
        <NextRaceGlobe race={race} season={season} />
      ) : (
        <div aria-hidden="true" className="flex h-full min-h-[210px] items-center justify-center rounded-xl border border-white/10 bg-[radial-gradient(circle_at_38%_48%,rgba(35,78,102,0.24),transparent_46%),linear-gradient(135deg,#0b121b,#070b11)] sm:min-h-[250px]">
          <span className="h-20 w-20 rounded-full border border-slate-400/20 border-t-[#ff4b55] shadow-[0_0_24px_rgba(255,75,85,0.08)]" />
        </div>
      )}
    </div>
  );
});

const DeferredMiniWorldTourCard = React.memo(function DeferredMiniWorldTourCard({
  race,
  season,
}: {
  race: Race | null;
  season: number;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [nearViewport, setNearViewport] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    if (typeof IntersectionObserver === 'undefined') {
      setNearViewport(true);
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setNearViewport(true);
          observer.disconnect();
        }
      },
      { rootMargin: '220px 0px' },
    );
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={containerRef} className="mt-4 min-h-[176px] sm:min-h-[224px]">
      {nearViewport ? (
        <React.Suspense
          fallback={
            <div
              className="h-[176px] rounded-2xl border border-white/10 bg-white/[0.035] sm:h-[224px]"
              aria-label="Loading world tour mini-map"
            />
          }
        >
          <MiniWorldTourCard race={race} season={season} />
        </React.Suspense>
      ) : (
        <div
          aria-hidden="true"
          className="h-[176px] rounded-2xl border border-white/10 bg-white/[0.035] sm:h-[224px]"
        />
      )}
    </div>
  );
});

const NextRaceCard = React.memo(function NextRaceCard({ race, season, heldRound }: { race: Race; season: number; heldRound?: number | null }) {
  const start = getRaceStartTime(race);
  const raceDate = new Date(`${race.date}T12:00:00`);
  const dateLabel = Number.isNaN(raceDate.getTime()) ? (race.weekendDates || 'TBA') : LONG_DATE_FMT.format(raceDate);
  const days = weekendDays(race);

  return (
    <section className="next-race-card dx-next mo-depth spotlight group relative overflow-hidden rounded-2xl border border-white/10">
      <div className="next-race-layout relative grid gap-5 p-4 sm:gap-6 sm:p-7 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="next-race-details flex min-w-0 flex-col gap-4 sm:gap-6">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold">
            <span className="inline-flex items-center gap-1.5 font-f1 font-black uppercase tracking-[0.2em] text-[#FF5A5A] sm:tracking-[0.22em]">
              <Flag className="h-3.5 w-3.5" aria-hidden="true" />
              Next Race
            </span>
            <span aria-hidden="true" className="text-white/30">·</span>
            <span className="tabular-nums text-gray-300">{heldRound != null && heldRound !== race.round ? `Held race ${heldRound} · scheduled round ${race.round}` : `Round ${race.round}`}</span>
            {race.isSprint && (
              <>
                <span aria-hidden="true" className="text-white/30">·</span>
                <SprintBadge label="Sprint weekend" />
              </>
            )}
          </div>

          <div className="flex items-start gap-3">
            <FlagImg country={race.country} className="mt-1 h-6 w-9 shrink-0 rounded-sm object-cover shadow-md ring-1 ring-white/10 sm:h-7 sm:w-10" />
            <div className="min-w-0">
              <p className="text-balance font-f1 text-lg font-black uppercase leading-tight text-white sm:text-2xl lg:text-3xl">{race.name}</p>
              <p className="mt-1 flex items-start gap-1.5 text-xs text-gray-400 sm:mt-1.5 sm:text-sm">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
                <span>
                  {race.circuit}
                  {race.locality ? ` · ${race.locality}` : ''}, {race.country}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3 sm:justify-start sm:gap-x-6 sm:gap-y-4">
            <div>
              <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.18em] text-gray-400 sm:text-xs sm:tracking-[0.2em]">
                <Clock3 className="h-3.5 w-3.5" aria-hidden="true" /> Grand Prix start
              </p>
              <p className="dx-time mt-1 font-f1 text-3xl font-black tabular-nums text-white sm:text-5xl">
                {start?.time ?? 'TBA'}
                {start && <span className="ml-2 text-xs font-bold text-gray-400 sm:text-sm">{start.timezone}</span>}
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
                <span className="text-[11px] font-bold uppercase tracking-widest sm:text-xs">{d.weekday}</span>
                <span className="font-f1 text-lg font-black tabular-nums sm:text-xl">{d.day}</span>
                <span className="min-h-[1rem] text-[11px] font-semibold sm:text-xs">{d.back === 0 ? 'Race day' : d.isToday ? 'Today' : ''}</span>
              </li>
            ))}
          </ol>
        </div>

        <div className="next-race-visual min-h-[210px] min-w-0 sm:min-h-[250px] md:min-h-full">
          <DeferredNextRaceGlobe race={race} season={season} />
        </div>
      </div>
    </section>
  );
});

const ResultCard = React.memo(function ResultCard({ race, season, heldRound }: { race: Race; season: number; heldRound?: number | null }) {
  const entries = (race.podium && race.podium.length > 0 ? race.podium : race.winner ? [race.winner] : [])
    .slice(0, 3)
    .map(parseEntry)
    .filter((e): e is { name: string; team: string } => e !== null);
  const winner = entries[0];
  const winnerTeam = winner?.team || race.winnerTeam || '';
  const color = getTeamColor2026(winnerTeam);
  const photo = getCircuitPhotoForRace(race, season);
  const gpPath = season === 2026 ? '/grand-prix' : `/grand-prix?season=${season}`;

  return (
    <Link
      to={gpPath}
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
      <div className="flex items-center gap-2 px-4 pt-4 text-xs">
        <FlagImg country={race.country} className="h-4 w-6 shrink-0 rounded-sm object-cover ring-1 ring-white/10" />
        <span className="font-bold tabular-nums text-gray-300">{heldRound != null && heldRound !== race.round ? `Held race ${heldRound} · round ${race.round}` : `Round ${race.round}`}</span>
        {race.isSprint && (
          <>
            <span aria-hidden="true" className="text-white/30">·</span>
            <SprintBadge />
          </>
        )}
        <span className="ml-auto tabular-nums text-gray-400">{formatShortDate(race.date)}</span>
      </div>
      <div className="px-4 pt-2">
        <p className="truncate text-sm font-bold text-white">{race.name}</p>
        <p className="truncate text-xs text-gray-400">{race.circuit}</p>
      </div>

      {winner ? (
        <>
          <div
            className="relative mt-3 border-t border-white/10 px-4 py-4"
            style={{ backgroundImage: `linear-gradient(90deg, ${teamTint(color, 0.24)}, transparent 85%)` }}
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[2px]"
              style={{ background: `linear-gradient(90deg, ${color}, transparent 75%)` }}
            />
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

const UpcomingTile = React.memo(function UpcomingTile({ race, season, heldRound }: { race: Race; season: number; heldRound?: number | null }) {
  const d = new Date(`${race.date}T12:00:00`);
  const validDate = !Number.isNaN(d.getTime());
  const day = validDate ? d.getDate() : '--';
  const month = validDate ? SHORT_MONTH_FMT.format(d) : '';
  const photo = getCircuitPhotoForRace(race, season);
  const gpPath = season === 2026 ? '/grand-prix' : `/grand-prix?season=${season}`;
  return (
    <Link
      to={gpPath}
      className="dx-up lift group flex items-stretch overflow-hidden rounded-xl border border-white/10 bg-surface/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
    >
      <div className="flex w-14 shrink-0 flex-col items-center justify-center border-r border-white/10 bg-white/[0.03] py-2.5 sm:w-16 sm:py-3">
        <span className="font-f1 text-xl font-black tabular-nums text-white sm:text-2xl">{day}</span>
        <span className="text-[11px] font-bold uppercase tracking-widest text-[#FF5A5A] sm:text-xs">{month}</span>
      </div>
      <div className="min-w-0 flex-1 p-3 sm:p-3.5">
        <div className="flex items-center gap-2">
          <FlagImg country={race.country} className="h-4 w-6 shrink-0 rounded-sm object-cover" />
          <p className="min-w-0 flex-1 truncate text-sm font-bold text-white">{race.name}</p>
          {race.isSprint && <SprintBadge />}
        </div>
        <p className="mt-1 truncate text-xs text-gray-400">{race.circuit}</p>
        <p className="mt-2 flex items-center gap-1.5 text-xs tabular-nums text-gray-400">
          <CalendarDays className="h-3 w-3" aria-hidden="true" />
          {race.weekendDates} · {heldRound != null && heldRound !== race.round ? `Held race ${heldRound} · scheduled round ${race.round}` : `Round ${race.round}`}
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

/**
 * Placeholder for a section whose data is missing from a partial bundle.
 * Sections are labelled unavailable (with a retry) instead of rendering
 * empty or zero-filled cards that look like real data.
 */
const UnavailableNote = React.memo(function UnavailableNote({
  title,
  message,
  onRetry,
}: {
  title: string;
  message: string;
  onRetry: () => void;
}) {
  return (
    <section
      aria-label={title}
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-white/20 bg-white/[0.03] px-4 py-4"
    >
      <div className="min-w-0">
        <h2 className="font-f1 text-sm font-black uppercase tracking-wide text-white">{title}</h2>
        <p className="mt-1 text-sm text-gray-400">{message}</p>
      </div>
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex min-h-[40px] shrink-0 items-center rounded-lg border border-white/20 px-3 py-1.5 text-xs font-bold text-gray-100 transition-colors hover:border-white/40 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
      >
        Retry loading
      </button>
    </section>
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

export function Dashboard() {
  const selectedSeason = useAppStore((s) => s.selectedSeason);
  const setSelectedSeason = useAppStore((s) => s.setSelectedSeason);
  const introReplayTick = useAppStore((s) => s.introReplayTick);
  const favouriteDriver = useAppStore((s) => s.favouriteDriver);
  const favouriteTeam = useAppStore((s) => s.favouriteTeam);
  const triggerIntroReplay = useAppStore((s) => s.triggerIntroReplay);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => isReducedMotionActive());

  useEffect(() => {
    setReducedMotion(isReducedMotionActive());
    return subscribeReducedMotion(setReducedMotion);
  }, []);

  const seasonQuery = useSeasonBundle(selectedSeason);
  const calendarData = seasonQuery.data?.calendar ?? null;
  const standingsData = seasonQuery.data?.standings ?? null;
  const resultsData = (seasonQuery.data?.results ?? null) as unknown as FormResultsData | null;
  const loading = seasonQuery.isLoading;
  const standingsLoading = seasonQuery.isLoading;
  const error = seasonQuery.error ? (seasonQuery.error instanceof Error ? seasonQuery.error.message : 'Failed to load season') : null;
  const refetchCalendar = () => {
    void seasonQuery.refetch();
  };
  const { data: circuitsData } = useCachedData<{ circuits: Array<FormCircuitFacts & { id: string }> }>('circuits', '/data/circuits.json');

  const calendar = useMemo(() => calendarData?.races ?? [], [calendarData?.races]);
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

  const availability = useMemo(
    () =>
      seasonDataAvailability({
        calendar: calendarData,
        standings: standingsData,
        results: seasonQuery.data?.results ?? null,
      }),
    [calendarData, standingsData, seasonQuery.data?.results],
  );
  const driverRows: LeaderRow[] = useMemo(
    () =>
      (standingsData?.drivers ?? [])
        .filter((d) => d.name?.trim())
        .slice(0, 3)
        .map((d) => ({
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
      (standingsData?.constructors ?? [])
        .filter((t) => (t.shortName || t.name)?.trim())
        .slice(0, 3)
        .map((t) => {
          const displayName = t.shortName?.trim() ? t.shortName : t.name;
          return {
            key: displayName,
            position: t.position,
            name: displayName,
            sub: t.drivers?.length ? t.drivers.join(' · ') : undefined,
            points: t.points,
            gap: t.gap,
            color: getTeamColor2026(displayName),
            textColor: getTeamTextColor2026(displayName),
            ghost: displayName.slice(0, 3).toUpperCase(),
          };
        }),
    [standingsData]
  );
  const recentCompletedRaces = useMemo(
    () => completedRaces.slice(-3).reverse(),
    [completedRaces]
  );
  // The champion badge itself lives on the champion banners above these
  // cards; repeating "Champion" here just duplicated it.
  const driverLeaderLabel = 'Leader';
  const constructorLeaderLabel = 'Leader';
  const raceCounts = useMemo(() => seasonRaceCounts(calendar), [calendar]);
  const stats = useMemo(
    () => [
      { label: 'Completed', value: completedRaces.length, icon: Flag, accent: false },
      { label: 'Remaining', value: upcomingRaces.length, icon: Hourglass, accent: false },
      { label: 'Sprints', value: sprintCount, icon: Zap, accent: true },
      { label: raceCounts.cancelled > 0 ? `Held races (${raceCounts.scheduled} scheduled)` : 'Grand Prix Rounds', value: activeRaces.length, icon: CalendarDays, accent: false },
    ],
    [completedRaces.length, upcomingRaces.length, sprintCount, activeRaces.length, raceCounts.cancelled, raceCounts.scheduled]
  );

  const nextRaceStartAt = useMemo(() => {
    if (!nextRace) return null;
    const start = getRaceStartTime(nextRace);
    return start ? zonedTimeToUtc(nextRace.date, start.time, start.zone) : null;
  }, [nextRace]);
  const favouriteDriverRow = favouriteDriver
    ? standingsData?.drivers.find((d) => d.code === favouriteDriver) ?? null
    : null;
  const favouriteTeamRow = favouriteTeam
    ? standingsData?.constructors.find((c) => c.shortName === favouriteTeam || c.name === favouriteTeam) ?? null
    : null;

  const lastCompletedRace = completedRaces[completedRaces.length - 1] ?? null;
  const lastWinner = useMemo(
    () => parseEntry(lastCompletedRace?.podium?.[0] ?? lastCompletedRace?.winner),
    [lastCompletedRace]
  );
  const heroPhoto = useMemo(
    () => getCircuitPhotoForRace(nextRace ?? lastCompletedRace, selectedSeason),
    [nextRace, lastCompletedRace, selectedSeason]
  );
  // A leader without a name (partial standings) is not rendered as a
  // points-only card; the championship section labels it unavailable instead.
  const leadDriver = standingsData?.drivers?.[0]?.name?.trim() ? standingsData.drivers[0] : null;
  const secondDriver = standingsData?.drivers?.[1] ?? null;
  const driverMargin = leadDriver && secondDriver ? leadDriver.points - secondDriver.points : null;
  const leadConstructor =
    standingsData?.constructors?.[0]?.shortName?.trim() || standingsData?.constructors?.[0]?.name?.trim()
      ? standingsData.constructors[0]
      : null;
  const secondConstructor = standingsData?.constructors?.[1] ?? null;
  const constructorMargin = leadConstructor && secondConstructor ? leadConstructor.points - secondConstructor.points : null;

  if (error && !calendarData) {
    return (
      <div className="space-y-4">
        <ErrorState title="Could not load the dashboard" message={`The ${selectedSeason} calendar is unavailable right now.`} onRetry={refetchCalendar} />
        {selectedSeason !== 2026 && (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => setSelectedSeason(2026)}
              className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-white/15 bg-surface px-4 py-2 text-sm font-semibold text-gray-200 transition-colors hover:border-white/30 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
            >
              Switch to 2026 Season
            </button>
          </div>
        )}
      </div>
    );
  }

  if (loading) {
    return <DashboardSkeleton />;
  }

  if (calendar.length === 0) {
    return (
      <div className="space-y-6">
        <EmptyState icon={Flag} title="No races this season" message={`The ${selectedSeason} calendar has no races yet.`} />
      </div>
    );
  }

  const season = calendarData?.season ?? selectedSeason;
  const seasonProgress = Math.round((completedRaces.length / Math.max(activeRaces.length, 1)) * 100);
  const lastRound = lastCompletedRace?.round;
  const animate = !reducedMotion;

  return (
    <div
      key={animate ? `dash-${introReplayTick}` : 'dash-static'}
      className="dashboard-page dash-crimson-stage mo-stage relative space-y-5 overflow-x-clip sm:space-y-8"
      data-dash-animate={animate ? 'true' : 'false'}
    >
      <div aria-hidden="true" className="dash-crimson-aura" />
      {error && calendarData && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300/30 bg-amber-950/30 px-4 py-3 text-sm text-amber-100">
          <span>Showing the last loaded {season} data — refreshing failed ({error}).</span>
          <button
            type="button"
            onClick={refetchCalendar}
            className="inline-flex min-h-[40px] items-center rounded-lg border border-amber-200/40 px-3 py-1.5 text-xs font-bold text-amber-50 transition-colors hover:bg-amber-200/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-200"
          >
            Retry
          </button>
        </div>
      )}

      {seasonQuery.data?.partial && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-300/30 bg-sky-950/30 px-4 py-3 text-sm text-sky-100">
          <span>Showing core {selectedSeason} data — some race details are still loading from the free data source. Retrying automatically; unavailable sections are labelled below.</span>
          <button type="button" onClick={refetchCalendar} className="inline-flex min-h-[40px] items-center rounded-lg border border-sky-200/40 px-3 py-1.5 text-xs font-bold text-sky-50 transition-colors hover:bg-sky-200/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-200">Load full data</button>
        </div>
      )}

      {/* Hero — Screenshot layout with 6.87s center-opening video choreography */}
      <section
        aria-labelledby="dashboard-hero-heading"
        className="dashboard-hero dashboard-command-hero dx-hero dash-center-reveal relative overflow-hidden rounded-2xl border border-white/10"
      >
        {animate && <div aria-hidden="true" className="dash-beam-sweep" />}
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

        <div className="dashboard-hero-main relative z-10 p-4 sm:p-6">
          {/* Phase 1 -> Phase 2 Hero Header Transition (matches reference video: staggered 4-line editorial prelude dissolves as main overview morphs in) */}
          <div className="relative">
            {animate && (
              <div
                aria-hidden="true"
                className="dash-hero-prelude pointer-events-none absolute inset-0 z-20 flex flex-col justify-between gap-5 py-2 sm:flex-row sm:items-center"
              >
                <div className="max-w-lg">
                  <p
                    className="dash-prelude-line mb-2 text-[11px] font-bold uppercase tracking-[0.22em] text-[#FF5A5A]"
                    style={{ '--p-idx': 0 } as React.CSSProperties}
                  >
                    Formula 1 · {season}
                  </p>
                  <p className="font-f1 text-[1.65rem] font-light leading-[1.14] tracking-[-0.025em] text-white sm:text-3xl lg:text-[2.45rem]">
                    <span className="dash-prelude-line" style={{ '--p-idx': 1 } as React.CSSProperties}>
                      Formula 1 Analytics.
                    </span>
                    <span className="dash-prelude-line text-gray-300/90" style={{ '--p-idx': 2 } as React.CSSProperties}>
                      Live Pace,
                    </span>
                    <span className="dash-prelude-line text-gray-300/80" style={{ '--p-idx': 3 } as React.CSSProperties}>
                      Strategy and Precision.
                    </span>
                  </p>
                </div>
                <div
                  className="dash-prelude-line flex max-w-[260px] flex-col gap-3 sm:items-end sm:text-right"
                  style={{ '--p-idx': 3 } as React.CSSProperties}
                >
                  <p className="text-xs leading-relaxed text-gray-300/80 sm:text-sm">
                    Championship standings, race weekend momentum, and trackside pace telemetry.
                  </p>
                  <div className="flex items-center gap-2.5">
                    <span className="h-[2px] w-10 rounded-full bg-gradient-to-r from-[#e10600] to-rose-300/90" />
                    <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-rose-200/85">
                      {season} {seasonPhaseLabel(season, calendar)}
                    </span>
                  </div>
                </div>
              </div>
            )}

            <div className={animate ? 'dash-hero-main-settle' : ''}>
              <div
                className="dash-rise mb-3 flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold sm:mb-4 sm:text-xs"
                style={{ '--dash-step': 3.9 } as React.CSSProperties}
              >
                <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-f1 uppercase tracking-[0.2em] text-[#FF5A5A] sm:tracking-[0.24em]">Formula 1</span>
                  <span aria-hidden="true" className="text-white/30">·</span>
                  <span className="text-gray-200">{season} World Championship</span>
                  {lastRound && (
                    <>
                      <span aria-hidden="true" className="text-white/30">·</span>
                      <span className="tabular-nums text-gray-400">{seasonCountsLabel(calendar)}</span>
                    </>
                  )}
                </p>

                {animate && (
                  <button
                    type="button"
                    onClick={triggerIntroReplay}
                    className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-gray-200 transition-colors hover:border-rose-300/35 hover:bg-rose-950/35 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
                  >
                    <RotateCcw className="h-3.5 w-3.5 text-[#FF5A5A]" aria-hidden="true" />
                    Replay intro
                  </button>
                )}
              </div>

              <div className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-center lg:gap-8">
                <div className="min-w-0 space-y-4 sm:space-y-5">
                  <div className="space-y-1.5">
                    <h1
                      id="dashboard-hero-heading"
                      className="text-balance font-f1 text-2xl font-black tracking-tight text-white sm:text-3xl lg:text-[2.5rem]"
                    >
                      {season} Season Overview
                    </h1>

                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-300 sm:text-sm">
                      {lastCompletedRace && (
                        <span>
                          Latest: <span className="font-semibold text-white">{lastCompletedRace.name}</span>
                        </span>
                      )}
                      {lastCompletedRace && <span aria-hidden="true" className="text-white/30">·</span>}
                      {nextRace ? (
                        <span>
                          Up next: <span className="font-semibold text-white">{nextRace.name}</span> ({formatShortDate(nextRace.date)})
                        </span>
                      ) : (
                        <span>Season calendar complete</span>
                      )}
                    </p>
                  </div>

                  <div className="dash-rise" style={{ '--dash-step': 4.1 } as React.CSSProperties}>
                    <div className="mb-1.5 flex items-center justify-between text-xs">
                      <span className="font-semibold tracking-wide text-gray-200">Season progress</span>
                      <span className="tabular-nums text-gray-400">
                        {completedRaces.length} of {activeRaces.length} held races run
                        {raceCounts.cancelled > 0 ? ` · ${raceCounts.cancelled} of ${raceCounts.scheduled} scheduled rounds cancelled` : ''}
                      </span>
                    </div>
                    <SeasonStrip races={activeRaces} nextRound={nextRace?.round} />
                  </div>
                </div>

                <div className="dashboard-hero-stats flex flex-col gap-5 sm:flex-row sm:items-center sm:gap-7 lg:border-l lg:border-white/10 lg:pl-8">
                  <div
                    className="dash-stat-rise flex justify-center sm:justify-start"
                    style={{ '--stat-idx': 0 } as React.CSSProperties}
                  >
                    <SeasonRing
                      percent={seasonProgress}
                      delayMs={animate ? 3050 : 0}
                      className="h-[108px] w-[108px] shrink-0 sm:h-[124px] sm:w-[124px]"
                    />
                  </div>

                  <dl className="grid flex-1 grid-cols-2 gap-x-6 gap-y-2 sm:gap-x-8">
                    {stats.map(({ label, value, accent }, idx) => (
                      <div
                        key={label}
                        className="dash-stat-rise min-w-0 border-b border-white/10 pb-2.5"
                        style={{ '--stat-idx': idx + 1 } as React.CSSProperties}
                      >
                        <dt className="text-xs font-medium text-gray-400">{label}</dt>
                        <dd
                          className={`mt-1 font-f1 text-2xl font-black tabular-nums sm:text-3xl ${
                            accent ? 'text-amber-400' : 'text-white'
                          }`}
                        >
                          <AnimatedNumber
                            value={value}
                            durationMs={1250}
                            delayMs={animate ? 3120 + idx * 140 : 0}
                          />
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              </div>
            </div>
          </div>

          {/* 3-card initial strip that splits open between Card 1 and Card 2 to reveal the glowing Crimson Focal Card (Video 1) */}
          {(leadDriver || leadConstructor || lastCompletedRace || nextRace) && (
            <div className="dash-split-grid mt-6 border-t border-white/10 pt-5">
              {leadDriver && (
                <div
                  className={`dash-leader-rise dash-split-card flex min-h-[68px] items-center gap-3 rounded-xl bg-white/[0.04] p-3 ${favouriteDriver === leadDriver.code ? 'ring-2 ring-rose-400/70' : ''}`}
                  style={{ '--leader-idx': 0 } as React.CSSProperties}
                >
                  <DriverAvatar code={leadDriver.code} name={leadDriver.name} team={leadDriver.team} size={38} season={season} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11px] font-medium text-gray-400">
                      Drivers&apos; leader{leadDriver.wins != null ? ` · ${leadDriver.wins} wins` : ''}
                    </p>
                    <p className="flex items-center gap-1.5 truncate text-sm font-bold text-white">
                      {leadDriver.name}
                      {favouriteDriver === leadDriver.code && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-rose-300/40 bg-rose-400/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rose-200">
                          <Heart className="h-3 w-3" aria-hidden="true" /> Favourite
                        </span>
                      )}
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
                </div>
              )}

              {/* Gap-opened Glowing Crimson Focal Card (Video 1 "Total Findings" pop-in) */}
              <div className="dash-split-gap-slot">
                <div className="dash-split-focal-card flex h-full min-h-[68px] items-center justify-between gap-3 rounded-xl px-3.5 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-bold uppercase leading-tight tracking-[0.14em] text-rose-100/85">
                      Season Pace
                    </p>
                    <p className="mt-0.5 font-f1 text-xl font-black leading-tight text-white tabular-nums">
                      {seasonProgress}%
                    </p>
                    <p className="text-[11px] leading-snug text-rose-100/80 tabular-nums">
                      {completedRaces.length}/{activeRaces.length} held races complete
                      {raceCounts.cancelled > 0 ? ` · ${raceCounts.cancelled} cancelled` : ''}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-lg border border-white/20 bg-black/25 px-2.5 py-1 font-mono text-[11px] font-bold text-white tabular-nums">
                    R{(lastCompletedRace ? heldRaceNumber(calendar, lastCompletedRace.round) : null) ?? (nextRace ? heldRaceNumber(calendar, nextRace.round) : null) ?? lastRound ?? nextRace?.round ?? 1}
                  </span>
                </div>
              </div>

              {leadConstructor && (
                <div
                  className={`dash-leader-rise dash-split-card flex min-h-[68px] items-center gap-3 rounded-xl bg-white/[0.04] p-3 ${favouriteTeam && (favouriteTeam === leadConstructor.shortName || favouriteTeam === leadConstructor.name) ? 'ring-2 ring-rose-400/70' : ''}`}
                  style={{ '--leader-idx': 1 } as React.CSSProperties}
                >
                  <TeamLogo team={leadConstructor.shortName || leadConstructor.name} size={36} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11px] font-medium text-gray-400">
                      Constructors&apos; leader{leadConstructor.wins != null ? ` · ${leadConstructor.wins} wins` : ''}
                    </p>
                    <p className="flex items-center gap-1.5 truncate text-sm font-bold text-white">
                      {leadConstructor.shortName || leadConstructor.name}
                      {favouriteTeam && (favouriteTeam === leadConstructor.shortName || favouriteTeam === leadConstructor.name) && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-rose-300/40 bg-rose-400/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rose-200">
                          <Heart className="h-3 w-3" aria-hidden="true" /> Favourite
                        </span>
                      )}
                    </p>
                    {leadConstructor.drivers.length > 0 && (
                      <p className="truncate text-xs text-gray-400">
                        {leadConstructor.drivers.join(' · ')}
                      </p>
                    )}
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-f1 text-base font-black tabular-nums text-white">{leadConstructor.points} <span className="text-[11px] font-semibold text-gray-400">pts</span></p>
                    {constructorMargin !== null && constructorMargin > 0 && (
                      <p className="text-[11px] font-semibold tabular-nums text-emerald-400">+{constructorMargin} ahead</p>
                    )}
                  </div>
                </div>
              )}

              {(lastCompletedRace || nextRace) && (
                <div
                  className="dash-leader-rise dash-split-card flex min-h-[68px] items-center gap-3 rounded-xl bg-white/[0.04] p-3"
                  style={{ '--leader-idx': 2 } as React.CSSProperties}
                >
                  <FlagImg
                    country={(lastCompletedRace ?? nextRace)!.country}
                    className="h-6 w-9 shrink-0 rounded-sm object-cover ring-1 ring-white/10"
                  />
                  <div className="min-w-0 flex-1">
                    {lastCompletedRace && lastWinner ? (
                      <>
                        <p className="truncate text-[11px] font-medium text-gray-400">
                          Latest winner · R{heldRaceNumber(calendar, lastCompletedRace.round) ?? lastCompletedRace.round} {lastCompletedRace.country}
                        </p>
                        <p className="truncate text-sm font-bold text-white">
                          {lastWinner.name}
                        </p>
                        <p className="truncate text-xs text-gray-400">
                          {lastWinner.team || lastCompletedRace.name}
                        </p>
                      </>
                    ) : lastCompletedRace ? (
                      <>
                        <p className="truncate text-[11px] font-medium text-gray-400">
                          Latest winner unavailable
                        </p>
                        <p className="truncate text-sm font-bold text-white">
                          {lastCompletedRace.name}
                        </p>
                        <p className="flex items-center gap-2 text-xs text-gray-400">
                          <span className="truncate">Race result still loading.</span>
                          <button
                            type="button"
                            onClick={refetchCalendar}
                            className="shrink-0 font-bold text-rose-200 underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
                          >
                            Retry
                          </button>
                        </p>
                      </>
                    ) : nextRace ? (
                      <>
                        <p className="truncate text-[11px] font-medium text-gray-400">
                          Next Grand Prix · {heldRaceNumber(calendar, nextRace.round) != null && heldRaceNumber(calendar, nextRace.round) !== nextRace.round ? `Held race ${heldRaceNumber(calendar, nextRace.round)} · scheduled round ${nextRace.round}` : `Round ${nextRace.round}`}
                        </p>
                        <p className="truncate text-sm font-bold text-white">
                          {nextRace.name}
                        </p>
                        <p className="truncate text-xs text-gray-400">
                          {nextRace.circuit}
                        </p>
                      </>
                    ) : null}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      <DashboardToolRail />

      {/* Primary race action: the upcoming event remains the page's visual anchor. */}
      <div className="dash-rise" style={{ '--dash-step': 4.1 } as React.CSSProperties}>
        {nextRace ? (
          <>
            <NextRaceCard race={nextRace} season={season} heldRound={heldRaceNumber(calendar, nextRace.round)} />
            <div className="mt-4">
              <NextRaceCountdown race={nextRace} season={season} startAt={nextRaceStartAt} />
            </div>
          </>
        ) : (
          <section className="dashboard-archive-panel dash-calm-surface">
            <div>
              <p className="font-f1 text-xs font-black uppercase tracking-[0.22em] text-rose-300">{season} Season Archive</p>
              <h2 className="font-f1 text-lg font-black text-white sm:text-xl">All {activeRaces.length} Grands Prix completed</h2>
            </div>
            <Link to={season === 2026 ? '/standings' : `/standings?season=${season}`} className="dashboard-archive-link">
              View {season} Standings <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </section>
        )}
        {!nextRace && (
          <div className="mt-4">
            <NextRaceCountdown race={null} season={season} startAt={null} />
          </div>
        )}
      </div>

      {/* Season context stays full-width; analysis is grouped into a two-column workspace. */}
      {calendar.length > 0 && (
        <div className="dash-rise" style={{ '--dash-step': 4.7 } as React.CSSProperties}>
          <SeasonTimeline calendar={calendar} results={resultsData as unknown as TimelineResults | null} />
          {completedRaces.length > 0 && !availability.hasWinners && (
            <div className="mt-3">
              <UnavailableNote
                title="Race winners unavailable"
                message="The timeline shows the calendar, but race winners could not be loaded yet. Retrying automatically."
                onRetry={refetchCalendar}
              />
            </div>
          )}
        </div>
      )}

      <div className="dashboard-analytics-grid">
        <div className="dashboard-main-column">
        {/* Championship leaders */}
        <div className="dashboard-section dash-rise" style={{ '--dash-step': 5.2 } as React.CSSProperties}>
          <SectionHeading
            title="Championship"
            kicker={standingsData?.asOfRace ? `After the ${standingsData.asOfRace}` : undefined}
            action={{ to: selectedSeason === 2026 ? '/standings' : `/standings?season=${selectedSeason}`, label: 'Full standings' }}
          />
          <TitleFightCard drivers={standingsData?.drivers ?? []} races={calendar} season={season} />
          <div className="mt-8">
          {standingsData && (
            <ConstructorChampionBanner
              constructors={standingsData.constructors}
              races={calendar}
              results={resultsData as unknown as Parameters<typeof ConstructorChampionBanner>[0]['results']}
              onlyWhenDecided
              showChampionPhoto
              season={season}
            />
          )}
          </div>
          <DeferredMiniWorldTourCard race={nextRace ?? null} season={season} />
          {standingsLoading ? (
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <Skeleton className="h-72 w-full rounded-2xl" />
              <Skeleton className="h-72 w-full rounded-2xl" />
            </div>
          ) : driverRows.length === 0 && constructorRows.length === 0 ? (
            <div className="mt-8">
              {completedRaces.length > 0 ? (
                <UnavailableNote
                  title="Standings unavailable"
                  message="Championship standings could not be loaded yet. Retrying automatically."
                  onRetry={refetchCalendar}
                />
              ) : (
                <EmptyState icon={Trophy} title="No standings yet" message="Championship data will appear after the first race." />
              )}
            </div>
          ) : (
            <div className="mt-4 grid items-stretch gap-4 lg:grid-cols-2">
              {driverRows.length > 0 ? (
                <LeaderCard title="Drivers" icon={Crown} rows={driverRows} index={0} leaderLabel={driverLeaderLabel} />
              ) : (
                <UnavailableNote
                  title="Drivers' standings unavailable"
                  message="Driver names and points could not be loaded yet. Retrying automatically."
                  onRetry={refetchCalendar}
                />
              )}
              {constructorRows.length > 0 ? (
                <LeaderCard title="Constructors" icon={Users} rows={constructorRows} index={1} leaderLabel={constructorLeaderLabel} />
              ) : (
                <UnavailableNote
                  title="Constructors' standings unavailable"
                  message="Team names and points could not be loaded yet. Retrying automatically."
                  onRetry={refetchCalendar}
                />
              )}
            </div>
          )}
        </div>

        {/* Recent results */}
        <section className="dashboard-section dash-rise dx-below-fold" style={{ '--dash-step': 6.0 } as React.CSSProperties}>
          <SectionHeading title="Recent results" />
          {recentCompletedRaces.length === 0 ? (
            <EmptyState icon={Trophy} title="No results yet" message="Results appear after the first race of the season." />
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {recentCompletedRaces.map((race, i) => (
                <div key={race.round} className={i === 0 ? 'flex md:col-span-2 xl:col-span-1' : 'flex'}>
                  <ResultCard race={race} season={season} heldRound={heldRaceNumber(calendar, race.round)} />
                </div>
              ))}
            </div>
          )}
        </section>
        </div>
        <aside className="dashboard-insight-column" aria-label="Season insights and upcoming events">
        {standingsData && availability.hasDriverStandings && (
          <div className="dash-rise" style={{ '--dash-step': 5.4 } as React.CSSProperties}>
            <FavouritePicker
              drivers={standingsData.drivers
                .filter((d) => d.name?.trim())
                .map((d) => ({ code: d.code, name: d.name, team: d.team }))}
              teams={standingsData.constructors.map((c) => c.shortName).filter((name) => name?.trim())}
            />
            {(favouriteDriverRow || favouriteTeamRow) && (
              <div aria-label="Your favourites this season" className="mt-3 rounded-2xl border border-rose-300/25 bg-rose-950/20 p-4">
                {favouriteDriverRow && (
                  <p className="flex items-center gap-2 text-sm text-gray-200">
                    <Heart className="h-4 w-4 shrink-0 text-rose-300" aria-hidden="true" />
                    <span>
                      <span className="font-bold text-white">{favouriteDriverRow.name}</span> is P{favouriteDriverRow.position} with{' '}
                      <span className="font-bold tabular-nums text-white">{favouriteDriverRow.points} points</span> for {favouriteDriverRow.team}.
                    </span>
                  </p>
                )}
                {favouriteTeamRow && (
                  <p className="mt-1.5 flex items-center gap-2 text-sm text-gray-200">
                    <Heart className="h-4 w-4 shrink-0 text-rose-300" aria-hidden="true" />
                    <span>
                      <span className="font-bold text-white">{favouriteTeamRow.shortName}</span> is P{favouriteTeamRow.position} in the constructors' standings with{' '}
                      <span className="font-bold tabular-nums text-white">{favouriteTeamRow.points} points</span>.
                    </span>
                  </p>
                )}
              </div>
            )}
          </div>
        )}
        {/* Recent form is factual: derived only from completed race results.
            Without classifications it would read "Last 0 Grands Prix / 0 pts",
            so label it unavailable instead of rendering zero-filled rows. */}
        {formGuide && formGuide.rounds.length > 0 ? (
          <div className="dash-rise" style={{ '--dash-step': 5.6 } as React.CSSProperties}>
            <FormGuideCard guide={formGuide} circuit={nextCircuit} season={season} />
          </div>
        ) : formGuide && completedRaces.length > 0 ? (
          <div className="dash-rise" style={{ '--dash-step': 5.6 } as React.CSSProperties}>
            <UnavailableNote
              title="Form guide unavailable"
              message="Recent race classifications could not be loaded yet, so form cannot be shown. Retrying automatically."
              onRetry={refetchCalendar}
            />
          </div>
        ) : null}

        {/* Upcoming */}
        <section className="dashboard-section dash-rise dx-below-fold" style={{ '--dash-step': 6.4 } as React.CSSProperties}>
          <SectionHeading title="Upcoming races" action={{ to: season === 2026 ? '/grand-prix' : `/grand-prix?season=${season}`, label: 'Full calendar' }} />
          {laterRaces.length === 0 ? (
            <EmptyState icon={CalendarDays} title="Nothing left to race" message="All remaining rounds are finished or cancelled." />
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {laterRaces.slice(0, 5).map((race) => (
                <div key={race.round} className="flex [&>a]:w-full">
                  <UpcomingTile race={race} season={season} heldRound={heldRaceNumber(calendar, race.round)} />
                </div>
              ))}
              <div className="flex [&>a]:w-full">
                <Link
                  to={season === 2026 ? '/grand-prix' : `/grand-prix?season=${season}`}
                  className="dx-up group flex min-h-[88px] items-center justify-center gap-2 rounded-xl border border-dashed border-white/20 text-sm font-bold text-gray-300 transition-colors hover:border-f1-red/60 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
                >
                  Open the full calendar
                  <ArrowUpRight className="h-4 w-4 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />
                </Link>
              </div>
            </div>
          )}
        </section>
        </aside>
      </div>
    </div>
  );
}

