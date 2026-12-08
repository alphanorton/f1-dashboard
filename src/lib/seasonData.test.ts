import {
  DEFAULT_SEASON,
  isSupportedSeason,
  normalizeJolpicaCalendar,
  normalizeJolpicaFastestLaps,
  normalizeJolpicaResults,
  normalizeJolpicaStandings,
  normalizeTeamName,
  parseLapTimeSeconds,
  parseSeasonParam,
  type JolpicaConstructorStanding,
  type JolpicaDriverStanding,
  type JolpicaRaceWithResults,
} from './jolpicaNormalize.ts';

declare const process: { exit(code: number): void };
const tests: Array<[string, () => void]> = [];
const test = (name: string, fn: () => void) => tests.push([name, fn]);
const eq = (actual: unknown, expected: unknown, msg = '') => {
  if (actual !== expected) {
    throw new Error(`${msg ? `${msg}: ` : ''}expected ${String(expected)}, got ${String(actual)}`);
  }
};

test('isSupportedSeason and parseSeasonParam validate 2020-2026 seasons', () => {
  eq(DEFAULT_SEASON, 2026);
  eq(isSupportedSeason(2026), true);
  eq(isSupportedSeason(2020), true);
  eq(isSupportedSeason(2019), false);
  eq(parseSeasonParam('2023'), 2023);
  eq(parseSeasonParam('2020'), 2020);
  eq(parseSeasonParam('1999'), 2026);
  eq(parseSeasonParam(null), 2026);
});

test('normalizeTeamName aligns Ergast historical names with dashboard palette keys', () => {
  eq(normalizeTeamName('Red Bull'), 'Red Bull Racing');
  eq(normalizeTeamName('Alpine F1 Team'), 'Alpine');
  eq(normalizeTeamName('Haas F1 Team'), 'Haas');
  eq(normalizeTeamName('RB F1 Team'), 'Racing Bulls');
  eq(normalizeTeamName('Mercedes'), 'Mercedes');
  eq(normalizeTeamName(null), 'Unknown');
});

test('parseLapTimeSeconds converts m:ss.sss and numeric strings safely', () => {
  eq(parseLapTimeSeconds('1:30.456'), 90.456);
  eq(parseLapTimeSeconds('1:05.1'), 65.1);
  eq(parseLapTimeSeconds('78.234'), 78.234);
  eq(parseLapTimeSeconds(''), null);
  eq(parseLapTimeSeconds(undefined), null);
});

const SAMPLE_RESULTS: JolpicaRaceWithResults[] = [
  {
    season: '2021',
    round: '1',
    raceName: 'Bahrain Grand Prix',
    date: '2021-03-28',
    Circuit: {
      circuitId: 'bahrain',
      circuitName: 'Bahrain International Circuit',
      Location: { lat: '26.0325', long: '50.5106', locality: 'Sakhir', country: 'Bahrain' },
    },
    Results: [
      {
        number: '44',
        position: '1',
        positionText: '1',
        points: '25',
        Driver: { driverId: 'hamilton', code: 'HAM', givenName: 'Lewis', familyName: 'Hamilton' },
        Constructor: { constructorId: 'mercedes', name: 'Mercedes' },
        grid: '2',
        laps: '56',
        status: 'Finished',
        Time: { time: '1:32:03.897' },
        FastestLap: { rank: '1', lap: '44', Time: { time: '1:32.090' }, AverageSpeed: { speed: '211.4' } },
      },
      {
        number: '33',
        position: '2',
        positionText: '2',
        points: '18',
        Driver: { driverId: 'verstappen', code: 'VER', givenName: 'Max', familyName: 'Verstappen' },
        Constructor: { constructorId: 'red_bull', name: 'Red Bull' },
        grid: '1',
        laps: '56',
        status: 'Finished',
        Time: { time: '+0.745' },
      },
      {
        number: '14',
        position: '19',
        positionText: 'R',
        points: '0',
        Driver: { driverId: 'alonso', code: 'ALO', givenName: 'Fernando', familyName: 'Alonso' },
        Constructor: { constructorId: 'alpine', name: 'Alpine F1 Team' },
        grid: '9',
        laps: '32',
        status: 'Brakes',
      },
    ],
  },
];

