import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowLeftRight, Check, Copy, GitCompareArrows, Image as ImageIcon, Trophy } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { ShareCardDialog } from '@/components/standings/ShareCardDialog';
import { renderSeasonComparisonCard } from '@/lib/championCard';
import {
  SUPPORTED_SEASONS,
  isSupportedSeason,
  useSeasonBundle,
} from '@/lib/seasonData';
import {
  buildSeasonComparisonTrajectory,
  computeSeasonSummary,
  type SeasonTrajectoryPoint,
} from '@/lib/seasonComparison';
import { cn } from '@/lib/utils';

const PRESET_MATCHUPS: Array<{ label: string; a: number; b: number }> = [
  { label: '2026 vs 2021', a: 2026, b: 2021 },
  { label: '2026 vs 2024', a: 2026, b: 2024 },
  { label: '2025 vs 2021', a: 2025, b: 2021 },
];

function TrajectoryTooltip({
  active,
  payload,
  label,
  seasonA,
  seasonB,
  labelA,
  labelB,
  mode,
}: {
  active?: boolean;
  payload?: Array<{ payload?: SeasonTrajectoryPoint }>;
  label?: number;
  seasonA: number;
  seasonB: number;
  labelA: string;
  labelB: string;
  mode: 'points' | 'gap';
}) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="rounded-xl border border-white/15 bg-gray-950/95 px-3.5 py-2.5 text-xs shadow-2xl backdrop-blur-md">
      <p className="font-bold text-white tabular-nums">{label ?? point.progressPct}% Season Progress</p>
      <div className="mt-2 space-y-1.5">
        <div className="flex items-center justify-between gap-4">
          <span className="text-gray-300">
            {seasonA} R{point.aRound} · {labelA}
          </span>
          <span className="font-mono font-bold text-white tabular-nums">
            {mode === 'points' ? `${point.aP1} pts` : `${point.aGap >= 0 ? '+' : ''}${point.aGap} pts`}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-gray-300">
            {seasonB} R{point.bRound} · {labelB}
          </span>
          <span className="font-mono font-bold text-white tabular-nums">
            {mode === 'points' ? `${point.bP1} pts` : `${point.bGap >= 0 ? '+' : ''}${point.bGap} pts`}
          </span>
        </div>
      </div>
    </div>
  );
}

