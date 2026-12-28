import type { ResultsFile } from '../../lib/teammates.ts';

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

export interface QualifyingApiRace {
  round?: string;
  raceName?: string;
  QualifyingResults?: Array<{
    position?: string;
    Driver?: { code?: string; driverId?: string };
    Constructor?: { name?: string };
    Q1?: string;
    Q2?: string;
    Q3?: string;
  }>;
}

export interface SprintApiRace {
  SprintResults?: Array<{
    position?: string;
    points?: string;
    Driver?: { code?: string };
  }>;
}

export interface DriverComputedStats {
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

export interface ChartPoint {
  round: number;
  race: string;
  leftCum: number;
  rightCum: number;
  leftRound: number;
  rightRound: number;
}

export interface MatchupPreset {
  id: string;
  label: string;
  a: string;
  b: string;
}

export interface RecentCompareRow {
  round: number;
  race: string;
  leftPos: number | null;
  leftStatus: string;
  rightPos: number | null;
  rightStatus: string;
  winner: 'left' | 'right' | 'tie';
}

export interface ComparisonResult {
  leftStats: DriverComputedStats;
  rightStats: DriverComputedStats;
  raceH2H: { left: number; right: number; total: number };
  qualiH2H: {
    left: number;
    right: number;
    total: number;
    leftAvg: number | null;
    rightAvg: number | null;
  };
  sprintAvailable: boolean;
  recent5Comparison: RecentCompareRow[];
  chartData: ChartPoint[];
}

export interface MetricRow {
  label: string;
  a: number | null;
  b: number | null;
  higherWins: boolean;
  prefix?: string;
  unit?: string;
}

const UNCLASSIFIED_RANK = 999;

export function formatMetric(value: number | null, prefix = ''): string {
  if (value == null) return 'N/A';
  if (Number.isInteger(value)) return `${prefix}${value}`;
  return `${prefix}${value.toFixed(1)}`;
}

export function formatFinishBadge(pos: number | null, status: string): string {
  if (pos != null) return `P${pos}`;
  if (status === 'DNS') return 'DNS';
  if (status === 'DSQ') return 'DSQ';
  return 'DNF';
}

export function buildMatchupPresets(drivers: ComparisonDriver[]): MatchupPreset[] {
  const list: MatchupPreset[] = [];
  if (drivers.length >= 2) {
    list.push({
      id: 'title',
      label: `Title Rivals (${drivers[0].code} vs ${drivers[1].code})`,
      a: drivers[0].code,
      b: drivers[1].code,
    });
  }
  if (drivers[0]) {
    const teammate = drivers.find((d) => d.team === drivers[0].team && d.code !== drivers[0].code);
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
  if (closestPair && !(closestPair[0].code === drivers[0]?.code && closestPair[1].code === drivers[1]?.code)) {
    list.push({
      id: 'closest',
      label: `Closest Fight (${closestPair[0].code} vs ${closestPair[1].code} · ${smallestGap} pts)`,
      a: closestPair[0].code,
      b: closestPair[1].code,
    });
  }
  return list;
}

export function buildDriverComparisonData({
  left,
  right,
  races,
  qualifyingRaces,
  apiSprintRaces,
  apiSprintAvailable,
  hasLocalSprints,
}: {
  left: ComparisonDriver;
  right: ComparisonDriver;
  races: Array<ResultsFile['races'][string]>;
  qualifyingRaces: QualifyingApiRace[];
  apiSprintRaces: SprintApiRace[];
  apiSprintAvailable: boolean | null;
  hasLocalSprints: boolean;
}): ComparisonResult {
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
          e.row.pos == null,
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

  let leftRaceH2H = 0;
  let rightRaceH2H = 0;
  let sharedRaces = 0;
  const recentCompare: RecentCompareRow[] = [];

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

  // Qualifying H2H rules (Grand Prix qualifying only; sprint
  // qualifying/shootout sessions are not in this data and never counted):
  // - A session counts only when BOTH drivers have a published
  //   classification position in it. A driver who did not enter the session
  //   (absent from the classification, e.g. withdrew after a practice crash)
  //   makes the session not count for the pair, so part-season teammates are
  //   compared over shared sessions only. The averages below are likewise
  //   over shared sessions, not each driver's whole season.
  // - No-time entries keep their published position and count: a driver who
  //   crashed or did not run is classified last, and one whole session
  //   (Miami 2025) has positions but no times in the source data. Excluding
  //   no-time rows would silently drop real sessions.
  // - Disqualified drivers stay in the source classification at their
  //   on-track position, duplicating it. Equal positions are a shared
  //   session with no H2H winner (a tie), never an invented order.
  const qualifyingRows = qualifyingRaces.map((r) => r.QualifyingResults ?? []);
  let leftQualiH2H = 0;
  let rightQualiH2H = 0;
  let qualifyingMeetings = 0;
  let leftSharedPositionSum = 0;
  let rightSharedPositionSum = 0;
  for (const race of qualifyingRows) {
    const a = Number(race.find((row) => (row.Driver?.code ?? '').toUpperCase() === left.code.toUpperCase())?.position);
    const b = Number(race.find((row) => (row.Driver?.code ?? '').toUpperCase() === right.code.toUpperCase())?.position);
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < 1) continue;
    qualifyingMeetings += 1;
    leftSharedPositionSum += a;
    rightSharedPositionSum += b;
    if (a < b) leftQualiH2H += 1;
    if (b < a) rightQualiH2H += 1;
  }

  const leftQualiAvg = qualifyingMeetings ? leftSharedPositionSum / qualifyingMeetings : null;
  const rightQualiAvg = qualifyingMeetings ? rightSharedPositionSum / qualifyingMeetings : null;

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
}

export function buildComparisonMetrics(
  left: ComparisonDriver,
  right: ComparisonDriver,
  computed: ComparisonResult,
): MetricRow[] {
  return [
    { label: 'Championship points', a: left.points, b: right.points, higherWins: true, unit: 'pts' },
    { label: 'Grand Prix wins', a: computed.leftStats.wins, b: computed.rightStats.wins, higherWins: true },
    { label: 'Podium finishes', a: computed.leftStats.podiums, b: computed.rightStats.podiums, higherWins: true },
    { label: 'Top-10 finishes', a: computed.leftStats.top10, b: computed.rightStats.top10, higherWins: true },
    { label: 'Best Grand Prix finish', a: computed.leftStats.bestFinish, b: computed.rightStats.bestFinish, higherWins: false, prefix: 'P' },
    { label: 'Average classified finish', a: computed.leftStats.averageFinish, b: computed.rightStats.averageFinish, higherWins: false, prefix: 'P' },
    { label: 'Sprint points', a: computed.leftStats.sprintPoints, b: computed.rightStats.sprintPoints, higherWins: true, unit: 'pts' },
    { label: 'Retirements (DNFs)', a: computed.leftStats.dnfs, b: computed.rightStats.dnfs, higherWins: false },
  ];
}