const SAMPLE_SPRINTS: JolpicaRaceWithResults[] = [
  {
    season: '2021',
    round: '1',
    raceName: 'Bahrain Grand Prix',
    date: '2021-03-27',
    Circuit: SAMPLE_RESULTS[0].Circuit,
    SprintResults: [
      {
        number: '33',
        position: '1',
        positionText: '1',
        points: '3',
        Driver: { driverId: 'verstappen', code: 'VER', givenName: 'Max', familyName: 'Verstappen' },
        Constructor: { constructorId: 'red_bull', name: 'Red Bull' },
        grid: '1',
        laps: '17',
        status: 'Finished',
      },
    ],
  },
];

test('normalizeJolpicaResults parses results, DNFs, team names, and sprint results', () => {
  const res = normalizeJolpicaResults(2021, SAMPLE_RESULTS, SAMPLE_SPRINTS);
  eq(res.season, 2021);
  eq(res.asOfRound, 1);
  const r1 = res.races['1'];
  eq(r1.results.length, 3);
  eq(r1.results[1].team, 'Red Bull Racing');
  eq(r1.results[2].status, 'DNF');
  eq(r1.results[2].pos, null);
  eq(r1.sprint?.length, 1);
  eq(r1.sprint?.[0].points, 3);
});

test('normalizeJolpicaCalendar builds winner, podium, and completed status', () => {
  const res = normalizeJolpicaResults(2021, SAMPLE_RESULTS, SAMPLE_SPRINTS);
  const cal = normalizeJolpicaCalendar(2021, SAMPLE_RESULTS, res);
  eq(cal.totalRounds, 1);
  eq(cal.races[0].status, 'completed');
  eq(cal.races[0].winner, 'Lewis Hamilton (Mercedes)');
  eq(cal.races[0].podium?.length, 2);
  eq(cal.races[0].isSprint, true);
});

test('normalizeJolpicaStandings computes driver/constructor podiums and gaps', () => {
  const res = normalizeJolpicaResults(2021, SAMPLE_RESULTS, SAMPLE_SPRINTS);
  const cal = normalizeJolpicaCalendar(2021, SAMPLE_RESULTS, res);
  const ds: JolpicaDriverStanding[] = [
    {
      position: '1',
      positionText: '1',
      points: '25',
      wins: '1',
      Driver: { driverId: 'hamilton', code: 'HAM', permanentNumber: '44', givenName: 'Lewis', familyName: 'Hamilton', nationality: 'British' },
      Constructors: [{ constructorId: 'mercedes', name: 'Mercedes' }],
    },
    {
      position: '2',
      positionText: '2',
      points: '21',
      wins: '0',
      Driver: { driverId: 'verstappen', code: 'VER', permanentNumber: '33', givenName: 'Max', familyName: 'Verstappen', nationality: 'Dutch' },
      Constructors: [
        { constructorId: 'alphatauri', name: 'AlphaTauri' },
        { constructorId: 'red_bull', name: 'Red Bull' },
      ],
    },
  ];
  const cs: JolpicaConstructorStanding[] = [
    { position: '1', positionText: '1', points: '25', wins: '1', Constructor: { constructorId: 'mercedes', name: 'Mercedes' } },
    { position: '2', positionText: '2', points: '21', wins: '0', Constructor: { constructorId: 'red_bull', name: 'Red Bull' } },
  ];

  const st = normalizeJolpicaStandings(2021, ds, cs, cal, res);
  eq(st.drivers[0].gap, 0);
  eq(st.drivers[1].gap, 4);
  eq(st.drivers[1].team, 'Red Bull Racing', 'uses latest constructor after mid-season swap');
  eq(st.drivers[1].sprintPoints, 3);
  eq(st.constructors[1].shortName, 'Red Bull Racing');
  eq(st.constructors[0].podiums, 1);
});

test('normalizeJolpicaFastestLaps extracts rank-1 fastest lap and parses seconds', () => {
  const fl = normalizeJolpicaFastestLaps(2021, SAMPLE_RESULTS, null, () => 'bahrain');
  eq(fl.races.length, 1);
  eq(fl.races[0].driver_code, 'HAM');
  eq(fl.races[0].lap_time, 92.09);
  eq(fl.races[0].average_speed_kph, 211.4);
  eq(fl.races[0].circuit, 'bahrain');
  eq(fl.races[0].verified, true);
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
