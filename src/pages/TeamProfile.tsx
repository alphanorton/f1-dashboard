import { useEffect, useMemo } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowLeftRight,
  Award,
  Car,
  Flag,
  Gauge,
  Info,
  Medal,
  Timer,
  TrendingUp,
  Trophy,
  Users,
  Zap,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/PageHeader';
import { ProfileSkeleton } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { EmptyState } from '@/components/ui/EmptyState';
import { DriverAvatar } from '@/components/ui/DriverAvatar';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { ExportCsvButton, CsvAttributionNote } from '@/components/ui/ExportCsvButton';
import { buildCsvFilename, exportToCsv, JOLPICA_CSV_ATTRIBUTION } from '@/lib/csvExport';
import { PointsProgressionChart } from '@/components/standings/PointsProgressionChart';
import { TeamLegendCard } from '@/components/teams/TeamLegendCard';
import { getTeamLegendByTeamId } from '@/lib/teamLegends';
import { getTeamColor, getTeamTextColor } from '@/lib/teamColors';
import { isSupportedSeason, DEFAULT_SEASON } from '@/lib/jolpicaNormalize';
import { buildRaceWeekendPath } from '@/lib/raceWeekend';
import {
  aggregateTeamCareerTotals,
  aggregateTeamSeasonStats,
  buildDriverProfilePath,
  formatTeamDisplayName,
  formatTeamDriverPointsLabel,
  getTeamRecentResults,
  normalizeTeamId,
  useAllSeasonProfilesData,
  type TeamSeasonSummary,
} from '@/lib/profiles';

function formatPos(pos: number | null, status?: string): string {
  if (pos != null) return `P${pos}`;
  const upper = (status ?? '').toUpperCase();
  if (upper === 'DNS') return 'DNS';
  if (upper === 'DSQ' || upper === 'DQ') return 'DSQ';
  return 'DNF';
}

