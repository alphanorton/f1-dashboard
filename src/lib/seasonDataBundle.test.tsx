// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockFetchStaticJson = vi.fn();
const mockFetchJolpicaJson = vi.fn();

vi.mock('@/hooks/useCachedData', () => ({
  fetchStaticJson: (...args: unknown[]) => mockFetchStaticJson(...args),
}));

vi.mock('@/lib/jolpicaClient', () => ({
  fetchJolpicaJson: (...args: unknown[]) => mockFetchJolpicaJson(...args),
}));

import {
  clearSeasonBundleCache,
  getSeasonBundle,
  isSnapshotSeason,
  seasonDataAvailability,
  seasonPhaseLabel,
  seasonSnapshotPath,
  SeasonDataError,
} from './seasonData';

describe('getSeasonBundle & cache fallback', () => {
  beforeEach(() => {
    localStorage.clear();
    clearSeasonBundleCache();
    vi.clearAllMocks();
  });

  it('loads 2026 static bundle and falls back to stale snapshot on network error', async () => {
    const calendar = {
      season: 2026,
      source: 'local',
      asOfDate: '2026-04-01',
      totalRounds: 1,
      races: [{ round: 1, name: 'Bahrain GP', circuit: 'Bahrain', country: 'Bahrain', flag: '', date: '2026-03-01', weekendDates: '1 Mar', isSprint: false, status: 'completed' }],
    };
    const standings = {
      season: 2026,
      asOfRound: 1,
      asOfRace: 'Bahrain GP',
      lastUpdated: '2026-03-01',
      remainingRaces: 0,
      drivers: [{ position: 1, code: 'VER', name: 'Max Verstappen', team: 'Red Bull Racing', points: 25, wins: 1, podiums: 1, gap: 0 }],
      constructors: [],
    };
    const results = { season: 2026, asOfRound: 1, asOfDate: '2026-03-01', source: 'local', pointsSystem: '25-18', races: {} };
    const fastestLaps = { season: 2026, source: 'local', asOfDate: '2026-03-01', races: [], needs_review: [] };

    mockFetchStaticJson
      .mockResolvedValueOnce(calendar)
      .mockResolvedValueOnce(standings)
      .mockResolvedValueOnce(results)
      .mockResolvedValueOnce(fastestLaps);

    const bundle = await getSeasonBundle(2026);
    expect(bundle.season).toBe(2026);
    expect(bundle.standings.drivers[0].code).toBe('VER');

    // Now force error on calendar fetch -> returns stale snapshot written above
    mockFetchStaticJson.mockRejectedValue(new Error('offline'));
    const fallback = await getSeasonBundle(2026);
    expect(fallback.calendar.races).toHaveLength(1);
  });

  it('loads historical season from Jolpica and caches it', async () => {
    mockFetchJolpicaJson.mockImplementation(async (url: string) => {
      if (url.includes('/2024.json')) {
        return {
          MRData: {
            RaceTable: {
              Races: [
                { round: '1', raceName: 'Bahrain GP', date: '2024-03-02', Circuit: { circuitName: 'Bahrain International Circuit', Location: { locality: 'Sakhir', country: 'Bahrain' } } },
              ],
            },
          },
        };
      }
      if (url.includes('driverStandings')) {
        return {
          MRData: {
            StandingsTable: {
              StandingsLists: [{
                round: '1',
                DriverStandings: [{ position: '1', points: '25', wins: '1', Driver: { code: 'VER', givenName: 'Max', familyName: 'Verstappen', permanentNumber: '1' }, Constructors: [{ name: 'Red Bull' }] }],
              }],
            },
          },
        };
      }
      if (url.includes('constructorStandings')) {
        return {
          MRData: {
            StandingsTable: {
              StandingsLists: [{
                round: '1',
                ConstructorStandings: [{ position: '1', points: '25', wins: '1', Constructor: { name: 'Red Bull' } }],
              }],
            },
          },
        };
      }
      return { MRData: { total: '1', RaceTable: { Races: [] } } };
    });

    const bundle = await getSeasonBundle(2024);
    expect(bundle.season).toBe(2024);
    expect(bundle.standings.drivers[0].name).toBe('Max Verstappen');

    // Second call uses localStorage cache
    mockFetchJolpicaJson.mockClear();
    const cached = await getSeasonBundle(2024);
    expect(cached.season).toBe(2024);
    expect(mockFetchJolpicaJson).not.toHaveBeenCalled();
  });
  function mockHistoricalCore(season: number) {
    mockFetchJolpicaJson.mockImplementation(async (url: string) => {
      if (url.includes(`/${season}.json`)) {
        return {
          MRData: {
            RaceTable: {
              Races: [
                { round: '1', raceName: 'Bahrain GP', date: `${season}-03-02`, Circuit: { circuitName: 'Bahrain International Circuit', Location: { locality: 'Sakhir', country: 'Bahrain' } } },
              ],
            },
          },
        };
      }
      if (url.includes('driverStandings')) {
        return {
          MRData: {
            StandingsTable: {
              StandingsLists: [{
                round: '1',
                DriverStandings: [{ position: '1', points: '25', wins: '1', Driver: { code: 'VER', givenName: 'Max', familyName: 'Verstappen', permanentNumber: '1' }, Constructors: [{ name: 'Red Bull' }] }],
              }],
            },
          },
        };
      }
      if (url.includes('constructorStandings')) {
        return {
          MRData: {
            StandingsTable: {
              StandingsLists: [{
                round: '1',
                ConstructorStandings: [{ position: '1', points: '25', wins: '1', Constructor: { name: 'Red Bull' } }],
              }],
            },
          },
        };
      }
      return { MRData: { total: '1', limit: '1000', RaceTable: { Races: [] } } };
    });
  }

  it('evicts corrupt/missing-timestamp cached bundles and refetches instead of serving them forever', async () => {
    const validShape = {
      season: 2021,
      calendar: { season: 2021, races: [{ round: 1 }] },
      standings: { drivers: [{ code: 'VER' }], constructors: [] },
      results: { races: {} },
      fastestLaps: { races: [] },
    };
    // No timestamp: previously treated as fresh forever.
    localStorage.setItem('f1_season_bundle_v1_2021', JSON.stringify({ data: validShape }));
    mockHistoricalCore(2021);
    const bundle = await getSeasonBundle(2021);
    expect(bundle.calendar.races[0].name).toBe('Bahrain GP');
    expect(mockFetchJolpicaJson).toHaveBeenCalled();

    // Unparseable JSON: evicted and refetched, never wedges the load.
    localStorage.clear();
    localStorage.setItem('f1_season_bundle_v1_2021', '{corrupt');
    mockFetchJolpicaJson.mockClear();
    mockHistoricalCore(2021);
    const again = await getSeasonBundle(2021);
    expect(again.season).toBe(2021);
    expect(mockFetchJolpicaJson).toHaveBeenCalled();
  });

  it('fetches a full season of results in one large-page request', async () => {
    mockHistoricalCore(2024);
    await getSeasonBundle(2024);
    const urls = mockFetchJolpicaJson.mock.calls.map((c) => String(c[0]));
    const resultCalls = urls.filter((u) => u.includes('/2024/results.json'));
    expect(resultCalls).toEqual(['/2024/results.json?limit=1000&offset=0']);
    expect(urls.length).toBeLessThanOrEqual(6);
  });

  it('resolves a partial bundle at the deadline when optional parts hang, without caching it', async () => {
    mockFetchJolpicaJson.mockImplementation((url: string) => {
      if (url.includes('results.json') || url.includes('sprint.json') || url.includes('fastest')) {
        return new Promise(() => {}); // hangs, ignores abort signal
      }
      return Promise.resolve(
        url.includes('driverStandings')
          ? { MRData: { StandingsTable: { StandingsLists: [{ round: '1', DriverStandings: [{ position: '1', points: '25', wins: '1', Driver: { code: 'VER', givenName: 'Max', familyName: 'Verstappen', permanentNumber: '1' }, Constructors: [{ name: 'Red Bull' }] }] }] } } }
          : url.includes('constructorStandings')
            ? { MRData: { StandingsTable: { StandingsLists: [{ round: '1', ConstructorStandings: [{ position: '1', points: '25', wins: '1', Constructor: { name: 'Red Bull' } }] }] } } }
            : { MRData: { RaceTable: { Races: [{ round: '1', raceName: 'Bahrain GP', date: '2021-03-28', Circuit: { circuitName: 'Bahrain International Circuit', Location: { locality: 'Sakhir', country: 'Bahrain' } } }] } } },
      );
    });

    const started = Date.now();
    const bundle = await getSeasonBundle(2021, { deadlineMs: 60 });
    expect(Date.now() - started).toBeLessThan(2000);
    expect(bundle.partial).toBe(true);
    expect(bundle.calendar.races).toHaveLength(1);
    expect(bundle.standings.drivers[0].code).toBe('VER');
    // Partial bundles are not persisted, so the next load retries the missing parts.
    expect(localStorage.getItem('f1_season_bundle_v1_2021')).toBeNull();
  });

  it('throws a typed timeout error at the deadline when core data never arrives', async () => {
    mockFetchJolpicaJson.mockImplementation(() => new Promise(() => {}));
    const started = Date.now();
    await expect(getSeasonBundle(2024, { deadlineMs: 60 })).rejects.toMatchObject({
      name: 'SeasonDataError',
      kind: 'timeout',
      season: 2024,
    });
    await expect(getSeasonBundle(2024, { deadlineMs: 10 })).rejects.toBeInstanceOf(SeasonDataError);
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('propagates upstream errors when core data fails (for error + retry UI)', async () => {
    const upstream = new Error('Jolpica F1 API is temporarily rate-limiting requests.');
    mockFetchJolpicaJson.mockRejectedValue(upstream);
    await expect(getSeasonBundle(2021)).rejects.toBe(upstream);
  });

  function completeSnapshot(season: number) {
    return {
      season,
      calendar: {
        season,
        source: 'Jolpica F1 API (Ergast)',
        asOfDate: `${season}-11-26`,
        totalRounds: 1,
        races: [
          {
            round: 1,
            name: 'Abu Dhabi Grand Prix',
            circuit: 'Yas Marina Circuit',
            locality: 'Abu Dhabi',
            country: 'UAE',
            flag: '',
            date: `${season}-11-26`,
            weekendDates: '24 - 26 Nov',
            isSprint: false,
            status: 'completed',
            winner: 'Max Verstappen (Red Bull Racing)',
            podium: ['Max Verstappen (Red Bull Racing)'],
          },
        ],
      },
      standings: {
        season,
        asOfRound: 1,
        asOfRace: 'Abu Dhabi Grand Prix',
        lastUpdated: `${season}-11-26`,
        remainingRaces: 0,
        drivers: [
          { position: 1, driverNumber: 1, code: 'VER', name: 'Max Verstappen', nationality: 'Dutch', team: 'Red Bull Racing', points: 575, wins: 19, podiums: 21, gap: 0, sprintPoints: 0 },
        ],
        constructors: [
          { position: 1, name: 'Red Bull', shortName: 'Red Bull Racing', carName: null, engine: null, powerUnit: null, drivers: ['Max Verstappen', 'Sergio Pérez'], points: 860, wins: 21, podiums: 30, gap: 0, updates: [] },
        ],
      },
      results: {
        season,
        asOfRound: 1,
        asOfDate: `${season}-11-26`,
        source: 'Jolpica F1 API (Ergast)',
        pointsSystem: '25-18-15-12-10-8-6-4-2-1',
        races: {
          1: {
            round: 1,
            name: 'Abu Dhabi Grand Prix',
            date: `${season}-11-26`,
            circuit: 'Yas Marina Circuit',
            results: [
              { pos: 1, driver: 'Max Verstappen', code: 'VER', team: 'Red Bull Racing', points: 25, status: 'Finished', gap: '1:27:02.624', laps: 58 },
            ],
          },
        },
      },
      fastestLaps: {
        season,
        source: 'Jolpica F1 API (Ergast)',
        asOfDate: `${season}-11-26`,
        races: [
          { round: 1, grand_prix: 'Abu Dhabi Grand Prix', circuit: 'yas_marina', date: `${season}-11-26`, driver_name: 'Max Verstappen', driver_code: 'VER', team: 'Red Bull Racing', lap_number: 40, lap_time: 86.5, average_speed_kph: 200, s1: null, s2: null, s3: null, source: 'Jolpica F1 API', verified: true },
        ],
        needs_review: [],
      },
      partial: false,
      qualifying: [{ round: 1, name: 'Abu Dhabi Grand Prix', results: [] }],
      snapshot: { generatedAt: '2026-12-28T00:00:00.000Z', source: 'test' },
    };
  }

  it('loads a completed season from its bundled snapshot without touching Jolpica', async () => {
    mockFetchStaticJson.mockResolvedValue(completeSnapshot(2023));
    mockFetchJolpicaJson.mockRejectedValue(new Error('rate limited'));

    const bundle = await getSeasonBundle(2023);
    expect(mockFetchStaticJson).toHaveBeenCalledWith('/data/seasons/2023.json');
    expect(mockFetchJolpicaJson).not.toHaveBeenCalled();
    expect(bundle.partial).toBe(false);
    expect(bundle.standings.drivers[0]).toMatchObject({ code: 'VER', points: 575 });
    expect(bundle.standings.constructors[0]).toMatchObject({ shortName: 'Red Bull Racing', points: 860 });
    expect(bundle.calendar.races[0].winner).toContain('Max Verstappen');
    // Snapshot-only extras are stripped from the runtime bundle.
    expect(bundle).not.toHaveProperty('qualifying');
    expect(bundle).not.toHaveProperty('snapshot');

    // Second load is served from the persisted cache, no refetch at all.
    mockFetchStaticJson.mockClear();
    const cached = await getSeasonBundle(2023);
    expect(cached.season).toBe(2023);
    expect(mockFetchStaticJson).not.toHaveBeenCalled();
    expect(mockFetchJolpicaJson).not.toHaveBeenCalled();
  });

  it('falls back to Jolpica when the snapshot is missing', async () => {
    mockFetchStaticJson.mockRejectedValue(new Error('Failed to fetch /data/seasons/2023.json (404)'));
    mockHistoricalCore(2023);
    const bundle = await getSeasonBundle(2023);
    expect(mockFetchStaticJson).toHaveBeenCalledWith('/data/seasons/2023.json');
    expect(mockFetchJolpicaJson).toHaveBeenCalled();
    expect(bundle.season).toBe(2023);
    expect(bundle.standings.drivers[0].name).toBe('Max Verstappen');
  });

  it('falls back to Jolpica when the snapshot is incomplete (no constructors/winners)', async () => {
    const incomplete = completeSnapshot(2025);
    incomplete.standings.constructors = [];
    delete (incomplete.calendar.races[0] as { winner?: string }).winner;
    incomplete.calendar.races[0].podium = [];
    mockFetchStaticJson.mockResolvedValue(incomplete);
    mockHistoricalCore(2025);
    const bundle = await getSeasonBundle(2025);
    expect(mockFetchJolpicaJson).toHaveBeenCalled();
    expect(bundle.standings.constructors[0].points).toBe(25);
  });

  it('surfaces an error (not a partial/empty bundle) when snapshot and Jolpica both fail', async () => {
    mockFetchStaticJson.mockRejectedValue(new Error('offline'));
    const upstream = new Error('Jolpica F1 API is temporarily rate-limiting requests.');
    mockFetchJolpicaJson.mockRejectedValue(upstream);
    await expect(getSeasonBundle(2023)).rejects.toBe(upstream);
    expect(localStorage.getItem('f1_season_bundle_v1_2023')).toBeNull();
  });

  it('keeps 2026 on its existing static files, never a season snapshot', async () => {
    const snapshot = completeSnapshot(2026);
    mockFetchStaticJson.mockImplementation(async (path: string) => {
      if (path === '/data/calendar.json') return snapshot.calendar;
      if (path === '/data/standings.json') return snapshot.standings;
      if (path === '/data/results.json') return snapshot.results;
      if (path === '/data/fastest_laps_2026.json') return snapshot.fastestLaps;
      throw new Error(`unexpected static fetch ${path}`);
    });
    const bundle = await getSeasonBundle(2026);
    expect(bundle.season).toBe(2026);
    const paths = mockFetchStaticJson.mock.calls.map((c) => String(c[0]));
    expect(paths).not.toContain('/data/seasons/2026.json');
    expect(isSnapshotSeason(2026)).toBe(false);
    expect([2021, 2022, 2023, 2024, 2025].every(isSnapshotSeason)).toBe(true);
    expect(seasonSnapshotPath(2023)).toBe('/data/seasons/2023.json');
  });

  it('serves every committed 2021-2025 snapshot file as a complete bundle with the right champions', async () => {
    const expected: Record<number, { code: string; driverPoints: number; constructor: string; constructorPoints: number }> = {
      2021: { code: 'VER', driverPoints: 395.5, constructor: 'Mercedes', constructorPoints: 613.5 },
      2022: { code: 'VER', driverPoints: 454, constructor: 'Red Bull Racing', constructorPoints: 759 },
      2023: { code: 'VER', driverPoints: 575, constructor: 'Red Bull Racing', constructorPoints: 860 },
      2024: { code: 'VER', driverPoints: 437, constructor: 'McLaren', constructorPoints: 666 },
      2025: { code: 'NOR', driverPoints: 423, constructor: 'McLaren', constructorPoints: 833 },
    };
    mockFetchJolpicaJson.mockRejectedValue(new Error('Jolpica must not be called for snapshot seasons'));
    for (const season of [2021, 2022, 2023, 2024, 2025]) {
      localStorage.clear();
      const file = path.join(process.cwd(), 'public', 'data', 'seasons', `${season}.json`);
      const parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown;
      mockFetchStaticJson.mockResolvedValue(parsed);
      const bundle = await getSeasonBundle(season);
      expect(bundle.partial).toBe(false);
      expect(bundle.standings.drivers[0].code).toBe(expected[season].code);
      expect(bundle.standings.drivers[0].points).toBe(expected[season].driverPoints);
      expect(bundle.standings.constructors[0].shortName).toBe(expected[season].constructor);
      expect(bundle.standings.constructors[0].points).toBe(expected[season].constructorPoints);
      expect(bundle.calendar.races.every((r) => r.status === 'completed' && r.winner)).toBe(true);
      expect(Object.keys(bundle.results.races)).toHaveLength(bundle.calendar.races.length);
      expect(bundle.fastestLaps.races.length).toBeGreaterThan(0);
    }
    expect(mockFetchJolpicaJson).not.toHaveBeenCalled();
  });

  it('labels only an in-progress current season as live', () => {
    const now = new Date('2026-06-01T12:00:00Z');
    expect(seasonPhaseLabel(2023, [{ status: 'completed' }], now)).toBe('Season Archive');
    expect(seasonPhaseLabel(2025, [{ status: 'completed' }], now)).toBe('Season Archive');
    expect(seasonPhaseLabel(2026, [{ status: 'completed' }, { status: 'next' }], now)).toBe('Season Live');
    expect(
      seasonPhaseLabel(2026, [{ status: 'completed' }, { status: 'cancelled' }], new Date('2026-12-28T12:00:00Z')),
    ).toBe('Season Complete');
    expect(seasonPhaseLabel(2026, [{ status: 'upcoming' }], new Date('2026-01-15T12:00:00Z'))).toBe('Season Preview');
    expect(seasonPhaseLabel(2027, [], now)).toBe('Season Preview');
  });

  it('reports which sections a partial bundle can actually render', () => {
    const partial = seasonDataAvailability({
      calendar: { races: [{ status: 'completed' }, { status: 'completed' }] },
      standings: { drivers: [{ name: 'Max Verstappen' }], constructors: [{ name: '', shortName: '' }] },
      results: { races: {} },
    });
    expect(partial).toEqual({
      hasDriverStandings: true,
      hasConstructorStandings: false,
      hasResults: false,
      hasWinners: false,
      latestWinnerAvailable: false,
    });

    const complete = completeSnapshot(2023);
    expect(
      seasonDataAvailability({ calendar: complete.calendar, standings: complete.standings, results: complete.results }),
    ).toEqual({
      hasDriverStandings: true,
      hasConstructorStandings: true,
      hasResults: true,
      hasWinners: true,
      latestWinnerAvailable: true,
    });
  });
});
