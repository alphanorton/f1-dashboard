import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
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
  Clock,
  Flame,
  Info,
  Loader2,
  Minus,
  RefreshCw,
  Share2,
  Timer,
  Trophy,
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
  fetchJolpicaLapPositions,
  fetchRacePitStopDataset,
  formatPitDuration,
  loadSeasonPitStopDatasets,
  MAX_NORMAL_PIT_DURATION_SEC,
  rankFastestPitStops,
  resolveOfficialRound,
  type PitStopRoundMeta,
  type RacePitStopDataset,
} from '@/lib/pitStops';
import { renderPitStopCard } from '@/lib/pitStopCard';
import { buildDriverProfilePath, buildTeamProfilePath } from '@/lib/profiles';
import { buildRaceWeekendPath } from '@/lib/raceWeekend';
import { getTeamColor } from '@/lib/teamColors';
import {
  PitWallTyreBadge,
  resolveTyreStyle,
} from '@/components/pitwall/pitWallPrimitives';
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
const PURPLE_FASTEST_HEX = '#A855F7';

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
      <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-gray-500">
        —
      </span>
    );
  }
  if (delta > 0) {
    return (
      <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-xs font-bold tabular-nums text-emerald-300">
        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />+{delta}
      </span>
    );
  }
  if (delta < 0) {
    return (
      <span className="inline-flex items-center gap-1 rounded bg-red-500/15 px-2 py-0.5 font-mono text-xs font-bold tabular-nums text-red-300">
        <ArrowDownRight className="h-3.5 w-3.5" aria-hidden="true" />
        {delta}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded bg-gray-700/60 px-2 py-0.5 font-mono text-xs font-bold tabular-nums text-gray-300">
      <Minus className="h-3 w-3" aria-hidden="true" />0
    </span>
  );
}

/**
 * Computes pit-stop gap text & fixed pit-wall colour relative to the fastest
 * non-outlier stop (`purple` for fastest, `green` within +1.000s, `yellow` > +1.000s).
 */