export function TeamProfile() {
  const { teamId = '' } = useParams<{ teamId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { bundles, qualifyingBySeason, isLoading, isInitialLoading, allFailed, refetch } =
    useAllSeasonProfilesData();

  const normalizedId = normalizeTeamId(teamId);
  const paramSeason = Number.parseInt(searchParams.get('season') ?? '', 10);
  const requestedSeason = isSupportedSeason(paramSeason) ? paramSeason : null;

  const seasonHistory = useMemo<TeamSeasonSummary[]>(() => {
    const rows: TeamSeasonSummary[] = [];
    for (const bundle of bundles) {
      const summary = aggregateTeamSeasonStats(
        bundle,
        normalizedId,
        qualifyingBySeason.get(bundle.season),
      );
      if (summary) rows.push(summary);
    }
    return rows.sort((a, b) => b.season - a.season);
  }, [bundles, normalizedId, qualifyingBySeason]);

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

  const careerTotals = useMemo(() => aggregateTeamCareerTotals(seasonHistory), [seasonHistory]);

  const recentResults = useMemo(
    () => (activeBundle && activeSummary ? getTeamRecentResults(activeBundle, activeSummary.teamId, 10) : []),
    [activeBundle, activeSummary],
  );

  useEffect(() => {
    if (!activeSummary) return;
    document.title = `${activeSummary.shortName} (${activeSummary.season}) Team Profile | F1 Dashboard`;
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
    return <ProfileSkeleton message="Loading team profile..." />;
  }

  if (allFailed) {
    return (
      <div className="space-y-6">
        <PageHeader title="Team Profile" context="Team identity" icon={Car} />
        <ErrorState
          title="Could not load team profile"
          message="Season data could not be loaded right now. Please try again."
          onRetry={refetch}
        />
      </div>
    );
  }

  if (!activeSummary || !activeBundle) {
    if (isLoading) {
      return <ProfileSkeleton message="Searching seasons for team..." />;
    }
    return (
      <div className="space-y-6">
        <Link
          to="/standings?tab=constructors"
          className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-gray-700 bg-gray-900/70 px-3.5 text-sm font-semibold text-gray-200 transition-colors hover:border-rose-300/40 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Constructors
        </Link>
        <EmptyState
          icon={Car}
          title="Team not found"
          message={`No records for "${formatTeamDisplayName(teamId)}" were found in the 2021–2026 seasons available in this dashboard.`}
        />
      </div>
    );
  }

  const teamColor = getTeamColor(activeSummary.shortName);
  const teamTextColor = getTeamTextColor(activeSummary.shortName);
  const teamLegend = getTeamLegendByTeamId(activeSummary.teamId);
  const cancelledRounds = activeBundle.calendar.races
    .filter((r) => r.status === 'cancelled')
    .map((r) => r.round);
  const seasonRangeLabel =
    careerTotals.firstSeason != null && careerTotals.lastSeason != null
      ? careerTotals.firstSeason === careerTotals.lastSeason
        ? `${careerTotals.firstSeason}`
        : `${careerTotals.firstSeason}–${careerTotals.lastSeason}`
      : '2021–2026';

  const driverChartOrder = activeSummary.drivers.map((d) => ({
    code: d.code,
    driver: d.name,
    team: activeSummary.shortName,
  }));

  return (
    <div className="space-y-6 pb-10 lg:pb-16">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to={`/standings?tab=constructors${activeSummary.season !== DEFAULT_SEASON ? `&season=${activeSummary.season}` : ''}`}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-gray-700 bg-gray-900/70 px-3.5 text-sm font-semibold text-gray-200 transition-colors hover:border-rose-300/40 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Constructors
        </Link>

        <Link
          to={`/standings?tab=constructor-comparison${activeSummary.season !== DEFAULT_SEASON ? `&season=${activeSummary.season}` : ''}`}
          aria-label={`Compare ${activeSummary.name} against another constructor`}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/15 bg-surface px-3.5 text-xs font-bold text-gray-100 transition-colors hover:border-f1-red/60 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
        >
          <ArrowLeftRight className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
          Compare constructors
        </Link>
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
            <TeamLogo team={activeSummary.shortName} size={72} />
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                {activeSummary.position != null && (
                  <span className="rounded-md bg-amber-500/20 px-2 py-0.5 text-xs font-bold tabular-nums text-amber-300">
                    {activeSummary.season} P{activeSummary.position}
                    {activeSummary.seasonComplete && activeSummary.position === 1 ? ' · Champion' : ''}
                  </span>
                )}
                {activeSummary.carName && (
                  <span className="rounded-md border border-gray-700 bg-surface px-2 py-0.5 font-mono text-xs font-bold text-gray-200">
                    {activeSummary.carName}
                  </span>
                )}
              </div>

              <h1
                className="font-f1 text-2xl font-black uppercase tracking-tight sm:text-3xl lg:text-4xl"
                style={{ color: teamTextColor }}
              >
                {activeSummary.name}
              </h1>

              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-300">
                <span>{activeSummary.shortName}</span>
                {activeSummary.powerUnit && (
                  <span className="inline-flex items-center gap-1 text-gray-400">
                    <Zap className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                    {activeSummary.powerUnit}
                  </span>
                )}
              </p>
            </div>
          </div>

          {seasonHistory.length > 1 && (
            <div className="shrink-0">
              <label
                htmlFor="team-season-select"
                className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-gray-400"
              >
                Season view
              </label>
              <select
                id="team-season-select"
                value={activeSummary.season}
                onChange={(e) => selectSeason(Number(e.target.value))}
                aria-label="Select season for team stats"
                className="min-h-[40px] rounded-lg border border-gray-700 bg-surface px-3 text-sm font-bold text-white focus:border-f1-red focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
              >
                {seasonHistory.map((row) => (
                  <option key={row.season} value={row.season}>
                    {row.season} · {row.carName ?? row.shortName}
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
          Stats and career totals on this page cover the seasons available in this dashboard (2021–2026) under this constructor name — earlier history and rebranded predecessors are not combined or estimated.
          {activeSummary.poles == null
            ? ` Qualifying pole data is not available for ${activeSummary.season}.`
            : ''}
        </p>
      </div>

      {/* Selected Season KPI Strip */}
      <section aria-label={`${activeSummary.season} team statistics`} className="space-y-3">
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
              {activeSummary.position != null ? `P${activeSummary.position}` : '—'}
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

      {/* Drivers */}
      <section aria-label={`${activeSummary.season} drivers`} className="space-y-3">
        <h2 className="flex items-center gap-2 font-f1 text-sm font-bold uppercase tracking-wider text-gray-200">
          <Users className="h-4 w-4 text-f1-redText" aria-hidden="true" />
          {activeSummary.season} Line-up
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {activeSummary.drivers.map((d) => (
            <Link
              key={d.code}
              to={buildDriverProfilePath(d.code, activeSummary.season)}
              className="flex items-center gap-3.5 rounded-xl border border-white/10 bg-[#120e14]/80 p-4 transition-colors hover:border-white/25 hover:bg-white/[0.06] focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
            >
              <DriverAvatar
                code={d.code}
                name={d.name}
                team={activeSummary.shortName}
                size={48}
                season={activeSummary.season}
              />
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold text-white">{d.name}</p>
                <p className="text-xs text-gray-400 tabular-nums">
                  {d.driverNumber != null ? `#${d.driverNumber} · ` : ''}
                  {d.code}
                  {d.position != null ? ` · P${d.position}` : ''}
                </p>
              </div>
              <div className="shrink-0 text-right tabular-nums">
                <p className="font-f1 text-lg font-black text-white">{d.pointsForTeam}</p>
                <p className="max-w-[180px] text-[11px] leading-snug text-gray-400">
                  {formatTeamDriverPointsLabel(d, activeSummary.shortName)}
                </p>
                <p className="text-[11px] text-gray-400">
                  {d.wins}W · {d.podiums}P for {activeSummary.shortName}
                </p>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* Team Legend */}
      {teamLegend && (
        <section aria-label={`${activeSummary.shortName} team legend`} className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="flex items-center gap-2 font-f1 text-sm font-bold uppercase tracking-wider text-gray-200">
              <Trophy className="h-4 w-4 text-amber-400" aria-hidden="true" />
              Team Legend
            </h2>
            <Link
              to="/teams/legends"
              className="text-xs font-semibold text-gray-300 underline decoration-rose-300/40 underline-offset-4 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
            >
              View all 11 team legends
            </Link>
          </div>
          <TeamLegendCard entry={teamLegend} variant="profile" />
        </section>
      )}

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
            </div>
            <div className="rounded-lg border border-gray-800 bg-gray-950/60 p-3">
              <dt className="text-[11px] font-semibold uppercase text-gray-400">Fastest Laps</dt>
              <dd className="mt-1 font-f1 text-xl font-black tabular-nums text-white">
                {careerTotals.totalFastestLaps != null ? careerTotals.totalFastestLaps.value : '—'}
              </dd>
            </div>
            <div className="rounded-lg border border-gray-800 bg-gray-950/60 p-3">
              <dt className="text-[11px] font-semibold uppercase text-gray-400">1–2 Finishes</dt>
              <dd className="mt-1 font-f1 text-xl font-black tabular-nums text-white">{careerTotals.totalOneTwos}</dd>
            </div>
            <div className="rounded-lg border border-gray-800 bg-gray-950/60 p-3">
              <dt className="text-[11px] font-semibold uppercase text-gray-400">Double Points</dt>
              <dd className="mt-1 font-f1 text-xl font-black tabular-nums text-white">{careerTotals.totalDoublePoints}</dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      {/* Team Drivers Points Progression (reuses existing chart) */}
      {driverChartOrder.length > 0 && (
        <Card>
          <CardContent className="p-4 sm:p-5">
            <PointsProgressionChart
              season={activeSummary.season}
              resultsData={activeBundle.results}
              officialOrder={driverChartOrder}
              cancelledRounds={cancelledRounds}
              teamScope={activeSummary.shortName}
              title={`${activeSummary.season} points scored for ${activeSummary.shortName} — driver progression`}
            />
          </CardContent>
        </Card>
      )}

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
                      dataset: 'team-history',
                      qualifier: activeSummary.name,
                    }),
                    {
                      headers: ['Season', 'Constructor', 'Chassis', 'Position', 'Points', 'Wins', 'Podiums', 'Poles', 'Fastest Laps', 'Drivers'],
                      rows: seasonHistory.map((row) => [
                        row.season,
                        row.name,
                        row.carName ?? '',
                        row.position ?? '',
                        row.points,
                        row.wins,
                        row.podiums,
                        row.poles ?? '',
                        row.fastestLaps ?? '',
                        row.drivers.map((d) => d.name).join(' / '),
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
                  <th className="px-4 py-2.5 text-left font-bold">Chassis</th>
                  <th className="px-3 py-2.5 text-center font-bold">Pos</th>
                  <th className="px-3 py-2.5 text-right font-bold">Points</th>
                  <th className="px-3 py-2.5 text-center font-bold">Wins</th>
                  <th className="px-3 py-2.5 text-center font-bold">Podiums</th>
                  <th className="px-3 py-2.5 text-center font-bold">Poles</th>
                  <th className="px-3 py-2.5 text-center font-bold">FL</th>
                  <th className="px-4 py-2.5 text-left font-bold">Drivers</th>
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
                      <td data-label="Chassis" className="px-4 py-2.5 font-mono text-xs text-gray-300">{row.carName ?? '—'}</td>
                      <td data-label="Position" className="px-3 py-2.5 text-center font-f1 font-bold tabular-nums text-white">
                        {row.position != null ? `P${row.position}` : '—'}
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
                      <td data-label="Drivers" className="px-4 py-2.5 text-xs text-gray-300">
                        {row.drivers.map((d, idx) => (
                          <span key={d.code}>
                            {idx > 0 ? ', ' : ''}
                            <Link
                              to={buildDriverProfilePath(d.code, row.season)}
                              className="hover:text-white hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                            >
                              {d.name}
                            </Link>
                          </span>
                        ))}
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
                <li
                  key={`${activeSummary.season}-${result.round}`}
                  className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4"
                >
                  <Link
                    to={buildRaceWeekendPath(activeSummary.season, result.round)}
                    className="flex min-w-0 flex-1 items-center gap-3 rounded hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
                  >
                    <span className="w-8 shrink-0 font-mono text-xs font-bold tabular-nums text-gray-400">
                      R{result.round}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-white">{result.raceName}</p>
                      <p className="truncate text-xs text-gray-400">{result.circuit}</p>
                    </div>
                  </Link>

                  <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                    {result.entries.map((e) => (
                      <Link
                        key={e.code}
                        to={buildDriverProfilePath(e.code, activeSummary.season)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-surface px-2 py-1 text-xs font-semibold text-gray-200 transition-colors hover:border-white/30 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
                      >
                        <span className="font-mono text-gray-400">{e.code}</span>
                        <span
                          className={`font-f1 font-black tabular-nums ${
                            e.pos === 1 ? 'text-amber-300' : e.pos == null ? 'text-red-300' : 'text-white'
                          }`}
                        >
                          {formatPos(e.pos, e.status)}
                        </span>
                      </Link>
                    ))}
                    <span className="w-14 shrink-0 text-right font-mono text-xs font-bold tabular-nums text-white">
                      {result.weekendPoints > 0 ? `+${result.weekendPoints}` : '—'}
                    </span>
                  </div>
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

      {/* Technical Updates (when available) */}
      {activeSummary.updates.length > 0 && (
        <Card>
          <CardContent className="p-4 sm:p-5">
            <h2 className="mb-3 flex items-center gap-2 font-f1 text-sm font-bold uppercase tracking-wider text-white">
              <Zap className="h-4 w-4 text-amber-400" aria-hidden="true" />
              {activeSummary.season} Technical Updates
            </h2>
            <ul className="space-y-2 text-sm text-gray-300">
              {activeSummary.updates.map((update) => (
                <li key={update} className="flex items-start gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: teamColor }} aria-hidden="true" />
                  <span>{update}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
