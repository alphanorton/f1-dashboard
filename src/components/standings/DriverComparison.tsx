import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ShareCardDialog } from '@/components/standings/ShareCardDialog';
import { getQualifying, getSprint } from '@/api/dataSync';
import { renderDriverComparisonCard } from '@/lib/championCard';
import { headshotUrlsFor } from '@/lib/driverHeadshots';
import { getTeamColor, getTeamTextColor } from '@/lib/teamColors';
import { buildRoundAxisTicks } from '@/lib/pointsProgression';
import type { ResultsFile } from '@/lib/teammates';
import { cn } from '@/lib/utils';
import { Check, Copy, Image as ImageIcon, Sparkles } from 'lucide-react';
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
import {
  buildComparisonMetrics,
  buildDriverComparisonData,
  buildMatchupPresets,
  formatMetric,
  type ComparisonDriver,
  type QualifyingApiRace,
  type SprintApiRace,
} from './driverComparisonStats';
import {
  ComparisonTooltip,
  DriverFaceOffCards,
  HeadToHeadSummaryStrip,
  MetricsTugOfWarCard,
  RecentFormCards,
} from './DriverComparisonPanels';

export type { ComparisonDriver };

/** Qualifying/sprint lookups must never spin forever: give up after this
 *  long and show an error state with a retry instead. */
export const QUALIFYING_TIMEOUT_MS = 12_000;

export function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (err) => { clearTimeout(timer); reject(err); },
    );
  });
}

export type QualifyingLoadState = 'loading' | 'ready' | 'empty' | 'error';

