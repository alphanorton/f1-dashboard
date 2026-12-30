import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  Award,
  Ban,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  Clock,
  Disc3,
  Download,
  Flag,
  Gauge,
  Globe,
  Lightbulb,
  Map as MapIcon,
  MapPin,
  PlayCircle,
  Radio,
  Route,
  Share2,
  Timer,
  Trophy,
  Zap,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Skeleton } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { FlagImage } from '@/components/ui/FlagImage';
import { TrackLoop } from '@/components/track/TrackLoop';
import { TrackWeatherWidget } from '@/components/track/TrackWeatherWidget';
import {
  SUPPLEMENTAL_CIRCUITS,
  circuitIdForCalendarName,
  computeRaceDistanceKm,
  type SeasonCircuit,
} from '@/components/track/seasonCircuits';
import { SprintClassification } from '@/components/grandprix/SprintClassification';
import {
  buildRaceInsights,
  findFastestLapForRace,
  formatReportLapTime,
  type ReportFastestLap,
} from '@/components/grandprix/raceReport';
import { fetchStaticJson } from '@/hooks/useCachedData';
import { useAppStore } from '@/hooks/useAppStore';
import { getGrandPrixCalendar, getRaceResults } from '@/services/f1DataService';
import { getSeasonBundle, parseSeasonParam } from '@/lib/seasonData';
import { fetchJolpicaJson } from '@/lib/jolpicaClient';
import { getFlagUrl } from '@/lib/flags';
import { getCircuitPhotoForRace } from '@/lib/circuitPhotos';
import { getTeamColor } from '@/lib/teamColors';
import { buildDriverProfilePath, buildTeamProfilePath } from '@/lib/profiles';
import { heldRaceNumber, scheduledRoundLabel } from '@/lib/points';
import { buildPitStopsPath } from '@/lib/pitStops';
import { buildReplayPath } from '@/lib/sessionReplay';
import { ExportCsvButton, CsvAttributionNote } from '@/components/ui/ExportCsvButton';
import { buildCsvFilename, exportToCsv, JOLPICA_CSV_ATTRIBUTION } from '@/lib/csvExport';
import {
  loadSnapshotQualifying,
} from '@/lib/snapshotQualifying';
import {
  buildGoogleCalendarUrl,
  buildSeasonIcs,
  downloadIcsFile,
  getUserTimeZone,
  hasExactSessionTimes,
  mergeJolpicaSessionTimes,
  resolveRaceSessions,
} from '@/lib/icsCalendar';
import {
  findNextSession,
  findQualifyingForRace,
  formatAllDayDate,
  formatSessionCountdown,
  formatTimeInZone,
  getCircuitTimezone,
  getSessionStatus,
  type SessionState,
} from '@/lib/raceWeekend';
import {
  buildRaceReportPath,
  formatClassificationEntry,
  winnerLapCount,
  type GrandPrixCalendar,
  type GrandPrixRace,
  type JolpicaRace,
  type RaceResults,
} from '@/models/grandPrix';
import { logger } from '@/lib/logger';
import circuitsArchive from '../../public/data/circuits.json';

interface WorldTourLocation {
  calendarCircuit: string;
  trackMapId: string | null;
  latitude: number;
  longitude: number;
}

interface WorldTourFile {
  locations: WorldTourLocation[];
}

interface QualifyingEntryRow {
  position: string;
  code: string;
  name?: string;
  team: string;
  q1?: string;
  q2?: string;
  q3?: string;
}

type ResultTab = 'race' | 'qualifying' | 'sprint' | 'fastest';

const SESSION_BADGE_STYLE: Record<SessionState, string> = {
  live: 'border-f1-red/50 bg-f1-red/20 text-rose-100',
  upcoming: 'border-sky-400/35 bg-sky-500/15 text-sky-200',
  finished: 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200',
  cancelled: 'border-gray-600/50 bg-gray-800/70 text-gray-300',
};

const SESSION_BADGE_LABEL: Record<SessionState, string> = {
  live: 'Live',
  upcoming: 'Upcoming',
  finished: 'Finished',
  cancelled: 'Cancelled',
};

function findCircuitMeta(race: GrandPrixRace): SeasonCircuit | null {
  const archive = circuitsArchive.circuits as SeasonCircuit[];
  const all = [...archive, ...SUPPLEMENTAL_CIRCUITS];
  const aliasId = circuitIdForCalendarName(race.circuit);
  if (aliasId) {
    const found = all.find((c) => c.id === aliasId);
    if (found) return found;
  }
  const needle = race.circuit.toLowerCase();
  return all.find((c) => c.name.toLowerCase() === needle) ?? null;
}

function findCoordinates(
  race: GrandPrixRace,
  circuitMeta: SeasonCircuit | null,
  locations: WorldTourLocation[],
): { latitude: number | null; longitude: number | null } {
  const aliasId = circuitMeta?.id ?? circuitIdForCalendarName(race.circuit);
  const byId = aliasId ? locations.find((l) => l.trackMapId === aliasId) : undefined;
  if (byId) return { latitude: byId.latitude, longitude: byId.longitude };

  const needle = race.circuit.toLowerCase();
  const byName = locations.find((l) => l.calendarCircuit.toLowerCase() === needle);
  if (byName) return { latitude: byName.latitude, longitude: byName.longitude };

  if (typeof circuitMeta?.latitude === 'number' && typeof circuitMeta?.longitude === 'number') {
    return { latitude: circuitMeta.latitude, longitude: circuitMeta.longitude };
  }
  return { latitude: null, longitude: null };
}

