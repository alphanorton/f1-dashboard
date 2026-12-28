import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  aggregateSeasonPitOverview,
  bundledRoundToDataset,
  aggregateTeamPitStats,
  aggregateTimeLostInPits,
  buildPitStopsPath,
  computeDurationHistogram,
  computeMean,
  computeMedian,
  computePitImpact,
  computeStopCountDistribution,
  fetchRacePitStopDataset,
  flattenRacePitStops,
  formatPitDuration,
  isAuthoritativeEmptyRound,
  loadSeasonPitStopDatasets,
  parseBundledPitStopSnapshot,
  parsePitDurationSeconds,
  rankFastestPitStops,
  resolveOfficialRound,
  type BundledPitStopSnapshot,
  type PitStopRoundMeta,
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

const bundledSnapshot: BundledPitStopSnapshot = {
  season: 2026,
  source: 'test',
  generatedAt: '2026-12-28T00:00:00.000Z',
  rounds: [
    {
      round: 18,
      officialRound: 16,
      raceName: 'Bahrain Grand Prix',
      date: '2026-10-04',
      drivers: [
        ['verstappen', 'Max Verstappen', 'VER', 'Red Bull Racing', 1, 56],
        ['norris', 'Lando Norris', 'NOR', 'McLaren', 2, 56],
      ],
      stops: [
        [0, 1, 18, '21.400', '15:30:00'],
        [1, 1, 19, '1:05.123', '15:31:00'],
        [0, 2, 39, '22.000', '16:05:00'],
      ],
    },
    {
      round: 19,
      officialRound: 17,
      raceName: 'Singapore Grand Prix',
      drivers: [],
      stops: [],
    },
  ],
};

const bundledMeta: PitStopRoundMeta = {
  round: 18,
  officialRound: 16,
  raceName: 'Bahrain Grand Prix in Malaysia',
  circuit: 'Sepang International Circuit',
};

