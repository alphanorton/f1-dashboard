import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DriverAvatar } from '@/components/ui/DriverAvatar';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { cn } from '@/lib/utils';
import { ArrowLeftRight, Flag, Gauge, Trophy, Zap } from 'lucide-react';
import {
  formatFinishBadge,
  formatMetric,
  type ChartPoint,
  type ComparisonDriver,
  type ComparisonResult,
  type MetricRow,
} from './driverComparisonStats';
import { Link } from 'react-router-dom';
import { seasonDriverNumber } from '@/lib/points';
import { buildDriverProfilePath, buildTeamProfilePath } from '@/lib/profiles';

export function ComparisonTooltip({
  active,
  payload,
  label,
  leftName,
  rightName,
  mode,
}: {
  active?: boolean;
  payload?: Array<{ value?: number; color?: string; name?: string; dataKey?: string; payload?: ChartPoint }>;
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
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: entry.color }} aria-hidden />
              {entry.name}
            </span>
            <span className="font-mono font-bold text-white tabular-nums">{entry.value ?? 0} pts</span>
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

export function DriverFaceOffCards({
  season = 2026,
  drivers,
  left,
  right,
  leftCode,
  rightCode,
  selectLeft,
  selectRight,
  swapDrivers,
  leftColor,
  rightColor,
  leftTextColor,
  rightTextColor,
  pointsGap,
}: {
  season?: number;
  drivers: ComparisonDriver[];
  left: ComparisonDriver;
  right: ComparisonDriver;
  leftCode: string;
  rightCode: string;
  selectLeft: (code: string) => void;
  selectRight: (code: string) => void;
  swapDrivers: () => void;
  leftColor: string;
  rightColor: string;
  leftTextColor: string;
  rightTextColor: string;
  pointsGap: number;
}) {
  const sides = [
    {
      driver: left,
      selected: leftCode,
      setSelected: selectLeft,
      other: right.code,
      label: 'Driver 1',
      accent: leftColor,
      textAccent: leftTextColor,
      align: 'left' as const,
    },
    {
      driver: right,
      selected: rightCode,
      setSelected: selectRight,
      other: left.code,
      label: 'Driver 2',
      accent: rightColor,
      textAccent: rightTextColor,
      align: 'right' as const,
    },
  ];

  return (
    <div className="comparison-faceoff-grid grid grid-cols-1 items-stretch gap-3 min-[520px]:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:gap-4">
      {sides.map(({ driver, selected, setSelected, other, label, accent, textAccent, align }, idx) => (
        <React.Fragment key={label}>
          {idx === 1 && (
            <div className="flex items-center justify-center md:flex-col md:gap-2">
              <button
                type="button"
                onClick={swapDrivers}
                aria-label="Swap drivers"
                title="Swap drivers"
                className="inline-flex min-h-10 min-w-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-3 py-2 text-xs font-semibold text-gray-200 transition-colors hover:border-white/30 hover:bg-white/[0.09] hover:text-white"
              >
                <ArrowLeftRight className="h-4 w-4 text-amber-400" />
                <span className="md:hidden">Swap drivers</span>
              </button>
              <span className="hidden text-[11px] font-mono text-gray-400 tabular-nums md:inline">
                {pointsGap === 0 ? 'TIED' : `${pointsGap} PTS`}
              </span>
            </div>
          )}

          <Card className="min-w-0 overflow-hidden border-white/10 bg-white/[0.03]">
            <div className="h-1 w-full" style={{ backgroundColor: accent }} aria-hidden />
            <CardContent className="p-4">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor={`select-${label}`} className="text-xs font-medium text-gray-400">
                  {label}
                </label>
                <span className="font-mono text-xs text-gray-400 tabular-nums">
                  P{driver.position} · {driver.points} PTS
                </span>
              </div>
              <select
                id={`select-${label}`}
                aria-label={`Select ${idx === 0 ? 'first' : 'second'} driver`}
                value={selected}
                onChange={(event) => setSelected(event.target.value)}
                className="comparison-driver-select mt-2 min-h-11 w-full min-w-0 rounded-lg border border-white/15 bg-gray-950/70 px-3 py-2 text-sm font-medium text-white focus:border-white/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
              >
                {drivers.map((option) => (
                  <option key={option.code} value={option.code} disabled={option.code === other}>
                    P{option.position} · {option.name} ({option.team})
                  </option>
                ))}
              </select>

              <div
                className={cn(
                  'mt-4 flex min-w-0 items-center gap-3.5',
                  align === 'right' && 'md:flex-row-reverse md:text-right',
                )}
              >
                <DriverAvatar code={driver.code} name={driver.name} team={driver.team} size={56} season={season} />
                <div className="min-w-0 flex-1">
                  <p className="font-mono text-xs text-gray-400 tabular-nums">
                    {(() => { const n = seasonDriverNumber(season, driver.code, driver.driverNumber); return n != null ? `#${n} · ` : ''; })()}
                    {driver.code}
                  </p>
                  <Link
                    to={buildDriverProfilePath(driver.code, season)}
                    className="block truncate text-base font-black text-white hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded sm:text-lg"
                    title={driver.name}
                  >
                    {driver.name}
                  </Link>
                  <div className={cn('mt-0.5 flex items-center gap-1.5 text-xs', align === 'right' && 'md:justify-end')}>
                    <TeamLogo team={driver.team} size={16} />
                    <Link
                      to={buildTeamProfilePath(driver.team, season)}
                      className="truncate font-semibold hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                      style={{ color: textAccent }}
                    >
                      {driver.team}
                    </Link>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </React.Fragment>
      ))}
    </div>
  );
}

