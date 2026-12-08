import type { SeasonBundle } from './jolpicaNormalize.ts';
import { weekendPoints } from './weekendPoints.ts';
import { getTeamColor2026 } from './teamColors.ts';

export interface SeasonChampionSummary {
  season: number;
  driverName: string;
  driverCode: string;
  driverTeam: string;
  driverColor: string;
  driverPoints: number;
  runnerUpName: string;
  runnerUpCode: string;
  runnerUpTeam: string;
  runnerUpColor: string;
  runnerUpPoints: number;
  driverMargin: number;
  driverWins: number;
  driverPodiums: number;
  pointsPerRace: number;
  constructorChampion: string;
  constructorColor: string;
  constructorPoints: number;
  constructorMargin: number;
  totalRounds: number;
  sprintRounds: number;
  distinctWinners: number;
  distinctWinningTeams: number;
}

export interface SeasonTrajectoryPoint {
  progressPct: number;
  aRound: number;
  aRace: string;
  aP1: number;
  aP2: number;
  aGap: number;
  bRound: number;
  bRace: string;
  bP1: number;
  bP2: number;
  bGap: number;
}

interface RoundSnapshot {
  round: number;
  race: string;
  pct: number;
  p1: number;
  p2: number;
  gap: number;
}

function buildRoundSnapshots(bundle: SeasonBundle, p1Code: string, p2Code: string): RoundSnapshot[] {
  const blocks = Object.values(bundle.results.races)
    .filter((b) => Array.isArray(b.results) && b.results.length > 0)
    .sort((a, b) => a.round - b.round);

  if (blocks.length === 0) return [];

  let p1Running = 0;
  let p2Running = 0;
  const total = blocks.length;

  return blocks.map((block, index) => {
    p1Running += weekendPoints(block, p1Code);
    p2Running += weekendPoints(block, p2Code);
    const pct = total === 1 ? 100 : Math.round((index / (total - 1)) * 100);
    return {
      round: block.round,
      race: block.name,
      pct,
      p1: p1Running,
      p2: p2Running,
      gap: p1Running - p2Running,
    };
  });
}

function sampleAtPct(snapshots: RoundSnapshot[], targetPct: number): RoundSnapshot | null {
  if (snapshots.length === 0) return null;
  let closest = snapshots[0];
  let bestDiff = Math.abs(snapshots[0].pct - targetPct);
  for (const snap of snapshots) {
    const diff = Math.abs(snap.pct - targetPct);
    if (diff <= bestDiff) {
      bestDiff = diff;
      closest = snap;
    }
  }
  return closest;
}

export function computeSeasonSummary(bundle: SeasonBundle): SeasonChampionSummary {
  const drivers = bundle.standings.drivers;
  const constructors = bundle.standings.constructors;
  const p1 = drivers[0];
  const p2 = drivers[1];
  const c1 = constructors[0];
  const c2 = constructors[1];

  const blocks = Object.values(bundle.results.races)
    .filter((b) => Array.isArray(b.results) && b.results.length > 0)
    .sort((a, b) => a.round - b.round);

  const winners = new Set<string>();
  const winningTeams = new Set<string>();
  let p1Wins = 0;
  let p1Podiums = 0;

  for (const block of blocks) {
    for (const r of block.results) {
      if (r.pos === 1) {
        winners.add(r.code);
        winningTeams.add(r.team);
      }
      if (p1 && r.code === p1.code) {
        if (r.pos === 1) p1Wins += 1;
        if (r.pos != null && r.pos <= 3 && r.status !== 'DNF') p1Podiums += 1;
      }
    }
  }

  const completedRounds = blocks.length || bundle.calendar.races.filter((r) => r.status === 'completed').length || 1;
  const sprintRounds = bundle.calendar.races.filter((r) => r.isSprint && r.status !== 'cancelled').length;

  const driverPoints = p1?.points ?? 0;
  const runnerUpPoints = p2?.points ?? 0;
  const constructorPoints = c1?.points ?? 0;
  const secondConstructorPoints = c2?.points ?? 0;

  return {
    season: bundle.season,
    driverName: p1?.name ?? 'TBD',
    driverCode: p1?.code ?? 'TBD',
    driverTeam: p1?.team ?? 'Unknown',
    driverColor: getTeamColor2026(p1?.team),
    driverPoints,
    runnerUpName: p2?.name ?? 'TBD',
    runnerUpCode: p2?.code ?? 'TBD',
    runnerUpTeam: p2?.team ?? 'Unknown',
    runnerUpColor: getTeamColor2026(p2?.team),
    runnerUpPoints,
    driverMargin: Math.max(0, Number((driverPoints - runnerUpPoints).toFixed(1))),
    driverWins: p1?.wins ?? p1Wins,
    driverPodiums: p1?.podiums ?? p1Podiums,
    pointsPerRace: Number((driverPoints / completedRounds).toFixed(1)),
    constructorChampion: c1?.shortName || c1?.name || 'TBD',
    constructorColor: getTeamColor2026(c1?.shortName || c1?.name),
    constructorPoints,
    constructorMargin: Math.max(0, Number((constructorPoints - secondConstructorPoints).toFixed(1))),
    totalRounds: completedRounds,
    sprintRounds,
    distinctWinners: winners.size,
    distinctWinningTeams: winningTeams.size,
  };
}

export function buildSeasonComparisonTrajectory(
  bundleA: SeasonBundle,
  bundleB: SeasonBundle,
): SeasonTrajectoryPoint[] {
  const aP1 = bundleA.standings.drivers[0]?.code ?? '';
  const aP2 = bundleA.standings.drivers[1]?.code ?? '';
  const bP1 = bundleB.standings.drivers[0]?.code ?? '';
  const bP2 = bundleB.standings.drivers[1]?.code ?? '';

  const snapsA = buildRoundSnapshots(bundleA, aP1, aP2);
  const snapsB = buildRoundSnapshots(bundleB, bP1, bP2);
  if (snapsA.length === 0 || snapsB.length === 0) return [];

  const checkpoints = Array.from({ length: 21 }, (_, i) => i * 5);
  return checkpoints.map((pct) => {
    const a = sampleAtPct(snapsA, pct)!;
    const b = sampleAtPct(snapsB, pct)!;
    return {
      progressPct: pct,
      aRound: a.round,
      aRace: a.race,
      aP1: a.p1,
      aP2: a.p2,
      aGap: a.gap,
      bRound: b.round,
      bRace: b.race,
      bP1: b.p1,
      bP2: b.p2,
      bGap: b.gap,
    };
  });
}