describe('bundled pit-stop snapshots', () => {
  it('validates snapshot shape, season, and driver indexes', () => {
    expect(parseBundledPitStopSnapshot(bundledSnapshot, 2026)).toBe(bundledSnapshot);
    expect(parseBundledPitStopSnapshot(bundledSnapshot, 2025)).toBeNull();
    expect(parseBundledPitStopSnapshot(null, 2026)).toBeNull();
    expect(parseBundledPitStopSnapshot({ season: 2026, rounds: 'nope' }, 2026)).toBeNull();
    const badIndex = structuredClone(bundledSnapshot);
    badIndex.rounds[0].stops[0][0] = 99;
    expect(parseBundledPitStopSnapshot(badIndex, 2026)).toBeNull();
  });

  it('decodes a bundled round into summaries, stints, and outlier-aware stops', () => {
    const dataset = bundledRoundToDataset(bundledSnapshot, bundledMeta);
    expect(dataset?.source).toBe('bundled');
    expect(dataset?.snapshotGeneratedAt).toBe('2026-12-28T00:00:00.000Z');
    expect(dataset?.meta.raceName).toBe('Bahrain Grand Prix in Malaysia');
    expect(dataset?.stops).toHaveLength(3);
    expect(dataset?.stops.find((s) => s.code === 'NOR')?.durationSec).toBeCloseTo(65.123, 3);
    expect(dataset?.stops.find((s) => s.code === 'NOR')?.isOutlier).toBe(true);

    const ver = dataset?.summaries.find((s) => s.code === 'VER');
    expect(ver?.totalLaps).toBe(56);
    expect(ver?.stints).toHaveLength(3);
    expect(ver?.stints[2]).toMatchObject({ lapStart: 40, lapEnd: 56, laps: 17 });

    expect(
      bundledRoundToDataset(bundledSnapshot, { ...bundledMeta, officialRound: 99 }),
    ).toBeNull();
  });

  it('serves a covered round from the bundle without touching the API', async () => {
    const fetchSummaries = vi.fn(async () => {
      throw new Error('API must not be called for a bundled round');
    });
    const dataset = await fetchRacePitStopDataset(2026, bundledMeta, {
      bundledSnapshot,
      fetchSummaries,
      includeLapPositions: true,
    });
    expect(fetchSummaries).not.toHaveBeenCalled();
    expect(dataset.source).toBe('bundled');
    expect(dataset.stops).toHaveLength(3);
    // Lap positions are left for the caller's background query.
    expect(dataset.lapPositions).toBeNull();
  });

  it('falls back to the API for a round the snapshot does not cover', async () => {
    const fetchSummaries = vi.fn(async () => sampleSummaries);
    const dataset = await fetchRacePitStopDataset(
      2026,
      { ...bundledMeta, round: 25, officialRound: 23 },
      { bundledSnapshot, fetchSummaries },
    );
    expect(fetchSummaries).toHaveBeenCalledTimes(1);
    expect(dataset.source).toBe('api');
    expect(dataset.stops).toHaveLength(5);
  });

  it('tries the API for a bundled round with zero stops, then keeps the empty bundle on API failure', async () => {
    const emptyMeta = { ...bundledMeta, round: 19, officialRound: 17 };
    const fetchSummaries = vi.fn(async () => {
      throw new Error('Failed to fetch');
    });
    const dataset = await fetchRacePitStopDataset(2026, emptyMeta, {
      bundledSnapshot,
      fetchSummaries,
    });
    expect(fetchSummaries).toHaveBeenCalledTimes(1);
    expect(dataset.source).toBe('bundled');
    expect(dataset.stops).toEqual([]);
  });

  it('treats a zero-stop round from a completed season as genuinely empty, with no API call', async () => {
    // e.g. the one-lap 2021 Belgian GP: upstream has no pit stops, ever.
    const historicalSnapshot: BundledPitStopSnapshot = {
      season: 2021,
      rounds: [
        { round: 12, officialRound: 12, raceName: 'Belgian Grand Prix', date: '2021-08-29', drivers: [], stops: [] },
      ],
    };
    const meta = { round: 12, officialRound: 12, raceName: 'Belgian Grand Prix', date: '2021-08-29' };
    expect(isAuthoritativeEmptyRound(historicalSnapshot, 2021, meta)).toBe(true);
    const fetchSummaries = vi.fn(async () => {
      throw new Error('API must not be called for a historical empty round');
    });
    const dataset = await fetchRacePitStopDataset(2021, meta, {
      bundledSnapshot: historicalSnapshot,
      fetchSummaries,
    });
    expect(fetchSummaries).not.toHaveBeenCalled();
    expect(dataset.source).toBe('bundled');
    expect(dataset.stops).toEqual([]);
  });

  it('throws only when neither bundle nor API has data, and forceApi bypasses the bundle', async () => {
    const failing = vi.fn(async () => {
      throw new Error('Failed to fetch');
    });
    await expect(
      fetchRacePitStopDataset(2026, bundledMeta, { bundledSnapshot: null, fetchSummaries: failing }),
    ).rejects.toThrow('Failed to fetch');

    const fetchSummaries = vi.fn(async () => sampleSummaries);
    const refreshed = await fetchRacePitStopDataset(2026, bundledMeta, {
      bundledSnapshot,
      fetchSummaries,
      forceApi: true,
    });
    expect(fetchSummaries).toHaveBeenCalledTimes(1);
    expect(refreshed.source).toBe('api');
  });

  it('loads a season with bounded concurrency, partial progress, and per-round failures', async () => {
    const metas: PitStopRoundMeta[] = [1, 2, 3, 4, 5].map((round) => ({
      round,
      officialRound: round,
      raceName: `Race ${round}`,
    }));
    let active = 0;
    let maxActive = 0;
    const progressLoads: number[] = [];
    const { datasets, failed } = await loadSeasonPitStopDatasets(2026, metas, {
      concurrency: 2,
      onProgress: (progress) => progressLoads.push(progress.loaded),
      loadRound: async (meta) => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await new Promise((resolve) => setTimeout(resolve, meta.round === 1 ? 20 : 1));
        active -= 1;
        if (meta.round === 3) throw new Error('rate limited');
        return {
          meta,
          summaries: [],
          stops: [],
          lapPositions: null,
          source: 'bundled' as const,
        };
      },
    });

    expect(maxActive).toBe(2);
    expect(progressLoads).toEqual([1, 2, 3, 4, 5]);
    expect(datasets.map((d) => d.meta.round)).toEqual([1, 2, 4, 5]);
    expect(failed).toEqual([{ round: 3, raceName: 'Race 3', message: 'rate limited' }]);
  });

  it('ships a valid bundled snapshot for every supported season', () => {
    const expectedRounds: Record<number, number> = {
      2021: 22,
      2022: 22,
      2023: 22,
      2024: 24,
      2025: 24,
      2026: 23,
    };
    for (const [seasonText, rounds] of Object.entries(expectedRounds)) {
      const season = Number(seasonText);
      const raw = JSON.parse(
        readFileSync(path.join(process.cwd(), 'public', 'data', 'pitstops', `${season}.json`), 'utf8'),
      ) as unknown;
      const snapshot = parseBundledPitStopSnapshot(raw, season);
      expect(snapshot, `${season} snapshot parses`).not.toBeNull();
      expect(snapshot?.rounds).toHaveLength(rounds);
      const stops = snapshot?.rounds.reduce((sum, round) => sum + round.stops.length, 0) ?? 0;
      expect(stops, `${season} stop count`).toBeGreaterThan(700);
      // Every round except the one-lap 2021 Belgian GP has recorded stops.
      const emptyRounds = snapshot?.rounds.filter((round) => round.stops.length === 0) ?? [];
      expect(emptyRounds.map((round) => round.officialRound)).toEqual(season === 2021 ? [12] : []);

      // Coverage: every race the UI offers for this season (completed rounds
      // in the bundled calendar) has a snapshot entry with the matching
      // official round, so no selectable race depends on the live API.
      const calendarFile =
        season === 2026
          ? path.join(process.cwd(), 'public', 'data', 'calendar.json')
          : path.join(process.cwd(), 'public', 'data', 'seasons', `${season}.json`);
      const calendarRaw = JSON.parse(readFileSync(calendarFile, 'utf8')) as {
        calendar?: { races: Array<{ round: number; officialRound?: number; status: string }> };
        races?: Array<{ round: number; officialRound?: number; status: string }>;
      };
      const calendarRaces = calendarRaw.calendar?.races ?? calendarRaw.races ?? [];
      const selectable = calendarRaces
        .filter((race) => race.status === 'completed')
        .map((race) => ({
          round: race.round,
          officialRound:
            race.officialRound ??
            calendarRaces.filter((r) => r.round < race.round && r.status !== 'cancelled').length + 1,
        }));
      expect(selectable).toHaveLength(rounds);
      const snapshotByRound = new Map(snapshot?.rounds.map((round) => [round.round, round]));
      for (const race of selectable) {
        const entry = snapshotByRound.get(race.round);
        expect(entry, `${season} R${race.round} has a snapshot entry`).toBeDefined();
        expect(entry?.officialRound, `${season} R${race.round} official round`).toBe(
          race.officialRound,
        );
      }
    }
  });
});
