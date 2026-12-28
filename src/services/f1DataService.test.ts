// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockFetchStaticJson = vi.fn();
const mockFetchJolpicaJson = vi.fn();
const mockGetSeasonBundle = vi.fn();

vi.mock('@/hooks/useCachedData', () => ({
  fetchStaticJson: (...args: unknown[]) => mockFetchStaticJson(...args),
}));

vi.mock('@/lib/jolpicaClient', () => ({
  fetchJolpicaJson: (...args: unknown[]) => mockFetchJolpicaJson(...args),
}));

vi.mock('@/lib/seasonData', () => ({
  getSeasonBundle: (...args: unknown[]) => mockGetSeasonBundle(...args),
}));

import {
  clearCache,
  deleteAllManualResults,
  deleteManualResults,
  exportResultsAsJson,
  getAllManualResults,
  getCacheStatus,
  getGrandPrixCalendar,
  getManualResults,
  getRaceResults,
  saveManualResults,
} from './f1DataService';

describe('f1DataService', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it('loads 2026 calendar and results from local static JSON', async () => {
    mockFetchStaticJson.mockResolvedValueOnce({
      season: 2026,
      source: 'local',
      asOfDate: '2026-03-01',
      totalRounds: 1,
      races: [],
    });
    mockFetchStaticJson.mockResolvedValueOnce({
      season: 2026,
      asOfRound: 1,
      asOfDate: '2026-03-01',
      source: 'local',
      pointsSystem: '25-18-15',
      races: {},
    });

    const cal = await getGrandPrixCalendar(2026);
    const res = await getRaceResults(2026);
    expect(cal.source).toBe('local');
    expect(res.season).toBe(2026);
    expect(mockFetchStaticJson).toHaveBeenNthCalledWith(1, '/data/calendar.json');
    expect(mockFetchStaticJson).toHaveBeenNthCalledWith(2, '/data/results.json');
  });

  it('loads historical season data via getSeasonBundle', async () => {
    mockGetSeasonBundle.mockResolvedValue({
      calendar: { season: 2024, source: 'bundle', asOfDate: '2024-12-01', totalRounds: 24, races: [] },
      results: { season: 2024, asOfRound: 24, asOfDate: '2024-12-01', source: 'bundle', pointsSystem: '', races: {} },
    });

    const cal = await getGrandPrixCalendar(2024);
    const res = await getRaceResults(2024);
    expect(cal.season).toBe(2024);
    expect(res.asOfRound).toBe(24);
  });

  it('falls back to Jolpica API, normalizes races/results, and caches to localStorage', async () => {
    mockFetchStaticJson.mockRejectedValue(new Error('offline'));
    mockGetSeasonBundle.mockRejectedValue(new Error('bundle fail'));

    mockFetchJolpicaJson.mockResolvedValueOnce({
      MRData: {
        RaceTable: {
          Races: [
            {
              round: '1',
              raceName: 'Bahrain Grand Prix',
              date: '2020-03-01',
              Circuit: { circuitName: 'Bahrain International Circuit', Location: { locality: 'Sakhir', country: 'Bahrain' } },
            },
            {
              round: '2',
              raceName: 'Abu Dhabi Grand Prix',
              date: '2099-12-01',
              Sprint: { date: '2099-11-30' },
              Circuit: { circuitName: 'Yas Marina Circuit', Location: { locality: 'Abu Dhabi', country: 'UAE' } },
            },
          ],
        },
      },
    });

    const calendar = await getGrandPrixCalendar(2026);
    expect(calendar.races).toHaveLength(2);
    expect(calendar.races[0].status).toBe('completed');
    expect(calendar.races[1].status).toBe('next');
    expect(calendar.races[1].isSprint).toBe(true);

    // Second call uses localStorage cache instead of Jolpica
    const cachedCalendar = await getGrandPrixCalendar(2026);
    expect(cachedCalendar.races).toHaveLength(2);
    expect(mockFetchJolpicaJson).toHaveBeenCalledTimes(1);

    mockFetchJolpicaJson.mockResolvedValueOnce({
      MRData: {
        RaceTable: {
          Races: [
            {
              Results: [
                {
                  position: '1',
                  positionText: '1',
                  points: '25',
                  status: 'Finished',
                  Driver: { givenName: 'Max', familyName: 'Verstappen', code: 'VER', driverId: 'verstappen' },
                  Constructor: { name: 'Red Bull' },
                },
                {
                  position: '18',
                  positionText: 'R',
                  points: '0',
                  status: '+1 Lap',
                  Driver: { givenName: 'Lando', familyName: 'Norris', driverId: 'norris' },
                  Constructor: { name: 'McLaren' },
                },
              ],
            },
          ],
        },
      },
    });

    const roundResults = await getRaceResults(2026, 1);
    expect(roundResults.races[1].results[0]).toMatchObject({ pos: 1, code: 'VER', status: 'Finished' });
    expect(roundResults.races[1].results[1]).toMatchObject({ pos: null, code: 'NOR', status: 'Finished' });
  });

  it('fetches full-season results via Jolpica when bundle is unavailable', async () => {
    mockGetSeasonBundle.mockRejectedValue(new Error('unavailable'));
    localStorage.setItem(
      'f1_gp_cache_calendar_2023',
      JSON.stringify({
        timestamp: Date.now(),
        data: {
          season: 2023,
          source: 'test',
          asOfDate: '2023-12-01',
          totalRounds: 1,
          races: [
            {
              round: 1,
              name: 'Bahrain Grand Prix',
              circuit: 'Bahrain',
              locality: 'Sakhir',
              country: 'Bahrain',
              flag: '🇧🇭',
              date: '2023-03-05',
              weekendDates: '03 - 05 Mar',
              isSprint: false,
              status: 'completed',
            },
          ],
        },
      }),
    );

    mockFetchJolpicaJson.mockResolvedValueOnce({
      MRData: {
        RaceTable: {
          Races: [
            {
              Results: [
                { position: '1', positionText: '1', points: '25', status: 'Finished', Driver: { givenName: 'A', familyName: 'One', code: 'ONE', driverId: 'one' }, Constructor: { name: 'Team A' } },
                { position: '2', positionText: '2', points: '18', status: 'Finished', Driver: { givenName: 'B', familyName: 'Two', code: 'TWO', driverId: 'two' }, Constructor: { name: 'Team B' } },
                { position: '3', positionText: '3', points: '15', status: '2 Laps', Driver: { givenName: 'C', familyName: 'Three', code: 'THR', driverId: 'three' }, Constructor: { name: 'Team C' } },
              ],
            },
          ],
        },
      },
    });

    const full = await getRaceResults(2023);
    expect(full.races[1].results[2].status).toBe('DNF');
    expect(getCacheStatus().keys.length).toBeGreaterThan(0);
    clearCache();
    expect(getCacheStatus().keys).toHaveLength(0);
  });

  it('manages manual results CRUD and JSON export', () => {
    const sample = [{ pos: 1, driver: 'Max Verstappen', code: 'VER', team: 'Red Bull', points: 25, status: 'Finished' }];
    saveManualResults(2026, 4, sample);
    expect(getManualResults(2026, 4)).toEqual(sample);
    expect(getAllManualResults(2026)['4']).toEqual(sample);

    const exported = JSON.parse(exportResultsAsJson(2026)) as { season: number; source: string; races: Record<string, unknown> };
    expect(exported.season).toBe(2026);
    expect(exported.source).toBe('Manual Entry');
    expect(exported.races['4']).toBeTruthy();

    deleteManualResults(2026, 4);
    expect(getManualResults(2026, 4)).toBeNull();

    saveManualResults(2026, 5, sample);
    deleteAllManualResults(2026);
    expect(getAllManualResults(2026)).toEqual({});
  });
  it('evicts a corrupt cached calendar (missing timestamp) instead of serving it forever', async () => {
    mockFetchStaticJson.mockRejectedValue(new Error('offline'));
    localStorage.setItem(
      'f1_gp_cache_calendar_2026',
      JSON.stringify({ data: { season: 2026, source: 'stale-corrupt', races: [] } }),
    );
    mockFetchJolpicaJson.mockResolvedValueOnce({
      MRData: {
        RaceTable: {
          Races: [
            {
              round: '1',
              raceName: 'Bahrain Grand Prix',
              date: '2020-03-01',
              Circuit: { circuitName: 'Bahrain International Circuit', Location: { locality: 'Sakhir', country: 'Bahrain' } },
            },
          ],
        },
      },
    });
    const calendar = await getGrandPrixCalendar(2026);
    expect(calendar.source).toBe('Jolpica F1 API (Ergast)');
    expect(calendar.races).toHaveLength(1);
    expect(mockFetchJolpicaJson).toHaveBeenCalledTimes(1);
  });

  it('fetches per-round fallback results in parallel, not one round at a time', async () => {
    mockGetSeasonBundle.mockRejectedValue(new Error('unavailable'));
    const races = [1, 2, 3, 4].map((round) => ({
      round,
      name: `GP ${round}`,
      circuit: 'Test Circuit',
      locality: 'Test',
      country: 'Testland',
      flag: '',
      date: '2023-03-05',
      weekendDates: '03 - 05 Mar',
      isSprint: false,
      status: 'completed',
    }));
    localStorage.setItem(
      'f1_gp_cache_calendar_2023',
      JSON.stringify({
        timestamp: Date.now(),
        data: { season: 2023, source: 'test', asOfDate: '2023-12-01', totalRounds: 4, races },
      }),
    );
    let inFlight = 0;
    let peak = 0;
    mockFetchJolpicaJson.mockImplementation(async () => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 20));
      inFlight -= 1;
      return { MRData: { RaceTable: { Races: [{ Results: [] }] } } };
    });
    const full = await getRaceResults(2023);
    expect(Object.keys(full.races)).toHaveLength(4);
    expect(peak).toBeGreaterThan(1);
  });

  it('preserves the upstream error as cause when calendar load fails', async () => {
    mockFetchStaticJson.mockRejectedValue(new Error('offline'));
    const upstream = new Error('rate limited');
    mockFetchJolpicaJson.mockRejectedValue(upstream);
    await expect(getGrandPrixCalendar(2026)).rejects.toMatchObject({
      message: 'Failed to load Grand Prix calendar',
      cause: upstream,
    });
  });

});