export function SeasonComparison({ initialSeasonA = 2026 }: { initialSeasonA?: number }) {
  const [searchParams, setSearchParams] = useSearchParams();

  const paramA = Number.parseInt(searchParams.get('a') ?? '', 10);
  const paramB = Number.parseInt(searchParams.get('b') ?? '', 10);

  const [seasonA, setSeasonA] = useState<number>(() =>
    isSupportedSeason(paramA) ? paramA : initialSeasonA,
  );
  const [seasonB, setSeasonB] = useState<number>(() =>
    isSupportedSeason(paramB) ? paramB : initialSeasonA === 2021 ? 2026 : 2021,
  );
  const [chartMode, setChartMode] = useState<'points' | 'gap'>('points');
  const [copied, setCopied] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);

  useEffect(() => {
    if (isSupportedSeason(paramA) && paramA !== seasonA) setSeasonA(paramA);
    if (isSupportedSeason(paramB) && paramB !== seasonB) setSeasonB(paramB);
  }, [paramA, paramB, seasonA, seasonB]);

  const updateUrl = useCallback(
    (nextA: number, nextB: number) => {
      const next = new URLSearchParams(searchParams);
      next.set('tab', 'seasons');
      next.set('a', String(nextA));
      next.set('b', String(nextB));
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  const selectA = (year: number) => {
    setSeasonA(year);
    updateUrl(year, seasonB);
  };

  const selectB = (year: number) => {
    setSeasonB(year);
    updateUrl(seasonA, year);
  };

  const swapSeasons = () => {
    setSeasonA(seasonB);
    setSeasonB(seasonA);
    updateUrl(seasonB, seasonA);
  };

  const queryA = useSeasonBundle(seasonA);
  const queryB = useSeasonBundle(seasonB);

  const summaryA = useMemo(
    () => (queryA.data ? computeSeasonSummary(queryA.data) : null),
    [queryA.data],
  );
  const summaryB = useMemo(
    () => (queryB.data ? computeSeasonSummary(queryB.data) : null),
    [queryB.data],
  );
  const trajectory = useMemo(() => {
    if (!queryA.data || !queryB.data) return [];
    return buildSeasonComparisonTrajectory(queryA.data, queryB.data);
  }, [queryA.data, queryB.data]);

  const copyShareLink = async () => {
    const url = `${window.location.origin}/standings?tab=seasons&a=${seasonA}&b=${seasonB}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const drawShareCard = useCallback(
    async (canvas: HTMLCanvasElement) => {
      if (!summaryA || !summaryB) return;
      const siteUrl = typeof window !== 'undefined' ? window.location.host : 'f1-dashboard';
      await renderSeasonComparisonCard(canvas, {
        seasonA: summaryA.season,
        seasonB: summaryB.season,
        champAName: summaryA.driverName,
        champACode: summaryA.driverCode,
        champATeam: summaryA.driverTeam,
        champAColor: summaryA.driverColor,
        champAPoints: summaryA.driverPoints,
        marginA: summaryA.driverMargin,
        winsA: summaryA.driverWins,
        winnersA: summaryA.distinctWinners,
        constructorA: summaryA.constructorChampion,
        champBName: summaryB.driverName,
        champBCode: summaryB.driverCode,
        champBTeam: summaryB.driverTeam,
        champBColor: summaryB.driverColor,
        champBPoints: summaryB.driverPoints,
        marginB: summaryB.driverMargin,
        winsB: summaryB.driverWins,
        winnersB: summaryB.distinctWinners,
        constructorB: summaryB.constructorChampion,
        siteUrl,
      });
    },
    [summaryA, summaryB],
  );

  const loading = queryA.isLoading || queryB.isLoading;
  const error = queryA.error || queryB.error;

  const metricRows = useMemo(() => {
    if (!summaryA || !summaryB) return [];
    return [
      {
        label: "Drivers' Champion",
        valA: `${summaryA.driverName} (${summaryA.driverTeam})`,
        valB: `${summaryB.driverName} (${summaryB.driverTeam})`,
      },
      {
        label: 'Champion Points',
        valA: `${summaryA.driverPoints} pts`,
        valB: `${summaryB.driverPoints} pts`,
      },
      {
        label: 'Points per Race',
        valA: `${summaryA.pointsPerRace} pts`,
        valB: `${summaryB.pointsPerRace} pts`,
      },
      {
        label: 'Title Margin (vs P2)',
        valA: `+${summaryA.driverMargin} pts (${summaryA.runnerUpCode})`,
        valB: `+${summaryB.driverMargin} pts (${summaryB.runnerUpCode})`,
      },
      {
        label: 'Champion GP Wins / Podiums',
        valA: `${summaryA.driverWins} wins · ${summaryA.driverPodiums} podiums`,
        valB: `${summaryB.driverWins} wins · ${summaryB.driverPodiums} podiums`,
      },
      {
        label: "Constructors' Champion",
        valA: `${summaryA.constructorChampion} (${summaryA.constructorPoints} pts)`,
        valB: `${summaryB.constructorChampion} (${summaryB.constructorPoints} pts)`,
      },
      {
        label: 'Constructors Margin',
        valA: `+${summaryA.constructorMargin} pts`,
        valB: `+${summaryB.constructorMargin} pts`,
      },
      {
        label: 'Calendar & Sprints',
        valA: `${summaryA.totalRounds} races · ${summaryA.sprintRounds} sprints`,
        valB: `${summaryB.totalRounds} races · ${summaryB.sprintRounds} sprints`,
      },
      {
        label: 'Competitive Parity',
        valA: `${summaryA.distinctWinners} winners · ${summaryA.distinctWinningTeams} teams`,
        valB: `${summaryB.distinctWinners} winners · ${summaryB.distinctWinningTeams} teams`,
      },
    ];
  }, [summaryA, summaryB]);

  return (
    <div className="space-y-6">
      {/* Controls */}
      <Card>
        <CardContent className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 font-f1 text-base font-black text-white sm:text-lg">
                <GitCompareArrows className="h-5 w-5 text-f1-red" aria-hidden="true" />
                Season Comparison
              </h2>
              <p className="mt-0.5 text-xs text-gray-400">
                Compare championship battles, margins, and parity across modern Formula 1 seasons.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={copyShareLink}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-gray-700 bg-surface px-3 text-xs font-semibold text-gray-200 transition-colors hover:border-gray-500 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red whitespace-nowrap"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                {copied ? 'Link Copied' : 'Copy Share Link'}
              </button>
              <button
                type="button"
                onClick={() => setShareOpen(true)}
                disabled={!summaryA || !summaryB}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-yellow-300/40 bg-yellow-300/10 px-3 text-xs font-bold text-yellow-300 transition-colors hover:bg-yellow-300/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red disabled:opacity-50 whitespace-nowrap"
              >
                <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
                Export Comparison Card
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[1fr_auto_1fr]">
            <div>
              <label htmlFor="season-a-select" className="mb-1.5 block text-xs font-semibold text-gray-400">
                Season A
              </label>
              <select
                id="season-a-select"
                value={seasonA}
                onChange={(e) => selectA(Number(e.target.value))}
                className="h-11 w-full rounded-lg border border-gray-700 bg-surface px-3 text-sm font-bold tabular-nums text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
              >
                {SUPPORTED_SEASONS.map((y) => (
                  <option key={y} value={y}>
                    {y} Formula 1 Season
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={swapSeasons}
              aria-label="Swap Season A and Season B"
              className="inline-flex h-11 w-full sm:w-11 items-center justify-center rounded-lg border border-gray-700 bg-surface text-gray-300 transition-colors hover:border-gray-500 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
            >
              <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
            </button>

            <div>
              <label htmlFor="season-b-select" className="mb-1.5 block text-xs font-semibold text-gray-400">
                Season B
              </label>
              <select
                id="season-b-select"
                value={seasonB}
                onChange={(e) => selectB(Number(e.target.value))}
                className="h-11 w-full rounded-lg border border-gray-700 bg-surface px-3 text-sm font-bold tabular-nums text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
              >
                {SUPPORTED_SEASONS.map((y) => (
                  <option key={y} value={y}>
                    {y} Formula 1 Season
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-xs text-gray-400">Classic matchups:</span>
            {PRESET_MATCHUPS.map((preset) => {
              const active = seasonA === preset.a && seasonB === preset.b;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setSeasonA(preset.a);
                    setSeasonB(preset.b);
                    updateUrl(preset.a, preset.b);
                  }}
                  className={cn(
                    'min-h-[34px] rounded-md border px-2.5 py-1 text-xs font-semibold tabular-nums transition-colors whitespace-nowrap',
                    active
                      ? 'border-f1-red bg-f1-red/20 text-white'
                      : 'border-gray-700 bg-surface text-gray-300 hover:border-gray-500 hover:text-white',
                  )}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {error ? (
        <ErrorState
          title="Could not load historical season data"
          message={error instanceof Error ? error.message : 'Unable to reach Jolpica F1 API right now.'}
          onRetry={() => {
            void queryA.refetch();
            void queryB.refetch();
          }}
        />
      ) : loading || !summaryA || !summaryB ? (
        <div className="space-y-4" aria-hidden="true">
          <div className="grid gap-4 md:grid-cols-2">
            <Skeleton className="h-36 w-full rounded-xl" />
            <Skeleton className="h-36 w-full rounded-xl" />
          </div>
          <Skeleton className="h-80 w-full rounded-xl" />
        </div>
      ) : (
        <>
          {/* Champion Overview Split */}
          <div className="grid gap-4 md:grid-cols-2">
            {[summaryA, summaryB].map((s, idx) => (
              <Card key={`${s.season}-${idx}`} className="border-white/10">
                <CardContent className="p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-xs font-bold uppercase tracking-[0.2em] text-gray-400 tabular-nums">
                        {s.season} · {s.totalRounds} Rounds
                      </p>
                      <h3 className="mt-1 truncate font-f1 text-xl font-black text-white">
                        {s.driverName}
                      </h3>
                      <p className="mt-0.5 text-sm font-semibold" style={{ color: s.driverColor }}>
                        {s.driverTeam}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-f1 text-3xl font-black tabular-nums text-white">{s.driverPoints}</p>
                      <p className="text-xs text-gray-400 tabular-nums">+{s.driverMargin} over {s.runnerUpCode}</p>
                    </div>
                  </div>
                  <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/10 pt-3 text-xs text-gray-300 tabular-nums">
                    <span className="inline-flex items-center gap-1.5">
                      <Trophy className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                      {s.driverWins} wins
                    </span>
                    <span aria-hidden="true" className="text-white/25">·</span>
                    <span>{s.driverPodiums} podiums</span>
                    <span aria-hidden="true" className="text-white/25">·</span>
                    <span>{s.constructorChampion} (Constructors)</span>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* Normalized Title Fight Chart */}
          <Card>
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle className="text-base font-bold text-white">
                    {chartMode === 'points'
                      ? 'Normalized Championship Leader Trajectory'
                      : 'Title Lead Over P2 Throughout Season'}
                  </CardTitle>
                  <p className="mt-0.5 text-xs text-gray-400">
                    Aligned by season completion percentage (0%–100%) to compare different calendar lengths fairly.
                  </p>
                </div>
                <div className="inline-flex rounded-lg border border-white/10 bg-gray-950/60 p-1">
                  {[
                    { id: 'points' as const, label: 'Champion Points' },
                    { id: 'gap' as const, label: 'Lead vs P2' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setChartMode(opt.id)}
                      className={cn(
                        'min-h-8 rounded-md px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap',
                        chartMode === opt.id
                          ? 'bg-f1-red text-white'
                          : 'text-gray-400 hover:text-white',
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div
                className="h-72 w-full"
                role="img"
                aria-label={`Season comparison chart between ${seasonA} and ${seasonB}`}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trajectory} margin={{ top: 10, right: 16, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke="rgba(255,255,255,0.08)" strokeDasharray="4 4" vertical={false} />
                    <XAxis
                      dataKey="progressPct"
                      tick={{ fill: '#9ca3af', fontSize: 11 }}
                      tickLine={false}
                      axisLine={{ stroke: 'rgba(255,255,255,0.15)' }}
                      tickFormatter={(v: number) => `${v}%`}
                    />
                    <YAxis
                      tick={{ fill: '#9ca3af', fontSize: 11 }}
                      tickLine={false}
                      axisLine={false}
                      width={44}
                    />
                    <Tooltip
                      content={
                        <TrajectoryTooltip
                          seasonA={seasonA}
                          seasonB={seasonB}
                          labelA={summaryA.driverCode}
                          labelB={summaryB.driverCode}
                          mode={chartMode}
                        />
                      }
                    />
                    <Legend wrapperStyle={{ fontSize: 12, color: '#d1d5db', paddingTop: 8 }} />
                    <Line
                      type="monotone"
                      dataKey={chartMode === 'points' ? 'aP1' : 'aGap'}
                      name={`${seasonA} ${summaryA.driverName}`}
                      stroke={summaryA.driverColor}
                      strokeWidth={3}
                      dot={false}
                      activeDot={{ r: 5, stroke: '#fff', strokeWidth: 1.5 }}
                    />
                    <Line
                      type="monotone"
                      dataKey={chartMode === 'points' ? 'bP1' : 'bGap'}
                      name={`${seasonB} ${summaryB.driverName}`}
                      stroke={summaryB.driverColor === summaryA.driverColor ? '#F5C542' : summaryB.driverColor}
                      strokeWidth={3}
                      strokeDasharray={seasonA === seasonB ? '6 4' : undefined}
                      dot={false}
                      activeDot={{ r: 5, stroke: '#fff', strokeWidth: 1.5 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          {/* Metrics Matrix */}
          <Card>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted/80 text-xs uppercase text-gray-400">
                    <tr>
                      <th className="py-3 px-4 text-left font-bold">Metric</th>
                      <th className="py-3 px-4 text-left font-bold tabular-nums">{seasonA}</th>
                      <th className="py-3 px-4 text-left font-bold tabular-nums">{seasonB}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-800/60">
                    {metricRows.map((row) => (
                      <tr key={row.label} className="hover:bg-muted/30 transition-colors">
                        <td className="py-3 px-4 font-medium text-gray-300">{row.label}</td>
                        <td className="py-3 px-4 font-mono text-xs sm:text-sm font-semibold text-white tabular-nums">
                          {row.valA}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs sm:text-sm font-semibold text-white tabular-nums">
                          {row.valB}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </>
      )}

      <ShareCardDialog
        open={shareOpen}
        onOpenChange={setShareOpen}
        title={`${seasonA} vs ${seasonB} Comparison`}
        fileName={`f1-${seasonA}-vs-${seasonB}-comparison.png`}
        draw={drawShareCard}
      />
    </div>
  );
}
