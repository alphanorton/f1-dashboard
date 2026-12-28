import { describe, expect, it } from 'vitest';
import type { SeasonBundle } from '@/lib/seasonData';
import type { QualifyingRace } from '@/lib/snapshotQualifying';
import {
  aggregateDriverCareerTotals,
  aggregateDriverSeasonStats,
  aggregateTeamCareerTotals,
  aggregateTeamSeasonStats,
  buildDriverProfilePath,
  buildDriverRoundProgression,
  buildTeamProfilePath,
  driverMatchesId,
  findTeammateCode,
  formatTeamDisplayName,
  formatTeamDriverPointsLabel,
  getDriverRecentResults,
  getTeamRecentResults,
  normalizeDriverId,
  normalizeTeamId,
  resolveDriverCodeInBundle,
  teamMatchesId,
} from './profiles';

function makeBundle(season: number, completed = true): SeasonBundle {
  return {
    season,
    calendar: {
      season,
      source: 'test',
      asOfDate: `${season}-12-01`,
      totalRounds: 2,
      races: [
        {
          round: 1,
          name: 'Bahrain Grand Prix',
          circuit: 'Bahrain International Circuit',
          locality: 'Sakhir',
          country: 'Bahrain',
          flag: '',
          date: `${season}-03-05`,
          weekendDates: '03 - 05 Mar',
          isSprint: false,
          status: 'completed',
        },
        {
          round: 2,
          name: 'Saudi Arabian Grand Prix',
          circuit: 'Jeddah Corniche Circuit',
          locality: 'Jeddah',
          country: 'Saudi Arabia',
          flag: '',
          date: `${season}-03-19`,
          weekendDates: '17 - 19 Mar',
          isSprint: true,
          status: completed ? 'completed' : 'upcoming',
        },
      ],
    },
    standings: {
      season,
      asOfRound: completed ? 2 : 1,
      asOfRace: completed ? 'Saudi Arabian Grand Prix' : 'Bahrain Grand Prix',
      lastUpdated: `${season}-03-19`,
      remainingRaces: completed ? 0 : 1,
      drivers: [
        {
          position: 1,
          driverNumber: 3,
          code: 'VER',
          name: 'Max Verstappen',
          nationality: 'Dutch',
          team: 'Red Bull Racing',
          points: 51,
          wins: 2,
          podiums: 2,
          gap: 0,
          sprintPoints: 8,
        },
        {
          position: 2,
          driverNumber: 11,
          code: 'PER',
          name: 'Sergio Pérez',
          nationality: 'Mexican',
          team: 'Red Bull Racing',
          points: 30,
          wins: 0,
          podiums: 2,
          gap: 21,
          sprintPoints: 7,
        },
        {
          position: 3,
          driverNumber: 16,
          code: 'LEC',
          name: 'Charles Leclerc',
          nationality: 'Monegasque',
          team: 'Ferrari',
          points: 15,
          wins: 0,
          podiums: 1,
          gap: 36,
          sprintPoints: 0,
        },
      ],
      constructors: [
        {
          position: 1,
          name: 'Oracle Red Bull Racing',
          shortName: 'Red Bull Racing',
          carName: 'RB20',
          engine: 'Honda RBPTH002',
          powerUnit: 'Honda RBPT',
          drivers: ['Max Verstappen', 'Sergio Pérez'],
          points: 81,
          wins: 2,
          podiums: 4,
          gap: 0,
          updates: ['New floor'],
        },
        {
          position: 2,
          name: 'Scuderia Ferrari',
          shortName: 'Ferrari',
          carName: 'SF-24',
          engine: 'Ferrari',
          powerUnit: 'Ferrari',
          drivers: ['Charles Leclerc'],
          points: 15,
          wins: 0,
          podiums: 1,
          gap: 66,
          updates: [],
        },
      ],
    },
    results: {
      season,
      asOfRound: 2,
      asOfDate: `${season}-03-19`,
      source: 'test',
      pointsSystem: '25-18-15-12-10-8-6-4-2-1',
      races: {
        1: {
          round: 1,
          name: 'Bahrain Grand Prix',
          date: `${season}-03-05`,
          circuit: 'Bahrain International Circuit',
          results: [
            { pos: 1, driver: 'Max Verstappen', code: 'VER', team: 'Red Bull Racing', points: 25, status: 'Finished' },
            { pos: 2, driver: 'Sergio Pérez', code: 'PER', team: 'Red Bull Racing', points: 18, status: 'Finished' },
            { pos: 3, driver: 'Charles Leclerc', code: 'LEC', team: 'Ferrari', points: 15, status: 'Finished' },
          ],
        },
        2: {
          round: 2,
          name: 'Saudi Arabian Grand Prix',
          date: `${season}-03-19`,
          circuit: 'Jeddah Corniche Circuit',
          results: [
            { pos: 1, driver: 'Max Verstappen', code: 'VER', team: 'Red Bull Racing', points: 25, status: 'Finished' },
            { pos: 2, driver: 'Sergio Pérez', code: 'PER', team: 'Red Bull Racing', points: 18, status: 'Finished' },
            { pos: null, driver: 'Charles Leclerc', code: 'LEC', team: 'Ferrari', points: 0, status: 'DNF' },
          ],
          sprint: [
            { pos: 1, driver: 'Max Verstappen', code: 'VER', team: 'Red Bull Racing', points: 8 },
            { pos: 2, driver: 'Sergio Pérez', code: 'PER', team: 'Red Bull Racing', points: 7 },
          ],
        },
      },
    },
    fastestLaps: {
      season,
      source: 'test',
      asOfDate: `${season}-03-19`,
      races: [
        {
          round: 1,
          grand_prix: 'Bahrain Grand Prix',
          circuit: 'bahrain',
          date: `${season}-03-05`,
          driver_name: 'Max Verstappen',
          driver_code: 'VER',
          team: 'Red Bull Racing',
          lap_number: 44,
          lap_time: 92.608,
          s1: null,
          s2: null,
          s3: null,
          source: 'test',
          verified: true,
        },
      ],
      needs_review: [],
    },
  };
}

