import React, { useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { getTeamColor2026, getTeamTextColor2026 } from '@/lib/teamColors';
import type { ResultsFile } from '@/lib/teammates';
import {
  CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';

interface ComparisonConstructor {
  position: number;
  name: string;
  shortName: string;
  points: number;
  wins: number | null;
  podiums: number | null;
}

interface TeamStats {
  averageFinish: number | null;
  retirements: number;
  sprintPoints: number | null;
  sprintWins: number | null;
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
  const left = constructors.find((team) => team.shortName === leftKey) ?? constructors[0];
  const right = constructors.find((team) => team.shortName === rightKey) ?? constructors[1];
  const races = useMemo(
    () => Object.values(results?.races ?? {}).sort((a, b) => a.round - b.round),
    [results]
  );

  const comparison = useMemo(() => {
    if (!left || !right) return null;
    const sprintAvailable = races.some((race) => Array.isArray(race.sprint));
    const stats = (team: string): TeamStats => {
      const grandPrixRows = races.flatMap((race) => race.results.filter((row) => row.team === team));
      const classified = grandPrixRows.filter((row) => row.pos != null);
      const sprintRows = races.flatMap((race) => race.sprint ?? []).filter((row) => row.team === team);
      return {
        averageFinish: classified.length
          ? classified.reduce((sum, row) => sum + (row.pos ?? 0), 0) / classified.length
          : null,
        retirements: grandPrixRows.filter((row) =>
          row.status !== 'Finished' &&
          row.status !== 'Finished (reported)' &&
          row.status !== 'DNS' &&
          row.pos == null
        ).length,
        sprintPoints: sprintAvailable
          ? sprintRows.reduce((sum, row) => sum + row.points, 0)
          : null,
        sprintWins: sprintAvailable
          ? sprintRows.filter((row) => row.pos === 1).length
          : null,
      };
    };
    let leftTotal = 0;
    let rightTotal = 0;
    const progression = races.map((race) => {
      leftTotal += race.results
        .filter((row) => row.team === left.shortName)
        .reduce((sum, row) => sum + (row.points ?? 0), 0);
      rightTotal += race.results
        .filter((row) => row.team === right.shortName)
        .reduce((sum, row) => sum + (row.points ?? 0), 0);
      leftTotal += (race.sprint ?? [])
        .filter((row) => row.team === left.shortName)
        .reduce((sum, row) => sum + row.points, 0);
      rightTotal += (race.sprint ?? [])
        .filter((row) => row.team === right.shortName)
        .reduce((sum, row) => sum + row.points, 0);
      return {
        round: race.round,
        race: race.name,
        [left.shortName]: leftTotal,
        [right.shortName]: rightTotal,
      };
    });
    return { left: stats(left.shortName), right: stats(right.shortName), progression };
  }, [left, right, races]);

  if (!left || !right) {
    return <p className="mt-6 text-sm text-gray-400">Constructor data is unavailable.</p>;
  }
  if (constructors.length < 2) {
    return <p className="mt-6 text-sm text-gray-400">At least two constructors are needed for a comparison.</p>;
  }
  if (!comparison) return null;

  const metrics: Array<[string, number | null, number | null, boolean]> = [
    ['Championship points', left.points, right.points, true],
    ['Grand Prix wins', left.wins, right.wins, true],
    ['Podium finishes', left.podiums, right.podiums, true],
    ['Average driver finishing position', comparison.left.averageFinish, comparison.right.averageFinish, false],
    ['Sprint points', comparison.left.sprintPoints, comparison.right.sprintPoints, true],
    ['Sprint wins', comparison.left.sprintWins, comparison.right.sprintWins, true],
    ['Driver retirements', comparison.left.retirements, comparison.right.retirements, false],
  ];

  const teams = [
    { team: left, selected: leftKey, setSelected: setLeftKey, label: 'Team 1', other: right.shortName },
    { team: right, selected: rightKey, setSelected: setRightKey, label: 'Team 2', other: left.shortName },
  ];

  return (
    <div className="mt-6 space-y-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
        {teams.map(({ team, selected, setSelected, label, other }) => (
          <Card key={label} className="min-w-0 border-gray-700/60">
            <CardContent className="p-3 sm:p-4">
              <label className="mb-2 block text-xs text-gray-400">{label}</label>
              <select
                aria-label={`Select ${label.toLowerCase()}`}
                value={selected}
                onChange={(event) => setSelected(event.target.value)}
                className="w-full min-w-0 rounded-md border border-gray-700 bg-surface px-2 py-2 text-xs text-white sm:text-sm"
              >
                {constructors.map((option) => (
                  <option key={option.shortName} value={option.shortName} disabled={option.shortName === other}>
                    {option.name}
                  </option>
                ))}
              </select>
              <div className="mt-3 flex min-w-0 items-center gap-3">
                <TeamLogo team={team.shortName} size={48} />
                <div className="min-w-0 border-l-2 pl-3" style={{ borderColor: getTeamColor2026(team.shortName) }}>
                  <p className="truncate text-sm font-bold text-white sm:text-base" style={{ color: getTeamTextColor2026(team.shortName) }}>
                    {team.name}
                  </p>
                  <p className="text-xs text-gray-400">{team.shortName} | Position {team.position}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{season} constructor comparison</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {metrics.map(([label, a, b, higherIsBetter]) => {
            const aLeads = a != null && b != null && (higherIsBetter ? a > b : a < b);
            const bLeads = a != null && b != null && (higherIsBetter ? b > a : b < a);
            const format = (value: number | null) =>
              value == null ? 'N/A' : Number.isInteger(value) ? String(value) : value.toFixed(1);
            return (
              <div key={label} className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 border-b border-gray-800 py-2 last:border-0 sm:gap-3">
                <span className={`text-right font-mono text-sm tabular-nums ${aLeads ? 'text-emerald-400' : 'text-gray-300'}`}>{format(a)}</span>
                <span className="min-w-0 max-w-40 break-words text-center text-[11px] text-gray-400 sm:text-xs">{label}</span>
                <span className={`font-mono text-sm tabular-nums ${bLeads ? 'text-emerald-400' : 'text-gray-300'}`}>{format(b)}</span>
              </div>
            );
          })}
          <p className="pt-1 text-xs text-gray-500">
            Championship totals are from the standings. Average finishing position and retirements use Grand Prix results; sprint values use recorded sprint classifications.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Cumulative constructor points progression</CardTitle>
          <p className="text-xs text-gray-500">Grand Prix and sprint points after each round.</p>
        </CardHeader>
        <CardContent>
          {comparison.progression.length === 0 ? (
            <p className="py-8 text-center text-sm text-gray-400">Race-by-race points data is unavailable.</p>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={comparison.progression} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke="rgba(255,255,255,0.08)" strokeDasharray="4 4" vertical={false} />
                  <XAxis
                    dataKey="round"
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
                    tickFormatter={(value: number) => String(value)}
                  />
                  <Tooltip
                    labelFormatter={(round) => comparison.progression.find((entry) => entry.round === Number(round))?.race ?? `Round ${round}`}
                    formatter={(value, name) => [`${value} points`, name]}
                  />
                  <Legend wrapperStyle={{ fontSize: 11, color: '#9ca3af', paddingTop: 8 }} />
                  <Line
                    type="monotone"
                    dataKey={left.shortName}
                    name={left.name}
                    stroke={getTeamColor2026(left.shortName)}
                    strokeWidth={2.5}
                    dot={false}
                    activeDot={{ r: 5, stroke: '#fff', strokeWidth: 1.5 }}
                  />
                  <Line
                    type="monotone"
                    dataKey={right.shortName}
                    name={right.name}
                    stroke={getTeamColor2026(right.shortName)}
                    strokeWidth={2.5}
                    dot={false}
                    activeDot={{ r: 5, stroke: '#fff', strokeWidth: 1.5 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
