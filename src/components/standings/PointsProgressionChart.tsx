import React, { useState } from 'react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
  ReferenceLine,
} from 'recharts';
import { Skeleton } from '@/components/ui/Skeleton';
import { buildRoundAxisTicks, usePointsProgression } from '@/lib/pointsProgression';
import type { RaceResults } from '@/models/grandPrix';

interface ProgressionPoint {
  round: number;
  race: string;
  [driverCode: string]: number | null | string;
}

interface ProgressionTooltipPayload {
  name: string;
  value: number | null;
  color: string;
  payload?: ProgressionPoint;
}

function ProgressionTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: ProgressionTooltipPayload[];
  label?: number;
}): React.ReactElement | null {
  if (!active || !payload || payload.length === 0) return null;
  const raceName = payload[0]?.payload?.race;
  const sorted = [...payload].sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
  return (
    <div className="rounded-lg border border-gray-700/60 bg-surface px-3 py-2 text-xs shadow-xl">
      <p className="mb-1 font-bold text-gray-300 tabular-nums">
        {label != null ? `Round ${label}` : ''}
        {raceName ? ` · ${raceName}` : ''}
      </p>
      {sorted.map((item) => (
        <div key={item.name} className="flex items-center gap-2 py-0.5">
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: item.color }}
            aria-hidden
          />
          <span className="text-gray-300">{item.name}</span>
          <span className="ml-auto font-mono font-bold text-white tabular-nums">
            {item.value == null ? '—' : item.value}
          </span>
        </div>
      ))}
    </div>
  );
}

export function PointsProgressionChart({
  officialOrder,
  championCode,
  clinchRound,
  cancelledRounds = [],
  season = 2026,
  resultsData,
  title,
  teamScope,
}: {
  officialOrder?: Array<{ code: string; driver: string; team: string }>;
  /** Highlights this driver's line (gold glow, thicker, drawn on top). */
  championCode?: string | null;
  /** Round where the title was decided; drawn as a dashed gold marker. */
  clinchRound?: number | null;
  /** Calendar round numbers that were cancelled so the header can explain skipped R-numbers. */
  cancelledRounds?: number[];
  season?: number;
  resultsData?: RaceResults | null;
  /** Optional custom chart heading when reused outside the top-5 leaderboard. */
  title?: string;
  /**
   * Team profile pages: series/legend show points scored FOR this team only,
   * never the driver's cross-team season total.
   */
  teamScope?: string;
}): React.ReactElement {
  const { series, rounds, loading, error } = usePointsProgression(Math.max(5, officialOrder?.length ?? 0), officialOrder, season, resultsData, teamScope);
  const [focusKey, setFocusKey] = useState<string | null>(null);

  if (error) {
    return (
      <p className="rounded-lg border border-gray-700/50 bg-surface px-4 py-3 text-xs text-gray-400">
        Points progression is unavailable right now ({error}).
      </p>
    );
  }
  if (loading || series.length === 0 || rounds.length === 0) {
    return <Skeleton className="h-64 w-full rounded-xl" />;
  }

  const chartData: ProgressionPoint[] = rounds.map((r, i) => {
    const row: ProgressionPoint = { round: r.round, race: r.race };
    for (const s of series) row[s.key] = s.points[i]?.value ?? null;
    return row;
  });
  const xTicks = buildRoundAxisTicks(rounds.map((r) => r.round));
  const lastRoundInfo = rounds[rounds.length - 1];
  const cancelledNote =
    cancelledRounds.length > 0
      ? ` (${cancelledRounds.map((r) => `R${r}`).join(', ')} cancelled)`
      : '';

  // Champion is drawn last so its line sits on top of the others.
  const drawOrder = championCode ? [...series.filter((s) => s.key !== championCode), ...series.filter((s) => s.key === championCode)] : series;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-white">
          {title ?? `Points progression — top ${series.length} drivers`}
        </h3>
        <span className="text-xs text-gray-400 tabular-nums">
          {rounds.length} {rounds.length === 1 ? 'race' : 'races'} run{cancelledNote}
          {lastRoundInfo ? ` · Final: R${lastRoundInfo.round} ${lastRoundInfo.race}` : ''}
        </span>
      </div>
      {teamScope && (
        <p className="text-xs text-gray-400">
          Cumulative points scored for {teamScope} only — points a driver scored
          with another team this season are excluded, so each line ends on that
          driver&apos;s for-{teamScope} total, not their season total.
        </p>
      )}
      <div className="h-64 w-full min-w-0" role="img" aria-label={`Points progression chart for ${series.map((s) => s.driver).join(', ')}`}>
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <LineChart data={chartData} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="rgba(255,255,255,0.08)" strokeDasharray="4 4" vertical={false} />
            <XAxis
              dataKey="round"
              ticks={xTicks}
              interval={0}
              tick={{ fill: '#9ca3af', fontSize: 11 }}
              tickLine={false}
              axisLine={{ stroke: 'rgba(255,255,255,0.15)' }}
              tickFormatter={(value: number) => `R${value}`}
            />
            <YAxis
              tick={{ fill: '#9ca3af', fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              width={40}
              tickFormatter={(value: number) => String(value)}
            />
            <Tooltip content={<ProgressionTooltip />} />
            <Legend
              onMouseEnter={(o) => setFocusKey(String(o.value))}
              onMouseLeave={() => setFocusKey(null)}
              onClick={(o) => {
                const key = String(o.value);
                setFocusKey((prev) => (prev === key ? null : key));
              }}
              wrapperStyle={{ fontSize: 12, color: '#d1d5db', paddingTop: 8, cursor: 'pointer' }}
              formatter={(value: string) => {
                const s = series.find((x) => x.key === value);
                if (!s) return value;
                const finalValue = [...s.points].reverse().find((pt) => pt.value != null)?.value;
                const scopeNote =
                  teamScope && finalValue != null ? ` — ${finalValue} pts for ${teamScope}` : '';
                return `${s.driver} (${s.team})${scopeNote}${s.key === championCode ? ' · Champion' : ''}`;
              }}
            />
            {clinchRound != null && (
              <ReferenceLine
                x={clinchRound}
                stroke="#f5c542"
                strokeDasharray="4 4"
                strokeOpacity={0.8}
                label={{ value: 'Title clinched', position: 'insideTopLeft', fill: '#f5c542', fontSize: 11, fontWeight: 700 }}
              />
            )}
            {drawOrder.map((s) => {
              const isChamp = s.key === championCode;
              const dim = focusKey ? focusKey !== s.key : championCode ? !isChamp : false;
              return (
              <Line
                key={s.key}
                type="monotone"
                dataKey={s.key}
                name={s.key}
                stroke={s.color}
                strokeWidth={focusKey === s.key ? 3.5 : isChamp ? 4 : 2.5}
                strokeOpacity={focusKey && focusKey !== s.key ? 0.18 : dim ? 0.55 : 1}
                style={{ filter: `drop-shadow(0 0 ${focusKey === s.key ? 9 : isChamp ? 10 : 5}px ${isChamp ? '#f5c542' : s.color})`, transition: 'stroke-opacity .25s ease' }}
                dot={false}
                activeDot={{ r: 5, stroke: '#fff', strokeWidth: 1.5 }}
                isAnimationActive
                animationDuration={2200}
                animationEasing="ease-out"
                connectNulls
              />
              );
            })}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
