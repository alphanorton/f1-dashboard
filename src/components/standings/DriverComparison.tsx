import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DriverAvatar } from '@/components/ui/DriverAvatar';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { ShareCardDialog } from '@/components/standings/ShareCardDialog';
import { getQualifying, getSprint } from '@/api/dataSync';
import { renderDriverComparisonCard } from '@/lib/championCard';
import { assetUrl } from '@/lib/teamAssets';
import { getTeamColor2026, getTeamTextColor2026 } from '@/lib/teamColors';
import { buildRoundAxisTicks } from '@/lib/pointsProgression';
import type { ResultsFile } from '@/lib/teammates';
import { cn } from '@/lib/utils';
import { ArrowLeftRight, Check, Copy, Flag, Gauge, Image as ImageIcon, Sparkles, Trophy, Zap } from 'lucide-react';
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

export interface ComparisonDriver {
  position: number;
  driverNumber: number | null;
  code: string;
  name: string;
  nationality: string | null;
  team: string;
  points: number;
  wins: number | null;
  podiums: number | null;
  gap: number | null;
  sprintPoints?: number | null;
}

interface QualifyingApiRace {
  QualifyingResults?: Array<{
    position?: string;
    Driver?: { code?: string; driverId?: string };
  }>;
}

interface SprintApiRace {
  SprintResults?: Array<{
    position?: string;
    points?: string;
    Driver?: { code?: string };
  }>;
}

interface DriverComputedStats {
  wins: number;
  podiums: number;
  top10: number;
  bestFinish: number | null;
  averageFinish: number | null;
  dnfs: number;
  gpPoints: number;
  sprintPoints: number | null;
  sprintWins: number | null;
  recent5: Array<{
    round: number;
    race: string;
    pos: number | null;
    status: string;
    points: number;
  }>;
}

interface ChartPoint {
  round: number;
  race: string;
  leftCum: number;
  rightCum: number;
  leftRound: number;
  rightRound: number;
}

const UNCLASSIFIED_RANK = 999;

function formatMetric(value: number | null, prefix = ''): string {
  if (value == null) return 'N/A';
  if (Number.isInteger(value)) return `${prefix}${value}`;
  return `${prefix}${value.toFixed(1)}`;
}

function formatFinishBadge(pos: number | null, status: string): string {
  if (pos != null) return `P${pos}`;
  if (status === 'DNS') return 'DNS';
  if (status === 'DSQ') return 'DSQ';
  return 'DNF';
}