export function DriverComparison({
  drivers,
  results,
  season,
}: {
  drivers: ComparisonDriver[];
  results: ResultsFile | null;
  season: number;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const paramD1 = searchParams.get('d1')?.toUpperCase() ?? '';
  const paramD2 = searchParams.get('d2')?.toUpperCase() ?? '';

  const [leftCode, setLeftCode] = useState(() =>
    drivers.some((d) => d.code === paramD1) ? paramD1 : (drivers[0]?.code ?? ''),
  );
  const [rightCode, setRightCode] = useState(() => {
    const initialLeft = drivers.some((d) => d.code === paramD1) ? paramD1 : (drivers[0]?.code ?? '');
    if (drivers.some((d) => d.code === paramD2) && paramD2 !== initialLeft) return paramD2;
    return drivers.find((d) => d.code !== initialLeft)?.code ?? drivers[1]?.code ?? '';
  });
  const [chartMode, setChartMode] = useState<'cumulative' | 'round'>('cumulative');
  const [copied, setCopied] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);

  const [qualifyingRaces, setQualifyingRaces] = useState<QualifyingApiRace[]>([]);
  const [qualifyingAvailable, setQualifyingAvailable] = useState<boolean | null>(null);
  const [qualifyingState, setQualifyingState] = useState<QualifyingLoadState>('loading');
  const [qualifyingRetryTick, setQualifyingRetryTick] = useState(0);
  const [apiSprintRaces, setApiSprintRaces] = useState<SprintApiRace[]>([]);
  const [apiSprintAvailable, setApiSprintAvailable] = useState<boolean | null>(null);

  useEffect(() => {
    if (drivers.length === 0) return;
    const validParamD1 = drivers.some((d) => d.code === paramD1) ? paramD1 : null;
    const validParamD2 = drivers.some((d) => d.code === paramD2) ? paramD2 : null;
    const nextLeft = validParamD1 ?? (drivers.some((d) => d.code === leftCode) ? leftCode : drivers[0].code);
    const nextRightCandidate =
      validParamD2 && validParamD2 !== nextLeft
        ? validParamD2
        : drivers.some((d) => d.code === rightCode) && rightCode !== nextLeft
          ? rightCode
          : drivers.find((d) => d.code !== nextLeft)?.code ?? drivers[0].code;
    if (nextLeft !== leftCode) setLeftCode(nextLeft);
    if (nextRightCandidate !== rightCode) setRightCode(nextRightCandidate);
  }, [drivers, paramD1, paramD2, leftCode, rightCode]);

  const updateDriverParams = useCallback(
    (nextLeft: string, nextRight: string) => {
      const next = new URLSearchParams(searchParams);
      next.set('season', String(season));
      next.set('tab', 'comparison');
      next.set('d1', nextLeft);
      next.set('d2', nextRight);
      setSearchParams(next, { replace: true });
    },
    [searchParams, season, setSearchParams],
  );

  const races = useMemo(
    () => Object.values(results?.races ?? {}).sort((a, b) => a.round - b.round),
    [results],
  );
  const hasLocalSprints = useMemo(() => races.some((race) => Array.isArray(race.sprint)), [races]);

  useEffect(() => {
    let cancelled = false;
    setQualifyingRaces([]);
    setQualifyingAvailable(null);
    setQualifyingState('loading');
    withTimeout(getQualifying(season), QUALIFYING_TIMEOUT_MS, 'Qualifying data')
      .then((response) => {
        const list = response?.MRData?.RaceTable?.Races ?? [];
        if (!cancelled) {
          setQualifyingRaces(list);
          setQualifyingAvailable(list.length > 0);
          setQualifyingState(list.length > 0 ? 'ready' : 'empty');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setQualifyingAvailable(false);
          setQualifyingState('error');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [season, qualifyingRetryTick]);

  useEffect(() => {
    if (hasLocalSprints) {
      setApiSprintRaces([]);
      setApiSprintAvailable(null);
      return;
    }
    let cancelled = false;
    setApiSprintRaces([]);
    setApiSprintAvailable(null);
    withTimeout(getSprint(season), QUALIFYING_TIMEOUT_MS, 'Sprint data')
      .then((response) => {
        const list = response?.MRData?.RaceTable?.Races ?? [];
        if (!cancelled) {
          setApiSprintRaces(list);
          setApiSprintAvailable(list.length > 0);
        }
      })
      .catch(() => {
        if (!cancelled) setApiSprintAvailable(false);
      });
    return () => {
      cancelled = true;
    };
  }, [hasLocalSprints, season]);

  const left = drivers.find((d) => d.code === leftCode) ?? drivers[0];
  const right = drivers.find((d) => d.code === rightCode) ?? drivers[1];

  const selectLeft = (code: string) => {
    setLeftCode(code);
    if (right) updateDriverParams(code, right.code);
  };

  const selectRight = (code: string) => {
    setRightCode(code);
    if (left) updateDriverParams(left.code, code);
  };

  const swapDrivers = () => {
    if (!left || !right) return;
    setLeftCode(right.code);
    setRightCode(left.code);
    updateDriverParams(right.code, left.code);
  };

  const copyShareLink = async () => {
    if (!left || !right) return;
    const url = `${window.location.origin}/standings?season=${season}&tab=comparison&d1=${left.code}&d2=${right.code}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const presets = useMemo(() => buildMatchupPresets(drivers), [drivers]);

  const computed = useMemo(() => {
    if (!left || !right) return null;
    return buildDriverComparisonData({
      left,
      right,
      races,
      qualifyingRaces,
      apiSprintRaces,
      apiSprintAvailable,
      hasLocalSprints,
    });
  }, [left, right, races, qualifyingRaces, apiSprintRaces, apiSprintAvailable, hasLocalSprints]);

  const sameTeam = left?.team === right?.team;
  const leftColor = getTeamColor(left?.team);
  const rightColor = sameTeam ? '#F59E0B' : getTeamColor(right?.team);
  const leftTextColor = getTeamTextColor(left?.team);
  const rightTextColor = sameTeam ? '#FBBF24' : getTeamTextColor(right?.team);
  const pointsGap = left && right ? Math.abs(left.points - right.points) : 0;

  const drawShareCard = useCallback(
    async (canvas: HTMLCanvasElement) => {
      if (!left || !right || !computed) return;
      const siteUrl = typeof window !== 'undefined' ? window.location.host : 'f1-dashboard';
      const headshotList = (code: string) => headshotUrlsFor(code, season);
      await renderDriverComparisonCard(canvas, {
        season,
        leftName: left.name,
        leftCode: left.code,
        leftTeam: left.team,
        leftColor,
        leftPoints: left.points,
        leftWins: computed.leftStats.wins,
        leftPodiums: computed.leftStats.podiums,
        leftBestFinish: formatMetric(computed.leftStats.bestFinish, 'P'),
        leftHeadshotUrls: headshotList(left.code),
        rightName: right.name,
        rightCode: right.code,
        rightTeam: right.team,
        rightColor,
        rightPoints: right.points,
        rightWins: computed.rightStats.wins,
        rightPodiums: computed.rightStats.podiums,
        rightBestFinish: formatMetric(computed.rightStats.bestFinish, 'P'),
        rightHeadshotUrls: headshotList(right.code),
        siteUrl,
      });
    },
    [left, right, computed, season, leftColor, rightColor],
  );

  if (!left || !right || !computed) {
    return <p className="mt-6 text-sm text-gray-400">Driver data is unavailable.</p>;
  }

  const metrics = buildComparisonMetrics(left, right, computed);
  const xTicks = buildRoundAxisTicks(computed.chartData.map((p) => p.round));

  return (
    <div className="comparison-workspace driver-comparison-workspace mt-4 min-w-0 space-y-4 sm:mt-6 sm:space-y-5">
      <div className="comparison-toolbar flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="comparison-matchups grid min-w-0 grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center">
          {presets.length > 0 && (
            <>
              <span className="comparison-matchups-label inline-flex items-center gap-1.5 text-xs font-medium text-gray-400">
                <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                Quick matchups:
              </span>
              {presets.map((preset) => {
                const active = left.code === preset.a && right.code === preset.b;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setLeftCode(preset.a);
                      setRightCode(preset.b);
                      updateDriverParams(preset.a, preset.b);
                    }}
                    className={cn(
                      'min-h-11 w-full rounded-lg border px-3 py-1.5 text-left text-xs font-medium transition-colors whitespace-normal sm:min-h-9 sm:w-auto sm:text-center sm:whitespace-nowrap',
                      active
                        ? 'border-f1-red/70 bg-f1-red/15 text-white'
                        : 'border-white/10 bg-white/[0.03] text-gray-300 hover:border-white/25 hover:bg-white/[0.07] hover:text-white',
                    )}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </>
          )}
        </div>
        <div className="comparison-share-actions grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <button
            type="button"
            onClick={copyShareLink}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-gray-700 bg-surface px-3 text-xs font-semibold text-gray-200 transition-colors hover:border-gray-500 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red whitespace-normal sm:min-h-9 sm:w-auto sm:whitespace-nowrap"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
            {copied ? 'Link Copied' : 'Copy Share Link'}
          </button>
          <button
            type="button"
            onClick={() => setShareOpen(true)}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-yellow-300/40 bg-yellow-300/10 px-3 text-xs font-bold text-yellow-300 transition-colors hover:bg-yellow-300/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red whitespace-normal sm:min-h-9 sm:w-auto sm:whitespace-nowrap"
          >
            <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
            Export Comparison Card
          </button>
        </div>
      </div>

      <DriverFaceOffCards
        season={season}
        drivers={drivers}
        left={left}
        right={right}
        leftCode={leftCode}
        rightCode={rightCode}
        selectLeft={selectLeft}
        selectRight={selectRight}
        swapDrivers={swapDrivers}
        leftColor={leftColor}
        rightColor={rightColor}
        leftTextColor={leftTextColor}
        rightTextColor={rightTextColor}
        pointsGap={pointsGap}
      />

      <HeadToHeadSummaryStrip
        left={left}
        right={right}
        leftColor={leftColor}
        rightColor={rightColor}
        computed={computed}
        qualifyingAvailable={qualifyingAvailable}
        qualifyingState={qualifyingState}
        onRetryQualifying={() => setQualifyingRetryTick((t) => t + 1)}
        hasLocalSprints={hasLocalSprints}
        apiSprintAvailable={apiSprintAvailable}
      />

      <MetricsTugOfWarCard
        season={season}
        leftCode={left.code}
        rightCode={right.code}
        leftColor={leftColor}
        rightColor={rightColor}
        metrics={metrics}
      />

      <RecentFormCards leftCode={left.code} rightCode={right.code} items={computed.recent5Comparison} />

      <Card className="min-w-0 border-white/10 bg-white/[0.03]">
        <CardHeader className="p-4 sm:p-6">
          <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <CardTitle className="min-w-0 break-words text-base leading-snug sm:leading-6 text-white">
              {chartMode === 'cumulative' ? 'Cumulative championship points' : 'Round-by-round points scored'}
            </CardTitle>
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
                    chartMode === option.id ? 'bg-f1-red text-white' : 'text-gray-400 hover:text-white',
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        </CardHeader>
        <CardContent className="min-w-0 p-4 pt-0 sm:p-6">
          <div className="h-64 w-full min-w-0 sm:h-72" role="img" aria-label={`Points progression chart comparing ${left.name} and ${right.name}`}>
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              {chartMode === 'cumulative' ? (
                <LineChart data={computed.chartData} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke="rgba(255,255,255,0.08)" strokeDasharray="4 4" vertical={false} />
                  <XAxis dataKey="round" ticks={xTicks} interval={0} tick={{ fill: '#9ca3af', fontSize: 11 }} tickLine={false} axisLine={{ stroke: 'rgba(255,255,255,0.15)' }} tickFormatter={(round: number) => `R${round}`} />
                  <YAxis tick={{ fill: '#9ca3af', fontSize: 11 }} tickLine={false} axisLine={false} width={40} />
                  <Tooltip content={<ComparisonTooltip leftName={left.code} rightName={right.code} mode="cumulative" />} />
                  <Legend wrapperStyle={{ fontSize: 12, color: '#d1d5db', paddingTop: 8 }} />
                  <Line type="monotone" dataKey="leftCum" name={left.name} stroke={leftColor} strokeWidth={2.75} dot={false} activeDot={{ r: 5, stroke: '#fff', strokeWidth: 1.5 }} />
                  <Line type="monotone" dataKey="rightCum" name={right.name} stroke={rightColor} strokeWidth={2.75} strokeDasharray={sameTeam ? '6 4' : undefined} dot={false} activeDot={{ r: 5, stroke: '#fff', strokeWidth: 1.5 }} />
                </LineChart>
              ) : (
                <BarChart data={computed.chartData} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke="rgba(255,255,255,0.08)" strokeDasharray="4 4" vertical={false} />
                  <XAxis dataKey="round" ticks={xTicks} interval={0} tick={{ fill: '#9ca3af', fontSize: 11 }} tickLine={false} axisLine={{ stroke: 'rgba(255,255,255,0.15)' }} tickFormatter={(round: number) => `R${round}`} />
                  <YAxis tick={{ fill: '#9ca3af', fontSize: 11 }} tickLine={false} axisLine={false} width={40} />
                  <Tooltip content={<ComparisonTooltip leftName={left.code} rightName={right.code} mode="round" />} />
                  <Legend wrapperStyle={{ fontSize: 12, color: '#d1d5db', paddingTop: 8 }} />
                  <Bar dataKey="leftRound" name={left.name} fill={leftColor} radius={[4, 4, 0, 0]} />
                  <Bar dataKey="rightRound" name={right.name} fill={rightColor} radius={[4, 4, 0, 0]} />
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>

      <ShareCardDialog
        open={shareOpen}
        onOpenChange={setShareOpen}
        title={`${left.code} vs ${right.code} (${season})`}
        fileName={`f1-${season}-${left.code.toLowerCase()}-vs-${right.code.toLowerCase()}.png`}
        draw={drawShareCard}
      />
    </div>
  );
}