export function RaceWeekendHub() {
  const { round: roundParam } = useParams<{ round: string }>();
  const [searchParams] = useSearchParams();
  const selectedSeason = useAppStore((s) => s.selectedSeason);
  const season = searchParams.get('season')
    ? parseSeasonParam(searchParams.get('season'), selectedSeason)
    : selectedSeason;
  const parsedRound = Number.parseInt(roundParam ?? '', 10);

  const [calendar, setCalendar] = useState<GrandPrixCalendar | null>(null);
  const [results, setResults] = useState<RaceResults | null>(null);
  const [fastestLap, setFastestLap] = useState<ReportFastestLap | null>(null);
  const [qualifyingRows, setQualifyingRows] = useState<QualifyingEntryRow[] | null>(null);
  const [locations, setLocations] = useState<WorldTourLocation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [shareCopied, setShareCopied] = useState(false);
  const [shareCopyFailed, setShareCopyFailed] = useState(false);

  const [sessionSource, setSessionSource] = useState<'loading' | 'exact' | 'fallback'>('loading');
  const [enrichedRace, setEnrichedRace] = useState<GrandPrixRace | null>(null);
  const [activeTab, setActiveTab] = useState<ResultTab>('race');
  const [now, setNow] = useState(() => new Date());

  const retryLoad = useCallback(() => setReloadTick((t) => t + 1), []);
  const visitorTimeZone = useMemo(() => getUserTimeZone(), []);

  // Load calendar, results, fastest laps, and circuit coordinates.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    async function load() {
      try {
        const [calRes, resRes, bundleRes, locRes] = await Promise.allSettled([
          getGrandPrixCalendar(season),
          getRaceResults(season),
          getSeasonBundle(season),
          fetchStaticJson<WorldTourFile>(`/data/world-tour-locations-${season}.json`).catch(() =>
            fetchStaticJson<WorldTourFile>('/data/world-tour-locations-2026.json'),
          ),
        ]);

        if (calRes.status === 'rejected') throw calRes.reason;
        if (cancelled) return;

        const loadedCal = calRes.value;
        setCalendar(loadedCal);
        setResults(resRes.status === 'fulfilled' ? resRes.value : null);
        setLocations(locRes.status === 'fulfilled' ? locRes.value.locations ?? [] : []);

        const matchedRace = Number.isFinite(parsedRound)
          ? loadedCal.races.find((r) => r.round === parsedRound)
          : undefined;

        if (matchedRace && bundleRes.status === 'fulfilled') {
          setFastestLap(findFastestLapForRace(bundleRes.value.fastestLaps?.races ?? [], matchedRace));
        } else {
          setFastestLap(null);
        }

        setLoading(false);
      } catch (err) {
        if (!cancelled) {
          logger.error('Failed to load Race Weekend Hub', { season, round: roundParam, error: String(err) });
          setError(err instanceof Error ? err.message : 'Failed to load race weekend data.');
          setLoading(false);
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [season, parsedRound, roundParam, reloadTick]);

  const baseRace = useMemo(
    () => (calendar && Number.isFinite(parsedRound) ? calendar.races.find((r) => r.round === parsedRound) ?? null : null),
    [calendar, parsedRound],
  );

  // Enrich session UTC times from Jolpica when not already present.
  useEffect(() => {
    if (!baseRace) {
      setEnrichedRace(null);
      return;
    }
    setEnrichedRace(baseRace);
    if (baseRace.status === 'cancelled') {
      setSessionSource('fallback');
      return;
    }
    if (hasExactSessionTimes([baseRace])) {
      setSessionSource('exact');
      return;
    }

    const controller = new AbortController();
    setSessionSource('loading');
    fetchJolpicaJson<{ MRData?: { RaceTable?: { Races?: JolpicaRace[] } } }>(
      `/${season}.json?limit=100`,
      { signal: controller.signal },
    )
      .then((payload) => {
        if (controller.signal.aborted) return;
        const schedule = payload.MRData?.RaceTable?.Races ?? [];
        const [merged] = mergeJolpicaSessionTimes([baseRace], schedule);
        setEnrichedRace(merged);
        setSessionSource(hasExactSessionTimes([merged]) ? 'exact' : 'fallback');
      })
      .catch(() => {
        if (!controller.signal.aborted) setSessionSource('fallback');
      });

    return () => controller.abort();
  }, [baseRace, season]);

  // Load qualifying results (snapshot for 2021-2025, Jolpica for 2026).
  useEffect(() => {
    if (!baseRace || baseRace.status === 'cancelled') {
      setQualifyingRows(null);
      return;
    }
    const targetRace = baseRace;
    const controller = new AbortController();
    let cancelled = false;

    async function loadQualifying() {
      const snapshotRaces = await loadSnapshotQualifying(season);
      if (cancelled) return;
      if (snapshotRaces) {
        const match = findQualifyingForRace(snapshotRaces, targetRace);
        if (match) {
          setQualifyingRows(
            match.QualifyingResults.map((r) => ({
              position: r.position,
              code: r.Driver.code,
              team: r.Constructor.name,
              q1: r.Q1,
              q2: r.Q2,
              q3: r.Q3,
            })),
          );
          return;
        }
      }

      try {
        const officialRound = targetRace.officialRound ?? targetRace.round;
        const payload = await fetchJolpicaJson<{
          MRData?: {
            RaceTable?: {
              Races?: Array<{
                round: string;
                raceName: string;
                QualifyingResults?: Array<{
                  position: string;
                  Driver: { code?: string; givenName?: string; familyName?: string };
                  Constructor: { name: string };
                  Q1?: string;
                  Q2?: string;
                  Q3?: string;
                }>;
              }>;
            };
          };
        }>(`/${season}/${officialRound}/qualifying.json?limit=30`, { signal: controller.signal });
        if (cancelled) return;
        const qList = payload.MRData?.RaceTable?.Races?.[0]?.QualifyingResults ?? [];
        if (qList.length > 0) {
          setQualifyingRows(
            qList.map((item) => ({
              position: item.position,
              code: item.Driver.code ?? '',
              name: [item.Driver.givenName, item.Driver.familyName].filter(Boolean).join(' ') || undefined,
              team: item.Constructor.name,
              q1: item.Q1,
              q2: item.Q2,
              q3: item.Q3,
            })),
          );
          return;
        }
      } catch {
        // Leave null so empty state shows cleanly.
      }
      if (!cancelled) setQualifyingRows(null);
    }

    // Re-check snapshot fallback type cleanly if needed
    void loadQualifying().catch(() => {
      if (!cancelled) setQualifyingRows(null);
    });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [baseRace, season]);

  const race = enrichedRace ?? baseRace;
  const sessions = useMemo(() => (race ? resolveRaceSessions(race) : []), [race]);
  const nextSession = useMemo(
    () => (race ? findNextSession(sessions, now, race.status) : null),
    [race, sessions, now],
  );

  // Tick every second while a session is upcoming or live.
  useEffect(() => {
    if (!nextSession) return;
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, [nextSession]);

  const calendarBackPath = season === 2026 ? '/grand-prix' : `/grand-prix?season=${season}`;

  if (loading) {
    return (
      <div className="space-y-6" role="status" aria-label={`Loading ${season} Race Weekend Hub`}>
        <p className="text-sm text-gray-300">Loading {season} Race Weekend Hub...</p>
        <Skeleton className="h-48 rounded-2xl bg-gray-800/60" aria-hidden="true" />
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2" aria-hidden="true">
          <Skeleton className="h-72 rounded-2xl bg-gray-800/40" />
          <Skeleton className="h-72 rounded-2xl bg-gray-800/40" />
        </div>
        <Skeleton className="h-64 rounded-2xl bg-gray-800/30" aria-hidden="true" />
      </div>
    );
  }

  if (error || !calendar) {
    return (
      <div className="space-y-6">
        <PageHeader title="Race Weekend Hub" context="Race weekend" icon={Flag} />
        <ErrorState
          title="Could not load race weekend"
          message={error || 'The Grand Prix schedule could not be loaded right now.'}
          onRetry={retryLoad}
        />
      </div>
    );
  }

  if (!race) {
    return (
      <div className="space-y-6">
        <PageHeader title="Race Weekend Hub" context="Race weekend" icon={Flag} />
        <div className="rounded-2xl border border-dashed border-gray-700 bg-gray-900/40 px-5 py-7 text-center sm:py-8">
          <Flag className="mx-auto h-8 w-8 text-gray-500" aria-hidden="true" />
          <p className="mt-3 text-base font-semibold text-white">Grand Prix not found</p>
          <p className="mt-1 text-sm text-gray-400">
            Round {roundParam ?? '—'} is not on the {season} Formula 1 calendar.
          </p>
          <Link
            to={calendarBackPath}
            className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-lg bg-f1-red px-4 text-sm font-bold text-white transition-colors hover:bg-red-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to {season} calendar
          </Link>
        </div>
      </div>
    );
  }

  const circuitMeta = findCircuitMeta(race);
  const circuitZone = getCircuitTimezone(race);
  const coords = findCoordinates(race, circuitMeta, locations);
  const distanceKm = circuitMeta ? computeRaceDistanceKm(circuitMeta) : null;
  const heroPhoto = getCircuitPhotoForRace(race, season);
  const resultBlock = results?.races?.[String(race.round)];
  const raceEntries = resultBlock?.results ?? [];
  const sprintEntries = resultBlock?.sprint ?? [];
  const winnerLaps = winnerLapCount(raceEntries, resultBlock?.raceLaps);
  const origin = typeof window !== 'undefined' ? window.location.origin : undefined;
  const officialRound = race.officialRound ?? race.round;
  const tyrePath =
    season === 2026 ? `/tyres?round=${officialRound}` : `/tyres?season=${season}&round=${officialRound}`;
  const telemetryPath = season === 2026 ? '/telemetry' : `/telemetry?season=${season}`;
  const trackMapPath = circuitMeta ? `/track-map?circuit=${circuitMeta.id}` : '/track-map';

  const resultTabs: Array<{ id: ResultTab; label: string }> = [
    { id: 'race', label: 'Race' },
    { id: 'qualifying', label: 'Qualifying' },
    ...(race.isSprint || sprintEntries.length > 0 ? [{ id: 'sprint' as const, label: 'Sprint' }] : []),
    { id: 'fastest', label: 'Fastest Lap' },
  ];

  // The merged race report's insights, now part of the hub.
  const raceInsights = buildRaceInsights(race, resultBlock, fastestLap);
  const shareUrl = `${origin ?? ''}${buildRaceReportPath(season, race.round)}`;
  const copyShareLink = async () => {
    setShareCopyFailed(false);
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(shareUrl);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2500);
    } catch {
      setShareCopyFailed(true);
    }
  };

  const handleDownloadWeekendIcs = () => {
    const ics = buildSeasonIcs({
      season,
      races: [race],
      origin,
      calendarName: `${season} ${race.name}`,
    });
    const slug = race.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    downloadIcsFile(ics, `f1-${season}-r${String(race.round).padStart(2, '0')}-${slug}.ics`);
  };

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to={calendarBackPath}
          aria-label={`Back to ${season} Grand Prix calendar`}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-gray-700/70 bg-gray-900/70 px-3 text-xs font-semibold text-gray-200 transition-colors hover:border-rose-300/40 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{season} Calendar</span>
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={copyShareLink}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-f1-red px-3.5 text-xs font-bold text-white transition-colors hover:bg-red-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{shareCopied ? 'Link copied' : 'Copy share link'}</span>
          </button>
          {race.status !== 'cancelled' && (
          <>
            <a
              href={buildGoogleCalendarUrl(race, season, { origin })}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Add ${race.name} to Google Calendar (opens in a new tab)`}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-gray-700/70 bg-gray-900/70 px-3 text-xs font-semibold text-gray-200 transition-colors hover:border-rose-300/40 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
            >
              <CalendarPlus className="h-3.5 w-3.5 text-f1-red" aria-hidden="true" />
              <span>Google Calendar</span>
            </a>
            <button
              type="button"
              onClick={handleDownloadWeekendIcs}
              aria-label={`Download ${race.name} weekend schedule as .ics file`}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-f1-red px-3.5 text-xs font-bold text-white transition-colors hover:bg-red-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Download .ics</span>
            </button>
          </>
          )}
        </div>
      </div>
      {shareCopyFailed && (
        <p role="status" className="break-all rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
          Copying was blocked by the browser — share this link manually: <span className="font-mono">{shareUrl}</span>
        </p>
      )}

      {/* Hero banner + Live countdown */}
      <section
        aria-label={`${race.name} overview`}
        className="relative overflow-hidden rounded-2xl border border-f1-red/30 bg-gradient-to-br from-red-950/50 via-gray-900 to-gray-950 p-5 shadow-xl shadow-red-950/20 ring-1 ring-white/5 sm:p-6"
      >
        {heroPhoto && race.status !== 'cancelled' && (
          <>
            <img
              src={heroPhoto.src}
              alt={`${race.circuit} circuit photo`}
              className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-25"
              loading="eager"
              decoding="async"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-r from-gray-950/95 via-gray-950/80 to-gray-950/60"
            />
          </>
        )}

        <div className="relative z-10 flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-f1-red px-3 py-1 font-f1 text-[11px] font-bold uppercase tracking-wider text-white">
                {scheduledRoundLabel(race.round, calendar ? heldRaceNumber(calendar.races, race.round) : null)} · {season}
              </span>
              {race.isSprint && (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-500/20 px-3 py-1 text-xs font-bold text-amber-200">
                  <Zap className="h-3 w-3" aria-hidden="true" />
                  Sprint weekend
                </span>
              )}
              {race.status === 'cancelled' && (
                <span className="inline-flex items-center gap-1 rounded-full border border-gray-500/50 bg-gray-800/80 px-3 py-1 text-xs font-bold text-gray-200">
                  <Ban className="h-3 w-3" aria-hidden="true" />
                  Cancelled
                </span>
              )}
              {race.status === 'completed' && (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-3 py-1 text-xs font-bold text-emerald-200">
                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  Completed
                </span>
              )}
            </div>

            <h1 className="flex flex-wrap items-center gap-3 font-f1 text-2xl font-black uppercase tracking-tight text-white sm:text-3xl lg:text-4xl">
              {getFlagUrl(race.country) && (
                <FlagImage
                  country={race.country}
                  className="h-7 w-10 shrink-0 rounded-sm object-cover shadow"
                />
              )}
              <span className="min-w-0 text-balance">{race.name}</span>
            </h1>

            <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-gray-300">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-4 w-4 shrink-0 text-f1-red" aria-hidden="true" />
                {race.circuit} · {race.locality}, {race.country}
              </span>
              <span className="inline-flex items-center gap-1.5 tabular-nums">
                <CalendarDays className="h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />
                {race.weekendDates} {season}
              </span>
            </p>

            {race.notes && (
              <p className="inline-flex items-center gap-2 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-200">
                <span>{race.notes}</span>
              </p>
            )}
          </div>

          {/* Live Countdown / Status Panel */}
          <div className="shrink-0 rounded-xl border border-white/15 bg-black/55 p-4 shadow-lg backdrop-blur-sm lg:min-w-[260px]">
            {race.status === 'cancelled' ? (
              <div className="space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Status</p>
                <p className="font-f1 text-xl font-black text-gray-200">Event cancelled</p>
                <p className="text-xs text-gray-400">Removed from the {season} championship schedule.</p>
              </div>
            ) : nextSession?.state === 'live' ? (
              <div className="space-y-1">
                <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#FF5A5A]">
                  <Radio className="h-3.5 w-3.5 animate-pulse" aria-hidden="true" />
                  Session live
                </p>
                <p className="font-f1 text-xl font-black text-white">{nextSession.session.label}</p>
                <Link
                  to="/live"
                  className="mt-2 inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-f1-red px-3 text-xs font-bold text-white hover:bg-red-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  Open Live Timing
                </Link>
              </div>
            ) : nextSession?.state === 'upcoming' && nextSession.target ? (
              <div className="space-y-1">
                <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-sky-300">
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  Next: {nextSession.session.label}
                </p>
                <p className="font-f1 text-2xl font-black tabular-nums text-white" aria-live="off">
                  {formatSessionCountdown(now, nextSession.target)}
                </p>
                {nextSession.session.startUtc ? (
                  <p className="text-xs text-gray-300">
                    {formatTimeInZone(nextSession.session.startUtc, visitorTimeZone)?.fullLabel}
                  </p>
                ) : (
                  <p className="text-xs text-gray-400">{formatAllDayDate(nextSession.session.date)}</p>
                )}
              </div>
            ) : (
              <div className="space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">Weekend complete</p>
                <p className="font-f1 text-lg font-black text-white">
                  {race.winner ? race.winner : 'All sessions finished'}
                </p>
                <p className="text-xs text-gray-400">
                  {race.winner ? 'Grand Prix winner' : `Check results below for ${race.name}.`}
                </p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Session Schedule + Weather */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <section
          aria-label="Weekend session schedule"
          className="rounded-2xl border border-gray-700/60 bg-gray-900/60 rc-crimson-surface p-4 transition-colors hover:border-gray-600/70 sm:p-5"
        >
          <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 font-f1 text-base font-bold uppercase tracking-wider text-white">
                <Clock className="h-4 w-4 text-f1-red" aria-hidden="true" />
                Session Schedule
              </h2>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-gray-400">
                <span className="inline-flex items-center gap-1">
                  <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                  Your time: <strong className="text-gray-200">{visitorTimeZone}</strong>
                </span>
                {circuitZone && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      Circuit: <strong className="text-gray-200">{circuitZone}</strong>
                    </span>
                  </>
                )}
              </p>
            </div>
            {sessionSource === 'fallback' && race.status !== 'cancelled' && (
              <span className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-200">
                Date-only schedule (exact times unavailable)
              </span>
            )}
          </div>

          <ol className="divide-y divide-gray-800/80 overflow-hidden rounded-xl border border-gray-800 bg-gray-950/50">
            {sessions.map((session) => {
              const state = getSessionStatus(session, now, race.status);
              const visitorFmt = session.startUtc
                ? formatTimeInZone(session.startUtc, visitorTimeZone)
                : null;
              const circuitFmt =
                session.startUtc && circuitZone
                  ? formatTimeInZone(session.startUtc, circuitZone)
                  : null;

              return (
                <li
                  key={session.id}
                  aria-current={state === 'live' ? 'true' : undefined}
                  className={`flex flex-col gap-2 px-4 py-3 transition-colors hover:bg-white/[0.03] sm:flex-row sm:items-center sm:justify-between ${
                    state === 'live'
                      ? 'bg-f1-red/10 shadow-[inset_3px_0_0_#E10600]'
                      : state === 'upcoming'
                        ? 'bg-sky-500/[0.06] shadow-[inset_3px_0_0_rgba(56,189,248,0.7)]'
                        : state === 'finished'
                          ? 'opacity-75'
                          : ''
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-white">{session.label}</span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${SESSION_BADGE_STYLE[state]}`}
                      >
                        {state === 'live' && (
                          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-f1-red" aria-hidden="true" />
                        )}
                        {SESSION_BADGE_LABEL[state]}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-gray-400">
                      {circuitFmt
                        ? `Circuit time: ${circuitFmt.fullLabel}`
                        : circuitZone
                          ? `${formatAllDayDate(session.date)} (${circuitZone})`
                          : formatAllDayDate(session.date)}
                    </p>
                  </div>

                  <div className="shrink-0 text-left sm:text-right">
                    {visitorFmt ? (
                      <>
                        <p className="font-f1 text-sm font-bold tabular-nums text-white">
                          {visitorFmt.timeLabel}{' '}
                          <span className="text-xs font-semibold text-gray-400">{visitorFmt.tzLabel}</span>
                        </p>
                        <p className="text-xs text-gray-400">{visitorFmt.dateLabel}</p>
                      </>
                    ) : (
                      <p className="text-xs font-semibold text-gray-300">
                        {formatAllDayDate(session.date)}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>

        {/* Weather Forecast */}
        <section
          aria-label="Circuit weather forecast"
          className="flex flex-col rounded-2xl border border-gray-700/60 bg-gray-900/60 rc-crimson-surface p-4 sm:p-5"
        >
          <TrackWeatherWidget
            circuitId={circuitMeta?.id ?? String(race.round)}
            circuitName={race.circuit}
            city={race.locality}
            country={race.country}
            latitude={coords.latitude}
            longitude={coords.longitude}
            contextNote="Live forecast at the host circuit location (updates automatically when weather data is reachable)."
          />
        </section>
      </div>

      {/* Circuit Info */}
      <section
        aria-label="Circuit information"
        className="rounded-2xl border border-gray-700/60 bg-gray-900/60 rc-crimson-surface p-4 transition-colors hover:border-gray-600/70 sm:p-5"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-f1 text-base font-bold uppercase tracking-wider text-white">
            <Route className="h-4 w-4 text-f1-red" aria-hidden="true" />
            Circuit Info
          </h2>
          <Link
            to={trackMapPath}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-gray-700 bg-gray-800/70 px-3 text-xs font-semibold text-gray-200 transition-colors hover:border-rose-300/40 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
          >
            <MapIcon className="h-3.5 w-3.5 text-f1-red" aria-hidden="true" />
            <span>Open Track Map</span>
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-[minmax(0,280px)_minmax(0,1fr)] md:items-center">
          <div className="flex items-center justify-center rounded-xl border border-gray-800 bg-gray-950/60 p-4">
            <TrackLoop circuit={race.circuit} className="h-auto w-full max-w-[240px]" />
          </div>

          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-gray-800 bg-gray-950/50 p-3 transition-colors hover:border-gray-600/80 hover:bg-gray-950/80">
              <dt className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Length</dt>
              <dd className="mt-1 font-f1 text-lg font-black tabular-nums text-white">
                {circuitMeta?.length ? `${circuitMeta.length.toFixed(3)} km` : '—'}
              </dd>
            </div>
            <div className="rounded-xl border border-gray-800 bg-gray-950/50 p-3 transition-colors hover:border-gray-600/80 hover:bg-gray-950/80">
              <dt className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Laps</dt>
              <dd className="mt-1 font-f1 text-lg font-black tabular-nums text-white">
                {resultBlock?.raceLaps ?? circuitMeta?.laps ?? '—'}
              </dd>
            </div>
            <div className="rounded-xl border border-gray-800 bg-gray-950/50 p-3 transition-colors hover:border-gray-600/80 hover:bg-gray-950/80">
              <dt className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Distance</dt>
              <dd className="mt-1 font-f1 text-lg font-black tabular-nums text-white">
                {resultBlock?.distanceKm
                  ? `${resultBlock.distanceKm} km`
                  : distanceKm
                    ? `${distanceKm.toFixed(1)} km`
                    : '—'}
              </dd>
            </div>
            <div className="rounded-xl border border-gray-800 bg-gray-950/50 p-3 transition-colors hover:border-gray-600/80 hover:bg-gray-950/80">
              <dt className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Turns</dt>
              <dd className="mt-1 font-f1 text-lg font-black tabular-nums text-white">
                {circuitMeta?.turns ?? '—'}
              </dd>
            </div>
            <div className="col-span-2 rounded-xl border border-amber-500/25 bg-amber-950/10 p-3 transition-colors hover:border-amber-400/40 sm:col-span-4">
              <dt className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-400">
                <Timer className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                Lap Record
              </dt>
              <dd className="mt-1 text-sm font-semibold text-white">
                {circuitMeta?.lapRecord || 'Not available in dataset'}
              </dd>
            </div>
          </dl>
        </div>
      </section>

      {/* Weekend Results */}
      <section
        aria-label="Weekend results"
        className="rounded-2xl border border-gray-700/60 bg-gray-900/60 rc-crimson-surface p-4 transition-colors hover:border-gray-600/70 sm:p-5"
      >
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="flex items-center gap-2 font-f1 text-base font-bold uppercase tracking-wider text-white">
            <Trophy className="h-4 w-4 text-amber-400" aria-hidden="true" />
            Weekend Results
          </h2>
          <div
            role="tablist"
            aria-label="Result session tabs"
            className="flex flex-wrap gap-1 rounded-xl border border-gray-800 bg-gray-950/70 p-1"
          >
            {resultTabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`min-h-[38px] rounded-lg px-3 text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red ${
                    active ? 'bg-f1-red text-white' : 'text-gray-400 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {(activeTab === 'race' || activeTab === 'qualifying' || activeTab === 'sprint') && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <CsvAttributionNote />
            {activeTab === 'race' && (
              <ExportCsvButton
                ariaLabel={`Export ${race.name} race results as CSV`}
                disabled={raceEntries.length === 0}
                onClick={() => {
                  exportToCsv(
                    buildCsvFilename({
                      season,
                      dataset: 'race-results',
                      qualifier: `r${race.round}-${race.name}`,
                    }),
                    {
                      headers: ['Position', 'Code', 'Driver', 'Team', 'Points', 'Status', 'Gap', 'Laps'],
                      rows: raceEntries.map((entry) => [
                        entry.pos ?? 'DNF',
                        entry.code,
                        entry.driver,
                        entry.team,
                        entry.points,
                        entry.status,
                        entry.gap ?? '',
                        entry.laps ?? '',
                      ]),
                      attribution: JOLPICA_CSV_ATTRIBUTION,
                    },
                  );
                }}
              />
            )}
            {activeTab === 'qualifying' && (
              <ExportCsvButton
                ariaLabel={`Export ${race.name} qualifying results as CSV`}
                disabled={!qualifyingRows || qualifyingRows.length === 0}
                onClick={() => {
                  exportToCsv(
                    buildCsvFilename({
                      season,
                      dataset: 'qualifying-results',
                      qualifier: `r${race.round}-${race.name}`,
                    }),
                    {
                      headers: ['Position', 'Code', 'Driver', 'Team', 'Q1', 'Q2', 'Q3'],
                      rows: (qualifyingRows ?? []).map((row) => [
                        row.position,
                        row.code,
                        row.name ?? row.code,
                        row.team,
                        row.q1 ?? '',
                        row.q2 ?? '',
                        row.q3 ?? '',
                      ]),
                      attribution: JOLPICA_CSV_ATTRIBUTION,
                    },
                  );
                }}
              />
            )}
            {activeTab === 'sprint' && (
              <ExportCsvButton
                ariaLabel={`Export ${race.name} sprint results as CSV`}
                disabled={sprintEntries.length === 0}
                onClick={() => {
                  exportToCsv(
                    buildCsvFilename({
                      season,
                      dataset: 'sprint-results',
                      qualifier: `r${race.round}-${race.name}`,
                    }),
                    {
                      headers: ['Position', 'Code', 'Driver', 'Team', 'Points'],
                      rows: sprintEntries.map((entry) => [
                        entry.pos,
                        entry.code,
                        entry.driver,
                        entry.team,
                        entry.points,
                      ]),
                      attribution: JOLPICA_CSV_ATTRIBUTION,
                    },
                  );
                }}
              />
            )}
          </div>
        )}

        {activeTab === 'race' && (
          raceEntries.length > 0 ? (
            <ol className="divide-y divide-gray-800/80 overflow-hidden rounded-xl border border-gray-800 bg-gray-950/50">
              {raceEntries.map((entry, idx) => {
                const display = formatClassificationEntry(entry, winnerLaps);
                const color = getTeamColor(entry.team);
                return (
                  <li
                    key={`${entry.code}-${idx}`}
                    className={`flex items-center gap-3 px-4 py-2.5 text-sm transition-colors hover:bg-white/[0.03] ${
                      entry.pos === 1 ? 'bg-amber-400/10' : entry.pos != null && entry.pos <= 3 ? 'bg-white/[0.03]' : ''
                    }`}
                    style={{ boxShadow: `inset 3px 0 0 ${color}` }}
                  >
                    <span
                      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md font-f1 text-xs font-black tabular-nums ${
                        entry.pos === 1
                          ? 'bg-amber-400 text-amber-950'
                          : entry.pos != null && entry.pos <= 3
                            ? 'bg-gray-700 text-white'
                            : 'text-white'
                      }`}
                    >
                      {entry.pos ?? '—'}
                    </span>
                    <div className="min-w-0 flex-1">
                      <Link
                        to={buildDriverProfilePath(entry.code, season)}
                        className="block truncate font-semibold text-white hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                      >
                        {entry.driver}
                      </Link>
                      <Link
                        to={buildTeamProfilePath(entry.team, season)}
                        className="block truncate text-xs text-gray-400 hover:text-gray-200 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                      >
                        {entry.team}
                      </Link>
                    </div>
                    <span className="shrink-0 text-right text-xs tabular-nums text-gray-300">
                      {display.badge ? (
                        <span className="rounded bg-red-500/20 px-1.5 py-0.5 font-bold text-red-300">
                          {display.badge}
                        </span>
                      ) : (
                        display.primary
                      )}
                    </span>
                    <span className="w-10 shrink-0 text-right font-mono text-xs font-bold tabular-nums text-gray-200">
                      {entry.points > 0 ? `+${entry.points}` : '—'}
                    </span>
                  </li>
                );
              })}
            </ol>
          ) : (
            <div className="rounded-xl border border-dashed border-gray-700 bg-gray-950/40 px-5 py-6 text-center">
              <Award className="mx-auto h-7 w-7 text-gray-500" aria-hidden="true" />
              <p className="mt-2 text-sm font-semibold text-white">Race classification pending</p>
              <p className="mt-1 text-xs text-gray-400">
                Full finishing positions and points will appear once the Grand Prix finishes.
              </p>
            </div>
          )
        )}

        {activeTab === 'qualifying' && (
          qualifyingRows && qualifyingRows.length > 0 ? (
            <div className="overflow-x-auto rounded-xl border border-gray-800 bg-gray-950/50">
              <table className="responsive-card-table w-full min-w-[480px] text-left text-xs">
                <thead className="border-b border-gray-800 text-[11px] uppercase tracking-wider text-gray-400">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Pos</th>
                    <th className="px-3 py-2 font-semibold">Driver</th>
                    <th className="px-3 py-2 font-semibold">Team</th>
                    <th className="px-3 py-2 font-semibold">Q1</th>
                    <th className="px-3 py-2 font-semibold">Q2</th>
                    <th className="px-3 py-2 font-semibold">Q3</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-800/70">
                  {qualifyingRows.map((row) => (
                    <tr
                      key={`${row.position}-${row.code}`}
                      className={`text-gray-200 transition-colors hover:bg-white/[0.03] ${Number(row.position) === 1 ? 'bg-amber-400/10' : ''}`}
                    >
                      <td data-label="Pos" className="px-3 py-2 font-f1 font-black tabular-nums text-white">{row.position}</td>
                      <td data-label="Driver" className="px-3 py-2 font-semibold text-white">
                        <Link
                          to={buildDriverProfilePath(row.code, season)}
                          className="hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                        >
                          {row.name ?? row.code}
                        </Link>
                      </td>
                      <td data-label="Team" className="px-3 py-2 text-gray-400">
                        <Link
                          to={buildTeamProfilePath(row.team, season)}
                          className="hover:text-gray-200 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                        >
                          {row.team}
                        </Link>
                      </td>
                      <td data-label="Q1" className="px-3 py-2 font-mono tabular-nums">{row.q1 || '—'}</td>
                      <td data-label="Q2" className="px-3 py-2 font-mono tabular-nums">{row.q2 || '—'}</td>
                      <td data-label="Q3" className="px-3 py-2 font-mono font-bold tabular-nums text-amber-200">{row.q3 || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-gray-700 bg-gray-950/40 px-5 py-6 text-center">
              <Timer className="mx-auto h-7 w-7 text-gray-500" aria-hidden="true" />
              <p className="mt-2 text-sm font-semibold text-white">Qualifying results not available yet</p>
              <p className="mt-1 text-xs text-gray-400">
                Starting grid order and Q1/Q2/Q3 times appear once qualifying is published.
              </p>
            </div>
          )
        )}

        {activeTab === 'sprint' && (
          sprintEntries.length > 0 ? (
            <SprintClassification raceName={race.name} sprint={sprintEntries} season={season} />
          ) : (
            <div className="rounded-xl border border-dashed border-gray-700 bg-gray-950/40 px-5 py-6 text-center">
              <Zap className="mx-auto h-7 w-7 text-gray-500" aria-hidden="true" />
              <p className="mt-2 text-sm font-semibold text-white">Sprint results pending</p>
              <p className="mt-1 text-xs text-gray-400">
                Points-scoring sprint finishers will appear after the sprint race concludes.
              </p>
            </div>
          )
        )}

        {activeTab === 'fastest' && (
          fastestLap && fastestLap.lap_time ? (
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-purple-500/30 bg-purple-950/20 p-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-purple-300">
                  Fastest Race Lap
                </p>
                <p className="mt-1 text-lg font-black text-white">
                  {fastestLap.driver_code ? (
                    <Link
                      to={buildDriverProfilePath(fastestLap.driver_code, season)}
                      className="hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                    >
                      {fastestLap.driver_name ?? fastestLap.driver_code}
                    </Link>
                  ) : (
                    fastestLap.driver_name ?? 'Unknown'
                  )}
                </p>
                <p className="text-xs text-gray-400">
                  {fastestLap.team ? (
                    <Link
                      to={buildTeamProfilePath(fastestLap.team, season)}
                      className="hover:text-gray-200 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                    >
                      {fastestLap.team}
                    </Link>
                  ) : (
                    ''
                  )}
                  {fastestLap.lap_number ? ` · Lap ${fastestLap.lap_number}` : ''}
                </p>
              </div>
              <p className="font-f1 text-3xl font-black tabular-nums text-purple-200">
                {formatReportLapTime(fastestLap.lap_time)}
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-gray-700 bg-gray-950/40 px-5 py-6 text-center">
              <Gauge className="mx-auto h-7 w-7 text-gray-500" aria-hidden="true" />
              <p className="mt-2 text-sm font-semibold text-white">Fastest lap not recorded yet</p>
              <p className="mt-1 text-xs text-gray-400">
                The fastest race lap will appear here once published for this round.
              </p>
            </div>
          )
        )}
      </section>

      {raceInsights.length > 0 && (
        <section aria-label="Race insights" className="rounded-2xl border border-gray-800 bg-gray-950/60 p-5">
          <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-gray-200">
            <Lightbulb className="h-4 w-4 text-amber-300" aria-hidden="true" /> Insights
          </h2>
          <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-gray-200">
            {raceInsights.map((insight) => (
              <li key={insight} className="flex gap-2">
                <span aria-hidden="true" className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-f1-red" />
                <span className="min-w-0">{insight}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Related Features */}
      <section aria-label="Related race weekend tools" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Link
          to={tyrePath}
          className="flex min-h-[56px] items-center gap-3 rounded-xl border border-gray-700/60 bg-gray-900/60 rc-crimson-surface px-4 py-3 text-sm font-semibold text-gray-200 transition-all hover:-translate-y-0.5 hover:border-rose-300/40 hover:bg-gray-800/80 hover:text-white hover:shadow-lg hover:shadow-black/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
        >
          <Disc3 className="h-5 w-5 shrink-0 text-f1-red" aria-hidden="true" />
          <div className="min-w-0">
            <p className="truncate font-bold text-white">Tyre Strategy</p>
            <p className="truncate text-xs font-normal text-gray-400">Stints &amp; compounds</p>
          </div>
        </Link>

        <Link
          to={buildPitStopsPath(season, race.round)}
          className="flex min-h-[56px] items-center gap-3 rounded-xl border border-gray-700/60 bg-gray-900/60 rc-crimson-surface px-4 py-3 text-sm font-semibold text-gray-200 transition-all hover:-translate-y-0.5 hover:border-rose-300/40 hover:bg-gray-800/80 hover:text-white hover:shadow-lg hover:shadow-black/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
        >
          <Timer className="h-5 w-5 shrink-0 text-rose-400" aria-hidden="true" />
          <div className="min-w-0">
            <p className="truncate font-bold text-white">Pit-Stop Analysis</p>
            <p className="truncate text-xs font-normal text-gray-400">Stops &amp; team pace</p>
          </div>
        </Link>

        <Link
          to={telemetryPath}
          className="flex min-h-[56px] items-center gap-3 rounded-xl border border-gray-700/60 bg-gray-900/60 rc-crimson-surface px-4 py-3 text-sm font-semibold text-gray-200 transition-all hover:-translate-y-0.5 hover:border-rose-300/40 hover:bg-gray-800/80 hover:text-white hover:shadow-lg hover:shadow-black/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
        >
          <Activity className="h-5 w-5 shrink-0 text-sky-400" aria-hidden="true" />
          <div className="min-w-0">
            <p className="truncate font-bold text-white">Lap Telemetry</p>
            <p className="truncate text-xs font-normal text-gray-400">Speed traces &amp; sectors</p>
          </div>
        </Link>

        {race.status === 'completed' && (
          <Link
            to={buildReplayPath(season, race.round, 'Race')}
            className="flex min-h-[56px] items-center gap-3 rounded-xl border border-gray-700/60 bg-gray-900/60 rc-crimson-surface px-4 py-3 text-sm font-semibold text-gray-200 transition-all hover:-translate-y-0.5 hover:border-rose-300/40 hover:bg-gray-800/80 hover:text-white hover:shadow-lg hover:shadow-black/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
          >
            <PlayCircle className="h-5 w-5 shrink-0 text-purple-400" aria-hidden="true" />
            <div className="min-w-0">
              <p className="truncate font-bold text-white">Session Replay</p>
              <p className="truncate text-xs font-normal text-gray-400">Replay finished race</p>
            </div>
          </Link>
        )}

        <button
          type="button"
          onClick={handleDownloadWeekendIcs}
          disabled={race.status === 'cancelled'}
          aria-label={`Download ${race.name} weekend calendar file`}
          className="flex min-h-[56px] items-center gap-3 rounded-xl border border-gray-700/60 bg-gray-900/60 rc-crimson-surface px-4 py-3 text-left text-sm font-semibold text-gray-200 transition-all hover:-translate-y-0.5 hover:border-rose-300/40 hover:bg-gray-800/80 hover:text-white hover:shadow-lg hover:shadow-black/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red disabled:cursor-not-allowed disabled:opacity-50"
        >
          <CalendarPlus className="h-5 w-5 shrink-0 text-emerald-400" aria-hidden="true" />
          <div className="min-w-0">
            <p className="truncate font-bold text-white">Add Weekend</p>
            <p className="truncate text-xs font-normal text-gray-400">Download .ics file</p>
          </div>
        </button>
      </section>
    </div>
  );
}