export function HeadToHeadSummaryStrip({
  left,
  right,
  leftColor,
  rightColor,
  computed,
  qualifyingAvailable,
  qualifyingState,
  onRetryQualifying,
  hasLocalSprints,
  apiSprintAvailable,
}: {
  left: ComparisonDriver;
  right: ComparisonDriver;
  leftColor: string;
  rightColor: string;
  computed: ComparisonResult;
  qualifyingAvailable: boolean | null;
  qualifyingState?: 'loading' | 'ready' | 'empty' | 'error';
  onRetryQualifying?: () => void;
  hasLocalSprints: boolean;
  apiSprintAvailable: boolean | null;
}) {
  const qualiState = qualifyingState ?? (qualifyingAvailable === null ? 'loading' : qualifyingAvailable ? 'ready' : 'error');
  const raceH2HLeftPct = computed.raceH2H.total ? (computed.raceH2H.left / computed.raceH2H.total) * 100 : 50;
  const qualiH2HLeftPct = computed.qualiH2H.total ? (computed.qualiH2H.left / computed.qualiH2H.total) * 100 : 50;

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
      <Card className="border-white/10 bg-white/[0.03]">
        <CardContent className="p-4">
          <div className="flex items-center justify-between text-xs text-gray-400">
            <span className="inline-flex items-center gap-1.5 font-semibold text-gray-200">
              <Flag className="h-3.5 w-3.5 text-f1-red" />
              Grand Prix H2H
            </span>
            <span className="tabular-nums">{computed.raceH2H.total} shared races</span>
          </div>
          <div className="mt-3 flex items-baseline justify-between gap-2 tabular-nums">
            <span className="font-f1 text-2xl font-black text-white">
              {computed.raceH2H.left}
              <span className="ml-1.5 text-xs font-medium text-gray-400">{left.code}</span>
            </span>
            <span className="text-xs text-gray-500">vs</span>
            <span className="font-f1 text-2xl font-black text-white">
              <span className="mr-1.5 text-xs font-medium text-gray-400">{right.code}</span>
              {computed.raceH2H.right}
            </span>
          </div>
          <div className="mt-2.5 flex h-2 overflow-hidden rounded-full bg-white/10">
            <div style={{ width: `${raceH2HLeftPct}%`, backgroundColor: leftColor }} />
            <div className="flex-1" style={{ backgroundColor: rightColor }} />
          </div>
          <p className="mt-2 text-[11px] text-gray-500">
            Classified ahead when both cars started (double-DNF rounds skipped).
          </p>
        </CardContent>
      </Card>

      <Card className="border-white/10 bg-white/[0.03]">
        <CardContent className="p-4">
          <div className="flex items-center justify-between text-xs text-gray-400">
            <span className="inline-flex items-center gap-1.5 font-semibold text-gray-200">
              <Gauge className="h-3.5 w-3.5 text-sky-400" />
              Qualifying H2H
            </span>
            <span className="tabular-nums">
              {qualiState === 'ready'
                ? `${computed.qualiH2H.total} sessions`
                : qualiState === 'loading'
                  ? 'Loading…'
                  : qualiState === 'empty'
                    ? 'No sessions yet'
                    : 'Unavailable'}
            </span>
          </div>
          {qualiState === 'ready' && computed.qualiH2H.total > 0 ? (
            <>
              <div className="mt-3 flex items-baseline justify-between gap-2 tabular-nums">
                <span className="font-f1 text-2xl font-black text-white">
                  {computed.qualiH2H.left}
                  <span className="ml-1.5 text-xs font-medium text-gray-400">
                    (avg {formatMetric(computed.qualiH2H.leftAvg, 'P')})
                  </span>
                </span>
                <span className="text-xs text-gray-500">vs</span>
                <span className="font-f1 text-2xl font-black text-white">
                  <span className="mr-1.5 text-xs font-medium text-gray-400">
                    (avg {formatMetric(computed.qualiH2H.rightAvg, 'P')})
                  </span>
                  {computed.qualiH2H.right}
                </span>
              </div>
              <div className="mt-2.5 flex h-2 overflow-hidden rounded-full bg-white/10">
                <div style={{ width: `${qualiH2HLeftPct}%`, backgroundColor: leftColor }} />
                <div className="flex-1" style={{ backgroundColor: rightColor }} />
              </div>
              <p className="mt-2 text-[11px] text-gray-500">Lower grid position wins; ties do not count.</p>
            </>
          ) : (
            <div className="mt-4">
              <p className="text-xs text-gray-400" role={qualiState === 'error' ? 'alert' : undefined}>
                {qualiState === 'loading'
                  ? 'Fetching qualifying classifications…'
                  : qualiState === 'empty' || qualiState === 'ready'
                    ? 'No shared qualifying sessions for these two drivers yet.'
                    : 'Qualifying data could not be loaded (it may have timed out). Race and sprint comparisons above still work.'}
              </p>
              {qualiState === 'error' && onRetryQualifying && (
                <button
                  type="button"
                  onClick={onRetryQualifying}
                  className="mt-2 inline-flex min-h-[40px] items-center rounded-lg border border-white/15 px-3 py-1.5 text-xs font-bold text-white transition-colors hover:border-white/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
                >
                  Retry qualifying data
                </button>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="border-white/10 bg-white/[0.03]">
        <CardContent className="p-4">
          <div className="flex items-center justify-between text-xs text-gray-400">
            <span className="inline-flex items-center gap-1.5 font-semibold text-gray-200">
              <Zap className="h-3.5 w-3.5 text-amber-400" />
              Sprint Performance
            </span>
            <span className="tabular-nums">
              {computed.sprintAvailable
                ? 'Official sprint points'
                : hasLocalSprints
                  ? 'Local data'
                  : apiSprintAvailable === null
                    ? 'Loading...'
                    : 'Unavailable'}
            </span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3 tabular-nums">
            <div>
              <p className="text-xs text-gray-400">{left.code}</p>
              <p className="font-f1 text-2xl font-black text-white">
                {computed.leftStats.sprintPoints ?? '—'}{' '}
                <span className="font-sans text-xs font-medium text-gray-400">pts</span>
              </p>
              <p className="text-[11px] text-gray-500">
                {computed.leftStats.sprintWins != null ? `${computed.leftStats.sprintWins} sprint wins` : 'Season sprint tally'}
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs text-gray-400">{right.code}</p>
              <p className="font-f1 text-2xl font-black text-white">
                {computed.rightStats.sprintPoints ?? '—'}{' '}
                <span className="font-sans text-xs font-medium text-gray-400">pts</span>
              </p>
              <p className="text-[11px] text-gray-500">
                {computed.rightStats.sprintWins != null ? `${computed.rightStats.sprintWins} sprint wins` : 'Season sprint tally'}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export function MetricsTugOfWarCard({
  season,
  leftCode,
  rightCode,
  leftColor,
  rightColor,
  metrics,
}: {
  season: number;
  leftCode: string;
  rightCode: string;
  leftColor: string;
  rightColor: string;
  metrics: MetricRow[];
}) {
  return (
    <Card className="border-white/10 bg-white/[0.03]">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base text-white">
            <Trophy className="h-4 w-4 text-amber-400" />
            {season} Season Breakdown
          </CardTitle>
          <div className="flex items-center gap-4 text-xs">
            <span className="flex items-center gap-1.5 font-semibold text-gray-200">
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: leftColor }} />
              {leftCode}
            </span>
            <span className="flex items-center gap-1.5 font-semibold text-gray-200">
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: rightColor }} />
              {rightCode}
            </span>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {metrics.map(({ label, a, b, higherWins, prefix, unit }) => {
          const aLeads = a != null && b != null && (higherWins ? a > b : a < b);
          const bLeads = a != null && b != null && (higherWins ? b > a : b < a);
          const delta = a != null && b != null ? Math.abs(a - b) : null;

          let leftShare = 50;
          if (a != null && b != null) {
            if (higherWins) {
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
              : `${aLeads ? leftCode : rightCode} ${higherWins ? '+' : '-'}${
                  Number.isInteger(delta) ? delta : delta.toFixed(1)
                }${unit ? ` ${unit}` : ''}`;

          return (
            <div key={label} className="space-y-1.5 border-b border-white/[0.06] pb-3 last:border-0 last:pb-0">
              <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-baseline gap-2">
                <div className="flex items-baseline gap-1.5">
                  <span className={cn('font-mono text-base font-bold tabular-nums sm:text-lg', aLeads ? 'text-white' : 'text-gray-400')}>
                    {formatMetric(a, prefix)}
                  </span>
                  {aLeads && <span className="text-[11px] font-semibold text-emerald-400">▲</span>}
                </div>

                <div className="text-center">
                  <p className="text-xs font-medium text-gray-300">{label}</p>
                  <p className="text-[11px] text-gray-500 tabular-nums">{deltaText}</p>
                </div>

                <div className="flex items-baseline justify-end gap-1.5">
                  {bLeads && <span className="text-[11px] font-semibold text-emerald-400">▲</span>}
                  <span className={cn('font-mono text-base font-bold tabular-nums sm:text-lg', bLeads ? 'text-white' : 'text-gray-400')}>
                    {formatMetric(b, prefix)}
                  </span>
                </div>
              </div>

              <div className="flex h-1.5 overflow-hidden rounded-full bg-white/10">
                <div className="transition-all duration-300" style={{ width: `${leftShare}%`, backgroundColor: leftColor, opacity: bLeads ? 0.45 : 1 }} />
                <div className="flex-1 transition-all duration-300" style={{ backgroundColor: rightColor, opacity: aLeads ? 0.45 : 1 }} />
              </div>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

export function RecentFormCards({
  leftCode,
  rightCode,
  items,
}: {
  leftCode: string;
  rightCode: string;
  items: ComparisonResult['recent5Comparison'];
}) {
  if (items.length === 0) return null;
  return (
    <Card className="border-white/10 bg-white/[0.03]">
      <CardHeader className="pb-3">
        <CardTitle className="text-base text-white">Recent 5 Rounds Form</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
          {items.map((item) => (
            <div key={item.round} className="rounded-xl border border-white/10 bg-white/[0.02] p-3">
              <p className="truncate text-[11px] font-semibold text-gray-400" title={item.race}>
                R{item.round} · {item.race.replace(' Grand Prix', '')}
              </p>
              <div className="mt-2 space-y-1 text-xs tabular-nums">
                <div className="flex items-center justify-between">
                  <span className="text-gray-300">{leftCode}</span>
                  <span className={cn('font-mono font-bold', item.winner === 'left' ? 'text-emerald-400' : 'text-gray-400')}>
                    {formatFinishBadge(item.leftPos, item.leftStatus)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-gray-300">{rightCode}</span>
                  <span className={cn('font-mono font-bold', item.winner === 'right' ? 'text-emerald-400' : 'text-gray-400')}>
                    {formatFinishBadge(item.rightPos, item.rightStatus)}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