function formatStopGap(
  durationSec: number | null,
  fastestSec: number | null,
  isFastestNonOutlier: boolean,
): { text: string; className: string } {
  if (isFastestNonOutlier) {
    return {
      text: 'FASTEST',
      className: 'text-purple-300 font-bold',
    };
  }
  if (durationSec == null || fastestSec == null) {
    return { text: '—', className: 'text-gray-500' };
  }
  const delta = durationSec - fastestSec;
  if (delta < 0) {
    return { text: '—', className: 'text-gray-500' };
  }
  return {
    text: `+${delta.toFixed(3)}s`,
    className: delta <= 1.0 ? 'text-emerald-300 font-semibold' : 'text-yellow-300',
  };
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

  // Single-race pit-stop query: bundled snapshot first (instant, offline-safe),
  // live Jolpica API only for rounds the snapshot does not cover yet.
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

  // Lap-by-lap positions (derived impact tab) load in the background when the
  // stops came from the bundled snapshot, so they never block first paint.
  // Failure degrades to the impact tab's empty state, not a page error.
  const lapPositionsQuery = useQuery({
    queryKey: ['pit-stops', 'lap-positions', season, selectedMeta?.officialRound],
    queryFn: ({ signal }) =>
      fetchJolpicaLapPositions(season, selectedMeta!.officialRound, signal),
    enabled:
      scope === 'race' &&
      Boolean(selectedMeta) &&
      Boolean(raceQuery.data) &&
      !raceQuery.data?.lapPositions &&
      (raceQuery.data?.stops.length ?? 0) > 0,
    staleTime: PIT_QUERY_STALE_MS,
  });
  const lapPositions = raceQuery.data?.lapPositions ?? lapPositionsQuery.data ?? null;

  // Explicit refresh: bypass the bundled snapshot and re-fetch from Jolpica.
  // On failure the bundled data stays on screen with an honest notice.
  const [raceRefreshing, setRaceRefreshing] = useState(false);
  const [raceRefreshError, setRaceRefreshError] = useState<string | null>(null);
  useEffect(() => {
    setRaceRefreshError(null);
  }, [season, selectedRound]);
  const refreshRaceFromApi = useCallback(async () => {
    if (!selectedMeta || raceRefreshing) return;
    setRaceRefreshing(true);
    setRaceRefreshError(null);
    try {
      const data = await fetchRacePitStopDataset(season, selectedMeta, {
        includeLapPositions: true,
        forceApi: true,
      });
      queryClient.setQueryData(
        ['pit-stops', 'race', season, selectedMeta.officialRound],
        data,
      );
    } catch (err) {
      setRaceRefreshError(
        err instanceof Error ? err.message : 'Could not refresh from the Jolpica API.',
      );
    } finally {
      setRaceRefreshing(false);
    }
  }, [queryClient, raceRefreshing, season, selectedMeta]);

  // Season-wide overview: bundled snapshot rounds resolve instantly, missing
  // rounds load through a bounded-concurrency pool (the shared Jolpica client
  // additionally caps live API concurrency), partial results show as they land.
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

  const loadSeasonOverview = useCallback(
    async (forceApi = false) => {
      if (completedRaces.length === 0) return;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setSeasonLoading(true);
      if (!forceApi) {
        setSeasonDatasets([]);
        setSeasonFailed([]);
      }
      setSeasonProgress({ loaded: 0, total: completedRaces.length });

      try {
        const { datasets, failed } = await loadSeasonPitStopDatasets(
          season,
          completedRaces.map((race) => raceMetaFor(race, allRaces)),
          {
            concurrency: 4,
            forceApi,
            signal: controller.signal,
            onProgress: (progress) => {
              if (controller.signal.aborted) return;
              // Partial results are shown as rounds settle; on a forced
              // refresh, keep the previous datasets until replacements land.
              if (!forceApi || progress.datasets.length > 0) {
                setSeasonDatasets(progress.datasets);
              }
              setSeasonFailed(progress.failed);
              setSeasonProgress({ loaded: progress.loaded, total: progress.total });
            },
          },
        );
        if (!controller.signal.aborted) {
          if (datasets.length > 0 || !forceApi) setSeasonDatasets(datasets);
          setSeasonFailed(failed);
          setSeasonLoadedFor(season);
        }
      } catch {
        // Aborted (season switch / unmount / superseded load): the newer
        // load owns the state, so leave it untouched.
      } finally {
        if (!controller.signal.aborted) setSeasonLoading(false);
      }
    },
    [allRaces, completedRaces, season],
  );

  // Entering Season Overview loads automatically: with a bundled snapshot
  // this is instant and makes no API requests for covered rounds.
  useEffect(() => {
    if (
      scope === 'season' &&
      !bundleLoading &&
      !bundleError &&
      completedRaces.length > 0 &&
      seasonLoadedFor !== season &&
      !seasonLoading
    ) {
      void loadSeasonOverview(false);
    }
  }, [
    bundleError,
    bundleLoading,
    completedRaces.length,
    loadSeasonOverview,
    scope,
    season,
    seasonLoadedFor,
    seasonLoading,
  ]);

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
    const impact = computePitImpact(data.stops, lapPositions);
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
      hasLapPositions: Boolean(lapPositions),
    };
  }, [bundle, includeOutliers, lapPositions, raceQuery.data]);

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
  const activeDriverTimeLost = useMemo(
    () => (scope === 'race' ? raceAnalysis?.driverTimeLost ?? [] : seasonOverview.driverTimeLost),
    [raceAnalysis, scope, seasonOverview],
  );
  const activeTeamTimeLost = scope === 'race' ? raceAnalysis?.teamTimeLost ?? [] : seasonOverview.teamTimeLost;
  const activeTotalStops = scope === 'race' ? raceAnalysis?.totalStops ?? 0 : seasonOverview.totalStops;
  const activeOutliers = scope === 'race' ? raceAnalysis?.excludedOutliers ?? 0 : seasonOverview.excludedOutliers;
  const fastestSingle = scope === 'race' ? raceAnalysis?.cleanFastest[0] ?? null : seasonOverview.fastestStops[0] ?? null;
  const bestTeam = activeTeamStats.find((t) => t.avgSec != null) ?? null;

  // Most cumulative time lost in pit lane (excluding >60s outliers, highest totalSec > 0)
  const mostTimeLost = useMemo(() => {
    const valid = activeDriverTimeLost.filter((d) => d.totalSec > 0);
    if (valid.length === 0) return null;
    return valid.reduce((max, cur) => (cur.totalSec > max.totalSec ? cur : max), valid[0]);
  }, [activeDriverTimeLost]);

  const fastestRefSec = fastestSingle?.durationSec ?? activeFastestStops[0]?.durationSec ?? null;

  // Horizontal bar ranking slice (top 12 valid stops in current view; excludes >60s outliers so bar scale stays legible)
  const barRankingSlice = useMemo(
    () => activeFastestStops.filter((s) => !s.isOutlier).slice(0, 12),
    [activeFastestStops],
  );
  const barRankingMaxSec = useMemo(() => {
    let max = 0;
    for (const s of barRankingSlice) {
      if (s.durationSec != null && s.durationSec > max) max = s.durationSec;
    }
    return max > 0 ? max : 30;
  }, [barRankingSlice]);

  // Per-driver stint timeline strip (Single Race scope)
  const stintTimelineData = useMemo(() => {
    if (scope !== 'race' || !raceQuery.data?.summaries?.length) return null;
    const summaries = raceQuery.data.summaries.filter((s) => s.stints.length > 0 || s.stops.length > 0);
    if (summaries.length === 0) return null;

    let maxLaps = 0;
    let hasCompoundLabels = false;
    for (const driver of summaries) {
      if (driver.totalLaps != null && driver.totalLaps > maxLaps) maxLaps = driver.totalLaps;
      for (const stint of driver.stints) {
        if (stint.lapEnd != null && stint.lapEnd > maxLaps) maxLaps = stint.lapEnd;
        const maybeCompound = (stint as { compound?: string | null }).compound;
        if (maybeCompound && resolveTyreStyle(maybeCompound)) {
          hasCompoundLabels = true;
        }
      }
      for (const st of driver.stops) {
        if (st.lap > maxLaps) maxLaps = st.lap;
      }
    }
    if (maxLaps <= 0) return null;

    const sorted = [...summaries].sort(
      (a, b) => (a.position ?? 999) - (b.position ?? 999) || a.code.localeCompare(b.code),
    );
    return { drivers: sorted, maxLaps, hasCompoundLabels };
  }, [raceQuery.data, scope]);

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
          color: getTeamColor(t.team),
        })),
    [activeTeamStats],
  );

  return (
    <div className="pit-stops-page min-w-0 space-y-5 overflow-x-clip">
      <PageHeader
        title="Pit-Stop Analysis"
        context="Strategy summary"
        subtitle={`Fastest stops, team averages, duration distribution, and pit-lane time lost for ${season}.`}
        icon={Timer}
        actions={
          <button
            type="button"
            onClick={() => setShareOpen(true)}
            disabled={!canShareCard}
            aria-label="Share pit-stop analysis summary card"
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-gray-700/70 bg-gray-900/80 px-3.5 text-sm font-semibold text-white transition-colors hover:border-rose-300/40 hover:bg-gray-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Share2 className="h-4 w-4 text-f1-redText" aria-hidden="true" />
            <span>Share Card</span>
          </button>
        }
      />

      {/* Controls Bar */}
      <section
        aria-label="Pit-stop filters"
        className="relative z-20 flex flex-col gap-3 rounded-xl border border-white/10 bg-[#0b0d14]/95 p-3.5 shadow-lg shadow-black/40 backdrop-blur-md sm:flex-row sm:flex-wrap sm:items-end md:sticky md:top-2"
      >
        <div className="flex flex-col gap-1">
          <label htmlFor="pit-season-select" className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
            Season
          </label>
          <select
            id="pit-season-select"
            value={season}
            onChange={(e) => handleSeasonChange(Number.parseInt(e.target.value, 10))}
            className="min-h-[40px] rounded-lg border border-gray-700 bg-gray-950 px-3 font-mono text-sm font-semibold text-white focus:border-f1-red focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
          >
            {SUPPORTED_SEASONS.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Scope</span>
          <div className="inline-flex rounded-lg border border-gray-700 bg-gray-950 p-0.5" role="group" aria-label="Analysis scope">
            <button
              type="button"
              onClick={() => setScope('race')}
              aria-pressed={scope === 'race'}
              className={cn(
                'min-h-[40px] rounded-md px-3 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red',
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
                'min-h-[40px] rounded-md px-3 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red',
                scope === 'season' ? 'bg-f1-red text-white' : 'text-gray-300 hover:text-white',
              )}
            >
              Season Overview
            </button>
          </div>
        </div>

        {scope === 'race' && (
          <div className="flex min-w-0 flex-1 flex-col gap-1 sm:max-w-sm">
            <label htmlFor="pit-race-select" className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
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
          <button
            type="button"
            onClick={() => void refreshRaceFromApi()}
            disabled={raceRefreshing || raceQuery.isLoading}
            aria-label="Refresh pit stops from the Jolpica API"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-gray-700/70 bg-gray-950/70 px-3 text-xs font-semibold text-gray-200 transition-colors hover:border-rose-300/40 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red disabled:cursor-not-allowed disabled:opacity-50"
          >
            {raceRefreshing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{raceRefreshing ? 'Refreshing…' : 'Refresh from API'}</span>
          </button>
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
              onClick={() => void loadSeasonOverview(seasonLoadedFor === season)}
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
            Held rounds load instantly from a bundled snapshot of Jolpica data; the live API is only used for newer rounds or when you press refresh.
            {scope === 'race' && raceQuery.data?.source === 'bundled' && (
              <> This race is showing the bundled snapshot{raceQuery.data.snapshotGeneratedAt ? ` (generated ${raceQuery.data.snapshotGeneratedAt.slice(0, 10)})` : ''}.</>
            )}
            {scope === 'season' && seasonDatasets.length > 0 && (
              <> {seasonDatasets.filter((d) => d.source === 'bundled').length} of {seasonDatasets.length} loaded rounds came from the bundled snapshot.</>
            )}
          </p>
          <p className="text-sky-200/80">
            Stops over <strong className="font-semibold text-white">{MAX_NORMAL_PIT_DURATION_SEC}s</strong> (red-flag holds or garage repairs) are flagged as outliers and excluded from team averages, medians, and cumulative time lost. Position impact is <strong className="font-semibold text-white">derived / estimated</strong> from lap-by-lap positions (not official timing deltas).
          </p>
        </div>
      </div>

      {scope === 'race' && raceRefreshError && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/35 bg-amber-950/25 px-4 py-3 text-xs text-amber-100" role="status">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
          <p>
            Could not refresh from the Jolpica API ({raceRefreshError}).{' '}
            {raceQuery.data ? 'Showing the data already loaded.' : 'Press Refresh from API to try again.'}
          </p>
        </div>
      )}

      {/* Bundle Loading / Error */}
      {bundleLoading && (
        <div className="space-y-3" role="status" aria-label={`Loading ${season} calendar`}>
          <p className="flex items-center gap-2 text-sm text-gray-300">
            <Loader2 className="h-4 w-4 animate-spin text-f1-red" aria-hidden="true" />
            <span>Loading {season} calendar…</span>
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" aria-hidden="true">
            {Array.from({ length: 3 }).map((_, i) => (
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

      {/* Season auto-load status (bundled snapshot first, API for missing rounds) */}
      {!bundleLoading && !bundleError && scope === 'season' && seasonLoadedFor !== season && seasonDatasets.length === 0 && completedRaces.length > 0 && (
        <div className="space-y-3" role="status" aria-label={`Loading ${season} season pit stops`}>
          <p className="flex items-center gap-2 text-sm text-gray-300">
            <Loader2 className="h-4 w-4 animate-spin text-f1-red" aria-hidden="true" />
            <span>Loading {season} season pit stops…</span>
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" aria-hidden="true">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-24 rounded-xl bg-gray-800/70" />
            ))}
          </div>
        </div>
      )}

      {/* Honest season error: only when no round produced any data at all */}
      {!bundleLoading && !bundleError && scope === 'season' && seasonLoadedFor === season && !seasonLoading && seasonDatasets.length === 0 && seasonFailed.length > 0 && (
        <ErrorState
          title="Pit-stop data unavailable"
          message={`No ${season} rounds could be loaded. ${seasonFailed[0].message}`}
          onRetry={() => void loadSeasonOverview(true)}
        />
      )}

      {!bundleLoading && !bundleError && scope === 'season' && seasonLoadedFor === season && !seasonLoading && seasonOverview.totalStops === 0 && seasonFailed.length === 0 && (
        <EmptyState
          icon={Clock}
          title="No pit-stop records published yet"
          message={`There are no completed rounds with pit-stop timing for ${season} yet.`}
        />
      )}

      {/* Single-Race Loading / Error */}
      {!bundleLoading && !bundleError && scope === 'race' && raceQuery.isLoading && (
        <div className="space-y-3" role="status" aria-label="Loading pit-stop timing">
          <p className="flex items-center gap-2 text-sm text-gray-300">
            <Loader2 className="h-4 w-4 animate-spin text-f1-red" aria-hidden="true" />
            <span>Loading pit-stop timing for {selectedRace?.name ?? 'selected race'}…</span>
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" aria-hidden="true">
            {Array.from({ length: 3 }).map((_, i) => (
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
            <span className="font-mono font-semibold tabular-nums">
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
            message={`No pit-stop timing is published for ${selectedRace?.name ?? 'this race'} (${season}). This happens when a race ran without recorded pit stops (for example a shortened race) or the timing was never published — it is not a loading error.`}
          />
        )}

      {/* Main Content */}
      {!bundleLoading &&
        !bundleError &&
        ((scope === 'race' && raceAnalysis && raceAnalysis.totalStops > 0) ||
          (scope === 'season' && seasonOverview.totalStops > 0)) && (
          <>
            {/* Three Pit-Wall KPI Cards */}
            <section
              aria-label="Pit-stop summary metrics"
              className="grid grid-cols-1 gap-3 sm:grid-cols-3"
            >
              {/* Card 1: Fastest Stop (Purple session-best highlight) */}
              <div className="relative overflow-hidden rounded-xl border border-purple-500/50 bg-gradient-to-br from-purple-500/20 via-[#0e1019] to-[#0b0d14] p-4 shadow-lg shadow-purple-950/30">
                <div className="flex items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-purple-300">
                    <Timer className="h-3.5 w-3.5" aria-hidden="true" />
                    Fastest Stop
                  </p>
                  <span className="rounded bg-purple-500/25 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-purple-200">
                    Purple
                  </span>
                </div>
                <p className="mt-1.5 font-mono text-2xl font-black tabular-nums text-purple-200 sm:text-3xl">
                  {fastestSingle ? formatPitDuration(fastestSingle.durationSec) : '—'}
                </p>
                <p className="mt-1 truncate text-xs text-gray-300">
                  {fastestSingle ? (
                    <>
                      <span className="font-mono font-bold text-white">{fastestSingle.code}</span>
                      {' · '}
                      <span>{fastestSingle.team}</span>
                      {' · '}
                      <span className="font-mono tabular-nums text-gray-400">
                        {scope === 'season' ? `R${fastestSingle.round}` : `Lap ${fastestSingle.lap}`}
                      </span>
                    </>
                  ) : (
                    'No valid normal stops'
                  )}
                </p>
              </div>

              {/* Card 2: Best Team Average */}
              <div
                className="team-row-bar rounded-xl border border-white/10 bg-[#0b0d14]/90 rc-crimson-surface p-4"
                style={
                  {
                    '--team-color': bestTeam ? getTeamColor(bestTeam.team) : '#6B7280',
                  } as CSSProperties
                }
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-400">
                    <Trophy className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
                    Best Team Average
                  </p>
                  {bestTeam?.medianSec != null && (
                    <span className="font-mono text-[10px] tabular-nums text-gray-400">
                      Med {formatPitDuration(bestTeam.medianSec)}
                    </span>
                  )}
                </div>
                <p className="mt-1.5 font-mono text-2xl font-black tabular-nums text-white sm:text-3xl">
                  {bestTeam ? formatPitDuration(bestTeam.avgSec) : '—'}
                </p>
                <p className="mt-1 truncate text-xs text-gray-300">
                  {bestTeam
                    ? `${bestTeam.team} · ${bestTeam.validStopsCount} valid stop${bestTeam.validStopsCount === 1 ? '' : 's'}`
                    : 'No team average available'}
                </p>
              </div>

              {/* Card 3: Most Time Lost */}
              <div
                className="team-row-bar rounded-xl border border-white/10 bg-[#0b0d14]/90 rc-crimson-surface p-4"
                style={
                  {
                    '--team-color': mostTimeLost ? getTeamColor(mostTimeLost.team) : '#6B7280',
                  } as CSSProperties
                }
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-400">
                    <Flame className="h-3.5 w-3.5 text-yellow-300" aria-hidden="true" />
                    Most Time Lost
                  </p>
                  <span className="font-mono text-[10px] tabular-nums text-gray-400">
                    {activeTotalStops} stops{activeOutliers > 0 ? ` · ${activeOutliers} out` : ''}
                  </span>
                </div>
                <p className="mt-1.5 font-mono text-2xl font-black tabular-nums text-yellow-200 sm:text-3xl">
                  {mostTimeLost ? formatPitDuration(mostTimeLost.totalSec) : '—'}
                </p>
                <p className="mt-1 truncate text-xs text-gray-300">
                  {mostTimeLost ? (
                    <>
                      <span className="font-mono font-bold text-white">
                        {mostTimeLost.code ?? mostTimeLost.label}
                      </span>
                      {' · '}
                      <span>{mostTimeLost.team}</span>
                      {' · '}
                      <span className="font-mono tabular-nums text-gray-400">
                        {mostTimeLost.validStopsCount} stop{mostTimeLost.validStopsCount === 1 ? '' : 's'}
                      </span>
                    </>
                  ) : (
                    'No cumulative pit time recorded'
                  )}
                </p>
              </div>
            </section>

            {/* Section Tabs */}
            <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-gray-950/75 py-1 backdrop-blur-md md:sticky md:top-[5.5rem]">
              <div
                role="tablist"
                aria-label="Pit-stop analysis sections"
                className="flex gap-1 overflow-x-auto rounded-xl border border-white/10 bg-[#0b0d14] p-1"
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
                        'min-h-[40px] shrink-0 rounded-lg px-3.5 text-xs font-bold uppercase tracking-wide transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red sm:text-sm',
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
                  <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg border border-white/10 bg-[#0b0d14] px-3 text-xs font-medium text-gray-300">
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
              <div className="space-y-4">
                {/* Horizontal Bar Ranking (Coloured by Team, Fastest Purple) */}
                {barRankingSlice.length > 0 && (
                  <section
                    aria-label="Fastest pit stops horizontal bar ranking"
                    className="rounded-xl border border-white/10 bg-[#0b0d14]/90 rc-crimson-surface p-4"
                  >
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-xs font-bold uppercase tracking-wider text-gray-300">
                          Pit-Lane Transit Ranking (Top {barRankingSlice.length})
                        </h2>
                        <p className="text-[11px] text-gray-400">
                          Fastest valid stop highlighted purple; all other bars coloured by constructor
                        </p>
                      </div>
                      <div className="flex items-center gap-3 font-mono text-[11px] text-gray-400">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2.5 w-2.5 rounded-sm bg-purple-500" aria-hidden="true" />
                          Fastest
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2.5 w-2.5 rounded-sm bg-emerald-400" aria-hidden="true" />
                          &le; +1.0s
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2.5 w-2.5 rounded-sm bg-yellow-300" aria-hidden="true" />
                          &gt; +1.0s
                        </span>
                      </div>
                    </div>

                    <div className="space-y-2 sm:space-y-1.5">
                      {barRankingSlice.map((stop, idx) => {
                        const isFastest = idx === 0 && !stop.isOutlier;
                        const widthPct =
                          stop.durationSec != null && barRankingMaxSec > 0
                            ? Math.max(10, Math.min(100, (stop.durationSec / barRankingMaxSec) * 100))
                            : 10;
                        const barColor = isFastest ? PURPLE_FASTEST_HEX : getTeamColor(stop.team);
                        const gap = formatStopGap(stop.durationSec, fastestRefSec, isFastest);

                        return (
                          <div
                            key={`bar-${stop.round}-${stop.driverId}-${stop.stop}-${stop.lap}`}
                            className="flex flex-col gap-1.5 rounded-lg border border-white/[0.06] bg-white/[0.02] px-2.5 py-2 text-xs sm:grid sm:grid-cols-[28px_44px_minmax(136px,auto)_42px_minmax(0,1fr)_72px_70px] sm:items-center sm:gap-2 sm:rounded-none sm:border-0 sm:bg-transparent sm:px-0 sm:py-0.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 sm:contents">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 sm:contents">
                                <span
                                  className={cn(
                                    'font-mono text-[11px] font-bold tabular-nums sm:order-1',
                                    isFastest ? 'text-purple-300' : 'text-gray-400',
                                  )}
                                >
                                  #{idx + 1}
                                </span>
                                <span className="font-mono font-bold text-white sm:order-2">{stop.code}</span>
                                <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[11px] font-medium text-gray-200 sm:order-3">
                                  <span
                                    className="h-2 w-2 shrink-0 rounded-full"
                                    style={{ backgroundColor: barColor }}
                                    aria-hidden="true"
                                  />
                                  <span>{stop.team}</span>
                                </span>
                                <span className="font-mono text-[11px] tabular-nums text-gray-400 sm:order-4">
                                  L{stop.lap}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 sm:contents">
                                <span
                                  className={cn(
                                    'text-right font-mono font-bold tabular-nums sm:order-6',
                                    isFastest ? 'text-purple-300' : 'text-white',
                                  )}
                                >
                                  {formatPitDuration(stop.durationSec)}
                                </span>
                                <span className={cn('text-right font-mono text-[11px] tabular-nums sm:order-7', gap.className)}>
                                  {gap.text}
                                </span>
                              </div>
                            </div>
                            <div className="h-2.5 w-full overflow-hidden rounded bg-white/[0.05] sm:order-5 sm:h-4">
                              <div
                                className="h-full rounded-r transition-[width] duration-300"
                                style={{
                                  width: `${widthPct}%`,
                                  backgroundColor: barColor,
                                }}
                                aria-hidden="true"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* Compact Pit-Wall Fastest Stops Table */}
                <section aria-label="Fastest pit stops ranking" className="overflow-hidden rounded-xl border border-white/10 bg-[#0b0d14]/90 rc-crimson-surface">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm md:min-w-[640px]">
                      <thead className="sticky top-0 z-[1] border-b border-white/10 bg-gray-950 text-[11px] font-bold uppercase tracking-wider text-gray-400 sm:text-xs">
                        <tr>
                          <th className="w-10 px-2.5 py-2.5 sm:w-auto sm:px-3.5">
                            <span className="sm:hidden">#</span>
                            <span className="hidden sm:inline">Rank</span>
                          </th>
                          <th className="px-2 py-2.5 sm:px-3.5">Driver</th>
                          <th className="hidden px-3.5 py-2.5 md:table-cell">Team</th>
                          {scope === 'season' && <th className="hidden px-3.5 py-2.5 lg:table-cell">Grand Prix</th>}
                          <th className="px-2 py-2.5 text-center sm:px-3.5 sm:text-left">Lap</th>
                          <th className="hidden px-3.5 py-2.5 sm:table-cell">Stop</th>
                          <th className="px-2.5 py-2.5 text-right sm:px-3.5">Duration</th>
                          <th className="hidden px-3.5 py-2.5 text-right sm:table-cell">Gap</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06]">
                        {activeFastestStops.length === 0 ? (
                          <tr>
                            <td colSpan={scope === 'season' ? 8 : 7} className="px-4 py-6 text-center text-gray-400">
                              No valid pit-stop durations matched the current filter.
                            </td>
                          </tr>
                        ) : (
                          activeFastestStops.map((stop, idx) => {
                            const isFastest = idx === 0 && !stop.isOutlier;
                            const teamColor = getTeamColor(stop.team);
                            const gap = formatStopGap(stop.durationSec, fastestRefSec, isFastest);

                            return (
                              <tr
                                key={`${stop.round}-${stop.driverId}-${stop.stop}-${stop.lap}`}
                                className={cn(
                                  'team-row-bar transition-colors hover:bg-white/[0.04]',
                                  isFastest && 'bg-purple-500/10 hover:bg-purple-500/15',
                                )}
                                style={{ '--team-color': isFastest ? PURPLE_FASTEST_HEX : teamColor } as CSSProperties}
                              >
                                <td className="px-2.5 py-2 font-mono font-bold tabular-nums sm:px-3.5">
                                  <span
                                    className={cn(
                                      'inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1 text-xs',
                                      isFastest
                                        ? 'bg-purple-500 text-white'
                                        : idx < 3
                                          ? 'bg-gray-700 text-white'
                                          : 'text-gray-300',
                                    )}
                                  >
                                    {idx + 1}
                                  </span>
                                </td>
                                <td className="min-w-0 px-2 py-2 sm:px-3.5">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span className="inline-flex shrink-0 rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[11px] font-bold text-gray-200">
                                      {stop.code}
                                    </span>
                                    <Link
                                      to={buildDriverProfilePath(stop.code, season)}
                                      className="truncate font-semibold text-white hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                                    >
                                      {stop.driverName}
                                    </Link>
                                  </div>
                                  <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-gray-400 md:hidden">
                                    <span
                                      className="h-2 w-2 shrink-0 rounded-full"
                                      style={{ backgroundColor: teamColor }}
                                      aria-hidden="true"
                                    />
                                    <span className="truncate">{stop.team}</span>
                                    {scope === 'season' && (
                                      <span className="shrink-0 font-mono tabular-nums text-gray-500 lg:hidden">· R{stop.round}</span>
                                    )}
                                  </div>
                                </td>
                                <td className="hidden px-3.5 py-2 md:table-cell">
                                  <Link
                                    to={buildTeamProfilePath(stop.team, season)}
                                    className="inline-flex items-center gap-2 text-gray-200 hover:text-white hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                                  >
                                    <span
                                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                                      style={{ backgroundColor: teamColor }}
                                      aria-hidden="true"
                                    />
                                    <span>{stop.team}</span>
                                  </Link>
                                </td>
                                {scope === 'season' && (
                                  <td className="hidden px-3.5 py-2 text-gray-300 lg:table-cell">
                                    <Link
                                      to={buildRaceWeekendPath(season, stop.round)}
                                      className="hover:text-white hover:underline"
                                    >
                                      R{stop.round} {stop.raceName.replace(' Grand Prix', ' GP')}
                                    </Link>
                                  </td>
                                )}
                                <td className="px-2 py-2 text-center font-mono tabular-nums text-gray-300 sm:px-3.5 sm:text-left">
                                  <span>{stop.lap}</span>
                                  <span className="block text-[10px] text-gray-400 sm:hidden">#{stop.stop}</span>
                                </td>
                                <td className="hidden px-3.5 py-2 font-mono tabular-nums text-gray-300 sm:table-cell">#{stop.stop}</td>
                                <td
                                  className={cn(
                                    'whitespace-nowrap px-2.5 py-2 text-right font-mono font-bold tabular-nums sm:px-3.5',
                                    isFastest ? 'text-purple-300' : 'text-white',
                                  )}
                                >
                                  <div className="inline-flex items-center justify-end gap-1.5">
                                    <span>{formatPitDuration(stop.durationSec)}</span>
                                    {stop.isOutlier && (
                                      <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-sans text-[10px] font-bold uppercase text-amber-300">
                                        Outlier
                                      </span>
                                    )}
                                  </div>
                                  {idx > 0 && (
                                    <span className={cn('block text-[10px] sm:hidden', gap.className)}>
                                      {gap.text}
                                    </span>
                                  )}
                                </td>
                                <td className={cn('hidden px-3.5 py-2 text-right font-mono tabular-nums sm:table-cell', gap.className)}>
                                  {gap.text}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>

                {/* Per-Driver Stint Timeline Strip (Single Race) */}
                {stintTimelineData && (
                  <section
                    aria-label="Per-driver stint timeline strip"
                    className="rounded-xl border border-white/10 bg-[#0b0d14]/90 rc-crimson-surface p-4"
                  >
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-xs font-bold uppercase tracking-wider text-gray-300">
                          Per-Driver Stint Timeline Strip
                        </h2>
                        <p className="text-[11px] text-gray-400">
                          {stintTimelineData.hasCompoundLabels
                            ? 'Stint lengths coloured by tyre compound with pit-lane transition markers.'
                            : 'Stint lap spans derived from Jolpica pit stops with red pit markers (Jolpica omits tyre compounds).'}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-300">
                        {stintTimelineData.hasCompoundLabels ? (
                          <>
                            <PitWallTyreBadge compound="SOFT" />
                            <PitWallTyreBadge compound="MEDIUM" />
                            <PitWallTyreBadge compound="HARD" />
                            <PitWallTyreBadge compound="INTERMEDIATE" />
                            <PitWallTyreBadge compound="WET" />
                          </>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded border border-white/15 bg-slate-700/75 px-2 py-0.5 font-mono text-[10px] font-semibold text-gray-100">
                            <span className="h-2 w-3 rounded-sm border border-white/25 bg-slate-600" aria-hidden="true" />
                            Stint (compound unlisted)
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-red-200">
                          PIT MARKER
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      {stintTimelineData.drivers.map((driver) => {
                        const teamColor = getTeamColor(driver.team);
                        return (
                          <div
                            key={`stint-${driver.driverId}`}
                            className="team-row-bar flex items-center gap-2 rounded-lg border border-white/5 bg-white/[0.02] px-2.5 py-1.5"
                            style={{ '--team-color': teamColor } as CSSProperties}
                          >
                            <div className="flex w-16 shrink-0 items-center gap-1 font-mono text-xs sm:w-24 sm:gap-1.5">
                              <span className="w-5 text-[11px] tabular-nums text-gray-400">
                                {driver.position != null ? `P${driver.position}` : '—'}
                              </span>
                              <span className="font-bold text-white">{driver.code}</span>
                            </div>

                            <div className="relative flex h-6 min-w-0 flex-1 items-center gap-0.5 overflow-hidden rounded bg-gray-950/90 p-0.5">
                              {driver.stints.length > 0 ? (
                                driver.stints.map((stint, sIdx) => {
                                  const lapSpan =
                                    stint.laps ??
                                    (stint.lapEnd != null
                                      ? Math.max(1, stint.lapEnd - stint.lapStart + 1)
                                      : 1);
                                  const widthPct = Math.max(
                                    4,
                                    (lapSpan / stintTimelineData.maxLaps) * 100,
                                  );
                                  const rawCompound = (stint as { compound?: string | null }).compound;
                                  const compoundStyle = resolveTyreStyle(rawCompound);

                                  return (
                                    <div
                                      key={`${driver.driverId}-stint-${stint.stintNumber}`}
                                      className="relative flex h-full items-center"
                                      style={{ width: `${widthPct}%` }}
                                    >
                                      <div
                                        title={`Stint ${stint.stintNumber}: L${stint.lapStart}–${stint.lapEnd ?? '?'} (${lapSpan}L) · ${compoundStyle ? compoundStyle.label : 'Compound unlisted'}${stint.pitLapAfter != null ? ` · Pit L${stint.pitLapAfter} (${stint.pitDurationRaw ?? ''}s)` : ''}`}
                                        className={cn(
                                          'flex h-full w-full items-center justify-center rounded-sm border px-1 font-mono text-[10px] font-bold tabular-nums',
                                          compoundStyle
                                            ? compoundStyle.barClass
                                            : sIdx % 2 === 0
                                              ? 'border-white/15 bg-slate-700/75 text-gray-100'
                                              : 'border-white/15 bg-slate-800/90 text-gray-200',
                                        )}
                                      >
                                        <span className="truncate">
                                          {compoundStyle
                                            ? `${compoundStyle.letter} · ${lapSpan}L`
                                            : `S${stint.stintNumber} · ${lapSpan}L`}
                                        </span>
                                      </div>

                                      {stint.pitLapAfter != null && (
                                        <span
                                          className="z-10 -mx-0.5 flex h-5 shrink-0 items-center rounded-sm bg-f1-red px-1 font-mono text-[9px] font-black tabular-nums text-white shadow"
                                          title={`Pit Stop on Lap ${stint.pitLapAfter}${stint.pitDurationRaw ? ` (${stint.pitDurationRaw}s)` : ''}`}
                                        >
                                          L{stint.pitLapAfter}
                                        </span>
                                      )}
                                    </div>
                                  );
                                })
                              ) : (
                                <span className="px-2 font-mono text-[10px] text-gray-500">
                                  {driver.stops.map((st) => `L${st.lap} (${st.durationRaw}s)`).join(' · ')}
                                </span>
                              )}
                            </div>

                            <span className="hidden w-16 shrink-0 text-right font-mono text-[11px] tabular-nums text-gray-400 sm:inline">
                              {driver.stops.length} stop{driver.stops.length === 1 ? '' : 's'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}
              </div>
            )}

            {/* Tab: Team Average & Median Pace */}
            {activeTab === 'teams' && (
              <section aria-label="Team pit-stop averages and medians" className="space-y-4">
                {chartTeamData.length > 0 && (
                  <div className="rounded-xl border border-white/10 bg-[#0b0d14]/90 rc-crimson-surface p-4">
                    <h2 className="mb-3 text-xs font-bold uppercase tracking-wider text-gray-300">
                      Average vs Median Pit-Lane Time by Team (seconds)
                    </h2>
                    <div className="h-72 w-full min-w-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={chartTeamData} margin={{ top: 8, right: 16, left: 0, bottom: 32 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#262b3d" />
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

                <div className="overflow-hidden rounded-xl border border-white/10 bg-[#0b0d14]/90 rc-crimson-surface">
                  <div className="overflow-x-auto">
                    <table className="responsive-card-table w-full min-w-[600px] text-left text-sm">
                      <thead className="sticky top-0 z-[1] border-b border-white/10 bg-gray-950 text-xs font-bold uppercase tracking-wider text-gray-400">
                        <tr>
                          <th className="px-4 py-3">Team</th>
                          <th className="px-4 py-3 text-right">Stops Used</th>
                          <th className="px-4 py-3 text-right">Excluded (&gt;{MAX_NORMAL_PIT_DURATION_SEC}s)</th>
                          <th className="px-4 py-3 text-right">Fastest</th>
                          <th className="px-4 py-3 text-right">Median</th>
                          <th className="px-4 py-3 text-right">Average</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06]">
                        {activeTeamStats.map((t) => {
                          const teamColor = getTeamColor(t.team);
                          return (
                            <tr
                              key={t.team}
                              className="team-row-bar transition-colors hover:bg-white/[0.04]"
                              style={{ '--team-color': teamColor } as CSSProperties}
                            >
                              <td data-label="Team" className="px-4 py-2.5">
                                <Link
                                  to={buildTeamProfilePath(t.team, season)}
                                  className="inline-flex items-center gap-2 font-semibold text-white hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                                >
                                  <span
                                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                                    style={{ backgroundColor: teamColor }}
                                    aria-hidden="true"
                                  />
                                  <span>{t.team}</span>
                                </Link>
                              </td>
                              <td data-label="Stops used" className="px-4 py-2.5 text-right font-mono tabular-nums text-gray-300">{t.validStopsCount}</td>
                              <td data-label="Excluded outliers" className="px-4 py-2.5 text-right font-mono tabular-nums text-amber-300/90">{t.excludedOutliers}</td>
                              <td data-label="Fastest" className="px-4 py-2.5 text-right font-mono tabular-nums text-gray-200">{formatPitDuration(t.minSec)}</td>
                              <td data-label="Median" className="px-4 py-2.5 text-right font-mono tabular-nums text-sky-300">{formatPitDuration(t.medianSec)}</td>
                              <td data-label="Average" className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-white">{formatPitDuration(t.avgSec)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>
            )}

            {/* Tab: Stop Count Distribution & Duration Histogram */}
            {activeTab === 'distribution' && (
              <section aria-label="Pit-stop distributions" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-white/10 bg-[#0b0d14]/90 rc-crimson-surface p-4">
                  <h2 className="mb-3 text-xs font-bold uppercase tracking-wider text-gray-300">
                    Stop Count per Driver
                  </h2>
                  {activeStopDist.length === 0 ? (
                    <p className="py-6 text-center text-sm text-gray-400">No stop-count data available.</p>
                  ) : (
                    <div className="h-72 w-full min-w-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={activeStopDist} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#262b3d" />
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

                <div className="rounded-xl border border-white/10 bg-[#0b0d14]/90 rc-crimson-surface p-4">
                  <h2 className="mb-3 text-xs font-bold uppercase tracking-wider text-gray-300">
                    Stop Duration Distribution (excluding &gt;{MAX_NORMAL_PIT_DURATION_SEC}s)
                  </h2>
                  {activeHistogram.length === 0 ? (
                    <p className="py-6 text-center text-sm text-gray-400">No valid duration histogram data.</p>
                  ) : (
                    <div className="h-72 w-full min-w-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={activeHistogram} margin={{ top: 8, right: 16, left: 0, bottom: 20 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#262b3d" />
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
                <div className="overflow-hidden rounded-xl border border-white/10 bg-[#0b0d14]/90 rc-crimson-surface">
                  <div className="border-b border-white/10 px-4 py-3">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-gray-300">
                      Cumulative Pit-Lane Time by Driver
                    </h2>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="responsive-card-table w-full min-w-[440px] text-left text-sm">
                      <thead className="sticky top-0 z-[1] border-b border-white/10 bg-gray-950 text-xs font-bold uppercase tracking-wider text-gray-400">
                        <tr>
                          <th className="px-4 py-2.5">Driver</th>
                          <th className="px-4 py-2.5 text-right">Stops</th>
                          <th className="px-4 py-2.5 text-right">Avg</th>
                          <th className="px-4 py-2.5 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06]">
                        {activeDriverTimeLost.map((row) => (
                          <tr
                            key={row.key}
                            className="team-row-bar transition-colors hover:bg-white/[0.04]"
                            style={{ '--team-color': getTeamColor(row.team) } as CSSProperties}
                          >
                            <td data-label="Driver" className="px-4 py-2.5">
                              <div className="flex flex-wrap items-center gap-2">
                                {row.code && (
                                  <span className="rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[11px] font-bold text-gray-200">
                                    {row.code}
                                  </span>
                                )}
                                <Link
                                  to={buildDriverProfilePath(row.code ?? row.key, season)}
                                  className="font-semibold text-white hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                                >
                                  {row.label}
                                </Link>
                              </div>
                              <span className="text-xs text-gray-500">{row.team}</span>
                            </td>
                            <td data-label="Stops" className="px-4 py-2.5 text-right font-mono tabular-nums text-gray-300">
                              {row.validStopsCount}
                              {row.outliersExcluded > 0 && (
                                <span className="ml-1 text-[10px] text-amber-300">+{row.outliersExcluded} out</span>
                              )}
                            </td>
                            <td data-label="Average" className="px-4 py-2.5 text-right font-mono tabular-nums text-gray-300">{formatPitDuration(row.avgSec)}</td>
                            <td data-label="Total" className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-white">
                              {row.totalSec > 0 ? formatPitDuration(row.totalSec) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="overflow-hidden rounded-xl border border-white/10 bg-[#0b0d14]/90 rc-crimson-surface">
                  <div className="border-b border-white/10 px-4 py-3">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-gray-300">
                      Cumulative Pit-Lane Time by Team
                    </h2>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="responsive-card-table w-full min-w-[440px] text-left text-sm">
                      <thead className="sticky top-0 z-[1] border-b border-white/10 bg-gray-950 text-xs font-bold uppercase tracking-wider text-gray-400">
                        <tr>
                          <th className="px-4 py-2.5">Team</th>
                          <th className="px-4 py-2.5 text-right">Stops</th>
                          <th className="px-4 py-2.5 text-right">Avg</th>
                          <th className="px-4 py-2.5 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06]">
                        {activeTeamTimeLost.map((row) => {
                          const teamColor = getTeamColor(row.team);
                          return (
                            <tr
                              key={row.key}
                              className="team-row-bar transition-colors hover:bg-white/[0.04]"
                              style={{ '--team-color': teamColor } as CSSProperties}
                            >
                              <td data-label="Team" className="px-4 py-2.5">
                                <Link
                                  to={buildTeamProfilePath(row.team, season)}
                                  className="inline-flex items-center gap-2 font-semibold text-white hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                                >
                                  <span
                                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                                    style={{ backgroundColor: teamColor }}
                                    aria-hidden="true"
                                  />
                                  <span>{row.label}</span>
                                </Link>
                              </td>
                              <td data-label="Stops" className="px-4 py-2.5 text-right font-mono tabular-nums text-gray-300">
                                {row.validStopsCount}
                                {row.outliersExcluded > 0 && (
                                  <span className="ml-1 text-[10px] text-amber-300">+{row.outliersExcluded} out</span>
                                )}
                              </td>
                              <td data-label="Average" className="px-4 py-2.5 text-right font-mono tabular-nums text-gray-300">{formatPitDuration(row.avgSec)}</td>
                              <td data-label="Total" className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-white">
                                {row.totalSec > 0 ? formatPitDuration(row.totalSec) : '—'}
                              </td>
                            </tr>
                          );
                        })}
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
                        className="inline-flex min-h-[40px] items-center rounded-lg bg-f1-red px-4 text-xs font-bold text-white hover:bg-red-700"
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
                  <div className="overflow-hidden rounded-xl border border-white/10 bg-[#0b0d14]/90 rc-crimson-surface">
                    <div className="overflow-x-auto">
                      <table className="responsive-card-table w-full min-w-[640px] text-left text-sm">
                        <thead className="sticky top-0 z-[1] border-b border-white/10 bg-gray-950 text-xs font-bold uppercase tracking-wider text-gray-400">
                          <tr>
                            <th className="px-4 py-3">Driver</th>
                            <th className="px-4 py-3">Team</th>
                            <th className="px-4 py-3">Stop Lap</th>
                            <th className="px-4 py-3 text-right">Duration</th>
                            <th className="px-4 py-3 text-center">Before → After (Est.)</th>
                            <th className="px-4 py-3 text-right">Delta (Est.)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.06]">
                          {raceAnalysis.impact.map((row) => (
                            <tr
                              key={`${row.stop.driverId}-${row.stop.stop}-${row.stop.lap}`}
                              className="team-row-bar transition-colors hover:bg-white/[0.04]"
                              style={{ '--team-color': getTeamColor(row.stop.team) } as CSSProperties}
                            >
                              <td data-label="Driver" className="px-4 py-2.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[11px] font-bold text-gray-200">
                                    {row.stop.code}
                                  </span>
                                  <Link
                                    to={buildDriverProfilePath(row.stop.code, season)}
                                    className="font-semibold text-white hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                                  >
                                    {row.stop.driverName}
                                  </Link>
                                </div>
                              </td>
                              <td data-label="Team" className="px-4 py-2.5 text-gray-300">{row.stop.team}</td>
                              <td data-label="Stop lap" className="px-4 py-2.5 font-mono tabular-nums text-gray-300">
                                Lap {row.stop.lap} (#{row.stop.stop})
                              </td>
                              <td data-label="Duration" className="px-4 py-2.5 text-right font-mono tabular-nums text-gray-200">
                                {formatPitDuration(row.stop.durationSec)}
                              </td>
                              <td data-label="Before to after (est.)" className="px-4 py-2.5 text-center font-mono tabular-nums text-gray-300">
                                {row.posBefore != null ? `P${row.posBefore}` : '—'}
                                <span className="mx-1.5 text-gray-600">→</span>
                                {row.posAfter != null ? `P${row.posAfter}` : '—'}
                              </td>
                              <td data-label="Delta (est.)" className="px-4 py-2.5 text-right">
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
