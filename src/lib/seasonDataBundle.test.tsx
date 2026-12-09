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

import { clearSeasonBundleCache, getSeasonBundle } from './seasonData';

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
});