const sampleQuali: QualifyingRace[] = [
  {
    round: '1',
    raceName: 'Bahrain Grand Prix',
    QualifyingResults: [
      { position: '1', Driver: { code: 'VER' }, Constructor: { name: 'Red Bull Racing' } },
      { position: '2', Driver: { code: 'LEC' }, Constructor: { name: 'Ferrari' } },
    ],
  },
  {
    round: '2',
    raceName: 'Saudi Arabian Grand Prix',
    QualifyingResults: [
      { position: '1', Driver: { code: 'LEC' }, Constructor: { name: 'Ferrari' } },
      { position: '2', Driver: { code: 'VER' }, Constructor: { name: 'Red Bull Racing' } },
    ],
  },
];

describe('profile routing helpers', () => {
  it('normalizes driver IDs and builds driver profile paths', () => {
    expect(normalizeDriverId(' VER ')).toBe('ver');
    expect(buildDriverProfilePath('VER', 2026)).toBe('/drivers/ver');
    expect(buildDriverProfilePath('NOR', 2024)).toBe('/drivers/nor?season=2024');
  });

  it('normalizes team IDs without merging distinct historical rebrands', () => {
    expect(normalizeTeamId('Oracle Red Bull Racing')).toBe('red_bull');
    expect(normalizeTeamId('Red Bull')).toBe('red_bull');
    expect(normalizeTeamId('Scuderia AlphaTauri')).toBe('alphatauri');
    expect(normalizeTeamId('Visa Cash App RB F1 Team')).toBe('racing_bulls');
    expect(normalizeTeamId('Stake F1 Team Kick Sauber')).toBe('sauber');
    expect(normalizeTeamId('Audi F1 Team')).toBe('audi');
    expect(normalizeTeamId('Alfa Romeo Racing')).toBe('alfa_romeo');

    expect(teamMatchesId('Oracle Red Bull Racing', 'red_bull')).toBe(true);
    expect(teamMatchesId('AlphaTauri', 'racing_bulls')).toBe(false);
    expect(teamMatchesId('Sauber', 'audi')).toBe(false);

    expect(buildTeamProfilePath('Red Bull Racing', 2026)).toBe('/teams/red_bull');
    expect(buildTeamProfilePath('Ferrari', 2023)).toBe('/teams/ferrari?season=2023');
    expect(formatTeamDisplayName('aston_martin')).toBe('Aston Martin');
  });

  it('matches drivers by code or slugified name', () => {
    expect(driverMatchesId('VER', 'ver')).toBe(true);
    expect(driverMatchesId('HUL', 'hulkenberg', 'Nico Hülkenberg')).toBe(true);
    expect(driverMatchesId('VER', 'nor', 'Max Verstappen')).toBe(false);
  });
});

