import React, { useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { getTeamColor, getTeamTextColor } from '@/lib/teamColors';
import { buildRoundAxisTicks } from '@/lib/pointsProgression';
import type { ResultsFile } from '@/lib/teammates';
import { Link } from 'react-router-dom';
import { buildTeamProfilePath } from '@/lib/profiles';
import { cn } from '@/lib/utils';
import { ArrowLeftRight, Award, Flame, Layers, Sparkles, Trophy, Users } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

export interface ComparisonConstructor {
  position: number;
  name: string;
  shortName: string;
  carName?: string | null;
  powerUnit?: string | null;
  drivers?: string[];
  points: number;
  wins: number | null;
  podiums: number | null;
}

interface DriverContribution {
  code: string;
  name: string;
  points: number;
  share: number;
}

interface TeamStats {
  averageFinish: number | null;
  retirements: number;
  sprintPoints: number | null;
  sprintWins: number | null;
  doublePoints: number;
  oneTwoFinishes: number;
  bestWeekendPoints: number;
  contributions: DriverContribution[];
}

interface ConstructorChartPoint {
  round: number;
  race: string;
  leftCum: number;
  rightCum: number;
  leftRound: number;
  rightRound: number;
}

function formatMetric(value: number | null, prefix = ''): string {
  if (value == null) return 'N/A';
  if (Number.isInteger(value)) return `${prefix}${value}`;
  return `${prefix}${value.toFixed(1)}`;
}

function ConstructorTooltip({
  active,
  payload,
  label,
  leftName,
  rightName,
  mode,
}: {
  active?: boolean;
  payload?: Array<{
    value?: number;
    color?: string;
    name?: string;
    dataKey?: string;
    payload?: ConstructorChartPoint;
  }>;
  label?: number;
  leftName: string;
  rightName: string;
  mode: 'cumulative' | 'round';
}) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  const leftVal = mode === 'cumulative' ? point?.leftCum : point?.leftRound;
  const rightVal = mode === 'cumulative' ? point?.rightCum : point?.rightRound;
  const diff = leftVal != null && rightVal != null ? Math.abs(leftVal - rightVal) : null;
  const leaderName =
    leftVal != null && rightVal != null
      ? leftVal > rightVal
        ? leftName
        : rightVal > leftVal
          ? rightName
          : null
      : null;

  return (
    <div className="rounded-xl border border-white/15 bg-gray-950/95 px-3.5 py-2.5 text-xs shadow-2xl backdrop-blur-md">
      <p className="font-bold text-white">
        {label != null ? `R${label}` : ''} {point?.race ? `· ${point.race}` : ''}
      </p>
      <div className="mt-2 space-y-1">
        {payload.map((entry) => (
          <div key={String(entry.dataKey)} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-2 text-gray-300">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: entry.color }}
                aria-hidden
              />
              {entry.name}
            </span>
            <span className="font-mono font-bold text-white tabular-nums">
              {entry.value ?? 0} pts
            </span>
          </div>
        ))}
      </div>
      {diff != null && (
        <p className="mt-2 border-t border-white/10 pt-1.5 text-[11px] text-gray-400 tabular-nums">
          {diff === 0 ? 'Level on points' : `${leaderName} +${diff} pts`}
        </p>
      )}
    </div>
  );
}

