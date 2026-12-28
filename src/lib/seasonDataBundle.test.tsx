// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockFetchStaticJson = vi.fn();
const mockFetchJolpicaJson = vi.fn();

vi.mock('@/hooks/useCachedData', () => ({
  fetchStaticJson: (...args: unknown[]) => mockFetchStaticJson(...args),
}));

vi.mock('@/lib/jolpicaClient', () => ({
  fetchJolpicaJson: (...args: unknown[]) => mockFetchJolpicaJson(...args),
}));

import { clearSeasonBundleCache, getSeasonBundle, SeasonDataError } from './seasonData';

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

});
