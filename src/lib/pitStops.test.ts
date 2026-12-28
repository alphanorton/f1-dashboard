import { describe, expect, it } from 'vitest';
import {
  aggregateSeasonPitOverview,
  aggregateTeamPitStats,
  aggregateTimeLostInPits,
  buildPitStopsPath,
  computeDurationHistogram,
  computeMean,
  computeMedian,
  computePitImpact,
  computeStopCountDistribution,
  flattenRacePitStops,
  formatPitDuration,
  parsePitDurationSeconds,
  rankFastestPitStops,
  resolveOfficialRound,
  type RacePitStopDataset,
} from './pitStops';
import type { PitStopDriverSummary } from '@/lib/tyreStrategyApi';

const sampleSummaries: PitStopDriverSummary[] = [
  {
    driverId: 'verstappen',
    name: 'Max Verstappen',
    code: 'VER',
    team: 'Red Bull Racing',
    position: 1,
    totalLaps: 57,
    stops: [
      { stop: 1, lap: 18, durationSec: 21.4, durationRaw: '21.400', time: '15:30:00' },
      { stop: 2, lap: 39, durationSec: 22.0, durationRaw: '22.000', time: '16:05:00' },
    ],
    stints: [],
  },
  {
    driverId: 'norris',
    name: 'Lando Norris',
    code: 'NOR',
    team: 'McLaren',
    position: 2,
    totalLaps: 57,
    stops: [
      { stop: 1, lap: 19, durationSec: 21.1, durationRaw: '21.100', time: '15:31:00' },
    ],
    stints: [],
  },
  {
    driverId: 'piastri',
    name: 'Oscar Piastri',
    code: 'PIA',
    team: 'McLaren',
    position: 3,
    totalLaps: 57,
    stops: [
      { stop: 1, lap: 20, durationSec: 23.5, durationRaw: '23.500', time: '15:33:00' },
      // Red-flag outlier formatted as mm:ss.xxx (parseFloat would wrongly return 1!)
      { stop: 2, lap: 35, durationSec: 1, durationRaw: '1:05.123', time: '16:00:00' },
    ],
    stints: [],
  },
];

const sampleMeta = {
  round: 18,
  officialRound: 16,
  raceName: 'Singapore Grand Prix',
  circuit: 'Marina Bay Street Circuit',
};