function ComparisonTooltip({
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
    drivers.some((d) => d.code === paramD1) ? paramD1 : (drivers[0]?.code ?? '')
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
    [searchParams, season, setSearchParams]
  );

  const races = useMemo(
    () => Object.values(results?.races ?? {}).sort((a, b) => a.round - b.round),
    [results]
  );
  const hasLocalSprints = useMemo(
    () => races.some((race) => Array.isArray(race.sprint)),
    [races]
  );

  useEffect(() => {
    let cancelled = false;
    setQualifyingRaces([]);
    setQualifyingAvailable(null);
    getQualifying(season)
      .then((response) => {
        const list = response?.MRData?.RaceTable?.Races ?? [];
        if (!cancelled) {
          setQualifyingRaces(list);
          setQualifyingAvailable(list.length > 0);
        }
      })
      .catch(() => {
        if (!cancelled) setQualifyingAvailable(false);
      });
    return () => {
      cancelled = true;
    };
  }, [season]);

  useEffect(() => {
    if (hasLocalSprints) {
      setApiSprintRaces([]);
      setApiSprintAvailable(null);
      return;
    }
    let cancelled = false;
    setApiSprintRaces([]);
    setApiSprintAvailable(null);
    getSprint(season)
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

  // Preset matchups derived dynamically from standings
  const presets = useMemo(() => {
    const list: Array<{ id: string; label: string; a: string; b: string }> = [];
    if (drivers.length >= 2) {
      list.push({
        id: 'title',
        label: `Title Rivals (${drivers[0].code} vs ${drivers[1].code})`,
        a: drivers[0].code,
        b: drivers[1].code,
      });
    }
    if (drivers[0]) {
      const teammate = drivers.find(
        (d) => d.team === drivers[0].team && d.code !== drivers[0].code
      );
      if (teammate) {
        list.push({
          id: 'teammates',
          label: `${drivers[0].team} Teammates (${drivers[0].code} vs ${teammate.code})`,
          a: drivers[0].code,
          b: teammate.code,
        });
      }
    }
    const topPool = drivers.slice(0, 8);
    let closestPair: [ComparisonDriver, ComparisonDriver] | null = null;
    let smallestGap = Infinity;
    for (let i = 0; i < topPool.length - 1; i++) {
      const diff = Math.abs(topPool[i].points - topPool[i + 1].points);
      if (diff < smallestGap) {
        smallestGap = diff;
        closestPair = [topPool[i], topPool[i + 1]];
      }
    }
    if (
      closestPair &&
      !(closestPair[0].code === drivers[0]?.code && closestPair[1].code === drivers[1]?.code)
    ) {
      list.push({
        id: 'closest',
        label: `Closest Fight (${closestPair[0].code} vs ${closestPair[1].code} · ${smallestGap} pts)`,
        a: closestPair[0].code,
        b: closestPair[1].code,
      });
    }
    return list;
  }, [drivers]);

  const computed = useMemo(() => {
    if (!left || !right) return null;

    const sprintAvailable = hasLocalSprints || apiSprintAvailable === true;

    const buildStats = (driver: ComparisonDriver): DriverComputedStats => {
      const entries = races.flatMap((race) => {
        const row = race.results.find((r) => r.code === driver.code);
        return row ? [{ round: race.round, race: race.name, row }] : [];
      });
      const classified = entries.filter((e) => e.row.pos != null);
      const positions = classified.map((e) => e.row.pos as number);

      let sprintPoints: number | null = null;
      let sprintWins: number | null = null;
      if (hasLocalSprints) {
        const sprintRows = races
          .flatMap((race) => race.sprint ?? [])
          .filter((row) => row.code === driver.code);
        sprintPoints = sprintRows.reduce((sum, row) => sum + row.points, 0);
        sprintWins = sprintRows.filter((row) => row.pos === 1).length;
      } else if (apiSprintAvailable) {
        const sprintRows = apiSprintRaces
          .flatMap((race) => race.SprintResults ?? [])
          .filter((row) => (row.Driver?.code ?? '').toUpperCase() === driver.code.toUpperCase());
        sprintPoints = sprintRows.reduce((sum, row) => sum + (Number(row.points) || 0), 0);
        sprintWins = sprintRows.filter((row) => Number(row.position) === 1).length;
      } else if (driver.sprintPoints != null) {
        sprintPoints = driver.sprintPoints;
      }

      return {
        wins: entries.filter((e) => e.row.pos === 1).length,
        podiums: entries.filter((e) => e.row.pos != null && e.row.pos <= 3).length,
        top10: entries.filter((e) => e.row.pos != null && e.row.pos <= 10).length,
        bestFinish: positions.length > 0 ? Math.min(...positions) : null,
        averageFinish: positions.length
          ? positions.reduce((sum, p) => sum + p, 0) / positions.length
          : null,
        dnfs: entries.filter(
          (e) =>
            e.row.status !== 'Finished' &&
            e.row.status !== 'Finished (reported)' &&
            e.row.status !== 'DNS' &&
            e.row.pos == null
        ).length,
        gpPoints: entries.reduce((sum, e) => sum + (e.row.points ?? 0), 0),
        sprintPoints,
        sprintWins,
        recent5: entries.slice(-5).map((e) => ({
          round: e.round,
          race: e.race,
          pos: e.row.pos,
          status: e.row.status,
          points: e.row.points ?? 0,
        })),
      };
    };

    // Grand Prix race head-to-head
    let leftRaceH2H = 0;
    let rightRaceH2H = 0;
    let sharedRaces = 0;
    const recentCompare: Array<{
      round: number;
      race: string;
      leftPos: number | null;
      leftStatus: string;
      rightPos: number | null;
      rightStatus: string;
      winner: 'left' | 'right' | 'tie';
    }> = [];

    for (const race of races) {
      const a = race.results.find((r) => r.code === left.code);
      const b = race.results.find((r) => r.code === right.code);
      if (!a || !b || a.status === 'DNS' || b.status === 'DNS') continue;
      const ra = a.pos ?? UNCLASSIFIED_RANK;
      const rb = b.pos ?? UNCLASSIFIED_RANK;
      if (ra === UNCLASSIFIED_RANK && rb === UNCLASSIFIED_RANK) continue;
      sharedRaces += 1;
      if (ra < rb) leftRaceH2H += 1;
      else if (rb < ra) rightRaceH2H += 1;

      recentCompare.push({
        round: race.round,
        race: race.name,
        leftPos: a.pos,
        leftStatus: a.status,
        rightPos: b.pos,
        rightStatus: b.status,
        winner: ra < rb ? 'left' : rb < ra ? 'right' : 'tie',
      });
    }

    // Qualifying head-to-head
    const qualifyingRows = qualifyingRaces.map((r) => r.QualifyingResults ?? []);
    const extractQualiPositions = (code: string) =>
      qualifyingRows.flatMap((race) => {
        const entry = race.find(
          (row) => (row.Driver?.code ?? '').toUpperCase() === code.toUpperCase()
        );
        const pos = Number(entry?.position);
        return Number.isFinite(pos) && pos > 0 ? [pos] : [];
      });

    const leftQualiPositions = extractQualiPositions(left.code);
    const rightQualiPositions = extractQualiPositions(right.code);
    let leftQualiH2H = 0;
    let rightQualiH2H = 0;
    let qualifyingMeetings = 0;
    for (const race of qualifyingRows) {
      const a = Number(
        race.find((row) => (row.Driver?.code ?? '').toUpperCase() === left.code.toUpperCase())
          ?.position
      );
      const b = Number(
        race.find((row) => (row.Driver?.code ?? '').toUpperCase() === right.code.toUpperCase())
          ?.position
      );
      if (!Number.isFinite(a) || !Number.isFinite(b) || a < 1 || b < 1) continue;
      qualifyingMeetings += 1;
      if (a < b) leftQualiH2H += 1;
      if (b < a) rightQualiH2H += 1;
    }

    const leftQualiAvg = leftQualiPositions.length
      ? leftQualiPositions.reduce((s, p) => s + p, 0) / leftQualiPositions.length
      : null;
    const rightQualiAvg = rightQualiPositions.length
      ? rightQualiPositions.reduce((s, p) => s + p, 0) / rightQualiPositions.length
      : null;

    // Cumulative & per-round progression (GP + Sprint points)
    let leftCum = 0;
    let rightCum = 0;
    const chartData: ChartPoint[] = races.map((race) => {
      const leftGP = race.results.find((r) => r.code === left.code)?.points ?? 0;
      const rightGP = race.results.find((r) => r.code === right.code)?.points ?? 0;
      const leftSprint = (race.sprint ?? []).find((r) => r.code === left.code)?.points ?? 0;
      const rightSprint = (race.sprint ?? []).find((r) => r.code === right.code)?.points ?? 0;
      const leftRound = leftGP + leftSprint;
      const rightRound = rightGP + rightSprint;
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
      leftStats: buildStats(left),
      rightStats: buildStats(right),
      raceH2H: { left: leftRaceH2H, right: rightRaceH2H, total: sharedRaces },
      qualiH2H: {
        left: leftQualiH2H,
        right: rightQualiH2H,
        total: qualifyingMeetings,
        leftAvg: leftQualiAvg,
        rightAvg: rightQualiAvg,
      },
      sprintAvailable,
      recent5Comparison: recentCompare.slice(-5),
      chartData,
    };
  }, [left, right, races, qualifyingRaces, apiSprintRaces, apiSprintAvailable, hasLocalSprints]);

  const sameTeam = left?.team === right?.team;
  const leftColor = getTeamColor2026(left?.team);
  const rightColor = sameTeam ? '#F59E0B' : getTeamColor2026(right?.team);
  const leftTextColor = getTeamTextColor2026(left?.team);
  const rightTextColor = sameTeam ? '#FBBF24' : getTeamTextColor2026(right?.team);
  const pointsGap = left && right ? Math.abs(left.points - right.points) : 0;

  const drawShareCard = useCallback(
    async (canvas: HTMLCanvasElement) => {
      if (!left || !right || !computed) return;
      const siteUrl = typeof window !== 'undefined' ? window.location.host : 'f1-dashboard';
      const headshotList = (code: string) => [
        assetUrl(`headshots/${code.toLowerCase()}.webp`),
        assetUrl(`headshots/${code.toLowerCase()}.png`),
      ];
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
    [left, right, computed, season, leftColor, rightColor]
  );

  if (!left || !right || !computed) {
    return <p className="mt-6 text-sm text-gray-400">Driver data is unavailable.</p>;
  }

  const metrics: Array<{
    label: string;
    a: number | null;
    b: number | null;
    higherWins: boolean;
    prefix?: string;
    unit?: string;
  }> = [
    { label: 'Championship points', a: left.points, b: right.points, higherWins: true, unit: 'pts' },
    { label: 'Grand Prix wins', a: computed.leftStats.wins, b: computed.rightStats.wins, higherWins: true },
    { label: 'Podium finishes', a: computed.leftStats.podiums, b: computed.rightStats.podiums, higherWins: true },
    { label: 'Top-10 finishes', a: computed.leftStats.top10, b: computed.rightStats.top10, higherWins: true },
    { label: 'Best Grand Prix finish', a: computed.leftStats.bestFinish, b: computed.rightStats.bestFinish, higherWins: false, prefix: 'P' },
    { label: 'Average classified finish', a: computed.leftStats.averageFinish, b: computed.rightStats.averageFinish, higherWins: false, prefix: 'P' },
    { label: 'Sprint points', a: computed.leftStats.sprintPoints, b: computed.rightStats.sprintPoints, higherWins: true, unit: 'pts' },
    { label: 'Retirements (DNFs)', a: computed.leftStats.dnfs, b: computed.rightStats.dnfs, higherWins: false },
  ];

  const raceH2HLeftPct = computed.raceH2H.total
    ? (computed.raceH2H.left / computed.raceH2H.total) * 100
    : 50;
  const qualiH2HLeftPct = computed.qualiH2H.total
    ? (computed.qualiH2H.left / computed.qualiH2H.total) * 100
    : 50;

  return (
    <div className="mt-6 space-y-5">
      {/* Quick Matchup Presets & Share Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {presets.length > 0 && (
            <>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-400">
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
                      'min-h-9 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap',
                      active
                        ? 'border-f1-red/70 bg-f1-red/15 text-white'
                        : 'border-white/10 bg-white/[0.03] text-gray-300 hover:border-white/25 hover:bg-white/[0.07] hover:text-white'
                    )}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={copyShareLink}
            className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-gray-700 bg-surface px-3 text-xs font-semibold text-gray-200 transition-colors hover:border-gray-500 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red whitespace-nowrap"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
            {copied ? 'Link Copied' : 'Copy Share Link'}
          </button>
          <button
            type="button"
            onClick={() => setShareOpen(true)}
            className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-yellow-300/40 bg-yellow-300/10 px-3 text-xs font-bold text-yellow-300 transition-colors hover:bg-yellow-300/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red whitespace-nowrap"
          >
            <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
            Export Comparison Card
          </button>
        </div>
      </div>

      {/* Driver Selector Face-Off Stage */}
      <div className="grid grid-cols-1 items-stretch gap-3 md:grid-cols-[1fr_auto_1fr] md:gap-4">
        {[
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
        ].map(({ driver, selected, setSelected, other, label, accent, textAccent, align }, idx) => (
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
                  className="mt-2 min-h-10 w-full min-w-0 rounded-lg border border-white/15 bg-gray-950/70 px-3 py-2 text-sm font-medium text-white focus:border-white/40 focus:outline-none"
                >
                  {drivers.map((option) => (
                    <option
                      key={option.code}
                      value={option.code}
                      disabled={option.code === other}
                    >
                      P{option.position} · {option.name} ({option.team})
                    </option>
                  ))}
                </select>

                <div
                  className={cn(
                    'mt-4 flex min-w-0 items-center gap-3.5',
                    align === 'right' && 'md:flex-row-reverse md:text-right'
                  )}
                >
                  <DriverAvatar code={driver.code} name={driver.name} team={driver.team} size={56} />
                  <div className="min-w-0 flex-1">
                    <p className="font-mono text-xs text-gray-400 tabular-nums">
                      {driver.driverNumber != null ? `#${driver.driverNumber} · ` : ''}
                      {driver.code}
                    </p>
                    <p className="truncate text-base font-black text-white sm:text-lg" title={driver.name}>
                      {driver.name}
                    </p>
                    <div
                      className={cn(
                        'mt-0.5 flex items-center gap-1.5 text-xs',
                        align === 'right' && 'md:justify-end'
                      )}
                    >
                      <TeamLogo team={driver.team} size={16} />
                      <span className="truncate font-semibold" style={{ color: textAccent }}>
                        {driver.team}
                      </span>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </React.Fragment>
        ))}
      </div>

      {/* Head-to-Head Summary Strip */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {/* Race H2H */}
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

        {/* Qualifying H2H */}
        <Card className="border-white/10 bg-white/[0.03]">
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-gray-400">
              <span className="inline-flex items-center gap-1.5 font-semibold text-gray-200">
                <Gauge className="h-3.5 w-3.5 text-sky-400" />
                Qualifying H2H
              </span>
              <span className="tabular-nums">
                {qualifyingAvailable
                  ? `${computed.qualiH2H.total} sessions`
                  : qualifyingAvailable === null
                    ? 'Loading...'
                    : 'Unavailable'}
              </span>
            </div>
            {qualifyingAvailable === true && computed.qualiH2H.total > 0 ? (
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
                <p className="mt-2 text-[11px] text-gray-500">
                  Lower grid position wins; ties do not count.
                </p>
              </>
            ) : (
              <p className="mt-4 text-xs text-gray-400">
                {qualifyingAvailable === null
                  ? 'Fetching qualifying classifications...'
                  : 'Qualifying data is unavailable for comparison.'}
              </p>
            )}
          </CardContent>
        </Card>

        {/* Sprint Summary */}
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
                  {computed.leftStats.sprintWins != null
                    ? `${computed.leftStats.sprintWins} sprint wins`
                    : 'Season sprint tally'}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs text-gray-400">{right.code}</p>
                <p className="font-f1 text-2xl font-black text-white">
                  {computed.rightStats.sprintPoints ?? '—'}{' '}
                  <span className="font-sans text-xs font-medium text-gray-400">pts</span>
                </p>
                <p className="text-[11px] text-gray-500">
                  {computed.rightStats.sprintWins != null
                    ? `${computed.rightStats.sprintWins} sprint wins`
                    : 'Season sprint tally'}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Metrics Matrix with Visual Tug-of-War Bars */}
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
                {left.code}
              </span>
              <span className="flex items-center gap-1.5 font-semibold text-gray-200">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: rightColor }} />
                {right.code}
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
                // Lower is better: invert shares when both are positive; handle 0 safely
                const invA = 1 / Math.max(a, 0.5);
                const invB = 1 / Math.max(b, 0.5);
                leftShare = (invA / (invA + invB)) * 100;
              }
            }

            const deltaText =
              delta == null || delta === 0
                ? 'Level'
                : `${aLeads ? left.code : right.code} ${higherWins ? '+' : '-'}${
                    Number.isInteger(delta) ? delta : delta.toFixed(1)
                  }${unit ? ` ${unit}` : ''}`;

            return (
              <div key={label} className="space-y-1.5 border-b border-white/[0.06] pb-3 last:border-0 last:pb-0">
                <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-baseline gap-2">
                  <div className="flex items-baseline gap-1.5">
                    <span
                      className={cn(
                        'font-mono text-base font-bold tabular-nums sm:text-lg',
                        aLeads ? 'text-white' : 'text-gray-400'
                      )}
                    >
                      {formatMetric(a, prefix)}
                    </span>
                    {aLeads && (
                      <span className="text-[11px] font-semibold text-emerald-400">▲</span>
                    )}
                  </div>

                  <div className="text-center">
                    <p className="text-xs font-medium text-gray-300">{label}</p>
                    <p className="text-[11px] text-gray-500 tabular-nums">{deltaText}</p>
                  </div>

                  <div className="flex items-baseline justify-end gap-1.5">
                    {bLeads && (
                      <span className="text-[11px] font-semibold text-emerald-400">▲</span>
                    )}
                    <span
                      className={cn(
                        'font-mono text-base font-bold tabular-nums sm:text-lg',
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

      {/* Recent 5 Races Momentum */}
      {computed.recent5Comparison.length > 0 && (
        <Card className="border-white/10 bg-white/[0.03]">
          <CardHeader className="pb-3">
            <CardTitle className="text-base text-white">Recent 5 Rounds Form</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
              {computed.recent5Comparison.map((item) => (
                <div
                  key={item.round}
                  className="rounded-xl border border-white/10 bg-white/[0.02] p-3"
                >
                  <p className="truncate text-[11px] font-semibold text-gray-400" title={item.race}>
                    R{item.round} · {item.race.replace(' Grand Prix', '')}
                  </p>
                  <div className="mt-2 space-y-1 text-xs tabular-nums">
                    <div className="flex items-center justify-between">
                      <span className="text-gray-300">{left.code}</span>
                      <span
                        className={cn(
                          'font-mono font-bold',
                          item.winner === 'left' ? 'text-emerald-400' : 'text-gray-400'
                        )}
                      >
                        {formatFinishBadge(item.leftPos, item.leftStatus)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-gray-300">{right.code}</span>
                      <span
                        className={cn(
                          'font-mono font-bold',
                          item.winner === 'right' ? 'text-emerald-400' : 'text-gray-400'
                        )}
                      >
                        {formatFinishBadge(item.rightPos, item.rightStatus)}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Points Progression Chart */}
      <Card className="border-white/10 bg-white/[0.03]">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base text-white">
                {chartMode === 'cumulative'
                  ? 'Cumulative championship points'
                  : 'Round-by-round points scored'}
              </CardTitle>
            </div>
            <div className="inline-flex rounded-lg border border-white/10 bg-gray-950/60 p-1">
              {[
                { id: 'cumulative' as const, label: 'Cumulative' },
                { id: 'round' as const, label: 'Per Round' },
              ].map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setChartMode(option.id)}
                  className={cn(
                    'min-h-8 rounded-md px-3 py-1 text-xs font-semibold transition-colors',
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
        <CardContent className="min-w-0">
          <div className="h-72 w-full min-w-0" role="img" aria-label={`Points progression chart comparing ${left.name} and ${right.name}`}>
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              {chartMode === 'cumulative' ? (
                <LineChart data={computed.chartData} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke="rgba(255,255,255,0.08)" strokeDasharray="4 4" vertical={false} />
                  <XAxis
                    dataKey="round"
                    ticks={buildRoundAxisTicks(computed.chartData.map((p) => p.round))}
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
                      <ComparisonTooltip
                        leftName={left.code}
                        rightName={right.code}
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
                    strokeDasharray={sameTeam ? '6 4' : undefined}
                    dot={false}
                    activeDot={{ r: 5, stroke: '#fff', strokeWidth: 1.5 }}
                  />
                </LineChart>
              ) : (
                <BarChart data={computed.chartData} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke="rgba(255,255,255,0.08)" strokeDasharray="4 4" vertical={false} />
                  <XAxis
                    dataKey="round"
                    ticks={buildRoundAxisTicks(computed.chartData.map((p) => p.round))}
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
                      <ComparisonTooltip
                        leftName={left.code}
                        rightName={right.code}
                        mode="round"
                      />
                    }
                  />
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
