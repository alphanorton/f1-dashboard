import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Clock,
  Info,
  Loader2,
  Minus,
  RefreshCw,
  Share2,
  Timer,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { ExportCsvButton, CsvAttributionNote } from '@/components/ui/ExportCsvButton';
import { buildCsvFilename, exportToCsv, JOLPICA_CSV_ATTRIBUTION } from '@/lib/csvExport';
import { ShareCardDialog } from '@/components/standings/ShareCardDialog';
import { useAppStore } from '@/hooks/useAppStore';
import {
  isSupportedSeason,
  SUPPORTED_SEASONS,
  useSeasonBundle,
} from '@/lib/seasonData';
import {
  aggregateSeasonPitOverview,
  aggregateTeamPitStats,
  aggregateTimeLostInPits,
  computeDurationHistogram,
  computePitImpact,
  computeStopCountDistribution,
  fetchRacePitStopDataset,
  formatPitDuration,
  MAX_NORMAL_PIT_DURATION_SEC,
  rankFastestPitStops,
  resolveOfficialRound,
  type PitStopRoundMeta,
  type RacePitStopDataset,
} from '@/lib/pitStops';
import { renderPitStopCard } from '@/lib/pitStopCard';
import { buildDriverProfilePath, buildTeamProfilePath } from '@/lib/profiles';
import { buildRaceWeekendPath } from '@/lib/raceWeekend';
import { getTeamColor2026 } from '@/lib/teamColors';
import type { GrandPrixRace } from '@/models/grandPrix';
import { cn } from '@/lib/utils';

type ScopeMode = 'race' | 'season';
type AnalysisTab = 'fastest' | 'teams' | 'distribution' | 'time-lost' | 'impact';

const TAB_ITEMS: Array<{ id: AnalysisTab; label: string }> = [
  { id: 'fastest', label: 'Fastest Stops' },
  { id: 'teams', label: 'Team Pace' },
  { id: 'distribution', label: 'Distribution' },
  { id: 'time-lost', label: 'Time Lost' },
  { id: 'impact', label: 'Position Impact' },
];

const PIT_QUERY_STALE_MS = 1000 * 60 * 30;

function raceMetaFor(race: GrandPrixRace, allRaces: GrandPrixRace[]): PitStopRoundMeta {
  return {
    round: race.round,
    officialRound: resolveOfficialRound(allRaces, race.round),
    raceName: race.name,
    circuit: race.circuit,
    date: race.date,
  };
}

function formatDeltaBadge(delta: number | null) {
  if (delta == null) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-gray-500">
        —
      </span>
    );
  }
  if (delta > 0) {
    return (
      <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 text-xs font-bold text-emerald-300">
        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />+{delta}
      </span>
    );
  }
  if (delta < 0) {
    return (
      <span className="inline-flex items-center gap-1 rounded bg-red-500/15 px-2 py-0.5 text-xs font-bold text-red-300">
        <ArrowDownRight className="h-3.5 w-3.5" aria-hidden="true" />
        {delta}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded bg-gray-700/60 px-2 py-0.5 text-xs font-bold text-gray-300">
      <Minus className="h-3 w-3" aria-hidden="true" />0
    </span>
  );
}

