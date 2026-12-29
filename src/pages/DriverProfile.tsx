import { useEffect, useMemo } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowLeftRight,
  Award,
  Flag,
  Gauge,
  Info,
  Medal,
  Timer,
  TrendingUp,
  Trophy,
  User,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/PageHeader';
import { ProfileSkeleton } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { EmptyState } from '@/components/ui/EmptyState';
import { DriverAvatar } from '@/components/ui/DriverAvatar';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { FlagImage } from '@/components/ui/FlagImage';
import { ExportCsvButton, CsvAttributionNote } from '@/components/ui/ExportCsvButton';
import { buildCsvFilename, exportToCsv, JOLPICA_CSV_ATTRIBUTION } from '@/lib/csvExport';
import { PointsProgressionChart } from '@/components/standings/PointsProgressionChart';
import { getFlagUrl } from '@/lib/flags';
import { getTeamColor2026, getTeamTextColor2026 } from '@/lib/teamColors';
import { isSupportedSeason, DEFAULT_SEASON } from '@/lib/jolpicaNormalize';
import { buildRaceWeekendPath } from '@/lib/raceWeekend';
import {
  aggregateDriverCareerTotals,
  aggregateDriverSeasonStats,
  buildTeamProfilePath,
  findTeammateCode,
  getDriverRecentResults,
  resolveDriverCodeInBundle,
  useAllSeasonProfilesData,
  type DriverSeasonSummary,
} from '@/lib/profiles';

function formatPos(pos: number | null, status?: string): string {
  if (pos != null) return `P${pos}`;
  const upper = (status ?? '').toUpperCase();
  if (upper === 'DNS') return 'DNS';
  if (upper === 'DSQ' || upper === 'DQ') return 'DSQ';
  if (upper === 'SPRINT ONLY') return 'Sprint';
  return 'DNF';
}

