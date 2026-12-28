import React, { lazy, Suspense, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { DriverAvatar } from '@/components/ui/DriverAvatar';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { FastestLapsEntranceHero } from '@/components/fastest/FastestLapsEntranceHero';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/PageHeader';
import { PageLoader } from '@/components/ui/PageLoader';
import { ErrorState } from '@/components/ui/ErrorState';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { ExportCsvButton, CsvAttributionNote } from '@/components/ui/ExportCsvButton';
import { buildCsvFilename, exportToCsv, JOLPICA_CSV_ATTRIBUTION } from '@/lib/csvExport';
import {
  ArrowUpRight,
  BarChart3,
  ChevronDown,
  ChevronUp,
  Gauge,
  Search,
  Table2,
  Timer,
  Trophy,
  Zap,
} from 'lucide-react';
import { useCachedData } from '@/hooks/useCachedData';
import { useAppStore } from '@/hooks/useAppStore';
import { useSeasonBundle } from '@/lib/seasonData';
import { formatLapTime } from '@/lib/motion';
import { isReducedMotionActive, subscribeReducedMotion } from '@/lib/motionPrefs';
import { getTeamColor2026 } from '@/lib/teamColors';

const FastestLapsBreakdown = lazy(() =>
  import('@/components/charts/FastestLapsBreakdown').then((m) => ({ default: m.FastestLapsBreakdown })),
);

const CIRCUIT_LABELS: Record<string, string> = {
  albert_park: 'Albert Park',
  shanghai: 'Shanghai',
  suzuka: 'Suzuka',
  miami: 'Miami Gardens',
  villeneuve: 'Gilles Villeneuve',
  gilles_villeneuve: 'Gilles Villeneuve',
  monaco: 'Monte Carlo',
  catalunya: 'Barcelona-Catalunya',
  red_bull_ring: 'Red Bull Ring',
  silverstone: 'Silverstone',
  spa: 'Spa-Francorchamps',
  hungaroring: 'Hungaroring',
  zandvoort: 'Zandvoort',
  monza: 'Monza',
  madring: 'MADRING (Madrid)',
  baku: 'Baku City',
  sepang: 'Sepang',
  marina_bay: 'Marina Bay',
  cota: 'Circuit of the Americas',
  mexico: 'Hermanos Rodríguez',
  rodriguez: 'Hermanos Rodríguez',
  interlagos: 'Interlagos',
  las_vegas: 'Las Vegas Strip',
  lusail: 'Lusail',
  yas_marina: 'Yas Marina',
};

const CIRCUIT_ID_ALIAS: Record<string, string> = {
  villeneuve: 'gilles_villeneuve',
  mexico: 'rodriguez',
  losail: 'lusail',
};

const circuitLabel = (value: string | null | undefined): string | null => {
  if (!value) return null;
  return CIRCUIT_LABELS[value] ?? value.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
};

function parseRecordSeconds(recordStr: string | undefined): number | null {
  if (!recordStr) return null;
  const match = recordStr.match(/(\d+):(\d{2}\.\d{3})/);
  if (!match) return null;
  const mins = Number.parseInt(match[1], 10);
  const secs = Number.parseFloat(match[2]);
  if (!Number.isFinite(mins) || !Number.isFinite(secs)) return null;
  return mins * 60 + secs;
}

interface FastestLap {
  round: number;
  projectRound?: number;
  grand_prix: string;
  circuit: string | null;
  date: string | null;
  driver_name: string | null;
  driver_code: string | null;
  team: string | null;
  lap_number: number | null;
  lap_time: number | null;
  average_speed_kph?: number | null;
  s1: number | null;
  s2: number | null;
  s3: number | null;
  source: string | null;
  verified: boolean;
}

interface NeedsReview {
  round: number;
  grand_prix: string;
  reason: string;
  [key: string]: unknown;
}

interface FastestLapsData {
  season: number;
  source: string;
  asOfDate: string;
  races: FastestLap[];
  needs_review: NeedsReview[];
}

interface CircuitMeta {
  id: string;
  name: string;
  length?: number;
  laps?: number;
  lapRecord?: string;
}

interface CircuitsData {
  circuits: CircuitMeta[];
}

interface EnrichedFastestLap extends FastestLap {
  circuitMeta: CircuitMeta | null;
  speedKph: number | null;
  recordSeconds: number | null;
  vsRecordSec: number | null;
  hasSectors: boolean;
  s1Pct: number;
  s2Pct: number;
  s3Pct: number;
}

function formatSectorSeconds(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '—';
  return `${seconds.toFixed(3)}s`;
}

export function FastestLaps() {
  const selectedSeason = useAppStore((s) => s.selectedSeason);
  const introReplayTick = useAppStore((s) => s.introReplayTick);
  const seasonQuery = useSeasonBundle(selectedSeason);
  const data = (seasonQuery.data?.fastestLaps ?? null) as FastestLapsData | null;
  const loading = seasonQuery.isLoading;
  const error = seasonQuery.error ? (seasonQuery.error instanceof Error ? seasonQuery.error.message : 'Failed to load fastest laps') : null;
  const { data: circuitsData, error: circuitsError } = useCachedData<CircuitsData>(
    'circuits-2026',
    '/data/circuits.json',
  );

  const [viewMode, setViewMode] = useState<'table' | 'breakdown'>('table');
  const [search, setSearch] = useState('');
  const [teamFilter, setTeamFilter] = useState<string>('ALL');
  const [driverFilter, setDriverFilter] = useState<string>('ALL');
  const [expandedRound, setExpandedRound] = useState<number | null>(null);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => isReducedMotionActive());

  useEffect(() => {
    setReducedMotion(isReducedMotionActive());
    return subscribeReducedMotion(setReducedMotion);
  }, []);

  React.useEffect(() => {
    setTeamFilter('ALL');
    setDriverFilter('ALL');
    setExpandedRound(null);
  }, [selectedSeason]);

  const circuitMap = useMemo(() => {
    const map = new Map<string, CircuitMeta>();
    for (const c of circuitsData?.circuits ?? []) {
      map.set(c.id, c);
    }
    return map;
  }, [circuitsData]);

  const enrichedRaces = useMemo<EnrichedFastestLap[]>(() => {
    if (!data?.races) return [];
    return data.races.map((race) => {
      const slug = race.circuit ? (CIRCUIT_ID_ALIAS[race.circuit] ?? race.circuit) : null;
      const circuitMeta = slug ? circuitMap.get(slug) ?? null : null;
      const computedSpeed =
        race.average_speed_kph ??
        (circuitMeta?.length && race.lap_time
          ? Number(((circuitMeta.length / race.lap_time) * 3600).toFixed(3))
          : null);
      const recordSeconds = parseRecordSeconds(circuitMeta?.lapRecord);
      const vsRecordSec =
        recordSeconds != null && race.lap_time != null
          ? Number((race.lap_time - recordSeconds).toFixed(3))
          : null;
      const hasSectors = race.s1 != null && race.s2 != null && race.s3 != null;
      const sectorTotal = hasSectors ? (race.s1! + race.s2! + race.s3!) : 0;
      const s1Pct = hasSectors && sectorTotal > 0 ? (race.s1! / sectorTotal) * 100 : 0;
      const s2Pct = hasSectors && sectorTotal > 0 ? (race.s2! / sectorTotal) * 100 : 0;
      const s3Pct = hasSectors && sectorTotal > 0 ? (race.s3! / sectorTotal) * 100 : 0;

      return {
        ...race,
        circuitMeta,
        speedKph: computedSpeed,
        recordSeconds,
        vsRecordSec,
        hasSectors,
        s1Pct,
        s2Pct,
        s3Pct,
      };
    });
  }, [data, circuitMap]);

  const driverStats = useMemo(() => {
    const counts = new Map<
      string,
      { code: string; name: string; team: string; count: number; rounds: number[] }
    >();
    for (const r of enrichedRaces) {
      if (!r.driver_code) continue;
      const existing = counts.get(r.driver_code);
      if (existing) {
        existing.count += 1;
        existing.rounds.push(r.round);
      } else {
        counts.set(r.driver_code, {
          code: r.driver_code,
          name: r.driver_name ?? r.driver_code,
          team: r.team ?? 'Unknown',
          count: 1,
          rounds: [r.round],
        });
      }
    }
    return Array.from(counts.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [enrichedRaces]);

  const teamStats = useMemo(() => {
    const counts = new Map<string, { team: string; count: number; color: string }>();
    for (const r of enrichedRaces) {
      if (!r.team) continue;
      const existing = counts.get(r.team);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(r.team, {
          team: r.team,
          count: 1,
          color: getTeamColor2026(r.team),
        });
      }
    }
    return Array.from(counts.values()).sort((a, b) => b.count - a.count || a.team.localeCompare(b.team));
  }, [enrichedRaces]);

  const deferredSearch = useDeferredValue(search);

  const filteredRaces = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return enrichedRaces.filter((r) => {
      if (teamFilter !== 'ALL' && r.team !== teamFilter) return false;
      if (driverFilter !== 'ALL' && r.driver_code !== driverFilter) return false;
      if (!q) return true;
      const cLabel = circuitLabel(r.circuit)?.toLowerCase() ?? '';
      return (
        r.grand_prix.toLowerCase().includes(q) ||
        cLabel.includes(q) ||
        (r.driver_name ?? '').toLowerCase().includes(q) ||
        (r.driver_code ?? '').toLowerCase().includes(q) ||
        (r.team ?? '').toLowerCase().includes(q)
      );
    });
  }, [enrichedRaces, deferredSearch, teamFilter, driverFilter]);

  if (loading) {
    return <PageLoader message="Loading fastest laps..." />;
  }

  if (error || !data) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Fastest Laps"
          icon={Zap}
        />
        <ErrorState
          title="Could not load fastest laps"
          message={error ?? 'The fastest laps data is unavailable right now.'}
          onRetry={() => void seasonQuery.refetch()}
        />
      </div>
    );
  }

  const recordedRaces = enrichedRaces.filter((r) => r.lap_time !== null && r.driver_code);
  const sectorCompleteCount = recordedRaces.filter((r) => r.hasSectors).length;
  const sectorPartialCount = recordedRaces.filter(
    (r) => !r.hasSectors && (r.s1 !== null || r.s2 !== null || r.s3 !== null),
  ).length;
  const latestRound = enrichedRaces.reduce((acc, r) => (r.lap_time !== null && r.round > acc ? r.round : acc), 0);
  const topDriverCount = driverStats[0]?.count ?? 0;
  const topDrivers = driverStats.filter((d) => d.count === topDriverCount && topDriverCount > 0);
  const topTeamCount = teamStats[0]?.count ?? 0;
  const topTeams = teamStats.filter((t) => t.count === topTeamCount && topTeamCount > 0);
  const fastestSpeedRace = enrichedRaces.reduce<EnrichedFastestLap | null>(
    (best, curr) => (curr.speedKph != null && (!best || curr.speedKph > (best.speedKph ?? 0)) ? curr : best),
    null,
  );
  const animate = !reducedMotion;

  return (
    <div
      className="fastest-laps-page fastest-crimson-stage fastest-laps-workspace min-w-0 max-w-full space-y-6 overflow-x-clip pb-14"
      data-fastest-animate={animate ? 'true' : 'false'}
    >
      <FastestLapsEntranceHero
        season={data.season}
        leaders={topDrivers}
        totalRaces={recordedRaces.length}
        replayTick={introReplayTick}
      />

      {circuitsError && !circuitsData && (
        <p role="status" className="rounded-xl border border-gray-700 bg-gray-900/60 px-4 py-3 text-xs text-gray-300">
          Circuit lengths could not be loaded, so average speeds and lap-record deltas may be unavailable.
        </p>
      )}

      {recordedRaces.length === 0 && (
        <EmptyState
          icon={Timer}
          title={`No fastest laps recorded for ${data.season}`}
          message="The season data does not publish any race fastest laps yet."
        />
      )}

      {/* KPI Summary Strip */}
      {enrichedRaces.length > 0 && (
        <section aria-label="Fastest lap season summary" className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="fastest-stat-card fastest-card-rise min-w-0 rounded-2xl border p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-rose-200/75">
              {topDrivers.length > 1 ? 'Fastest Lap Leaders (tied)' : 'Fastest Lap Leader'}
            </p>
            {topDrivers.length > 0 ? (
              <div className="mt-2.5 space-y-2">
                {topDrivers.map((driver) => (
                  <div key={driver.code} className="flex min-w-0 items-center gap-3">
                    <DriverAvatar code={driver.code} name={driver.name} team={driver.team} size={40} season={data.season} />
                    <div className="min-w-0">
                      <p className="truncate font-bold text-white">{driver.name}</p>
                      <p className="truncate font-mono text-xs text-purple-300 tabular-nums">
                        {driver.count} fastest {driver.count === 1 ? 'lap' : 'laps'} · {driver.team}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-sm text-gray-400">—</p>
            )}
          </div>

          <div className="fastest-stat-card fastest-card-rise min-w-0 rounded-2xl border p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-rose-200/75">
              {topTeams.length > 1 ? 'Leading Constructors (tied)' : 'Leading Constructor'}
            </p>
            {topTeams.length > 0 ? (
              <div className="mt-2.5 space-y-2">
                {topTeams.map((team) => (
                  <div key={team.team} className="flex min-w-0 items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-black/40 p-1.5">
                      <TeamLogo team={team.team} size={28} />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate font-bold text-white">{team.team}</p>
                      <p className="truncate font-mono text-xs text-emerald-300 tabular-nums">
                        {team.count} of {recordedRaces.length} recorded fastest laps (
                        {recordedRaces.length > 0 ? Math.round((team.count / recordedRaces.length) * 100) : 0}%)
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-sm text-gray-400">—</p>
            )}
          </div>

          <div className="fastest-stat-card fastest-card-rise min-w-0 rounded-2xl border p-4">
            <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-rose-200/75">
              <Gauge className="h-3.5 w-3.5 shrink-0 text-[#FF5A5A]" />
              Peak Average Speed
            </p>
            {fastestSpeedRace ? (
              <div className="mt-2 min-w-0">
                <p className="font-f1 text-2xl font-black text-white tabular-nums">
                  {fastestSpeedRace.speedKph?.toFixed(1)} <span className="text-sm font-semibold text-gray-400">km/h</span>
                </p>
                <p className="mt-0.5 truncate text-xs text-gray-400">
                  {fastestSpeedRace.grand_prix} · {fastestSpeedRace.driver_code} ({formatLapTime(fastestSpeedRace.lap_time)})
                </p>
              </div>
            ) : (
              <p className="mt-2 text-sm text-gray-400">—</p>
            )}
          </div>

          <div className="fastest-stat-card fastest-card-rise min-w-0 rounded-2xl border p-4">
            <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-rose-200/75">
              <Trophy className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              Sector Splits
            </p>
            <div className="mt-2 min-w-0">
              <p className="font-f1 text-2xl font-black text-white tabular-nums">
                {sectorCompleteCount}/{recordedRaces.length}
                <span className="ml-1.5 text-xs font-semibold text-gray-400">recorded fastest laps</span>
              </p>
              <p className="mt-0.5 text-xs text-gray-400 tabular-nums">
                {sectorCompleteCount === 0 && sectorPartialCount === 0
                  ? `Sector splits are not published in the ${data.season} source data`
                  : sectorPartialCount > 0
                    ? `${sectorPartialCount} more with partial sector splits`
                    : 'Full S1/S2/S3 splits published'}
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Filter & View Switcher Toolbar */}
      <section
        id="fastest-laps-content"
        className="fastest-toolbar-surface flex min-w-0 flex-col gap-3 overflow-hidden rounded-2xl border p-3.5 sm:p-4 lg:flex-row lg:items-center lg:justify-between"
      >
        <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <Input
              aria-label="Search fastest laps by race, circuit, driver, or team"
              placeholder="Search GP, circuit, driver..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-11 w-full border-[rgba(214,112,122,0.22)] bg-[#0c080c]/90 pr-9 text-sm text-white placeholder:text-gray-400"
            />
          </div>

          <div className="grid min-w-0 grid-cols-1 gap-2 sm:flex sm:items-center">
            <select
              aria-label="Filter by constructor"
              value={teamFilter}
              onChange={(e) => {
                setTeamFilter(e.target.value);
                setDriverFilter('ALL');
              }}
              className="h-11 w-full min-w-0 max-w-full truncate rounded-lg border border-[rgba(214,112,122,0.22)] bg-[#0c080c]/90 px-3 text-xs font-semibold text-white outline-none focus:border-f1-red sm:w-auto sm:max-w-[200px]"
            >
              <option value="ALL">All Constructors ({teamStats.length})</option>
              {teamStats.map((t) => (
                <option key={t.team} value={t.team}>
                  {t.team} ({t.count})
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by driver"
              value={driverFilter}
              onChange={(e) => setDriverFilter(e.target.value)}
              className="h-11 w-full min-w-0 max-w-full truncate rounded-lg border border-[rgba(214,112,122,0.22)] bg-[#0c080c]/90 px-3 text-xs font-semibold text-white outline-none focus:border-f1-red sm:w-auto sm:max-w-[200px]"
            >
              <option value="ALL">All Drivers ({driverStats.length})</option>
              {driverStats.map((d) => (
                <option key={d.code} value={d.code}>
                  {d.name} ({d.count})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Fastest laps view"
          className="grid w-full min-w-0 grid-cols-2 gap-1 rounded-xl border border-[rgba(214,112,122,0.2)] bg-[#0d090d]/90 p-1 lg:w-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'table'}
            onClick={() => setViewMode('table')}
            className={clsx(
              'flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-center text-xs font-bold leading-tight transition sm:px-3',
              viewMode === 'table'
                ? 'bg-gradient-to-br from-[#e10600]/85 to-[#9c0f14] text-white shadow-sm'
                : 'text-gray-300 hover:bg-white/[0.05]',
            )}
          >
            <Table2 className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Race Telemetry</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'breakdown'}
            onClick={() => setViewMode('breakdown')}
            className={clsx(
              'flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-center text-xs font-bold leading-tight transition sm:px-3',
              viewMode === 'breakdown'
                ? 'bg-gradient-to-br from-[#e10600]/85 to-[#9c0f14] text-white shadow-sm'
                : 'text-gray-300 hover:bg-white/[0.05]',
            )}
          >
            <BarChart3 className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Driver &amp; Team</span>
          </button>
        </div>
      </section>

      {viewMode === 'table' ? (
        <Card className="min-w-0 overflow-hidden">
          <CardHeader className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div>
              <CardTitle className="text-lg sm:text-xl">Race fastest lap by Grand Prix</CardTitle>
              <CsvAttributionNote className="mt-1" />
            </div>
            <ExportCsvButton
              ariaLabel={`Export ${selectedSeason} fastest laps as CSV`}
              disabled={filteredRaces.length === 0}
              onClick={() => {
                exportToCsv(
                  buildCsvFilename({
                    season: selectedSeason,
                    dataset: 'fastest-laps',
                    qualifier:
                      teamFilter !== 'ALL'
                        ? teamFilter
                        : driverFilter !== 'ALL'
                          ? driverFilter
                          : search.trim()
                            ? 'filtered'
                            : undefined,
                  }),
                  {
                    headers: [
                      'Round',
                      'Grand Prix',
                      'Circuit',
                      'Date',
                      'Driver',
                      'Code',
                      'Team',
                      'Lap',
                      'Lap Time',
                      'Lap Time (s)',
                      'Avg Speed (km/h)',
                      'S1 (s)',
                      'S2 (s)',
                      'S3 (s)',
                    ],
                    rows: filteredRaces.map((r) => [
                      r.round,
                      r.grand_prix,
                      circuitLabel(r.circuit) ?? r.circuit ?? '',
                      r.date ?? '',
                      r.driver_name ?? '',
                      r.driver_code ?? '',
                      r.team ?? '',
                      r.lap_number ?? '',
                      r.lap_time != null ? formatLapTime(r.lap_time) : '',
                      r.lap_time != null ? r.lap_time.toFixed(3) : '',
                      r.speedKph != null ? r.speedKph.toFixed(3) : '',
                      r.s1 != null ? r.s1.toFixed(3) : '',
                      r.s2 != null ? r.s2.toFixed(3) : '',
                      r.s3 != null ? r.s3.toFixed(3) : '',
                    ]),
                    attribution: JOLPICA_CSV_ATTRIBUTION,
                  },
                );
              }}
            />
          </CardHeader>
          <CardContent className="p-0">
            {filteredRaces.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  icon={Timer}
                  title="No matching fastest laps"
                  message="Try clearing your search or constructor filter."
                />
              </div>
            ) : (
              <>
                {/* Mobile-first full-width card list (no horizontal cutoff) */}
                <div className="fastest-mobile-records divide-y divide-gray-800/70 md:hidden">
                  {filteredRaces.map((race) => {
                    const isExpanded = expandedRound === race.round;
                    const isRecordMatch = race.vsRecordSec !== null && Math.abs(race.vsRecordSec) < 0.002;
                    return (
                      <div key={race.round} className="fastest-mobile-record min-w-0 bg-surface/60">
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={() => setExpandedRound(isExpanded ? null : race.round)}
                          className={clsx(
                            'flex w-full min-w-0 flex-col gap-2.5 px-3.5 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-f1-red',
                            isExpanded ? 'bg-white/[0.04]' : 'hover:bg-muted/30',
                          )}
                        >
                          <div className="flex min-w-0 items-start justify-between gap-2.5">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[11px] font-bold text-gray-300 tabular-nums">
                                  R{String(race.round).padStart(2, '0')}
                                </span>
                                <span className="truncate text-xs text-gray-400">
                                  {circuitLabel(race.circuit) ?? race.circuit ?? 'Circuit pending'}
                                  {race.date ? ` · ${race.date}` : ''}
                                </span>
                              </div>
                              <p className="mt-1 break-words text-sm font-bold leading-snug text-white">
                                {race.grand_prix}
                              </p>
                            </div>

                            <div className="flex shrink-0 flex-col items-end gap-0.5">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`rounded px-1.5 py-0.5 font-mono text-sm font-bold tabular-nums text-glow-purple${race.round === latestRound ? ' pulse-purple' : ''}`}
                                >
                                  {formatLapTime(race.lap_time)}
                                </span>
                                {isExpanded ? (
                                  <ChevronUp className="h-4 w-4 shrink-0 text-gray-400" />
                                ) : (
                                  <ChevronDown className="h-4 w-4 shrink-0 text-gray-400" />
                                )}
                              </div>
                              {isRecordMatch && (
                                <span className="font-mono text-[11px] font-bold text-amber-300">LAP RECORD</span>
                              )}
                            </div>
                          </div>

                          <div className="flex min-w-0 items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              {race.driver_code && (
                                <DriverAvatar
                                  code={race.driver_code}
                                  name={race.driver_name ?? race.driver_code}
                                  team={race.team ?? ''}
                                  size={26}
                                  season={data.season}
                                />
                              )}
                              {race.team && (
                                <span
                                  className="h-3.5 w-1 shrink-0 rounded-full"
                                  style={{ backgroundColor: getTeamColor2026(race.team) }}
                                />
                              )}
                              <div className="min-w-0">
                                <p className="truncate text-xs font-semibold text-gray-100">
                                  {race.driver_name ?? race.driver_code ?? '—'}
                                </p>
                                <p className="truncate text-[11px] text-gray-400">
                                  {race.team ?? '—'}
                                </p>
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-2 font-mono text-[11px] text-gray-300 tabular-nums">
                              <span className="rounded border border-gray-700/70 bg-black/25 px-1.5 py-0.5">
                                L{race.lap_number ?? '—'}
                              </span>
                              {race.speedKph != null && (
                                <span className="text-sky-300">{race.speedKph.toFixed(1)} km/h</span>
                              )}
                            </div>
                          </div>
                        </button>

                        {isExpanded && (
                          <div className="space-y-3 border-t border-white/[0.06] bg-black/25 px-3.5 py-3.5">
                            <div className="space-y-1.5 rounded-xl border border-white/[0.07] bg-surface/80 p-3">
                              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                                Sector Breakdown
                              </p>
                              {race.hasSectors ? (
                                <div className="space-y-2">
                                  <div className="flex h-2.5 overflow-hidden rounded-full bg-gray-800">
                                    <span className="bg-purple-500" style={{ width: `${race.s1Pct}%` }} />
                                    <span className="bg-sky-400" style={{ width: `${race.s2Pct}%` }} />
                                    <span className="bg-emerald-400" style={{ width: `${race.s3Pct}%` }} />
                                  </div>
                                  <div className="grid grid-cols-3 gap-2 font-mono text-xs tabular-nums">
                                    <div>
                                      <span className="text-purple-300">S1</span>{' '}
                                      <span className="text-white">{formatSectorSeconds(race.s1)}</span>
                                      <span className="block text-[11px] text-gray-500">{race.s1Pct.toFixed(1)}%</span>
                                    </div>
                                    <div>
                                      <span className="text-sky-300">S2</span>{' '}
                                      <span className="text-white">{formatSectorSeconds(race.s2)}</span>
                                      <span className="block text-[11px] text-gray-500">{race.s2Pct.toFixed(1)}%</span>
                                    </div>
                                    <div>
                                      <span className="text-emerald-300">S3</span>{' '}
                                      <span className="text-white">{formatSectorSeconds(race.s3)}</span>
                                      <span className="block text-[11px] text-gray-500">{race.s3Pct.toFixed(1)}%</span>
                                    </div>
                                  </div>
                                </div>
                              ) : (
                                <p className="text-xs leading-relaxed text-gray-400">
                                  Sector splits unavailable for this round.
                                </p>
                              )}
                            </div>

                            <div className="flex flex-col justify-between gap-2.5 rounded-xl border border-white/[0.07] bg-surface/80 p-3">
                              <div className="space-y-1.5">
                                <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                                  Circuit &amp; Benchmark
                                </p>
                                <p className="text-xs text-gray-300 tabular-nums">
                                  Track length:{' '}
                                  <span className="font-semibold text-white">
                                    {race.circuitMeta?.length ? `${race.circuitMeta.length.toFixed(3)} km` : '—'}
                                  </span>
                                  {race.speedKph != null ? ` · Avg ${race.speedKph.toFixed(2)} km/h` : ''}
                                </p>
                                {race.circuitMeta?.lapRecord && (
                                  <p className="break-words text-xs text-gray-400">
                                    All-time record:{' '}
                                    <span className="text-gray-200">{race.circuitMeta.lapRecord}</span>
                                  </p>
                                )}
                                {race.vsRecordSec !== null && (
                                  <p className="font-mono text-xs tabular-nums">
                                    {isRecordMatch ? (
                                      <span className="font-bold text-amber-300">Matches official lap record</span>
                                    ) : (
                                      <span className="text-gray-300">
                                        Delta to record: {race.vsRecordSec > 0 ? `+${race.vsRecordSec.toFixed(3)}s` : `${race.vsRecordSec.toFixed(3)}s`}
                                      </span>
                                    )}
                                  </p>
                                )}
                              </div>
                              {race.circuitMeta && (
                                <Link
                                  to={`/track-map?circuit=${encodeURIComponent(race.circuitMeta.id)}`}
                                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.05] px-3 py-2 text-xs font-semibold text-white transition hover:border-f1-red hover:bg-f1-red/15"
                                >
                                  Open Circuit Map
                                  <ArrowUpRight className="h-3.5 w-3.5" />
                                </Link>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Desktop table */}
                <div className="fastest-desktop-table hidden overflow-x-auto md:block">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/60 text-xs uppercase text-gray-400">
                      <tr>
                        <th className="px-4 py-3 text-center font-bold">Rnd</th>
                        <th className="px-4 py-3 text-left font-bold">Grand Prix</th>
                        <th className="px-4 py-3 text-left font-bold">Driver</th>
                        <th className="px-4 py-3 text-left font-bold">Team</th>
                        <th className="px-3 py-3 text-center font-bold">Lap</th>
                        <th className="px-4 py-3 text-right font-bold">Lap time</th>
                        <th className="px-4 py-3 text-right font-bold">Avg Speed</th>
                        <th className="hidden px-4 py-3 text-right font-bold lg:table-cell">S1</th>
                        <th className="hidden px-4 py-3 text-right font-bold lg:table-cell">S2</th>
                        <th className="hidden px-4 py-3 text-right font-bold lg:table-cell">S3</th>
                        <th className="hidden px-4 py-3 text-left font-bold xl:table-cell">Sector Split</th>
                        <th className="px-3 py-3 text-center font-bold">
                          <span className="sr-only">Expand</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-800/60">
                      {filteredRaces.map((race) => {
                        const isExpanded = expandedRound === race.round;
                        const isRecordMatch = race.vsRecordSec !== null && Math.abs(race.vsRecordSec) < 0.002;
                        return (
                          <React.Fragment key={race.round}>
                            <tr
                              onClick={() => setExpandedRound(isExpanded ? null : race.round)}
                              className={clsx(
                                'cursor-pointer transition-colors',
                                isExpanded ? 'bg-white/[0.04]' : 'bg-surface hover:bg-muted/40',
                              )}
                            >
                              <td className="px-4 py-3 text-center">
                                <span className="font-mono text-sm text-gray-400 tabular-nums">{race.round}</span>
                              </td>
                              <td className="px-4 py-3">
                                <p className="text-sm font-bold text-white">{race.grand_prix}</p>
                                <p className="text-xs text-gray-400">
                                  {circuitLabel(race.circuit) ?? race.circuit ?? 'Circuit pending'}
                                  {race.date ? ` · ${race.date}` : ''}
                                </p>
                              </td>
                              <td className="px-4 py-3">
                                <div className="flex items-center gap-2">
                                  {race.driver_code && (
                                    <DriverAvatar
                                      code={race.driver_code}
                                      name={race.driver_name ?? race.driver_code}
                                      team={race.team ?? ''}
                                      size={28}
                                      season={data.season}
                                    />
                                  )}
                                  <span className="rounded border border-gray-700/50 bg-surface px-1.5 py-0.5 font-mono text-xs font-bold text-gray-300">
                                    {race.driver_code ?? '—'}
                                  </span>
                                  <span className="text-sm text-gray-200">
                                    {race.driver_name ?? '—'}
                                  </span>
                                </div>
                              </td>
                              <td className="px-4 py-3">
                                <div className="flex items-center gap-2">
                                  {race.team && (
                                    <span
                                      className="h-3 w-1 rounded-full"
                                      style={{ backgroundColor: getTeamColor2026(race.team) }}
                                    />
                                  )}
                                  <span className="text-xs text-gray-300">{race.team ?? '—'}</span>
                                </div>
                              </td>
                              <td className="px-3 py-3 text-center">
                                <span className="font-mono text-sm text-gray-400 tabular-nums">
                                  {race.lap_number ?? '—'}
                                </span>
                              </td>
                              <td className="px-4 py-3 text-right">
                                <span
                                  className={`inline-block rounded px-1.5 py-0.5 font-mono font-bold tabular-nums text-glow-purple${race.round === latestRound ? ' pulse-purple' : ''}`}
                                  title="Race fastest lap"
                                >
                                  {formatLapTime(race.lap_time)}
                                </span>
                                {isRecordMatch && (
                                  <span className="mt-0.5 block font-mono text-[11px] font-bold text-amber-300">
                                    LAP RECORD
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-3 text-right">
                                <span className="font-mono text-xs text-gray-300 tabular-nums">
                                  {race.speedKph != null ? `${race.speedKph.toFixed(1)} km/h` : '—'}
                                </span>
                              </td>
                              <td className="hidden px-4 py-3 text-right lg:table-cell">
                                <span className="font-mono text-gray-400 tabular-nums">{formatSectorSeconds(race.s1)}</span>
                              </td>
                              <td className="hidden px-4 py-3 text-right lg:table-cell">
                                <span className="font-mono text-gray-400 tabular-nums">{formatSectorSeconds(race.s2)}</span>
                              </td>
                              <td className="hidden px-4 py-3 text-right lg:table-cell">
                                <span className="font-mono text-gray-400 tabular-nums">{formatSectorSeconds(race.s3)}</span>
                              </td>
                              <td className="hidden px-4 py-3 xl:table-cell">
                                {race.hasSectors ? (
                                  <div
                                    className="flex h-2 w-24 overflow-hidden rounded-full bg-gray-800"
                                    title={`S1 ${race.s1Pct.toFixed(0)}% · S2 ${race.s2Pct.toFixed(0)}% · S3 ${race.s3Pct.toFixed(0)}%`}
                                  >
                                    <span className="bg-purple-500" style={{ width: `${race.s1Pct}%` }} />
                                    <span className="bg-sky-400" style={{ width: `${race.s2Pct}%` }} />
                                    <span className="bg-emerald-400" style={{ width: `${race.s3Pct}%` }} />
                                  </div>
                                ) : (
                                  <span className="text-xs text-gray-500" aria-label="No sector splits">—</span>
                                )}
                              </td>
                              <td className="px-3 py-3 text-center text-gray-400">
                                {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                              </td>
                            </tr>

                            {isExpanded && (
                              <tr className="bg-black/25">
                                <td colSpan={12} className="px-4 py-4">
                                  <div className="grid gap-4 md:grid-cols-2">
                                    <div className="space-y-1.5 rounded-xl border border-white/[0.07] bg-surface/80 p-3">
                                      <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                                        Sector Breakdown
                                      </p>
                                      {race.hasSectors ? (
                                        <div className="space-y-2">
                                          <div className="flex h-2.5 overflow-hidden rounded-full bg-gray-800">
                                            <span className="bg-purple-500" style={{ width: `${race.s1Pct}%` }} />
                                            <span className="bg-sky-400" style={{ width: `${race.s2Pct}%` }} />
                                            <span className="bg-emerald-400" style={{ width: `${race.s3Pct}%` }} />
                                          </div>
                                          <div className="grid grid-cols-3 gap-2 font-mono text-xs tabular-nums">
                                            <div>
                                              <span className="text-purple-300">S1</span>{' '}
                                              <span className="text-white">{formatSectorSeconds(race.s1)}</span>
                                              <span className="block text-[11px] text-gray-500">{race.s1Pct.toFixed(1)}%</span>
                                            </div>
                                            <div>
                                              <span className="text-sky-300">S2</span>{' '}
                                              <span className="text-white">{formatSectorSeconds(race.s2)}</span>
                                              <span className="block text-[11px] text-gray-500">{race.s2Pct.toFixed(1)}%</span>
                                            </div>
                                            <div>
                                              <span className="text-emerald-300">S3</span>{' '}
                                              <span className="text-white">{formatSectorSeconds(race.s3)}</span>
                                              <span className="block text-[11px] text-gray-500">{race.s3Pct.toFixed(1)}%</span>
                                            </div>
                                          </div>
                                        </div>
                                      ) : (
                                        <p className="text-xs text-gray-400">
                                          Sector splits unavailable for this round.
                                        </p>
                                      )}
                                    </div>

                                    <div className="flex flex-col justify-between gap-3 rounded-xl border border-white/[0.07] bg-surface/80 p-3 sm:flex-row sm:items-end">
                                      <div className="space-y-1.5">
                                        <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                                          Circuit &amp; Benchmark
                                        </p>
                                        <p className="text-xs text-gray-300 tabular-nums">
                                          Track length:{' '}
                                          <span className="font-semibold text-white">
                                            {race.circuitMeta?.length ? `${race.circuitMeta.length.toFixed(3)} km` : '—'}
                                          </span>
                                          {race.speedKph != null ? ` · Avg ${race.speedKph.toFixed(3)} km/h` : ''}
                                        </p>
                                        {race.circuitMeta?.lapRecord && (
                                          <p className="text-xs text-gray-400">
                                            All-time record:{' '}
                                            <span className="text-gray-200">{race.circuitMeta.lapRecord}</span>
                                          </p>
                                        )}
                                        {race.vsRecordSec !== null && (
                                          <p className="font-mono text-xs tabular-nums">
                                            {isRecordMatch ? (
                                              <span className="font-bold text-amber-300">Matches official lap record</span>
                                            ) : (
                                              <span className="text-gray-300">
                                                Delta to lap record: {race.vsRecordSec > 0 ? `+${race.vsRecordSec.toFixed(3)}s` : `${race.vsRecordSec.toFixed(3)}s`}
                                              </span>
                                            )}
                                          </p>
                                        )}
                                      </div>
                                      {race.circuitMeta && (
                                        <Link
                                          to={`/track-map?circuit=${encodeURIComponent(race.circuitMeta.id)}`}
                                          className="inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.05] px-3 py-1.5 text-xs font-semibold text-white transition hover:border-f1-red hover:bg-f1-red/15"
                                        >
                                          Open Circuit Map
                                          <ArrowUpRight className="h-3.5 w-3.5" />
                                        </Link>
                                      )}
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      ) : (
        <Suspense
          fallback={
            <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
              <Skeleton className="h-[380px] w-full rounded-xl" />
              <Skeleton className="h-[380px] w-full rounded-xl" />
            </div>
          }
        >
          <FastestLapsBreakdown
            season={data.season}
            driverStats={driverStats}
            teamStats={teamStats}
            totalRaces={recordedRaces.length}
          />
        </Suspense>
      )}
    </div>
  );
}
