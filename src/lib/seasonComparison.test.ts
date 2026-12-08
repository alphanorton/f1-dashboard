import type { SeasonBundle } from './jolpicaNormalize.ts';
import { buildSeasonComparisonTrajectory, computeSeasonSummary } from './seasonComparison.ts';

declare const process: { exit(code: number): void };
const tests: Array<[string, () => void]> = [];
const test = (name: string, fn: () => void) => tests.push([name, fn]);
const eq = (actual: unknown, expected: unknown, msg = '') => {
  if (actual !== expected) {
    throw new Error(`${msg ? `${msg}: ` : ''}expected ${String(expected)}, got ${String(actual)}`);
  }
};

function makeBundle(season: number, p1Code: string, p2Code: string, p1Pts: number[], p2Pts: number[]): SeasonBundle {
  const races: SeasonBundle['results']['races'] = {};
  const calRaces: SeasonBundle['calendar']['races'] = [];
  let sum1 = 0;
  let sum2 = 0;

  p1Pts.forEach((pts, idx) => {
    const round = idx + 1;
    sum1 += pts;
    sum2 += p2Pts[idx] ?? 0;
    const winnerCode = pts >= (p2Pts[idx] ?? 0) ? p1Code : p2Code;
    const secondCode = winnerCode === p1Code ? p2Code : p1Code;
    races[String(round)] = {
      round,
      name: `Round ${round} GP`,
      date: `${season}-0${Math.min(9, round)}-01`,
      circuit: 'Test Circuit',
      results: [
        { pos: 1, driver: winnerCode, code: winnerCode, team: winnerCode === p1Code ? 'Mercedes' : 'Red Bull Racing', points: Math.max(pts, p2Pts[idx] ?? 0), status: 'Finished' },
        { pos: 2, driver: secondCode, code: secondCode, team: secondCode === p1Code ? 'Mercedes' : 'Red Bull Racing', points: Math.min(pts, p2Pts[idx] ?? 0), status: 'Finished' },
      ],
    };
    calRaces.push({
      round,
      name: `Round ${round} GP`,
      circuit: 'Test Circuit',
      locality: 'City',
      country: 'Country',
      flag: '🏁',
      date: `${season}-0${Math.min(9, round)}-01`,
      weekendDates: '01 - 03',
      isSprint: round === 2,
      status: 'completed',
    });
  });

  return {
    season,
    calendar: { season, source: 'test', asOfDate: `${season}-12-01`, totalRounds: calRaces.length, races: calRaces },
    standings: {
      season,
      asOfRound: calRaces.length,
      asOfRace: `Round ${calRaces.length} GP`,
      lastUpdated: `${season}-12-01`,
      remainingRaces: 0,
      drivers: [
        { position: 1, driverNumber: 1, code: p1Code, name: `${p1Code} Driver`, nationality: 'Test', team: 'Mercedes', points: sum1, wins: null, podiums: null, gap: 0 },
        { position: 2, driverNumber: 2, code: p2Code, name: `${p2Code} Driver`, nationality: 'Test', team: 'Red Bull Racing', points: sum2, wins: null, podiums: null, gap: sum1 - sum2 },
      ],
      constructors: [
        { position: 1, name: 'Mercedes', shortName: 'Mercedes', carName: null, engine: null, powerUnit: null, drivers: [p1Code], points: sum1, wins: null, podiums: null, gap: 0, updates: [] },
        { position: 2, name: 'Red Bull Racing', shortName: 'Red Bull Racing', carName: null, engine: null, powerUnit: null, drivers: [p2Code], points: sum2, wins: null, podiums: null, gap: sum1 - sum2, updates: [] },
      ],
    },
    results: { season, asOfRound: calRaces.length, asOfDate: `${season}-12-01`, source: 'test', pointsSystem: '25-18', races },
    fastestLaps: { season, source: 'test', asOfDate: `${season}-12-01`, races: [], needs_review: [] },
  };
}

const b2026 = makeBundle(2026, 'ANT', 'RUS', [25, 25, 18], [18, 18, 25]);
const b2021 = makeBundle(2021, 'VER', 'HAM', [25, 18, 25, 25], [18, 25, 18, 18]);

test('computeSeasonSummary calculates margins, parity, and points per race accurately', () => {
  const sum = computeSeasonSummary(b2026);
  eq(sum.season, 2026);
  eq(sum.driverCode, 'ANT');
  eq(sum.driverPoints, 68);
  eq(sum.runnerUpCode, 'RUS');
  eq(sum.driverMargin, 7);
  eq(sum.totalRounds, 3);
  eq(sum.sprintRounds, 1);
  eq(sum.distinctWinners, 2);
  eq(sum.distinctWinningTeams, 2);
  eq(sum.pointsPerRace, 22.7);
});

test('buildSeasonComparisonTrajectory aligns seasons across 0%-100% progress buckets', () => {
  const traj = buildSeasonComparisonTrajectory(b2026, b2021);
  eq(traj.length, 21);
  eq(traj[0].progressPct, 0);
  eq(traj[0].aP1, 25);
  eq(traj[0].bP1, 25);
  eq(traj[20].progressPct, 100);
  eq(traj[20].aRound, 3);
  eq(traj[20].bRound, 4);
  eq(traj[20].aP1, 68);
  eq(traj[20].bP1, 93);
  eq(traj[20].aGap, 7);
  eq(traj[20].bGap, 14);
});

let failed = 0;
for (const [name, fn] of tests) {
  try {
    fn();
  } catch (err) {
    failed += 1;
    console.log(`FAIL ${name}: ${(err as Error).message}`);
  }
}
console.log(failed === 0 ? `ok ${tests.length} passed` : `FAIL ${failed} failed`);
if (failed > 0) process.exit(1);