export function PitStops() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const storeSeason = useAppStore((s) => s.selectedSeason);
  const setStoreSeason = useAppStore((s) => s.setSelectedSeason);

  const paramSeason = Number.parseInt(searchParams.get('season') ?? '', 10);
  const season = isSupportedSeason(paramSeason) ? paramSeason : storeSeason;

  const {
    data: bundle,
    isLoading: bundleLoading,
    error: bundleError,
    refetch: refetchBundle,
  } = useSeasonBundle(season);

  const allRaces = useMemo(() => bundle?.calendar?.races ?? [], [bundle]);
  const completedRaces = useMemo(
    () => allRaces.filter((r) => r.status === 'completed'),
    [allRaces],
  );
  const selectableRaces = useMemo(
    () => (completedRaces.length > 0 ? completedRaces : allRaces.filter((r) => r.status !== 'cancelled')),
    [completedRaces, allRaces],
  );

  const paramRound = Number.parseInt(searchParams.get('round') ?? '', 10);
  const initialRound = useMemo(() => {
    if (Number.isFinite(paramRound) && selectableRaces.some((r) => r.round === paramRound)) {
      return paramRound;
    }
    if (completedRaces.length > 0) {
      return completedRaces[completedRaces.length - 1].round;
    }
    return selectableRaces[0]?.round ?? null;
  }, [paramRound, selectableRaces, completedRaces]);

  const [scope, setScope] = useState<ScopeMode>('race');
  const [selectedRound, setSelectedRound] = useState<number | null>(initialRound);
  const [activeTab, setActiveTab] = useState<AnalysisTab>('fastest');
  const [includeOutliers, setIncludeOutliers] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);

  // Sync selectedRound when season or URL changes
  useEffect(() => {
    if (initialRound != null) {
      setSelectedRound((prev) =>
        prev != null && selectableRaces.some((r) => r.round === prev) && !Number.isFinite(paramRound)
          ? prev
          : initialRound,
      );
    } else {
      setSelectedRound(null);
    }
  }, [initialRound, selectableRaces, paramRound]);

  const selectedRace = useMemo(
    () => selectableRaces.find((r) => r.round === selectedRound) ?? null,
    [selectableRaces, selectedRound],
  );

  const selectedMeta = useMemo(
    () => (selectedRace ? raceMetaFor(selectedRace, allRaces) : null),
    [selectedRace, allRaces],
  );

  const updateUrlParams = useCallback(
    (nextSeason: number, nextRound: number | null) => {
      const next = new URLSearchParams();
      if (nextSeason !== 2026) next.set('season', String(nextSeason));
      if (nextRound != null && nextRound > 0) next.set('round', String(nextRound));
      setSearchParams(next, { replace: true });
    },
    [setSearchParams],
  );

  const handleSeasonChange = (nextSeason: number) => {
    if (!isSupportedSeason(nextSeason)) return;
    setStoreSeason(nextSeason);
    setSelectedRound(null);
    updateUrlParams(nextSeason, null);
  };

  const handleRoundChange = (nextRound: number) => {
    setSelectedRound(nextRound);
    updateUrlParams(season, nextRound);
  };

  // Single-race pit-stop query (includes optional lap-by-lap positions for derived impact)
  const raceQuery = useQuery<RacePitStopDataset>({
    queryKey: ['pit-stops', 'race', season, selectedMeta?.officialRound],
    queryFn: ({ signal }) =>
      fetchRacePitStopDataset(season, selectedMeta!, {
        includeLapPositions: true,
        signal,
      }),
    enabled: Boolean(selectedMeta) && scope === 'race',
    staleTime: PIT_QUERY_STALE_MS,
  });

  // Season-wide overview loader (explicitly triggered to avoid unthrottled 24-request bursts on mount)
  const [seasonDatasets, setSeasonDatasets] = useState<RacePitStopDataset[]>([]);
  const [seasonFailed, setSeasonFailed] = useState<Array<{ round: number; raceName: string; message: string }>>([]);
  const [seasonLoading, setSeasonLoading] = useState(false);
  const [seasonProgress, setSeasonProgress] = useState<{ loaded: number; total: number }>({ loaded: 0, total: 0 });
  const [seasonLoadedFor, setSeasonLoadedFor] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    // Reset season overview when switching seasons
    abortRef.current?.abort();
    setSeasonDatasets([]);
    setSeasonFailed([]);
    setSeasonProgress({ loaded: 0, total: 0 });
    setSeasonLoadedFor(null);
    setSeasonLoading(false);
  }, [season]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const loadSeasonOverview = useCallback(async () => {
    if (completedRaces.length === 0) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setSeasonLoading(true);
    setSeasonDatasets([]);
    setSeasonFailed([]);
    setSeasonProgress({ loaded: 0, total: completedRaces.length });

    const collected: RacePitStopDataset[] = [];
    const failed: Array<{ round: number; raceName: string; message: string }> = [];

    // Sequential gentle batches reuse the shared Jolpica rate limiter & React Query cache
    for (let i = 0; i < completedRaces.length; i += 1) {
      if (controller.signal.aborted) break;
      const race = completedRaces[i];
      const meta = raceMetaFor(race, allRaces);
      try {
        const dataset = await queryClient.fetchQuery({
          queryKey: ['pit-stops', 'season-round', season, meta.officialRound],
          queryFn: () =>
            fetchRacePitStopDataset(season, meta, {
              includeLapPositions: false,
              signal: controller.signal,
            }),
          staleTime: PIT_QUERY_STALE_MS,
        });
        collected.push(dataset);
      } catch (err) {
        if (controller.signal.aborted) break;
        failed.push({
          round: race.round,
          raceName: race.name,
          message: err instanceof Error ? err.message : 'Failed to load pit stops',
        });
      }
      if (!controller.signal.aborted) {
        setSeasonDatasets([...collected]);
        setSeasonFailed([...failed]);
        setSeasonProgress({ loaded: i + 1, total: completedRaces.length });
      }
    }

    if (!controller.signal.aborted) {
      setSeasonLoading(false);
      setSeasonLoadedFor(season);
    }
  }, [allRaces, completedRaces, queryClient, season]);

  // Derived analytics for current view
  const raceAnalysis = useMemo(() => {
    const data = raceQuery.data;
    if (!data) return null;
    const raceResults = bundle?.results?.races?.[String(data.meta.round)]?.results;
    const fastestStops = rankFastestPitStops(data.stops, { includeOutliers });
    const cleanFastest = rankFastestPitStops(data.stops, { limit: 10, includeOutliers: false });
    const teamStats = aggregateTeamPitStats(data.stops);
    const stopDistribution = computeStopCountDistribution(data.summaries, raceResults);
    const durationHistogram = computeDurationHistogram(data.stops, 2);
    const { byDriver: driverTimeLost, byTeam: teamTimeLost } = aggregateTimeLostInPits(data.stops);
    const impact = computePitImpact(data.stops, data.lapPositions);
    const excludedOutliers = data.stops.filter((s) => s.isOutlier).length;
    return {
      totalStops: data.stops.length,
      excludedOutliers,
      fastestStops,
      cleanFastest,
      teamStats,
      stopDistribution,
      durationHistogram,
      driverTimeLost,
      teamTimeLost,
      impact,
      hasLapPositions: Boolean(data.lapPositions),
    };
  }, [bundle, includeOutliers, raceQuery.data]);

  const seasonOverview = useMemo(
    () => aggregateSeasonPitOverview(seasonDatasets, completedRaces.length, seasonFailed),
    [completedRaces.length, seasonDatasets, seasonFailed],
  );

  const activeFastestStops = useMemo(() => {
    if (scope === 'race') return raceAnalysis?.fastestStops ?? [];
    if (!includeOutliers) return seasonOverview.fastestStops;
    const all = seasonDatasets.flatMap((d) => d.stops);
    return rankFastestPitStops(all, { limit: 25, includeOutliers: true });
  }, [includeOutliers, raceAnalysis, scope, seasonDatasets, seasonOverview]);

  const activeTeamStats = useMemo(
    () => (scope === 'race' ? raceAnalysis?.teamStats ?? [] : seasonOverview.teamStats),
    [raceAnalysis, scope, seasonOverview],
  );
  const activeStopDist = scope === 'race' ? raceAnalysis?.stopDistribution ?? [] : seasonOverview.stopDistribution;
  const activeHistogram = scope === 'race' ? raceAnalysis?.durationHistogram ?? [] : seasonOverview.durationHistogram;
  const activeDriverTimeLost = scope === 'race' ? raceAnalysis?.driverTimeLost ?? [] : seasonOverview.driverTimeLost;
  const activeTeamTimeLost = scope === 'race' ? raceAnalysis?.teamTimeLost ?? [] : seasonOverview.teamTimeLost;
  const activeTotalStops = scope === 'race' ? raceAnalysis?.totalStops ?? 0 : seasonOverview.totalStops;
  const activeOutliers = scope === 'race' ? raceAnalysis?.excludedOutliers ?? 0 : seasonOverview.excludedOutliers;
  const fastestSingle = scope === 'race' ? raceAnalysis?.cleanFastest[0] ?? null : seasonOverview.fastestStops[0] ?? null;
  const bestTeam = activeTeamStats.find((t) => t.avgSec != null) ?? null;

  const canShareCard = activeFastestStops.length > 0;
  const shareFileName =
    scope === 'race' && selectedRace
      ? `f1-${season}-r${selectedRace.round}-pit-stops.png`
      : `f1-${season}-season-pit-stops.png`;
  const shareTitle =
    scope === 'race' && selectedRace
      ? `${selectedRace.name} Pit Stops`
      : `${season} Season Pit Stops`;

  const drawShareCard = useCallback(
    async (canvas: HTMLCanvasElement) => {
      const scopeTitle =
        scope === 'race' && selectedRace ? selectedRace.name : `${season} Season`;
      const scopeSubtitle =
        scope === 'race' && selectedRace
          ? `Round ${selectedRace.round} · Jolpica pit-lane transit`
          : `${seasonOverview.loadedRounds} of ${seasonOverview.totalCompletedRounds} completed rounds loaded`;
      await renderPitStopCard(canvas, {
        season,
        scopeTitle,
        scopeSubtitle,
        fastestStops: scope === 'race' ? raceAnalysis?.cleanFastest ?? [] : seasonOverview.fastestStops,
        bestTeamName: bestTeam?.team ?? null,
        bestTeamAvgSec: bestTeam?.avgSec ?? null,
        totalStops: activeTotalStops,
        excludedOutliers: activeOutliers,
      });
    },
    [
      activeOutliers,
      activeTotalStops,
      bestTeam,
      raceAnalysis,
      scope,
      season,
      seasonOverview,
      selectedRace,
    ],
  );

  const chartTeamData = useMemo(
    () =>
      activeTeamStats
        .filter((t) => t.avgSec != null && t.medianSec != null)
        .map((t) => ({
          team: t.team.length > 14 ? t.team.replace(' Racing', '').replace(' F1 Team', '') : t.team,
          fullTeam: t.team,
          avg: Number((t.avgSec ?? 0).toFixed(3)),
          median: Number((t.medianSec ?? 0).toFixed(3)),
          stops: t.validStopsCount,
          color: getTeamColor2026(t.team),
        })),
    [activeTeamStats],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pit-Stop Analysis"
        subtitle={`Fastest stops, team averages, duration distribution, and pit-lane time lost for ${season}.`}
        icon={Timer}
        actions={
          <button
            type="button"
            onClick={() => setShareOpen(true)}
            disabled={!canShareCard}
            aria-label="Share pit-stop analysis summary card"
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-gray-700/70 bg-gray-900/70 px-3.5 text-sm font-semibold text-white transition-colors hover:border-rose-300/40 hover:bg-gray-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Share2 className="h-4 w-4 text-f1-redText" aria-hidden="true" />
            <span>Share Card</span>
          </button>
        }
      />

      {/* Controls Bar */}
      <section
        aria-label="Pit-stop filters"
        className="relative z-20 flex flex-col gap-3 rounded-xl border border-gray-700/60 bg-gray-900/85 p-4 shadow-lg shadow-black/30 backdrop-blur-md sm:flex-row sm:flex-wrap sm:items-end md:sticky md:top-2"
      >
        <div className="flex flex-col gap-1">
          <label htmlFor="pit-season-select" className="text-xs font-semibold uppercase tracking-wider text-gray-400">
            Season
          </label>
          <select
            id="pit-season-select"
            value={season}
            onChange={(e) => handleSeasonChange(Number.parseInt(e.target.value, 10))}
            className="min-h-[40px] rounded-lg border border-gray-700 bg-gray-950 px-3 text-sm font-semibold text-white focus:border-f1-red focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
          >
            {SUPPORTED_SEASONS.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1">
          <span className="text-xs font-semibold uppercase tracking-wider text-gray-400">Scope</span>
          <div className="inline-flex rounded-lg border border-gray-700 bg-gray-950 p-0.5" role="group" aria-label="Analysis scope">
            <button
              type="button"
              onClick={() => setScope('race')}
              aria-pressed={scope === 'race'}
              className={cn(
                'min-h-[36px] rounded-md px-3 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red',
                scope === 'race' ? 'bg-f1-red text-white' : 'text-gray-300 hover:text-white',
              )}
            >
              Single Race
            </button>
            <button
              type="button"
              onClick={() => setScope('season')}
              aria-pressed={scope === 'season'}
              className={cn(
                'min-h-[36px] rounded-md px-3 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red',
                scope === 'season' ? 'bg-f1-red text-white' : 'text-gray-300 hover:text-white',
              )}
            >
              Season Overview
            </button>
          </div>
        </div>

        {scope === 'race' && (
          <div className="flex min-w-0 flex-1 flex-col gap-1 sm:max-w-sm">
            <label htmlFor="pit-race-select" className="text-xs font-semibold uppercase tracking-wider text-gray-400">
              Grand Prix
            </label>
            <select
              id="pit-race-select"
              value={selectedRound ?? ''}
              onChange={(e) => handleRoundChange(Number.parseInt(e.target.value, 10))}
              disabled={selectableRaces.length === 0}
              className="min-h-[40px] w-full rounded-lg border border-gray-700 bg-gray-950 px-3 text-sm font-semibold text-white focus:border-f1-red focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red disabled:opacity-50"
            >
              {selectableRaces.map((r) => (
                <option key={r.round} value={r.round}>
                  R{r.round} — {r.name}
                  {r.status !== 'completed' ? ` (${r.status})` : ''}
                </option>
              ))}
            </select>
          </div>
        )}

        {scope === 'race' && selectedRace && (
          <Link
            to={buildRaceWeekendPath(season, selectedRace.round)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-gray-700/70 bg-gray-950/70 px-3 text-xs font-semibold text-gray-200 transition-colors hover:border-rose-300/40 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
          >
            <span>Weekend Hub</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        )}

        {scope === 'season' && (
          <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
            <button
              type="button"
              onClick={loadSeasonOverview}
              disabled={seasonLoading || completedRaces.length === 0}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-f1-red/60 bg-f1-red/20 px-4 text-sm font-bold text-white transition-colors hover:bg-f1-red/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red disabled:cursor-not-allowed disabled:opacity-50"
            >
              {seasonLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
              )}
              <span>
                {seasonLoading
                  ? `Loading ${seasonProgress.loaded}/${seasonProgress.total}…`
                  : seasonLoadedFor === season
                    ? 'Refresh Season'
                    : `Load Season (${completedRaces.length} races)`}
              </span>
            </button>
          </div>
        )}
      </section>

      {/* Data Source & Methodology Notice */}
      <div
        role="note"
        aria-label="Pit-stop data source and methodology"
        className="flex flex-col gap-1.5 rounded-xl border border-sky-500/30 bg-sky-950/20 px-4 py-3 text-xs text-sky-100/90 sm:flex-row sm:items-start sm:gap-3"
      >
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-300" aria-hidden="true" />
        <div className="space-y-1 leading-relaxed">
          <p>
            <strong className="font-semibold text-white">Source:</strong> Jolpica F1 / Ergast mirror.
            Durations measure <strong className="font-semibold text-white">pit-lane transit time</strong> (pit entry to pit exit, typically 18–35s), not stationary wheel-change time.
          </p>
          <p className="text-sky-200/80">
            Stops over <strong className="font-semibold text-white">{MAX_NORMAL_PIT_DURATION_SEC}s</strong> (red-flag holds or garage repairs) are flagged as outliers and excluded from team averages, medians, and cumulative time lost. Position impact is <strong className="font-semibold text-white">derived / estimated</strong> from lap-by-lap positions (not official timing deltas).
          </p>
        </div>
      </div>

      {/* Bundle Loading / Error */}
      {bundleLoading && (
        <div className="space-y-3" role="status" aria-label={`Loading ${season} calendar`}>
          <p className="flex items-center gap-2 text-sm text-gray-300">
            <Loader2 className="h-4 w-4 animate-spin text-f1-red" aria-hidden="true" />
            <span>Loading {season} calendar…</span>
          </p>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-hidden="true">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-24 rounded-xl bg-gray-800/70" />
            ))}
          </div>
          <Skeleton className="h-64 rounded-xl bg-gray-800/50" aria-hidden="true" />
        </div>
      )}

      {bundleError && !bundleLoading && (
        <ErrorState
          title={`Could not load ${season} schedule`}
          message={bundleError instanceof Error ? bundleError.message : 'Unable to fetch season data.'}
          onRetry={() => refetchBundle()}
        />
      )}

      {/* Season Prompt State (before user triggers batch fetch) */}
      {!bundleLoading && !bundleError && scope === 'season' && seasonLoadedFor !== season && !seasonLoading && seasonDatasets.length === 0 && (
        <EmptyState
          icon={BarChart3}
          title={`Load ${season} season pit stops`}
          message={`Season overview aggregates ${completedRaces.length} completed rounds through the rate-limited Jolpica API. Click "Load Season" above to fetch all available rounds.`}
          action={
            <button
              type="button"
              onClick={loadSeasonOverview}
              disabled={completedRaces.length === 0}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-f1-red px-4 text-sm font-bold text-white transition-colors hover:bg-red-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:opacity-50"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Load Season ({completedRaces.length} races)</span>
            </button>
          }
        />
      )}

      {/* Single-Race Loading / Error */}
      {!bundleLoading && !bundleError && scope === 'race' && raceQuery.isLoading && (
        <div className="space-y-3" role="status" aria-label="Loading pit-stop timing">
          <p className="flex items-center gap-2 text-sm text-gray-300">
            <Loader2 className="h-4 w-4 animate-spin text-f1-red" aria-hidden="true" />
            <span>Loading pit-stop timing for {selectedRace?.name ?? 'selected race'}…</span>
          </p>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-hidden="true">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-24 rounded-xl bg-gray-800/70" />
            ))}
          </div>
          <div className="space-y-2 rounded-xl border border-gray-800 bg-gray-900/50 p-4" aria-hidden="true">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-9 rounded-lg bg-gray-800/60" />
            ))}
          </div>
        </div>
      )}

      {!bundleLoading && !bundleError && scope === 'race' && raceQuery.isFetching && !raceQuery.isLoading && (
        <p className="flex items-center gap-2 text-xs text-gray-400" role="status">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-f1-red" aria-hidden="true" />
          Refreshing pit-stop timing…
        </p>
      )}

      {!bundleLoading && !bundleError && scope === 'race' && raceQuery.isError && (
        <ErrorState
          title="Pit-stop data unavailable"
          message={raceQuery.error instanceof Error ? raceQuery.error.message : 'Failed to reach Jolpica pit-stop API.'}
          onRetry={() => raceQuery.refetch()}
        />
      )}

      {scope === 'season' && seasonLoading && seasonProgress.total > 0 && (
        <div className="space-y-1.5" role="status" aria-label="Loading season pit stops">
          <div className="flex items-center justify-between text-xs text-gray-300">
            <span>Loading season pit stops…</span>
            <span className="font-semibold tabular-nums">
              {seasonProgress.loaded}/{seasonProgress.total} rounds
            </span>
          </div>
          <div
            className="h-2 overflow-hidden rounded-full bg-gray-800"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={seasonProgress.total}
            aria-valuenow={seasonProgress.loaded}
          >
            <div
              className="h-full rounded-full bg-f1-red transition-all duration-300"
              style={{ width: `${Math.round((seasonProgress.loaded / seasonProgress.total) * 100)}%` }}
            />
          </div>
        </div>
      )}

      {/* Partial season failure notice */}
      {scope === 'season' && seasonFailed.length > 0 && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/35 bg-amber-950/25 px-4 py-3 text-xs text-amber-100" role="status">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
          <p>
            Coverage notice: {seasonFailed.length} round{seasonFailed.length === 1 ? '' : 's'} could not be loaded ({seasonFailed.map((f) => `R${f.round}`).join(', ')}). Statistics reflect {seasonOverview.loadedRounds} of {seasonOverview.totalCompletedRounds} completed rounds.
          </p>
        </div>
      )}

      {/* Empty State when race returned 0 stops */}
      {!bundleLoading &&
        !bundleError &&
        scope === 'race' &&
        !raceQuery.isLoading &&
        !raceQuery.isError &&
        raceQuery.data &&
        raceQuery.data.stops.length === 0 && (
          <EmptyState
            icon={Clock}
            title="No pit-stop records published yet"
            message={`Jolpica has no pit-stop timing records for ${selectedRace?.name ?? 'this race'} (${season}). Pit-stop data is usually published after the Grand Prix concludes.`}
          />
        )}

      {/* Main Content */}
      {!bundleLoading &&
        !bundleError &&
        ((scope === 'race' && raceAnalysis && raceAnalysis.totalStops > 0) ||
          (scope === 'season' && seasonDatasets.length > 0)) && (
          <>
            {/* KPI Summary Cards */}
            <section aria-label="Pit-stop summary metrics" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="rounded-xl border border-emerald-400/40 bg-gradient-to-br from-emerald-500/15 via-gray-900/70 to-gray-900/60 p-4 shadow-lg shadow-emerald-950/30 transition-colors hover:border-emerald-300/60">
                <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                  <Timer className="h-3.5 w-3.5" aria-hidden="true" />
                  Fastest Transit
                </p>
                <p className="mt-1 font-f1 text-2xl font-black tabular-nums text-white sm:text-3xl">
                  {fastestSingle ? formatPitDuration(fastestSingle.durationSec) : '—'}
                </p>
                <p className="mt-1 truncate text-xs text-gray-400">
                  {fastestSingle
                    ? `${fastestSingle.driverName} · ${fastestSingle.team}${scope === 'season' ? ` (R${fastestSingle.round})` : ` (Lap ${fastestSingle.lap})`}`
                    : 'No valid normal stops'}
                </p>
              </div>

              <div className="rounded-xl border border-gray-700/60 bg-gray-900/60 p-4 transition-colors hover:border-gray-500/70 hover:bg-gray-900/80">
                <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Best Team Avg</p>
                <p className="mt-1 font-f1 text-2xl font-black tabular-nums text-white sm:text-3xl">
                  {bestTeam ? formatPitDuration(bestTeam.avgSec) : '—'}
                </p>
                <p className="mt-1 truncate text-xs text-gray-400">
                  {bestTeam ? `${bestTeam.team} (${bestTeam.validStopsCount} stops)` : 'No team average available'}
                </p>
              </div>

              <div className="rounded-xl border border-gray-700/60 bg-gray-900/60 p-4 transition-colors hover:border-gray-500/70 hover:bg-gray-900/80">
                <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Recorded Stops</p>
                <p className="mt-1 font-f1 text-2xl font-black tabular-nums text-white sm:text-3xl">
                  {activeTotalStops}
                </p>
                <p className="mt-1 truncate text-xs text-gray-400">
                  {scope === 'season'
                    ? `${seasonOverview.loadedRounds}/${seasonOverview.totalCompletedRounds} rounds loaded`
                    : `${selectedRace?.name ?? ''}`}
                </p>
              </div>

              <div className="rounded-xl border border-gray-700/60 bg-gray-900/60 p-4 transition-colors hover:border-gray-500/70 hover:bg-gray-900/80">
                <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Outliers (&gt;{MAX_NORMAL_PIT_DURATION_SEC}s)</p>
                <p className="mt-1 font-f1 text-2xl font-black tabular-nums text-amber-300 sm:text-3xl">
                  {activeOutliers}
                </p>
                <p className="mt-1 truncate text-xs text-gray-400">
                  Excluded from averages &amp; totals
                </p>
              </div>
            </section>

            {/* Section Tabs */}
            <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-gray-950/70 py-1 backdrop-blur-md md:sticky md:top-[5.5rem]">
              <div
                role="tablist"
                aria-label="Pit-stop analysis sections"
                className="flex gap-1 overflow-x-auto rounded-xl border border-gray-700/60 bg-gray-900/70 p-1"
              >
                {TAB_ITEMS.map((tab) => {
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setActiveTab(tab.id)}
                      className={cn(
                        'min-h-[36px] shrink-0 rounded-lg px-3.5 text-xs font-bold uppercase tracking-wide transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red sm:text-sm',
                        isActive ? 'bg-f1-red text-white' : 'text-gray-300 hover:bg-gray-800 hover:text-white',
                      )}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {activeTab === 'fastest' && activeOutliers > 0 && (
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-gray-300">
                    <input
                      type="checkbox"
                      checked={includeOutliers}
                      onChange={(e) => setIncludeOutliers(e.target.checked)}
                      className="h-4 w-4 rounded border-gray-600 bg-gray-950 text-f1-red focus:ring-f1-red"
                    />
                    <span>Show outliers (&gt;{MAX_NORMAL_PIT_DURATION_SEC}s)</span>
                  </label>
                )}

                <ExportCsvButton
                  ariaLabel={`Export ${activeTab} pit-stop analysis as CSV`}
                  disabled={
                    activeTab === 'distribution'
                      ? activeStopDist.length === 0
                      : activeTab === 'impact'
                        ? scope !== 'race' || !raceAnalysis?.impact.length
                        : activeTab === 'fastest'
                          ? activeFastestStops.length === 0
                          : activeTotalStops === 0
                  }
                  onClick={() => {
                    const scopeQualifier =
                      scope === 'race' && selectedRace ? `r${selectedRace.round}` : 'season';
                    if (activeTab === 'fastest') {
                      exportToCsv(
                        buildCsvFilename({
                          season,
                          dataset: 'pit-stops-fastest',
                          qualifier: scopeQualifier,
                        }),
                        {
                          headers: ['Rank', 'Driver', 'Code', 'Team', 'Round', 'Grand Prix', 'Lap', 'Stop', 'Duration (s)', 'Outlier'],
                          rows: activeFastestStops.map((s, idx) => [
                            idx + 1,
                            s.driverName,
                            s.code,
                            s.team,
                            s.round,
                            s.raceName,
                            s.lap,
                            s.stop,
                            s.durationSec != null ? s.durationSec.toFixed(3) : '',
                            s.isOutlier ? 'Yes' : 'No',
                          ]),
                          attribution: JOLPICA_CSV_ATTRIBUTION,
                        },
                      );
                    } else if (activeTab === 'teams') {
                      exportToCsv(
                        buildCsvFilename({
                          season,
                          dataset: 'pit-stops-teams',
                          qualifier: scopeQualifier,
                        }),
                        {
                          headers: ['Team', 'Valid Stops', 'Excluded Outliers', 'Fastest (s)', 'Median (s)', 'Average (s)', 'Total (s)'],
                          rows: activeTeamStats.map((t) => [
                            t.team,
                            t.validStopsCount,
                            t.excludedOutliers,
                            t.minSec != null ? t.minSec.toFixed(3) : '',
                            t.medianSec != null ? t.medianSec.toFixed(3) : '',
                            t.avgSec != null ? t.avgSec.toFixed(3) : '',
                            t.totalTimeSec > 0 ? t.totalTimeSec.toFixed(3) : '',
                          ]),
                          attribution: JOLPICA_CSV_ATTRIBUTION,
                        },
                      );
                    } else if (activeTab === 'distribution') {
                      exportToCsv(
                        buildCsvFilename({
                          season,
                          dataset: 'pit-stops-distribution',
                          qualifier: scopeQualifier,
                        }),
                        {
                          headers: ['Stop Count', 'Drivers Count'],
                          rows: activeStopDist.map((b) => [b.label, b.driversCount]),
                          attribution: JOLPICA_CSV_ATTRIBUTION,
                        },
                      );
                    } else if (activeTab === 'time-lost') {
                      exportToCsv(
                        buildCsvFilename({
                          season,
                          dataset: 'pit-stops-time-lost',
                          qualifier: scopeQualifier,
                        }),
                        {
                          headers: ['Driver', 'Code', 'Team', 'Valid Stops', 'Outliers Excluded', 'Avg (s)', 'Total (s)'],
                          rows: activeDriverTimeLost.map((row) => [
                            row.label,
                            row.code ?? '',
                            row.team,
                            row.validStopsCount,
                            row.outliersExcluded,
                            row.avgSec != null ? row.avgSec.toFixed(3) : '',
                            row.totalSec > 0 ? row.totalSec.toFixed(3) : '',
                          ]),
                          attribution: JOLPICA_CSV_ATTRIBUTION,
                        },
                      );
                    } else if (activeTab === 'impact' && scope === 'race' && raceAnalysis?.impact.length) {
                      exportToCsv(
                        buildCsvFilename({
                          season,
                          dataset: 'pit-stops-impact-estimated',
                          qualifier: scopeQualifier,
                        }),
                        {
                          headers: ['Driver', 'Code', 'Team', 'Stop Lap', 'Stop #', 'Duration (s)', 'Pos Before (Est.)', 'Pos After (Est.)', 'Delta (Est.)'],
                          rows: raceAnalysis.impact.map((r) => [
                            r.stop.driverName,
                            r.stop.code,
                            r.stop.team,
                            r.stop.lap,
                            r.stop.stop,
                            r.stop.durationSec != null ? r.stop.durationSec.toFixed(3) : '',
                            r.posBefore ?? '',
                            r.posAfter ?? '',
                            r.delta ?? '',
                          ]),
                          attribution: `${JOLPICA_CSV_ATTRIBUTION} Position deltas are derived/estimated from lap-by-lap positions.`,
                        },
                      );
                    }
                  }}
                />
              </div>
            </div>
            <CsvAttributionNote className="-mt-3" />

            {/* Tab: Fastest Stops Ranking */}
            {activeTab === 'fastest' && (
              <section aria-label="Fastest pit stops ranking" className="overflow-hidden rounded-xl border border-gray-700/60 bg-gray-900/60">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm md:min-w-[600px]">
                    <thead className="sticky top-0 z-[1] border-b border-gray-800 bg-gray-950 text-[11px] font-bold uppercase tracking-wider text-gray-400 sm:text-xs">
                      <tr>
                        <th className="w-10 px-2.5 py-2.5 sm:w-auto sm:px-4 sm:py-3">
                          <span className="sm:hidden">#</span>
                          <span className="hidden sm:inline">Rank</span>
                        </th>
                        <th className="px-2 py-2.5 sm:px-4 sm:py-3">Driver</th>
                        <th className="hidden px-4 py-3 md:table-cell">Team</th>
                        {scope === 'season' && <th className="hidden px-4 py-3 lg:table-cell">Grand Prix</th>}
                        <th className="px-2 py-2.5 text-center sm:px-4 sm:py-3 sm:text-left">Lap</th>
                        <th className="hidden px-4 py-3 sm:table-cell">Stop</th>
                        <th className="px-2.5 py-2.5 text-right sm:px-4 sm:py-3">Duration</th>
                        <th className="hidden px-4 py-3 text-right sm:table-cell">Gap</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-800/70">
                      {activeFastestStops.length === 0 ? (
                        <tr>
                          <td colSpan={scope === 'season' ? 8 : 7} className="px-4 py-8 text-center text-gray-400">
                            No valid pit-stop durations matched the current filter.
                          </td>
                        </tr>
                      ) : (
                        activeFastestStops.map((stop, idx) => (
                          <tr
                            key={`${stop.round}-${stop.driverId}-${stop.stop}-${stop.lap}`}
                            className={cn(
                              'transition-colors hover:bg-gray-800/40',
                              idx === 0 && 'bg-emerald-500/10 hover:bg-emerald-500/15',
                            )}
                          >
                            <td className="px-2.5 py-2.5 font-f1 font-bold tabular-nums sm:px-4 sm:py-3">
                              <span
                                className={cn(
                                  'inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1 text-xs',
                                  idx === 0
                                    ? 'bg-emerald-400 text-emerald-950'
                                    : idx < 3
                                      ? 'bg-gray-700 text-white'
                                      : 'text-gray-300',
                                )}
                              >
                                {idx + 1}
                              </span>
                            </td>
                            <td className="min-w-0 px-2 py-2.5 sm:px-4 sm:py-3">
                              <div className="min-w-0">
                                <Link
                                  to={buildDriverProfilePath(stop.code, season)}
                                  className="font-semibold text-white hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                                >
                                  {stop.driverName}
                                </Link>
                                <span className="ml-2 hidden text-xs text-gray-400 sm:inline">{stop.code}</span>
                              </div>
                              <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-gray-400 md:hidden">
                                <span
                                  className="h-2 w-2 shrink-0 rounded-full"
                                  style={{ backgroundColor: getTeamColor2026(stop.team) }}
                                  aria-hidden="true"
                                />
                                <span className="truncate">{stop.team}</span>
                                {scope === 'season' && (
                                  <span className="shrink-0 tabular-nums text-gray-500 lg:hidden">· R{stop.round}</span>
                                )}
                              </div>
                            </td>
                            <td className="hidden px-4 py-3 md:table-cell">
                              <Link
                                to={buildTeamProfilePath(stop.team, season)}
                                className="inline-flex items-center gap-2 text-gray-200 hover:text-white hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                              >
                                <span
                                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                                  style={{ backgroundColor: getTeamColor2026(stop.team) }}
                                  aria-hidden="true"
                                />
                                <span>{stop.team}</span>
                              </Link>
                            </td>
                            {scope === 'season' && (
                              <td className="hidden px-4 py-3 text-gray-300 lg:table-cell">
                                <Link
                                  to={buildRaceWeekendPath(season, stop.round)}
                                  className="hover:text-white hover:underline"
                                >
                                  R{stop.round} {stop.raceName.replace(' Grand Prix', ' GP')}
                                </Link>
                              </td>
                            )}
                            <td className="px-2 py-2.5 text-center tabular-nums text-gray-300 sm:px-4 sm:py-3 sm:text-left">
                              <span>{stop.lap}</span>
                              <span className="block text-[10px] text-gray-400 sm:hidden">#{stop.stop}</span>
                            </td>
                            <td className="hidden px-4 py-3 tabular-nums text-gray-300 sm:table-cell">#{stop.stop}</td>
                            <td className="whitespace-nowrap px-2.5 py-2.5 text-right font-f1 font-bold tabular-nums text-white sm:px-4 sm:py-3">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <span>{formatPitDuration(stop.durationSec)}</span>
                                {stop.isOutlier && (
                                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-sans text-[10px] font-bold uppercase text-amber-300">
                                    Outlier
                                  </span>
                                )}
                              </div>
                              {idx > 0 && stop.durationSec != null && activeFastestStops[0]?.durationSec != null && (
                                <span className="block font-sans text-[10px] font-normal text-gray-400 sm:hidden">
                                  +{(stop.durationSec - activeFastestStops[0].durationSec).toFixed(3)}s
                                </span>
                              )}
                            </td>
                            <td className="hidden px-4 py-3 text-right tabular-nums text-gray-400 sm:table-cell">
                              {idx === 0
                                ? '—'
                                : stop.durationSec != null && activeFastestStops[0]?.durationSec != null
                                  ? `+${(stop.durationSec - activeFastestStops[0].durationSec).toFixed(3)}s`
                                  : '—'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* Tab: Team Average & Median Pace */}
            {activeTab === 'teams' && (
              <section aria-label="Team pit-stop averages and medians" className="space-y-4">
                {chartTeamData.length > 0 && (
                  <div className="rounded-xl border border-gray-700/60 bg-gray-900/60 p-4 transition-colors hover:border-gray-500/70 hover:bg-gray-900/80">
                    <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-gray-300">
                      Average vs Median Pit-Lane Time by Team (seconds)
                    </h2>
                    <div className="h-72 w-full min-w-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={chartTeamData} margin={{ top: 8, right: 16, left: 0, bottom: 32 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
                          <XAxis
                            dataKey="team"
                            tick={{ fill: '#9CA3AF', fontSize: 11 }}
                            angle={-25}
                            textAnchor="end"
                            interval={0}
                            height={52}
                          />
                          <YAxis
                            domain={['dataMin - 1', 'dataMax + 1']}
                            tick={{ fill: '#9CA3AF', fontSize: 11 }}
                            tickFormatter={(v) => `${Number(v).toFixed(1)}s`}
                          />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: '#0B0B14',
                              borderColor: '#374151',
                              borderRadius: '0.5rem',
                              color: '#FFFFFF',
                            }}
                            formatter={(value) => [`${Number(value).toFixed(3)}s`, undefined]}
                          />
                          <Legend wrapperStyle={{ fontSize: 12, color: '#D1D5DB' }} />
                          <Bar dataKey="avg" name="Average" fill="#E10600" radius={[4, 4, 0, 0]} />
                          <Bar dataKey="median" name="Median" fill="#38BDF8" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}

                <div className="overflow-hidden rounded-xl border border-gray-700/60 bg-gray-900/60">
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[600px] text-left text-sm">
                      <thead className="sticky top-0 z-[1] border-b border-gray-800 bg-gray-950 text-xs font-bold uppercase tracking-wider text-gray-400">
                        <tr>
                          <th className="px-4 py-3">Team</th>
                          <th className="px-4 py-3 text-right">Stops Used</th>
                          <th className="px-4 py-3 text-right">Excluded (&gt;{MAX_NORMAL_PIT_DURATION_SEC}s)</th>
                          <th className="px-4 py-3 text-right">Fastest</th>
                          <th className="px-4 py-3 text-right">Median</th>
                          <th className="px-4 py-3 text-right">Average</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-800/70">
                        {activeTeamStats.map((t) => (
                          <tr key={t.team} className="transition-colors hover:bg-gray-800/40">
                            <td className="px-4 py-3">
                              <Link
                                to={buildTeamProfilePath(t.team, season)}
                                className="inline-flex items-center gap-2 font-semibold text-white hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                              >
                                <span
                                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                                  style={{ backgroundColor: getTeamColor2026(t.team) }}
                                  aria-hidden="true"
                                />
                                <span>{t.team}</span>
                              </Link>
                            </td>
                            <td className="px-4 py-3 text-right tabular-nums text-gray-300">{t.validStopsCount}</td>
                            <td className="px-4 py-3 text-right tabular-nums text-amber-300/90">{t.excludedOutliers}</td>
                            <td className="px-4 py-3 text-right tabular-nums text-gray-200">{formatPitDuration(t.minSec)}</td>
                            <td className="px-4 py-3 text-right tabular-nums text-sky-300">{formatPitDuration(t.medianSec)}</td>
                            <td className="px-4 py-3 text-right font-f1 font-bold tabular-nums text-white">{formatPitDuration(t.avgSec)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>
            )}

            {/* Tab: Stop Count Distribution & Duration Histogram */}
            {activeTab === 'distribution' && (
              <section aria-label="Pit-stop distributions" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-gray-700/60 bg-gray-900/60 p-4 transition-colors hover:border-gray-500/70 hover:bg-gray-900/80">
                  <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-gray-300">
                    Stop Count per Driver
                  </h2>
                  {activeStopDist.length === 0 ? (
                    <p className="py-10 text-center text-sm text-gray-400">No stop-count data available.</p>
                  ) : (
                    <div className="h-72 w-full min-w-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={activeStopDist} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
                          <XAxis dataKey="label" tick={{ fill: '#9CA3AF', fontSize: 12 }} />
                          <YAxis allowDecimals={false} tick={{ fill: '#9CA3AF', fontSize: 11 }} />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: '#0B0B14',
                              borderColor: '#374151',
                              borderRadius: '0.5rem',
                              color: '#FFFFFF',
                            }}
                            formatter={(val) => [`${val} driver-race entries`, 'Count']}
                          />
                          <Bar dataKey="driversCount" name="Drivers" radius={[4, 4, 0, 0]}>
                            {activeStopDist.map((entry) => (
                              <Cell
                                key={entry.label}
                                fill={entry.stopCount === 1 ? '#10B981' : entry.stopCount === 2 ? '#38BDF8' : entry.stopCount === 0 ? '#6B7280' : '#F59E0B'}
                              />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-gray-700/60 bg-gray-900/60 p-4 transition-colors hover:border-gray-500/70 hover:bg-gray-900/80">
                  <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-gray-300">
                    Stop Duration Distribution (excluding &gt;{MAX_NORMAL_PIT_DURATION_SEC}s)
                  </h2>
                  {activeHistogram.length === 0 ? (
                    <p className="py-10 text-center text-sm text-gray-400">No valid duration histogram data.</p>
                  ) : (
                    <div className="h-72 w-full min-w-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={activeHistogram} margin={{ top: 8, right: 16, left: 0, bottom: 20 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
                          <XAxis
                            dataKey="label"
                            tick={{ fill: '#9CA3AF', fontSize: 11 }}
                            angle={-25}
                            textAnchor="end"
                            interval={0}
                            height={44}
                          />
                          <YAxis allowDecimals={false} tick={{ fill: '#9CA3AF', fontSize: 11 }} />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: '#0B0B14',
                              borderColor: '#374151',
                              borderRadius: '0.5rem',
                              color: '#FFFFFF',
                            }}
                            formatter={(val) => [`${val} stops`, 'Frequency']}
                          />
                          <Bar dataKey="count" name="Stops" fill="#E10600" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* Tab: Total Time Lost in Pits */}
            {activeTab === 'time-lost' && (
              <section aria-label="Total time lost in pits" className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <div className="overflow-hidden rounded-xl border border-gray-700/60 bg-gray-900/60">
                  <div className="border-b border-gray-800 px-4 py-3">
                    <h2 className="text-sm font-bold uppercase tracking-wider text-gray-300">
                      Cumulative Pit-Lane Time by Driver
                    </h2>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[440px] text-left text-sm">
                      <thead className="sticky top-0 z-[1] border-b border-gray-800 bg-gray-950 text-xs font-bold uppercase tracking-wider text-gray-400">
                        <tr>
                          <th className="px-4 py-2.5">Driver</th>
                          <th className="px-4 py-2.5 text-right">Stops</th>
                          <th className="px-4 py-2.5 text-right">Avg</th>
                          <th className="px-4 py-2.5 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-800/70">
                        {activeDriverTimeLost.map((row) => (
                          <tr key={row.key} className="transition-colors hover:bg-gray-800/40">
                            <td className="px-4 py-2.5">
                              <Link
                                to={buildDriverProfilePath(row.code ?? row.key, season)}
                                className="font-semibold text-white hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                              >
                                {row.label}
                              </Link>
                              <span className="ml-2 text-xs text-gray-500">{row.team}</span>
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums text-gray-300">
                              {row.validStopsCount}
                              {row.outliersExcluded > 0 && (
                                <span className="ml-1 text-[10px] text-amber-300">+{row.outliersExcluded} out</span>
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums text-gray-300">{formatPitDuration(row.avgSec)}</td>
                            <td className="px-4 py-2.5 text-right font-f1 font-bold tabular-nums text-white">
                              {row.totalSec > 0 ? formatPitDuration(row.totalSec) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="overflow-hidden rounded-xl border border-gray-700/60 bg-gray-900/60">
                  <div className="border-b border-gray-800 px-4 py-3">
                    <h2 className="text-sm font-bold uppercase tracking-wider text-gray-300">
                      Cumulative Pit-Lane Time by Team
                    </h2>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[440px] text-left text-sm">
                      <thead className="sticky top-0 z-[1] border-b border-gray-800 bg-gray-950 text-xs font-bold uppercase tracking-wider text-gray-400">
                        <tr>
                          <th className="px-4 py-2.5">Team</th>
                          <th className="px-4 py-2.5 text-right">Stops</th>
                          <th className="px-4 py-2.5 text-right">Avg</th>
                          <th className="px-4 py-2.5 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-800/70">
                        {activeTeamTimeLost.map((row) => (
                          <tr key={row.key} className="transition-colors hover:bg-gray-800/40">
                            <td className="px-4 py-2.5">
                              <Link
                                to={buildTeamProfilePath(row.team, season)}
                                className="inline-flex items-center gap-2 font-semibold text-white hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                              >
                                <span
                                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                                  style={{ backgroundColor: getTeamColor2026(row.team) }}
                                  aria-hidden="true"
                                />
                                <span>{row.label}</span>
                              </Link>
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums text-gray-300">
                              {row.validStopsCount}
                              {row.outliersExcluded > 0 && (
                                <span className="ml-1 text-[10px] text-amber-300">+{row.outliersExcluded} out</span>
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums text-gray-300">{formatPitDuration(row.avgSec)}</td>
                            <td className="px-4 py-2.5 text-right font-f1 font-bold tabular-nums text-white">
                              {row.totalSec > 0 ? formatPitDuration(row.totalSec) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>
            )}

            {/* Tab: Position Impact (Derived / Estimated) */}
            {activeTab === 'impact' && (
              <section aria-label="Derived pit-stop position impact" className="space-y-3">
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/35 bg-amber-950/20 px-4 py-3 text-xs text-amber-100">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
                  <p>
                    <strong className="font-bold text-white">Derived / Estimated metric:</strong>{' '}
                    Jolpica pit-stop records do not include official timing deltas for positions gained or lost in pit lane. Values below compare the driver&apos;s race position on lap <em>L − 1</em> against lap <em>L + 2</em> (falling back to <em>L + 1</em> or <em>L</em>) and are affected by concurrent pit stops, overtakes, and safety cars.
                  </p>
                </div>

                {scope === 'season' ? (
                  <EmptyState
                    icon={Info}
                    title="Available in Single Race view"
                    message="Switch to Single Race view to inspect derived lap-by-lap position changes around each pit stop without overloading the Jolpica API."
                    action={
                      <button
                        type="button"
                        onClick={() => setScope('race')}
                        className="inline-flex min-h-[38px] items-center rounded-lg bg-f1-red px-4 text-xs font-bold text-white hover:bg-red-700"
                      >
                        Switch to Single Race
                      </button>
                    }
                  />
                ) : !raceAnalysis?.hasLapPositions || raceAnalysis.impact.length === 0 ? (
                  <EmptyState
                    icon={Clock}
                    title="Lap-by-lap positions unavailable"
                    message="Position impact cannot be derived for this race because lap-by-lap position data was not returned by Jolpica."
                  />
                ) : (
                  <div className="overflow-hidden rounded-xl border border-gray-700/60 bg-gray-900/60">
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[640px] text-left text-sm">
                        <thead className="sticky top-0 z-[1] border-b border-gray-800 bg-gray-950 text-xs font-bold uppercase tracking-wider text-gray-400">
                          <tr>
                            <th className="px-4 py-3">Driver</th>
                            <th className="px-4 py-3">Team</th>
                            <th className="px-4 py-3">Stop Lap</th>
                            <th className="px-4 py-3 text-right">Duration</th>
                            <th className="px-4 py-3 text-center">Before → After (Est.)</th>
                            <th className="px-4 py-3 text-right">Delta (Est.)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-800/70">
                          {raceAnalysis.impact.map((row) => (
                            <tr
                              key={`${row.stop.driverId}-${row.stop.stop}-${row.stop.lap}`}
                              className="transition-colors hover:bg-gray-800/40"
                            >
                              <td className="px-4 py-3">
                                <Link
                                  to={buildDriverProfilePath(row.stop.code, season)}
                                  className="font-semibold text-white hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                                >
                                  {row.stop.driverName}
                                </Link>
                              </td>
                              <td className="px-4 py-3 text-gray-300">{row.stop.team}</td>
                              <td className="px-4 py-3 tabular-nums text-gray-300">
                                Lap {row.stop.lap} (#{row.stop.stop})
                              </td>
                              <td className="px-4 py-3 text-right tabular-nums text-gray-200">
                                {formatPitDuration(row.stop.durationSec)}
                              </td>
                              <td className="px-4 py-3 text-center tabular-nums text-gray-300">
                                {row.posBefore != null ? `P${row.posBefore}` : '—'}
                                <span className="mx-1.5 text-gray-600">→</span>
                                {row.posAfter != null ? `P${row.posAfter}` : '—'}
                              </td>
                              <td className="px-4 py-3 text-right">
                                {formatDeltaBadge(row.delta)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </section>
            )}
          </>
        )}

      <ShareCardDialog
        open={shareOpen}
        onOpenChange={setShareOpen}
        title={shareTitle}
        fileName={shareFileName}
        draw={drawShareCard}
        ariaLabel="Share pit-stop analysis card"
      />
    </div>
  );
}
