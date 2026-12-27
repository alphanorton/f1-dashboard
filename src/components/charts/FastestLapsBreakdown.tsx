import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Cell,
  CartesianGrid,
} from 'recharts';
import { Award } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { getTeamColor2026 } from '@/lib/teamColors';

export interface FastestLapDriverStat {
  code: string;
  name: string;
  team: string;
  count: number;
  rounds: number[];
}

export interface FastestLapTeamStat {
  team: string;
  count: number;
  color: string;
}

interface FastestLapsBreakdownProps {
  season: number;
  driverStats: FastestLapDriverStat[];
  teamStats: FastestLapTeamStat[];
  totalRaces: number;
}

export function FastestLapsBreakdown({
  season,
  driverStats,
  teamStats,
  totalRaces,
}: FastestLapsBreakdownProps) {
  const topCount = driverStats[0]?.count ?? 0;
  const leaders = driverStats.filter((d) => d.count === topCount && topCount > 0);
  const topTeamCount = teamStats[0]?.count ?? 0;
  const leadingTeams = teamStats.filter((t) => t.count === topTeamCount && topTeamCount > 0);
  if (driverStats.length === 0 && teamStats.length === 0) {
    return (
      <Card className="min-w-0">
        <CardContent className="p-6 text-sm text-gray-400">
          No fastest laps are recorded for {season} yet, so there is no driver or constructor breakdown.
        </CardContent>
      </Card>
    );
  }
  return (
    <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
      <Card className="min-w-0 overflow-hidden">
        <CardHeader className="p-4 sm:p-6">
          <CardTitle className="flex items-center gap-2 text-lg sm:text-xl">
            <Award className="h-5 w-5 shrink-0 text-purple-400" />
            {season} Fastest Laps by Driver
          </CardTitle>
          {leaders.length > 1 && (
            <p className="pt-1 text-xs font-semibold text-purple-300">
              Tied at the top: {leaders.map((d) => d.name).join(' and ')} ({topCount} each)
            </p>
          )}
        </CardHeader>
        <CardContent className="p-3 pt-0 sm:p-6 sm:pt-0">
          <div className="h-[300px] w-full min-w-0 sm:h-[320px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={driverStats} layout="vertical" margin={{ top: 4, right: 16, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" horizontal={false} />
                <XAxis type="number" allowDecimals={false} stroke="#9ca3af" fontSize={12} />
                <YAxis
                  type="category"
                  dataKey="code"
                  stroke="#e5e7eb"
                  fontSize={12}
                  width={42}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(225,6,0,0.06)' }}
                  contentStyle={{
                    backgroundColor: '#130c10',
                    border: '1px solid rgba(214,112,122,0.28)',
                    borderRadius: '0.75rem',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                  formatter={(value: unknown, _name: unknown, entry: { payload?: { name?: string; team?: string } }) => [
                    `${String(value)} fastest lap(s)`,
                    `${entry?.payload?.name ?? ''} (${entry?.payload?.team ?? ''})`,
                  ]}
                />
                <Bar dataKey="count" radius={[0, 6, 6, 0]} maxBarSize={28}>
                  {driverStats.map((entry) => (
                    <Cell key={entry.code} fill={getTeamColor2026(entry.team)} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>

      <Card className="min-w-0 overflow-hidden">
        <CardHeader className="p-4 sm:p-6">
          <CardTitle className="text-lg sm:text-xl">Constructor Breakdown</CardTitle>
          {leadingTeams.length > 1 && (
            <p className="pt-1 text-xs font-semibold text-emerald-300">
              Tied at the top: {leadingTeams.map((t) => t.team).join(' and ')} ({topTeamCount} each of{' '}
              {totalRaces} recorded fastest laps)
            </p>
          )}
        </CardHeader>
        <CardContent className="space-y-3 p-4 pt-0 sm:p-6 sm:pt-0">
          {teamStats.map((entry) => {
            const pct = totalRaces > 0 ? Math.round((entry.count / totalRaces) * 100) : 0;
            return (
              <div
                key={entry.team}
                className="min-w-0 rounded-xl border border-[rgba(214,112,122,0.16)] bg-[#100b10]/85 p-3"
              >
                <div className="mb-2 flex min-w-0 items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <TeamLogo team={entry.team} size={24} />
                    <span className="truncate text-sm font-bold text-white">{entry.team}</span>
                  </div>
                  <span className="shrink-0 font-mono text-xs font-bold text-gray-200 tabular-nums">
                    {entry.count} ({pct}%)
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-white/[0.08]">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${pct}%`, backgroundColor: entry.color }}
                  />
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}
