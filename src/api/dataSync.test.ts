// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockFetchJolpicaJson = vi.fn();

vi.mock('@/lib/jolpicaClient', () => ({
  fetchJolpicaJson: (...args: unknown[]) => mockFetchJolpicaJson(...args),
}));

import {
  clearDataSyncCache,
  getConstructorStandings,
  getDriverStandings,
  getLaps,
  getLastSyncStatus,
  getPitStops,
  getQualifying,
  getRaceResults,
  getRaces,
  getSeasons,
  getSprint,
  isCacheExpired,
  setLastSyncStatus,
  syncAllData,
} from './dataSync';

describe('dataSync API module', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it('caches simple Jolpica endpoints and expires stale entries', async () => {
    mockFetchJolpicaJson.mockResolvedValue({ MRData: { RaceTable: { Races: [{ round: '1' }] } } });

    const r1 = await getRaces(2025);
    const r2 = await getRaces(2025);
    expect(r1).toEqual(r2);
    expect(mockFetchJolpicaJson).toHaveBeenCalledTimes(1);
    expect(isCacheExpired('races_2025')).toBe(false);

    // Expire manually
    const raw = JSON.parse(localStorage.getItem('f1_data_sync_races_2025') ?? '{}');
    localStorage.setItem(
      'f1_data_sync_races_2025',
      JSON.stringify({ ...raw, timestamp: Date.now() - 2 * 60 * 60 * 1000 }),
    );
    expect(isCacheExpired('races_2025')).toBe(true);

    await getSeasons();
    await getRaceResults(2025, 1);
    await getDriverStandings(2025);
    await getConstructorStandings(2025);
    await getPitStops(2025, 1);
    await getLaps(2025, 1);
    expect(mockFetchJolpicaJson).toHaveBeenCalledTimes(7);

    clearDataSyncCache();
    expect(isCacheExpired('seasons')).toBe(true);
  });

  it('paginates and merges multi-page qualifying and sprint race tables', async () => {
    mockFetchJolpicaJson
      .mockResolvedValueOnce({
        MRData: {
          total: '150',
          limit: '100', // server capped the requested limit=1000 page size
          RaceTable: {
            Races: [{ round: '1', QualifyingResults: [{ position: '1' }] }],
          },
        },
      })
      .mockResolvedValueOnce({
        MRData: {
          total: '150',
          limit: '100',
          RaceTable: {
            Races: [
              { round: '1', QualifyingResults: [{ position: '2' }] },
              { round: '2', QualifyingResults: [{ position: '1' }] },
            ],
          },
        },
      });

    const quali = await getQualifying(2024);
    const races = quali.MRData?.RaceTable?.Races ?? [];
    expect(races).toHaveLength(2);
    expect((races[0] as { QualifyingResults?: unknown[] }).QualifyingResults).toHaveLength(2);
    // Stepped by the server-applied limit, not the requested page size.
    expect(mockFetchJolpicaJson.mock.calls[1][0]).toContain('offset=100');

    mockFetchJolpicaJson.mockResolvedValueOnce({
      MRData: { total: '20', RaceTable: { Races: [{ round: '3', SprintResults: [{ position: '1' }] }] } },
    });
    const sprint = await getSprint(2024);
    expect(sprint.MRData?.RaceTable?.Races).toHaveLength(1);
  });

  it('syncAllData only refreshes core datasets (no per-round stampede) and tracks failures', async () => {
    mockFetchJolpicaJson.mockImplementation(async (url: string) => {
      if (url.includes('qualifying')) throw new Error('rate limited');
      return { MRData: { total: '0', RaceTable: { Races: [] } } };
    });

    const status = await syncAllData(2026);
    expect(status.success).toBe(false);
    expect(status.failedKeys).toEqual(['qualifying']);
    expect(status.updatedKeys).toEqual(
      expect.arrayContaining(['seasons', 'races', 'driverStandings', 'constructorStandings']),
    );
    // Bounded request count: no results/pitstops/laps fan-out over 24 rounds.
    const urls = mockFetchJolpicaJson.mock.calls.map((c) => String(c[0]));
    expect(urls.length).toBeLessThanOrEqual(6);
    expect(urls.some((u) => u.includes('laps') || u.includes('pitstops'))).toBe(false);

    setLastSyncStatus(status);
    expect(getLastSyncStatus()?.failedKeys).toEqual(['qualifying']);
  });

  it('evicts corrupt cache entries instead of serving them forever', async () => {
    // Missing timestamp used to look fresh forever (NaN comparison).
    localStorage.setItem(
      'f1_data_sync_races_2025',
      JSON.stringify({ data: { MRData: { RaceTable: { Races: [{ round: '99' }] } } } }),
    );
    expect(isCacheExpired('races_2025')).toBe(true);
    expect(localStorage.getItem('f1_data_sync_races_2025')).toBeNull();

    // Unparseable JSON is evicted too.
    localStorage.setItem('f1_data_sync_seasons', '{not json');
    expect(isCacheExpired('seasons')).toBe(true);
    expect(localStorage.getItem('f1_data_sync_seasons')).toBeNull();

    // Entry without data is not returned as an undefined payload.
    localStorage.setItem('f1_data_sync_races_2024', JSON.stringify({ timestamp: Date.now() }));
    mockFetchJolpicaJson.mockResolvedValue({ MRData: { RaceTable: { Races: [{ round: '1' }] } } });
    const races = await getRaces(2024);
    expect(races.MRData?.RaceTable?.Races).toHaveLength(1);
    expect(mockFetchJolpicaJson).toHaveBeenCalled();
  });
});