describe('pitStops helpers', () => {
  it('builds deep links with optional season and round params', () => {
    expect(buildPitStopsPath()).toBe('/pit-stops');
    expect(buildPitStopsPath(2026)).toBe('/pit-stops');
    expect(buildPitStopsPath(2026, 18)).toBe('/pit-stops?round=18');
    expect(buildPitStopsPath(2025, 4)).toBe('/pit-stops?season=2025&round=4');
    expect(buildPitStopsPath(2024)).toBe('/pit-stops?season=2024');
  });

  it('parses decimal and minute-formatted durations accurately', () => {
    expect(parsePitDurationSeconds('23.456')).toBeCloseTo(23.456, 3);
    expect(parsePitDurationSeconds('1:05.123')).toBeCloseTo(65.123, 3);
    expect(parsePitDurationSeconds('12:03.50')).toBeCloseTo(723.5, 2);
    expect(parsePitDurationSeconds('')).toBeNull();
    expect(parsePitDurationSeconds('0')).toBeNull();
    expect(parsePitDurationSeconds('-5.2')).toBeNull();
    expect(parsePitDurationSeconds('invalid')).toBeNull();
    expect(parsePitDurationSeconds(null)).toBeNull();
  });

  it('formats durations cleanly for seconds and minutes', () => {
    expect(formatPitDuration(21.4)).toBe('21.400s');
    expect(formatPitDuration(65.123)).toBe('1:05.123');
    expect(formatPitDuration(null)).toBe('—');
    expect(formatPitDuration(0)).toBe('—');
  });

  it('computes mean and median accurately', () => {
    expect(computeMean([])).toBeNull();
    expect(computeMedian([])).toBeNull();
    expect(computeMean([20, 22, 24])).toBeCloseTo(22, 5);
    expect(computeMedian([24, 20, 22])).toBe(22);
    expect(computeMedian([20, 22, 24, 26])).toBe(23);
  });

  it('resolves official round numbers accounting for cancelled rounds', () => {
    const races = [
      { round: 1, status: 'completed' as const },
      { round: 2, status: 'cancelled' as const },
      { round: 3, status: 'completed' as const },
    ];
    expect(resolveOfficialRound(races, 3)).toBe(2);
    expect(resolveOfficialRound([{ round: 25, status: 'completed', officialRound: 23 }], 25)).toBe(23);
  });

  it('flattens summaries, flags mm:ss.xxx outliers, and ranks fastest stops', () => {
    const stops = flattenRacePitStops(sampleSummaries, sampleMeta);
    expect(stops).toHaveLength(5);

    const outlier = stops.find((s) => s.durationRaw === '1:05.123');
    expect(outlier).toBeDefined();
    expect(outlier?.durationSec).toBeCloseTo(65.123, 3);
    expect(outlier?.isOutlier).toBe(true);

    const ranked = rankFastestPitStops(stops);
    expect(ranked).toHaveLength(4);
    expect(ranked[0].code).toBe('NOR');
    expect(ranked[0].durationSec).toBeCloseTo(21.1, 3);

    const withOutliers = rankFastestPitStops(stops, { includeOutliers: true });
    expect(withOutliers).toHaveLength(5);
    expect(withOutliers[4].durationRaw).toBe('1:05.123');
  });

  it('aggregates team averages, medians, and outlier counts transparently', () => {
    const stops = flattenRacePitStops(sampleSummaries, sampleMeta);
    const teams = aggregateTeamPitStats(stops);

    expect(teams).toHaveLength(2);
    expect(teams[0].team).toBe('Red Bull Racing');
    expect(teams[0].validStopsCount).toBe(2);
    expect(teams[0].avgSec).toBeCloseTo(21.7, 3);
    expect(teams[0].medianSec).toBeCloseTo(21.7, 3);
    expect(teams[0].excludedOutliers).toBe(0);

    expect(teams[1].team).toBe('McLaren');
    expect(teams[1].stopsCount).toBe(3);
    expect(teams[1].validStopsCount).toBe(2);
    expect(teams[1].excludedOutliers).toBe(1);
    expect(teams[1].avgSec).toBeCloseTo(22.3, 3);
    expect(teams[1].medianSec).toBeCloseTo(22.3, 3);
  });

  it('computes stop-count distribution including 0-stop classified drivers', () => {
    const dist = computeStopCountDistribution(sampleSummaries, [
      { pos: 1, driver: 'Max Verstappen', code: 'VER', team: 'Red Bull Racing', points: 25, status: 'Finished' },
      { pos: 2, driver: 'Lando Norris', code: 'NOR', team: 'McLaren', points: 18, status: 'Finished' },
      { pos: 3, driver: 'Oscar Piastri', code: 'PIA', team: 'McLaren', points: 15, status: 'Finished' },
      { pos: null, driver: 'Lewis Hamilton', code: 'HAM', team: 'Ferrari', points: 0, status: 'DNF' },
    ]);

    expect(dist).toEqual([
      { stopCount: 0, label: '0 stops', driversCount: 1 },
      { stopCount: 1, label: '1 stop', driversCount: 1 },
      { stopCount: 2, label: '2 stops', driversCount: 2 },
    ]);
  });

  it('bins duration histogram excluding outliers', () => {
    const stops = flattenRacePitStops(sampleSummaries, sampleMeta);
    const hist = computeDurationHistogram(stops, 2);
    const totalCount = hist.reduce((acc, b) => acc + b.count, 0);
    expect(totalCount).toBe(4);
    expect(hist.length).toBeGreaterThanOrEqual(2);
  });

  it('aggregates cumulative pit-lane time lost per driver and team', () => {
    const stops = flattenRacePitStops(sampleSummaries, sampleMeta);
    const { byDriver, byTeam } = aggregateTimeLostInPits(stops);

    expect(byDriver[0].code).toBe('NOR');
    expect(byDriver[0].totalSec).toBeCloseTo(21.1, 3);
    expect(byDriver[1].code).toBe('PIA');
    expect(byDriver[1].totalSec).toBeCloseTo(23.5, 3);
    expect(byDriver[1].outliersExcluded).toBe(1);
    expect(byDriver[2].code).toBe('VER');
    expect(byDriver[2].totalSec).toBeCloseTo(43.4, 3);

    expect(byTeam[0].team).toBe('Red Bull Racing');
    expect(byTeam[0].totalSec).toBeCloseTo(43.4, 3);
    expect(byTeam[1].team).toBe('McLaren');
    expect(byTeam[1].totalSec).toBeCloseTo(44.6, 3);
    expect(byTeam[1].outliersExcluded).toBe(1);
  });

  it('derives estimated position impact from lap-by-lap positions and handles missing data', () => {
    const stops = flattenRacePitStops(sampleSummaries, sampleMeta);
    expect(computePitImpact(stops, null)).toEqual([]);

    const lapPositions = {
      17: { verstappen: 3 },
      20: { verstappen: 1 }, // L+2 -> gained 2 positions
      18: { norris: 2 },
      21: { norris: 4 }, // L+2 -> lost 2 positions
    };

    const impact = computePitImpact(stops, lapPositions);
    expect(impact).toHaveLength(2);
    expect(impact[0].stop.code).toBe('VER');
    expect(impact[0].posBefore).toBe(3);
    expect(impact[0].posAfter).toBe(1);
    expect(impact[0].delta).toBe(2);
    expect(impact[0].estimated).toBe(true);
    expect(impact[0].basis).toBe('derived_lap_positions');

    expect(impact[1].stop.code).toBe('NOR');
    expect(impact[1].delta).toBe(-2);
    expect(impact[1].estimated).toBe(true);
  });

  it('aggregates multiple race datasets into a season overview with coverage metadata', () => {
    const dataset: RacePitStopDataset = {
      meta: sampleMeta,
      summaries: sampleSummaries,
      stops: flattenRacePitStops(sampleSummaries, sampleMeta),
      lapPositions: null,
    };

    const overview = aggregateSeasonPitOverview(
      [dataset],
      20,
      [{ round: 2, raceName: 'Saudi Arabian GP', message: 'Timeout' }],
    );

    expect(overview.loadedRounds).toBe(1);
    expect(overview.totalCompletedRounds).toBe(20);
    expect(overview.totalStops).toBe(5);
    expect(overview.validStops).toBe(4);
    expect(overview.excludedOutliers).toBe(1);
    expect(overview.failedRounds).toHaveLength(1);
    expect(overview.fastestStops[0].code).toBe('NOR');
  });
});