export function DriverProfile() {
  const { driverId = '' } = useParams<{ driverId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { bundles, qualifyingBySeason, isLoading, isInitialLoading, allFailed, refetch } =
    useAllSeasonProfilesData();

  const paramSeason = Number.parseInt(searchParams.get('season') ?? '', 10);
  const requestedSeason = isSupportedSeason(paramSeason) ? paramSeason : null;

  // Resolve the driver across every loaded season (2021–2026)
  const seasonHistory = useMemo<DriverSeasonSummary[]>(() => {
    const rows: DriverSeasonSummary[] = [];
    for (const bundle of bundles) {
      const resolvedCode = resolveDriverCodeInBundle(bundle, driverId);
      if (!resolvedCode) continue;
      const summary = aggregateDriverSeasonStats(
        bundle,
        resolvedCode,
        qualifyingBySeason.get(bundle.season),
      );
      if (summary) rows.push(summary);
    }
    return rows.sort((a, b) => b.season - a.season);
  }, [bundles, driverId, qualifyingBySeason]);

  const activeSummary = useMemo(() => {
    if (seasonHistory.length === 0) return null;
    if (requestedSeason != null) {
      return seasonHistory.find((s) => s.season === requestedSeason) ?? seasonHistory[0];
    }
    return seasonHistory[0];
  }, [seasonHistory, requestedSeason]);

  const activeBundle = useMemo(
    () => (activeSummary ? bundles.find((b) => b.season === activeSummary.season) ?? null : null),
    [bundles, activeSummary],
  );

  const careerTotals = useMemo(() => aggregateDriverCareerTotals(seasonHistory), [seasonHistory]);

  const recentResults = useMemo(
    () => (activeBundle && activeSummary ? getDriverRecentResults(activeBundle, activeSummary.code, 10) : []),
    [activeBundle, activeSummary],
  );

  const teammateCode = useMemo(
    () => (activeBundle && activeSummary ? findTeammateCode(activeBundle, activeSummary.code) : null),
    [activeBundle, activeSummary],
  );

  // Refine document title once driver name is resolved from data
  useEffect(() => {
    if (!activeSummary) return;
    document.title = `${activeSummary.name} (${activeSummary.season}) Driver Profile | F1 Dashboard`;
  }, [activeSummary]);

  const selectSeason = (season: number) => {
    const next = new URLSearchParams(searchParams);
    if (season === DEFAULT_SEASON) {
      next.delete('season');
    } else {
      next.set('season', String(season));
    }
    setSearchParams(next, { replace: true });
  };

  if (isInitialLoading) {
    return <ProfileSkeleton message="Loading driver profile..." />;
  }

  if (allFailed) {
    return (
      <div className="space-y-6">
        <PageHeader title="Driver Profile" context="Driver identity" icon={User} />
        <ErrorState
          title="Could not load driver profile"
          message="Season data could not be loaded right now. Please try again."
          onRetry={refetch}
        />
      </div>
    );
  }

  if (!activeSummary || !activeBundle) {
    if (isLoading) {
      return <ProfileSkeleton message="Searching seasons for driver..." />;
    }
    return (
      <div className="space-y-6">
        <Link
          to="/standings"
          className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-gray-700 bg-gray-900/70 px-3.5 text-sm font-semibold text-gray-200 transition-colors hover:border-rose-300/40 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Standings
        </Link>
        <EmptyState
          icon={User}
          title="Driver not found"
          message={`No records for "${driverId}" were found in the 2021–2026 seasons available in this dashboard.`}
        />
      </div>
    );
  }

  const teamColor = getTeamColor2026(activeSummary.team);
  const teamTextColor = getTeamTextColor2026(activeSummary.team);
  const cancelledRounds = activeBundle.calendar.races
    .filter((r) => r.status === 'cancelled')
    .map((r) => r.round);
  const flagUrl = activeSummary.nationality ? getFlagUrl(activeSummary.nationality) : null;
  const h2hUrl = teammateCode
    ? `/standings?season=${activeSummary.season}&tab=comparison&d1=${activeSummary.code}&d2=${teammateCode}`
    : `/standings?season=${activeSummary.season}&tab=comparison&d1=${activeSummary.code}`;
  const chartOrder = [{ code: activeSummary.code, driver: activeSummary.name, team: activeSummary.team }];
  const seasonRangeLabel =
    careerTotals.firstSeason != null && careerTotals.lastSeason != null
      ? careerTotals.firstSeason === careerTotals.lastSeason
        ? `${careerTotals.firstSeason}`
        : `${careerTotals.firstSeason}–${careerTotals.lastSeason}`
      : '2021–2026';

  return (
    <div className="space-y-6 pb-10 lg:pb-16">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/standings"
          className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-gray-700 bg-gray-900/70 px-3.5 text-sm font-semibold text-gray-200 transition-colors hover:border-rose-300/40 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Standings
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={h2hUrl}
            aria-label={`Compare ${activeSummary.name} head-to-head`}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/15 bg-surface px-3.5 text-xs font-bold text-gray-100 transition-colors hover:border-f1-red/60 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
          >
            <ArrowLeftRight className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
            Compare head-to-head
          </Link>
        </div>
      </div>

      {/* Hero Card */}
      <section
        aria-label={`${activeSummary.name} profile overview`}
        className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#120e14]/90 p-5 shadow-xl sm:p-6"
        style={{
          borderTop: `4px solid ${teamColor}`,
          backgroundImage: `radial-gradient(520px 260px at 0% 0%, ${teamColor}26, transparent 70%)`,
        }}
      >
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-4 sm:gap-5">
            <DriverAvatar
              code={activeSummary.code}
              name={activeSummary.name}
              team={activeSummary.team}
              size={84}
              season={activeSummary.season}
            />
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                {activeSummary.driverNumber != null && (
                  <span className="rounded-md border border-gray-700 bg-surface px-2 py-0.5 font-mono text-xs font-bold tabular-nums text-white">
                    #{activeSummary.driverNumber}
                  </span>
                )}
                <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-xs font-bold text-gray-300">
                  {activeSummary.code}
                </span>
                {activeSummary.position != null && (
                  <span className="rounded-md bg-amber-500/20 px-2 py-0.5 text-xs font-bold text-amber-300 tabular-nums">
                    {activeSummary.season} P{activeSummary.position}
                    {activeSummary.seasonComplete && activeSummary.position === 1 ? ' · Champion' : ''}
                  </span>
                )}
                {activeSummary.isReserve && (
                  <span className="rounded-md border border-sky-400/30 bg-sky-500/15 px-2 py-0.5 text-xs font-bold text-sky-200">
                    Reserve / Substitute
                  </span>
                )}
              </div>

              <h1 className="font-f1 text-2xl font-black uppercase tracking-tight text-white sm:text-3xl lg:text-4xl">
                {activeSummary.name}
              </h1>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-gray-300">
                <Link
                  to={buildTeamProfilePath(activeSummary.team, activeSummary.season)}
                  className="inline-flex items-center gap-2 font-semibold transition-opacity hover:opacity-80 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                  style={{ color: teamTextColor }}
                >
                  <TeamLogo team={activeSummary.team} size={20} />
                  <span>{activeSummary.team}</span>
                </Link>
                {activeSummary.nationality && (
                  <span className="inline-flex items-center gap-1.5 text-gray-300">
                    {flagUrl ? (
                      <FlagImage
                        country={activeSummary.nationality}
                        className="h-3.5 w-5 rounded-sm object-cover"
                      />
                    ) : (
                      <Flag className="h-3.5 w-3.5 text-gray-400" aria-hidden="true" />
                    )}
                    {activeSummary.nationality}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Season Switcher */}
          {seasonHistory.length > 1 && (
            <div className="shrink-0">
              <label
                htmlFor="driver-season-select"
                className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-gray-400"
              >
                Season view
              </label>
              <select
                id="driver-season-select"
                value={activeSummary.season}
                onChange={(e) => selectSeason(Number(e.target.value))}
                aria-label="Select season for driver stats"
                className="min-h-[40px] rounded-lg border border-gray-700 bg-surface px-3 text-sm font-bold text-white focus:border-f1-red focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
              >
                {seasonHistory.map((row) => (
                  <option key={row.season} value={row.season}>
                    {row.season} · {row.team}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </section>

      {/* Data Coverage Note */}
      <div
        role="note"
        className="flex items-start gap-2.5 rounded-xl border border-sky-400/20 bg-sky-950/20 px-4 py-3 text-xs text-sky-100"
      >
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-300" aria-hidden="true" />
        <p>
          Stats and career totals on this page cover the seasons available in this dashboard (2021–2026) only — records before 2021 are not included.
          {activeSummary.poles == null
            ? ` Qualifying pole data is not available for ${activeSummary.season}.`
            : ''}
        </p>
      </div>

      {/* Selected Season KPI Strip */}
      <section aria-label={`${activeSummary.season} season statistics`} className="space-y-3">
        <h2 className="font-f1 text-sm font-bold uppercase tracking-wider text-gray-200">
          {activeSummary.season} Season Stats
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-xl border border-white/10 bg-[#120e14]/80 p-4 transition-colors hover:border-white/25">
            <p className="flex items-center gap-1.5 text-xs font-medium text-amber-400">
              <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
              Position
            </p>
            <p className="mt-1 font-f1 text-2xl font-black tabular-nums text-white">
              {activeSummary.position != null ? `P${activeSummary.position}` : 'NC'}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#120e14]/80 p-4 transition-colors hover:border-white/25">
            <p className="flex items-center gap-1.5 text-xs font-medium text-sky-300">
              <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
              Points
            </p>
            <p className="mt-1 font-f1 text-2xl font-black tabular-nums text-white">
              {activeSummary.points}
            </p>
            {activeSummary.sprintPoints != null && activeSummary.sprintPoints > 0 && (
              <p className="mt-0.5 text-[11px] text-gray-400 tabular-nums">
                incl. {activeSummary.sprintPoints} sprint
              </p>
            )}
          </div>
          <div className="rounded-xl border border-white/10 bg-[#120e14]/80 p-4 transition-colors hover:border-white/25">
            <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-400">
              <Award className="h-3.5 w-3.5" aria-hidden="true" />
              Wins
            </p>
            <p className="mt-1 font-f1 text-2xl font-black tabular-nums text-white">
              {activeSummary.wins}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#120e14]/80 p-4 transition-colors hover:border-white/25">
            <p className="flex items-center gap-1.5 text-xs font-medium text-blue-400">
              <Medal className="h-3.5 w-3.5" aria-hidden="true" />
              Podiums
            </p>
            <p className="mt-1 font-f1 text-2xl font-black tabular-nums text-white">
              {activeSummary.podiums}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#120e14]/80 p-4 transition-colors hover:border-white/25">
            <p className="flex items-center gap-1.5 text-xs font-medium text-rose-300">
              <Timer className="h-3.5 w-3.5" aria-hidden="true" />
              Poles
            </p>
            <p className="mt-1 font-f1 text-2xl font-black tabular-nums text-white">
              {activeSummary.poles != null ? activeSummary.poles : '—'}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#120e14]/80 p-4 transition-colors hover:border-white/25">
            <p className="flex items-center gap-1.5 text-xs font-medium text-purple-300">
              <Gauge className="h-3.5 w-3.5" aria-hidden="true" />
              Fastest Laps
            </p>
            <p className="mt-1 font-f1 text-2xl font-black tabular-nums text-white">
              {activeSummary.fastestLaps != null ? activeSummary.fastestLaps : '—'}
            </p>
          </div>
        </div>
      </section>

      {/* Dashboard Career Totals */}
      <Card>
        <CardContent className="p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-f1 text-sm font-bold uppercase tracking-wider text-white">
              Dashboard Career Totals ({seasonRangeLabel})
            </h2>
            <span className="text-xs text-gray-400 tabular-nums">
              {careerTotals.seasonsCount} {careerTotals.seasonsCount === 1 ? 'season' : 'seasons'} in app data
            </span>
          </div>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
            <div className="rounded-lg border border-gray-800 bg-gray-950/60 p-3">
              <dt className="text-[11px] font-semibold uppercase text-gray-400">Titles</dt>
              <dd className="mt-1 font-f1 text-xl font-black tabular-nums text-amber-400">{careerTotals.titles}</dd>
            </div>
            <div className="rounded-lg border border-gray-800 bg-gray-950/60 p-3">
              <dt className="text-[11px] font-semibold uppercase text-gray-400">Points</dt>
              <dd className="mt-1 font-f1 text-xl font-black tabular-nums text-white">{careerTotals.totalPoints}</dd>
            </div>
            <div className="rounded-lg border border-gray-800 bg-gray-950/60 p-3">
              <dt className="text-[11px] font-semibold uppercase text-gray-400">Wins</dt>
              <dd className="mt-1 font-f1 text-xl font-black tabular-nums text-white">{careerTotals.totalWins}</dd>
            </div>
            <div className="rounded-lg border border-gray-800 bg-gray-950/60 p-3">
              <dt className="text-[11px] font-semibold uppercase text-gray-400">Podiums</dt>
              <dd className="mt-1 font-f1 text-xl font-black tabular-nums text-white">{careerTotals.totalPodiums}</dd>
            </div>
            <div className="rounded-lg border border-gray-800 bg-gray-950/60 p-3">
              <dt className="text-[11px] font-semibold uppercase text-gray-400">Poles</dt>
              <dd className="mt-1 font-f1 text-xl font-black tabular-nums text-white">
                {careerTotals.totalPoles != null ? careerTotals.totalPoles.value : '—'}
              </dd>
              {careerTotals.totalPoles != null &&
                careerTotals.totalPoles.seasonsWithData < careerTotals.seasonsCount && (
                  <p className="mt-0.5 text-[10px] text-gray-500 tabular-nums">
                    {careerTotals.totalPoles.seasonsWithData}/{careerTotals.seasonsCount} seasons
                  </p>
                )}
            </div>
            <div className="rounded-lg border border-gray-800 bg-gray-950/60 p-3">
              <dt className="text-[11px] font-semibold uppercase text-gray-400">Fastest Laps</dt>
              <dd className="mt-1 font-f1 text-xl font-black tabular-nums text-white">
                {careerTotals.totalFastestLaps != null ? careerTotals.totalFastestLaps.value : '—'}
              </dd>
            </div>
            <div className="rounded-lg border border-gray-800 bg-gray-950/60 p-3">
              <dt className="text-[11px] font-semibold uppercase text-gray-400">Starts</dt>
              <dd className="mt-1 font-f1 text-xl font-black tabular-nums text-white">{careerTotals.totalStarts}</dd>
            </div>
            <div className="rounded-lg border border-gray-800 bg-gray-950/60 p-3">
              <dt className="text-[11px] font-semibold uppercase text-gray-400">Best Finish</dt>
              <dd className="mt-1 font-f1 text-xl font-black tabular-nums text-white">
                {careerTotals.bestFinish != null ? `P${careerTotals.bestFinish}` : '—'}
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      {/* Points Progression Chart (reuses existing chart component) */}
      <Card>
        <CardContent className="p-4 sm:p-5">
          <PointsProgressionChart
            season={activeSummary.season}
            resultsData={activeBundle.results}
            officialOrder={chartOrder}
            cancelledRounds={cancelledRounds}
            title={`${activeSummary.season} points progression — ${activeSummary.name}`}
          />
        </CardContent>
      </Card>

      {/* Season-by-Season History */}
      <Card>
        <CardContent className="p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-800 px-4 py-3.5 sm:px-5">
            <div>
              <h2 className="font-f1 text-sm font-bold uppercase tracking-wider text-white">
                Season-by-Season History (2021–2026)
              </h2>
              <CsvAttributionNote className="mt-0.5" />
            </div>
            <div className="flex items-center gap-3">
              {isLoading && <span className="text-xs text-gray-400">Loading additional seasons…</span>}
              <ExportCsvButton
                ariaLabel={`Export ${activeSummary.name} season history as CSV`}
                disabled={seasonHistory.length === 0}
                onClick={() => {
                  exportToCsv(
                    buildCsvFilename({
                      season: '2021-2026',
                      dataset: 'driver-history',
                      qualifier: activeSummary.code,
                    }),
                    {
                      headers: ['Season', 'Driver', 'Code', 'Team', 'Car #', 'Position', 'Points', 'Wins', 'Podiums', 'Poles', 'Fastest Laps', 'Starts', 'Best Finish'],
                      rows: seasonHistory.map((row) => [
                        row.season,
                        row.name,
                        row.code,
                        row.team,
                        row.driverNumber ?? '',
                        row.position ?? 'NC',
                        row.points,
                        row.wins,
                        row.podiums,
                        row.poles ?? '',
                        row.fastestLaps ?? '',
                        row.starts,
                        row.bestFinish ?? '',
                      ]),
                      attribution: JOLPICA_CSV_ATTRIBUTION,
                    },
                  );
                }}
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="responsive-card-table w-full min-w-[640px] text-sm">
              <thead className="bg-muted/80 text-[11px] uppercase tracking-wider text-gray-400">
                <tr>
                  <th className="px-4 py-2.5 text-left font-bold">Season</th>
                  <th className="px-4 py-2.5 text-left font-bold">Team</th>
                  <th className="px-3 py-2.5 text-center font-bold">Car #</th>
                  <th className="px-3 py-2.5 text-center font-bold">Pos</th>
                  <th className="px-3 py-2.5 text-right font-bold">Points</th>
                  <th className="px-3 py-2.5 text-center font-bold">Wins</th>
                  <th className="px-3 py-2.5 text-center font-bold">Podiums</th>
                  <th className="px-3 py-2.5 text-center font-bold">Poles</th>
                  <th className="px-3 py-2.5 text-center font-bold">FL</th>
                  <th className="px-3 py-2.5 text-center font-bold">Starts</th>
                  <th className="px-3 py-2.5 text-center font-bold">Best</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-800/70">
                {seasonHistory.map((row) => {
                  const isActive = row.season === activeSummary.season;
                  return (
                    <tr
                      key={row.season}
                      className={`transition-colors hover:bg-muted/40 ${isActive ? 'bg-white/[0.04]' : ''}`}
                    >
                      <td data-label="Season" className="px-4 py-2.5">
                        <button
                          type="button"
                          onClick={() => selectSeason(row.season)}
                          aria-label={`View ${row.season} season stats for ${row.name}`}
                          className={`font-f1 font-bold tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded ${
                            isActive ? 'text-amber-400' : 'text-white hover:text-amber-300'
                          }`}
                        >
                          {row.season}
                        </button>
                      </td>
                      <td data-label="Team" className="px-4 py-2.5">
                        <Link
                          to={buildTeamProfilePath(row.team, row.season)}
                          className="inline-flex items-center gap-2 text-xs font-semibold hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                          style={{ color: getTeamTextColor2026(row.team) }}
                        >
                          <TeamLogo team={row.team} size={18} />
                          <span>{row.team}</span>
                        </Link>
                      </td>
                      <td data-label="Car number" className="px-3 py-2.5 text-center font-mono text-xs tabular-nums text-gray-300">
                        {row.driverNumber != null ? `#${row.driverNumber}` : '—'}
                      </td>
                      <td data-label="Position" className="px-3 py-2.5 text-center font-f1 font-bold tabular-nums text-white">
                        {row.position != null ? `P${row.position}` : 'NC'}
                      </td>
                      <td data-label="Points" className="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-white">
                        {row.points}
                      </td>
                      <td data-label="Wins" className="px-3 py-2.5 text-center tabular-nums text-gray-200">{row.wins}</td>
                      <td data-label="Podiums" className="px-3 py-2.5 text-center tabular-nums text-gray-200">{row.podiums}</td>
                      <td data-label="Poles" className="px-3 py-2.5 text-center tabular-nums text-gray-300">
                        {row.poles != null ? row.poles : '—'}
                      </td>
                      <td data-label="Fastest laps" className="px-3 py-2.5 text-center tabular-nums text-gray-300">
                        {row.fastestLaps != null ? row.fastestLaps : '—'}
                      </td>
                      <td data-label="Starts" className="px-3 py-2.5 text-center tabular-nums text-gray-300">{row.starts}</td>
                      <td data-label="Best finish" className="px-3 py-2.5 text-center font-mono text-xs tabular-nums text-gray-300">
                        {row.bestFinish != null ? `P${row.bestFinish}` : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Recent Race Results */}
      <Card>
        <CardContent className="p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-f1 text-sm font-bold uppercase tracking-wider text-white">
              Recent Race Results ({activeSummary.season})
            </h2>
            <span className="text-xs text-gray-400">Latest rounds first</span>
          </div>

          {recentResults.length > 0 ? (
            <ol className="divide-y divide-gray-800/80 overflow-hidden rounded-xl border border-gray-800 bg-gray-950/50">
              {recentResults.map((result) => (
                <li key={`${activeSummary.season}-${result.round}`}>
                  <Link
                    to={buildRaceWeekendPath(activeSummary.season, result.round)}
                    className="flex min-h-[52px] items-center gap-3 px-4 py-2.5 text-sm transition-colors hover:bg-white/[0.04] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-f1-red"
                  >
                    <span className="w-8 shrink-0 font-mono text-xs font-bold tabular-nums text-gray-400">
                      R{result.round}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-white">{result.raceName}</p>
                      <p className="truncate text-xs text-gray-400">{result.circuit}</p>
                    </div>
                    <span
                      className={`shrink-0 rounded px-2 py-0.5 font-f1 text-xs font-black tabular-nums ${
                        result.pos === 1
                          ? 'bg-amber-500/20 text-amber-300'
                          : result.pos != null && result.pos <= 3
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : result.pos == null
                              ? 'bg-red-500/15 text-red-300'
                              : 'bg-white/5 text-gray-200'
                      }`}
                    >
                      {formatPos(result.pos, result.status)}
                    </span>
                    <span className="w-14 shrink-0 text-right font-mono text-xs font-bold tabular-nums text-white">
                      {result.points + result.sprintPoints > 0
                        ? `+${result.points + result.sprintPoints}`
                        : '—'}
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          ) : (
            <EmptyState
              icon={Flag}
              title="No race results yet"
              message={`No completed Grand Prix results are recorded for ${activeSummary.name} in ${activeSummary.season}.`}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