describe('driver stats aggregation', () => {
  it('aggregates season stats including qualifying poles, fastest laps, and season-correct numbers', () => {
    const bundle = makeBundle(2024, true);
    const stats = aggregateDriverSeasonStats(bundle, 'VER', sampleQuali);

    expect(stats).not.toBeNull();
    expect(stats?.driverNumber).toBe(1); // 2024 override
    expect(stats?.position).toBe(1);
    expect(stats?.points).toBe(51);
    expect(stats?.wins).toBe(2);
    expect(stats?.podiums).toBe(2);
    expect(stats?.poles).toBe(1);
    expect(stats?.fastestLaps).toBe(1);
    expect(stats?.starts).toBe(2);
    expect(stats?.dnfs).toBe(0);
    expect(stats?.bestFinish).toBe(1);
    expect(stats?.seasonComplete).toBe(true);
    expect(stats?.isReserve).toBe(false);
  });

  it('returns null poles when qualifying data is unavailable instead of inventing zero', () => {
    const bundle = makeBundle(2026, false);
    const stats = aggregateDriverSeasonStats(bundle, 'VER', null);
    expect(stats?.poles).toBeNull();
    expect(stats?.seasonComplete).toBe(false);
  });

  it('aggregates career totals and only counts titles for completed seasons', () => {
    const s2024 = aggregateDriverSeasonStats(makeBundle(2024, true), 'VER', sampleQuali)!;
    const s2026 = aggregateDriverSeasonStats(makeBundle(2026, false), 'VER', null)!;
    const totals = aggregateDriverCareerTotals([s2024, s2026]);

    expect(totals.seasonsCount).toBe(2);
    expect(totals.firstSeason).toBe(2024);
    expect(totals.lastSeason).toBe(2026);
    expect(totals.titles).toBe(1); // only completed 2024 counts
    expect(totals.totalPoints).toBe(102);
    expect(totals.totalWins).toBe(4);
    expect(totals.totalPodiums).toBe(4);
    expect(totals.totalPoles).toEqual({ value: 1, seasonsWithData: 1 });
    expect(totals.totalFastestLaps).toEqual({ value: 2, seasonsWithData: 2 });
    expect(totals.totalStarts).toBe(4);
    expect(totals.bestFinish).toBe(1);
  });

  it('resolves codes, teammates, recent results, and round progression', () => {
    const bundle = makeBundle(2024, true);
    expect(resolveDriverCodeInBundle(bundle, 'ver')).toBe('VER');
    expect(resolveDriverCodeInBundle(bundle, 'verstappen')).toBe('VER');
    expect(findTeammateCode(bundle, 'VER')).toBe('PER');

    const recent = getDriverRecentResults(bundle, 'LEC', 5);
    expect(recent.map((r) => r.round)).toEqual([2, 1]);
    expect(recent[0].pos).toBeNull();
    expect(recent[0].status).toBe('DNF');

    const progression = buildDriverRoundProgression(bundle, 'VER');
    expect(progression).toEqual([
      { round: 1, race: 'Bahrain Grand Prix', roundPoints: 25, cumulativePoints: 25 },
      { round: 2, race: 'Saudi Arabian Grand Prix', roundPoints: 33, cumulativePoints: 58 },
    ]);
  });
});