export function ConstructorComparison({
  constructors,
  results,
  season,
}: {
  constructors: ComparisonConstructor[];
  results: ResultsFile | null;
  season: number;
}) {
  const [leftKey, setLeftKey] = useState(constructors[0]?.shortName ?? '');
  const [rightKey, setRightKey] = useState(constructors[1]?.shortName ?? '');
  const [chartMode, setChartMode] = useState<'cumulative' | 'round'>('cumulative');

  const left = constructors.find((team) => team.shortName === leftKey) ?? constructors[0];
  const rightCandidate = constructors.find((team) => team.shortName === rightKey);
  const right =
    rightCandidate && rightCandidate.shortName !== left?.shortName
      ? rightCandidate
      : (constructors.find((team) => team.shortName !== left?.shortName) ?? constructors[1]);

  useEffect(() => {
    if (constructors.length < 2) return;
    const nextLeft = constructors.some((team) => team.shortName === leftKey)
      ? leftKey
      : constructors[0].shortName;
    const nextRight =
      constructors.some((team) => team.shortName === rightKey) && rightKey !== nextLeft
        ? rightKey
        : (constructors.find((team) => team.shortName !== nextLeft)?.shortName ?? constructors[1].shortName);
    if (nextLeft !== leftKey) setLeftKey(nextLeft);
    if (nextRight !== rightKey) setRightKey(nextRight);
  }, [constructors, leftKey, rightKey]);

  const races = useMemo(
    () => Object.values(results?.races ?? {}).sort((a, b) => a.round - b.round),
    [results]
  );

  const swapTeams = () => {
    if (!left || !right) return;
    setLeftKey(right.shortName);
    setRightKey(left.shortName);
  };

  // Dynamic matchup presets
  const presets = useMemo(() => {
    const list: Array<{ id: string; label: string; a: string; b: string }> = [];
    if (constructors.length >= 2) {
      list.push({
        id: 'title',
        label: `Title Fight (${constructors[0].shortName} vs ${constructors[1].shortName})`,
        a: constructors[0].shortName,
        b: constructors[1].shortName,
      });
    }
    // Closest battle in top 6
    const pool = constructors.slice(0, 6);
    let closest: [ComparisonConstructor, ComparisonConstructor] | null = null;
    let minGap = Infinity;
    for (let i = 0; i < pool.length - 1; i++) {
      const gap = Math.abs(pool[i].points - pool[i + 1].points);
      if (gap < minGap) {
        minGap = gap;
        closest = [pool[i], pool[i + 1]];
      }
    }
    if (
      closest &&
      !(
        closest[0].shortName === constructors[0]?.shortName &&
        closest[1].shortName === constructors[1]?.shortName
      )
    ) {
      list.push({
        id: 'closest',
        label:
          minGap === 0
            ? `Deadlocked (${closest[0].shortName} vs ${closest[1].shortName} · Tied)`
            : `Closest Fight (${closest[0].shortName} vs ${closest[1].shortName} · ${minGap} pts)`,
        a: closest[0].shortName,
        b: closest[1].shortName,
      });
    }
    if (constructors.length >= 6) {
      list.push({
        id: 'midfield',
        label: `Midfield (${constructors[4].shortName} vs ${constructors[5].shortName})`,
        a: constructors[4].shortName,
        b: constructors[5].shortName,
      });
    }
    return list;
  }, [constructors]);

  const comparison = useMemo(() => {
    if (!left || !right) return null;
    const sprintAvailable = races.some((race) => Array.isArray(race.sprint));

    const computeTeamStats = (team: string): TeamStats => {
      const grandPrixRows = races.flatMap((race) =>
        race.results.filter((row) => row.team === team)
      );
      const classified = grandPrixRows.filter((row) => row.pos != null);
      const sprintRows = races
        .flatMap((race) => race.sprint ?? [])
        .filter((row) => row.team === team);

      let doublePoints = 0;
      let oneTwoFinishes = 0;
      let bestWeekendPoints = 0;
      const driverTotals = new Map<string, { code: string; name: string; points: number }>();

      for (const race of races) {
        const gpTeamRows = race.results.filter((row) => row.team === team);
        const sprintTeamRows = (race.sprint ?? []).filter((row) => row.team === team);
        const top10Count = gpTeamRows.filter((row) => row.pos != null && row.pos <= 10).length;
        if (top10Count >= 2) doublePoints += 1;

        const hasP1 = gpTeamRows.some((row) => row.pos === 1);
        const hasP2 = gpTeamRows.some((row) => row.pos === 2);
        if (hasP1 && hasP2) oneTwoFinishes += 1;

        const weekendPts =
          gpTeamRows.reduce((s, r) => s + (r.points ?? 0), 0) +
          sprintTeamRows.reduce((s, r) => s + (r.points ?? 0), 0);
        if (weekendPts > bestWeekendPoints) bestWeekendPoints = weekendPts;

        for (const r of gpTeamRows) {
          const prev = driverTotals.get(r.code) ?? { code: r.code, name: r.driver, points: 0 };
          prev.points += r.points ?? 0;
          driverTotals.set(r.code, prev);
        }
        for (const r of sprintTeamRows) {
          const prev = driverTotals.get(r.code) ?? { code: r.code, name: r.driver, points: 0 };
          prev.points += r.points ?? 0;
          driverTotals.set(r.code, prev);
        }
      }

      const sortedDrivers = [...driverTotals.values()].sort((a, b) => b.points - a.points);
      const totalContrib = sortedDrivers.reduce((sum, d) => sum + d.points, 0);
      const contributions: DriverContribution[] = sortedDrivers.map((d) => ({
        ...d,
        share: totalContrib > 0 ? (d.points / totalContrib) * 100 : 0,
      }));

      return {
        averageFinish: classified.length
          ? classified.reduce((sum, row) => sum + (row.pos ?? 0), 0) / classified.length
          : null,
        retirements: grandPrixRows.filter(
          (row) =>
            row.status !== 'Finished' &&
            row.status !== 'Finished (reported)' &&
            row.status !== 'DNS' &&
            row.pos == null
        ).length,
        sprintPoints: sprintAvailable
          ? sprintRows.reduce((sum, row) => sum + (row.points ?? 0), 0)
          : null,
        sprintWins: sprintAvailable
          ? sprintRows.filter((row) => row.pos === 1).length
          : null,
        doublePoints,
        oneTwoFinishes,
        bestWeekendPoints,
        contributions,
      };
    };

    let leftCum = 0;
    let rightCum = 0;
    let leftWeekendWins = 0;
    let rightWeekendWins = 0;
    let ties = 0;

    const progression: ConstructorChartPoint[] = races.map((race) => {
      const leftRound =
        race.results
          .filter((row) => row.team === left.shortName)
          .reduce((sum, row) => sum + (row.points ?? 0), 0) +
        (race.sprint ?? [])
          .filter((row) => row.team === left.shortName)
          .reduce((sum, row) => sum + (row.points ?? 0), 0);
      const rightRound =
        race.results
          .filter((row) => row.team === right.shortName)
          .reduce((sum, row) => sum + (row.points ?? 0), 0) +
        (race.sprint ?? [])
          .filter((row) => row.team === right.shortName)
          .reduce((sum, row) => sum + (row.points ?? 0), 0);

      if (leftRound > rightRound) leftWeekendWins += 1;
      else if (rightRound > leftRound) rightWeekendWins += 1;
      else ties += 1;

      leftCum += leftRound;
      rightCum += rightRound;

      return {
        round: race.round,
        race: race.name,
        leftCum,
        rightCum,
        leftRound,
        rightRound,
      };
    });

    return {
      left: computeTeamStats(left.shortName),
      right: computeTeamStats(right.shortName),
      weekendH2H: {
        left: leftWeekendWins,
        right: rightWeekendWins,
        ties,
        total: races.length,
      },
      progression,
    };
  }, [left, right, races]);

  if (!left || !right) {
    return <p className="mt-6 text-sm text-gray-400">Constructor data is unavailable.</p>;
  }
  if (constructors.length < 2) {
    return (
      <p className="mt-6 text-sm text-gray-400">
        At least two constructors are needed for a comparison.
      </p>
    );
  }
  if (!comparison) return null;

  const leftColor = getTeamColor(left.shortName);
  const rightColor = getTeamColor(right.shortName);
  const pointsGap = Math.abs(left.points - right.points);

  const metrics: Array<{
    label: string;
    a: number | null;
    b: number | null;
    higherIsBetter: boolean;
    prefix?: string;
    unit?: string;
  }> = [
    { label: 'Championship points', a: left.points, b: right.points, higherIsBetter: true, unit: 'pts' },
    { label: 'Grand Prix wins', a: left.wins, b: right.wins, higherIsBetter: true },
    { label: 'Podium finishes', a: left.podiums, b: right.podiums, higherIsBetter: true },
    { label: 'Double-points finishes', a: comparison.left.doublePoints, b: comparison.right.doublePoints, higherIsBetter: true },
    { label: 'Best weekend haul', a: comparison.left.bestWeekendPoints, b: comparison.right.bestWeekendPoints, higherIsBetter: true, unit: 'pts' },
    { label: 'Average driver finish', a: comparison.left.averageFinish, b: comparison.right.averageFinish, higherIsBetter: false, prefix: 'P' },
    { label: 'Sprint points', a: comparison.left.sprintPoints, b: comparison.right.sprintPoints, higherIsBetter: true, unit: 'pts' },
    { label: 'Driver retirements (DNFs)', a: comparison.left.retirements, b: comparison.right.retirements, higherIsBetter: false },
  ];

  const weekendTotalDecisive = comparison.weekendH2H.left + comparison.weekendH2H.right;
  const weekendLeftPct = weekendTotalDecisive
    ? (comparison.weekendH2H.left / weekendTotalDecisive) * 100
    : 50;

  return (
    <div className="comparison-workspace constructor-comparison-workspace mt-4 min-w-0 space-y-4 sm:mt-6 sm:space-y-5">
      {/* Quick Matchup Presets */}
      {presets.length > 0 && (
        <div className="comparison-matchups grid min-w-0 grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <span className="comparison-matchups-label inline-flex items-center gap-1.5 text-xs font-medium text-gray-400">
            <Sparkles className="h-3.5 w-3.5 text-amber-400" />
            Quick matchups:
          </span>
          {presets.map((preset) => {
            const active = left.shortName === preset.a && right.shortName === preset.b;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setLeftKey(preset.a);
                  setRightKey(preset.b);
                }}
                className={cn(
                  'min-h-11 w-full rounded-lg border px-3 py-1.5 text-left text-xs font-medium transition-colors whitespace-normal sm:min-h-9 sm:w-auto sm:text-center sm:whitespace-nowrap',
                  active
                    ? 'border-f1-red/70 bg-f1-red/15 text-white'
                    : 'border-white/10 bg-white/[0.03] text-gray-300 hover:border-white/25 hover:bg-white/[0.07] hover:text-white'
                )}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Team Face-Off Stage */}
      <div className="comparison-faceoff-grid grid grid-cols-1 items-stretch gap-3 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:gap-4">
        {[
          {
            team: left,
            selected: leftKey,
            setSelected: setLeftKey,
            other: right.shortName,
            label: 'Team 1',
            color: leftColor,
            align: 'left' as const,
          },
          {
            team: right,
            selected: rightKey,
            setSelected: setRightKey,
            other: left.shortName,
            label: 'Team 2',
            color: rightColor,
            align: 'right' as const,
          },
        ].map(({ team, selected, setSelected, other, label, color, align }, idx) => (
          <React.Fragment key={label}>
            {idx === 1 && (
              <div className="flex flex-col items-center justify-center gap-1.5 md:gap-2">
                <button
                  type="button"
                  onClick={swapTeams}
                  aria-label="Swap constructors"
                  title="Swap constructors"
                  className="inline-flex min-h-11 w-full min-w-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-3 py-2 text-xs font-semibold text-gray-200 transition-colors hover:border-white/30 hover:bg-white/[0.09] hover:text-white md:min-h-10 md:w-auto"
                >
                  <ArrowLeftRight className="h-4 w-4 text-amber-400" />
                  <span className="md:hidden">Swap teams</span>
                </button>
                <span className="text-[11px] font-mono text-gray-400 tabular-nums">
                  {pointsGap === 0 ? 'TIED' : `${pointsGap} PTS`}
                </span>
              </div>
            )}

            <Card className="min-w-0 overflow-hidden border-white/10 bg-white/[0.03]">
              <div className="h-1 w-full" style={{ backgroundColor: color }} aria-hidden />
              <CardContent className="p-4">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor={`select-${label}`} className="text-xs font-medium text-gray-400">
                    {label}
                  </label>
                  <span className="font-mono text-xs text-gray-400 tabular-nums">
                    P{team.position} · {team.points} PTS
                  </span>
                </div>
                <select
                  id={`select-${label}`}
                  aria-label={`Select ${label.toLowerCase()}`}
                  value={selected}
                  onChange={(event) => setSelected(event.target.value)}
                  className="comparison-driver-select mt-2 min-h-11 w-full min-w-0 rounded-lg border border-white/15 bg-gray-950/70 px-3 py-2 text-sm font-medium text-white focus:border-white/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red sm:min-h-10"
                >
                  {constructors.map((option) => (
                    <option
                      key={option.shortName}
                      value={option.shortName}
                      disabled={option.shortName === other}
                    >
                      P{option.position} · {option.name}
                    </option>
                  ))}
                </select>

                <div
                  className={cn(
                    'mt-4 flex min-w-0 items-center gap-3 sm:gap-3.5',
                    align === 'right' && 'md:flex-row-reverse md:text-right'
                  )}
                >
                  <TeamLogo team={team.shortName} size={52} />
                  <div className="min-w-0 flex-1">
                    <Link
                      to={buildTeamProfilePath(team.shortName, season)}
                      className="block truncate text-base font-black hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded sm:text-lg"
                      style={{ color: getTeamTextColor(team.shortName) }}
                      title={team.name}
                    >
                      {team.name}
                    </Link>
                    {(team.carName || team.powerUnit) && (
                      <p className="truncate text-xs text-gray-400">
                        {[team.carName, team.powerUnit].filter(Boolean).join(' · ')}
                      </p>
                    )}
                    {team.drivers && team.drivers.length > 0 && (
                      <p className="mt-0.5 truncate text-[11px] text-gray-500">
                        {team.drivers.join(' · ')}
                      </p>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          </React.Fragment>
        ))}
      </div>

      {/* Head-to-Head Summary Strip */}
      <div className="comparison-summary-grid grid grid-cols-1 gap-3 sm:gap-4 md:grid-cols-3">
        {/* Weekend Score H2H */}
        <Card className="min-w-0 border-white/10 bg-white/[0.03]">
          <CardContent className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-gray-400">
              <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-gray-200">
                <Flame className="h-3.5 w-3.5 text-f1-red" />
                Weekend Scoring H2H
              </span>
              <span className="tabular-nums">{comparison.weekendH2H.total} rounds</span>
            </div>
            <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-baseline gap-2 tabular-nums sm:flex sm:justify-between">
              <span className="font-f1 text-2xl font-black text-white">
                {comparison.weekendH2H.left}
                <span className="ml-1.5 text-xs font-medium text-gray-400">{left.shortName}</span>
              </span>
              <span className="text-xs text-gray-500">
                {comparison.weekendH2H.ties > 0 ? `${comparison.weekendH2H.ties} tied` : 'vs'}
              </span>
              <span className="text-right font-f1 text-2xl font-black text-white">
                <span className="mr-1.5 text-xs font-medium text-gray-400">{right.shortName}</span>
                {comparison.weekendH2H.right}
              </span>
            </div>
            <div className="mt-2.5 flex h-2 overflow-hidden rounded-full bg-white/10">
              <div style={{ width: `${weekendLeftPct}%`, backgroundColor: leftColor }} />
              <div className="flex-1" style={{ backgroundColor: rightColor }} />
            </div>
            <p className="mt-2 text-[11px] text-gray-500">
              Rounds where one constructor outscored the other (GP + Sprint combined).
            </p>
          </CardContent>
        </Card>

        {/* Peak Haul & 1-2s */}
        <Card className="min-w-0 border-white/10 bg-white/[0.03]">
          <CardContent className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-gray-400">
              <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-gray-200">
                <Award className="h-3.5 w-3.5 text-amber-400" />
                Peak Weekend & 1–2s
              </span>
              <span className="tabular-nums">Single round max</span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 tabular-nums">
              <div className="min-w-0">
                <p className="truncate text-xs text-gray-400">{left.shortName}</p>
                <p className="font-f1 text-2xl font-black text-white">
                  {comparison.left.bestWeekendPoints}{' '}
                  <span className="font-sans text-xs font-medium text-gray-400">pts</span>
                </p>
                <p className="text-[11px] text-gray-500">
                  {comparison.left.oneTwoFinishes} GP 1–2 finishes
                </p>
              </div>
              <div className="min-w-0 text-right">
                <p className="truncate text-xs text-gray-400">{right.shortName}</p>
                <p className="font-f1 text-2xl font-black text-white">
                  {comparison.right.bestWeekendPoints}{' '}
                  <span className="font-sans text-xs font-medium text-gray-400">pts</span>
                </p>
                <p className="text-[11px] text-gray-500">
                  {comparison.right.oneTwoFinishes} GP 1–2 finishes
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Double Points Reliability */}
        <Card className="min-w-0 border-white/10 bg-white/[0.03]">
          <CardContent className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-gray-400">
              <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-gray-200">
                <Layers className="h-3.5 w-3.5 text-emerald-400" />
                Double-Points Finishes
              </span>
              <span className="tabular-nums">Both cars Top 10</span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 tabular-nums">
              <div className="min-w-0">
                <p className="truncate text-xs text-gray-400">{left.shortName}</p>
                <p className="font-f1 text-2xl font-black text-white">
                  {comparison.left.doublePoints}
                  <span className="ml-1 font-sans text-xs font-medium text-gray-500">
                    /{comparison.weekendH2H.total}
                  </span>
                </p>
                <p className="text-[11px] text-gray-500">
                  {comparison.left.retirements} GP retirements
                </p>
              </div>
              <div className="min-w-0 text-right">
                <p className="truncate text-xs text-gray-400">{right.shortName}</p>
                <p className="font-f1 text-2xl font-black text-white">
                  {comparison.right.doublePoints}
                  <span className="ml-1 font-sans text-xs font-medium text-gray-500">
                    /{comparison.weekendH2H.total}
                  </span>
                </p>
                <p className="text-[11px] text-gray-500">
                  {comparison.right.retirements} GP retirements
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Driver Points Contribution Split */}
      <Card className="min-w-0 border-white/10 bg-white/[0.03]">
        <CardHeader className="p-4 pb-3 sm:p-6">
          <CardTitle className="flex min-w-0 items-center gap-2 text-base leading-snug sm:leading-6 text-white">
            <Users className="h-4 w-4 shrink-0 text-sky-400" />
            Driver Points Contribution
          </CardTitle>
          <p className="text-xs text-gray-400">
            Share of team points scored by each driver across Grand Prix and Sprint weekends.
          </p>
        </CardHeader>
        <CardContent className="grid gap-5 p-4 pt-0 sm:gap-4 sm:p-6 md:grid-cols-2">
          {[
            { team: left, color: leftColor, contrib: comparison.left.contributions },
            { team: right, color: rightColor, contrib: comparison.right.contributions },
          ].map(({ team, color, contrib }) => (
            <div key={team.shortName} className="min-w-0 space-y-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <span
                  className="min-w-0 break-words text-sm font-bold"
                  style={{ color: getTeamTextColor(team.shortName) }}
                >
                  {team.name}
                </span>
                <span className="shrink-0 font-mono text-xs text-gray-400 tabular-nums">
                  {team.points} pts
                </span>
              </div>

              {contrib.length > 0 && team.points > 0 ? (
                <>
                  <div className="flex h-2.5 overflow-hidden rounded-full bg-white/10">
                    {contrib.map((d, idx) => (
                      <div
                        key={d.code}
                        style={{
                          width: `${d.share}%`,
                          backgroundColor: color,
                          opacity: idx === 0 ? 1 : idx === 1 ? 0.55 : 0.3,
                        }}
                        title={`${d.name}: ${d.points} pts (${d.share.toFixed(0)}%)`}
                      />
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-300 tabular-nums">
                    {contrib.map((d, idx) => (
                      <span key={d.code} className="inline-flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{
                            backgroundColor: color,
                            opacity: idx === 0 ? 1 : idx === 1 ? 0.55 : 0.3,
                          }}
                        />
                        <span className="font-medium text-white">{d.code}</span>
                        <span className="text-gray-400">
                          {d.points} pts ({Math.round(d.share)}%)
                        </span>
                      </span>
                    ))}
                  </div>
                </>
              ) : (
                <p className="text-xs text-gray-500">No championship points scored yet.</p>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Metrics Matrix with Visual Tug-of-War Bars */}
      <Card className="min-w-0 border-white/10 bg-white/[0.03]">
        <CardHeader className="p-4 pb-3 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <CardTitle className="flex min-w-0 items-center gap-2 text-base leading-snug sm:leading-6 text-white">
              <Trophy className="h-4 w-4 shrink-0 text-amber-400" />
              {season} Constructor Breakdown
            </CardTitle>
            <div className="flex items-center gap-4 text-xs">
              <span className="flex items-center gap-1.5 font-semibold text-gray-200">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: leftColor }} />
                {left.shortName}
              </span>
              <span className="flex items-center gap-1.5 font-semibold text-gray-200">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: rightColor }} />
                {right.shortName}
              </span>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 p-4 pt-0 sm:p-6">
          {metrics.map(({ label, a, b, higherIsBetter, prefix, unit }) => {
            const aLeads = a != null && b != null && (higherIsBetter ? a > b : a < b);
            const bLeads = a != null && b != null && (higherIsBetter ? b > a : b < a);
            const delta = a != null && b != null ? Math.abs(a - b) : null;

            let leftShare = 50;
            if (a != null && b != null) {
              if (higherIsBetter) {
                const total = a + b;
                leftShare = total > 0 ? (a / total) * 100 : 50;
              } else {
                const invA = 1 / Math.max(a, 0.5);
                const invB = 1 / Math.max(b, 0.5);
                leftShare = (invA / (invA + invB)) * 100;
              }
            }

            const deltaText =
              delta == null || delta === 0
                ? 'Level'
                : `${aLeads ? left.shortName : right.shortName} ${higherIsBetter ? '+' : '-'}${
                    Number.isInteger(delta) ? delta : delta.toFixed(1)
                  }${unit ? ` ${unit}` : ''}`;

            return (
              <div
                key={label}
                className="space-y-1.5 border-b border-white/[0.06] pb-3 last:border-0 last:pb-0"
              >
                <div className="comparison-metric-row grid grid-cols-2 items-baseline gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:gap-2">
                  <div className="order-2 flex min-w-0 items-baseline gap-1.5 sm:order-none">
                    <span
                      className={cn(
                        'font-mono text-lg font-bold tabular-nums',
                        aLeads ? 'text-white' : 'text-gray-400'
                      )}
                    >
                      {formatMetric(a, prefix)}
                    </span>
                    {aLeads && (
                      <span className="text-[11px] font-semibold text-emerald-400">▲</span>
                    )}
                  </div>

                  <div className="order-first col-span-2 flex min-w-0 items-baseline justify-between gap-3 text-left sm:order-none sm:col-span-1 sm:block sm:text-center">
                    <p className="min-w-0 break-words text-xs font-medium text-gray-300">{label}</p>
                    <p className="shrink-0 whitespace-nowrap text-[11px] text-gray-500 tabular-nums">{deltaText}</p>
                  </div>

                  <div className="order-3 flex min-w-0 items-baseline justify-end gap-1.5 sm:order-none">
                    {bLeads && (
                      <span className="text-[11px] font-semibold text-emerald-400">▲</span>
                    )}
                    <span
                      className={cn(
                        'font-mono text-lg font-bold tabular-nums',
                        bLeads ? 'text-white' : 'text-gray-400'
                      )}
                    >
                      {formatMetric(b, prefix)}
                    </span>
                  </div>
                </div>

                <div className="flex h-1.5 overflow-hidden rounded-full bg-white/10">
                  <div
                    className="transition-all duration-300"
                    style={{
                      width: `${leftShare}%`,
                      backgroundColor: leftColor,
                      opacity: bLeads ? 0.45 : 1,
                    }}
                  />
                  <div
                    className="flex-1 transition-all duration-300"
                    style={{
                      backgroundColor: rightColor,
                      opacity: aLeads ? 0.45 : 1,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      {/* Points Progression Chart */}
      <Card className="min-w-0 border-white/10 bg-white/[0.03]">
        <CardHeader className="p-4 sm:p-6">
          <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="min-w-0">
              <CardTitle className="break-words text-base leading-snug sm:leading-6 text-white">
                {chartMode === 'cumulative'
                  ? 'Cumulative constructor points progression'
                  : 'Round-by-round constructor points'}
              </CardTitle>
            </div>
            <div className="grid grid-cols-2 rounded-lg border border-white/10 bg-gray-950/60 p-1 sm:inline-flex">
              {[
                { id: 'cumulative' as const, label: 'Cumulative' },
                { id: 'round' as const, label: 'Per Round' },
              ].map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setChartMode(option.id)}
                  className={cn(
                    'min-h-10 w-full rounded-md px-3 py-1 text-xs font-semibold transition-colors sm:min-h-8 sm:w-auto',
                    chartMode === option.id
                      ? 'bg-f1-red text-white'
                      : 'text-gray-400 hover:text-white'
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        </CardHeader>
        <CardContent className="min-w-0 p-4 pt-0 sm:p-6">
          {comparison.progression.length === 0 ? (
            <p className="py-5 text-center text-sm text-gray-400">
              Race-by-race points data is unavailable.
            </p>
          ) : (
            <div
              className="h-64 w-full min-w-0 sm:h-72"
              role="img"
              aria-label={`Points progression chart comparing ${left.name} and ${right.name}`}
            >
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                {chartMode === 'cumulative' ? (
                  <LineChart
                    data={comparison.progression}
                    margin={{ top: 8, right: 12, bottom: 0, left: 0 }}
                  >
                    <CartesianGrid
                      stroke="rgba(255,255,255,0.08)"
                      strokeDasharray="4 4"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="round"
                      ticks={buildRoundAxisTicks(comparison.progression.map((p) => p.round))}
                      interval={0}
                      tick={{ fill: '#9ca3af', fontSize: 11 }}
                      tickLine={false}
                      axisLine={{ stroke: 'rgba(255,255,255,0.15)' }}
                      tickFormatter={(round: number) => `R${round}`}
                    />
                    <YAxis
                      tick={{ fill: '#9ca3af', fontSize: 11 }}
                      tickLine={false}
                      axisLine={false}
                      width={40}
                    />
                    <Tooltip
                      content={
                        <ConstructorTooltip
                          leftName={left.shortName}
                          rightName={right.shortName}
                          mode="cumulative"
                        />
                      }
                    />
                    <Legend wrapperStyle={{ fontSize: 12, color: '#d1d5db', paddingTop: 8 }} />
                    <Line
                      type="monotone"
                      dataKey="leftCum"
                      name={left.name}
                      stroke={leftColor}
                      strokeWidth={2.75}
                      dot={false}
                      activeDot={{ r: 5, stroke: '#fff', strokeWidth: 1.5 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="rightCum"
                      name={right.name}
                      stroke={rightColor}
                      strokeWidth={2.75}
                      dot={false}
                      activeDot={{ r: 5, stroke: '#fff', strokeWidth: 1.5 }}
                    />
                  </LineChart>
                ) : (
                  <BarChart
                    data={comparison.progression}
                    margin={{ top: 8, right: 12, bottom: 0, left: 0 }}
                  >
                    <CartesianGrid
                      stroke="rgba(255,255,255,0.08)"
                      strokeDasharray="4 4"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="round"
                      ticks={buildRoundAxisTicks(comparison.progression.map((p) => p.round))}
                      interval={0}
                      tick={{ fill: '#9ca3af', fontSize: 11 }}
                      tickLine={false}
                      axisLine={{ stroke: 'rgba(255,255,255,0.15)' }}
                      tickFormatter={(round: number) => `R${round}`}
                    />
                    <YAxis
                      tick={{ fill: '#9ca3af', fontSize: 11 }}
                      tickLine={false}
                      axisLine={false}
                      width={40}
                    />
                    <Tooltip
                      content={
                        <ConstructorTooltip
                          leftName={left.shortName}
                          rightName={right.shortName}
                          mode="round"
                        />
                      }
                    />
                    <Legend wrapperStyle={{ fontSize: 12, color: '#d1d5db', paddingTop: 8 }} />
                    <Bar
                      dataKey="leftRound"
                      name={left.name}
                      fill={leftColor}
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      dataKey="rightRound"
                      name={right.name}
                      fill={rightColor}
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