describe('team stats aggregation', () => {
  it('aggregates constructor season stats, 1-2s, double points, and career totals', () => {
    const s2024 = aggregateTeamSeasonStats(makeBundle(2024, true), 'red_bull', sampleQuali)!;
    const s2025 = aggregateTeamSeasonStats(makeBundle(2025, true), 'Red Bull Racing', null)!;

    expect(s2024.oneTwoFinishes).toBe(2);
    expect(s2024.doublePoints).toBe(2);
    expect(s2024.poles).toBe(1);
    expect(s2024.fastestLaps).toBe(1);
    expect(s2024.drivers.map((d) => d.code)).toEqual(['VER', 'PER']);

    const totals = aggregateTeamCareerTotals([s2024, s2025]);
    expect(totals.seasonsCount).toBe(2);
    expect(totals.titles).toBe(2);
    expect(totals.totalOneTwos).toBe(4);
    expect(totals.totalDoublePoints).toBe(4);
    expect(totals.totalPoles).toEqual({ value: 1, seasonsWithData: 1 });
    expect(totals.totalPoints).toBe(162);

    const recent = getTeamRecentResults(makeBundle(2024, true), 'red_bull', 5);
    expect(recent[0].round).toBe(2);
    expect(recent[0].weekendPoints).toBe(58);
  });

  it('labels mid-season movers with points for the team vs season total (Lawson 14/77/91)', () => {
    const bundle = makeBundle(2026, true);
    bundle.standings.drivers.push({
      position: 9, driverNumber: 30, code: 'LAW', name: 'Liam Lawson',
      nationality: 'New Zealand', team: 'Racing Bulls', points: 91,
      wins: 0, podiums: 0, gap: 351, sprintPoints: 7,
    });
    bundle.results.races[1].results.push(
      { pos: 5, driver: 'Liam Lawson', code: 'LAW', team: 'Red Bull Racing', points: 14, status: 'Finished' },
    );
    bundle.results.races[2].results.push(
      { pos: 4, driver: 'Liam Lawson', code: 'LAW', team: 'Racing Bulls', points: 77, status: 'Finished' },
    );

    const redBull = aggregateTeamSeasonStats(bundle, 'red_bull', null)!;
    const lawAtRedBull = redBull.drivers.find((d) => d.code === 'LAW')!;
    expect(lawAtRedBull.pointsForTeam).toBe(14);
    expect(lawAtRedBull.points).toBe(14);
    expect(lawAtRedBull.seasonTotalPoints).toBe(91);
    expect(formatTeamDriverPointsLabel(lawAtRedBull, redBull.shortName)).toBe(
      '14 pts for Red Bull Racing (91 season total)',
    );

    const racingBulls = aggregateTeamSeasonStats(bundle, 'racing_bulls', null)!;
    const lawAtRacingBulls = racingBulls.drivers.find((d) => d.code === 'LAW')!;
    expect(lawAtRacingBulls.pointsForTeam).toBe(77);
    expect(formatTeamDriverPointsLabel(lawAtRacingBulls, racingBulls.shortName)).toBe(
      '77 pts for Racing Bulls (91 season total)',
    );

    // Single-team drivers get no redundant parenthetical.
    expect(formatTeamDriverPointsLabel({ pointsForTeam: 341, seasonTotalPoints: 341 }, 'Red Bull Racing')).toBe(
      '341 pts for Red Bull Racing',
    );
  });
});
