// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockFetchJolpicaJson = vi.fn();
const mockLoadSnapshotQualifying = vi.fn();

vi.mock('@/lib/jolpicaClient', () => ({
  fetchJolpicaJson: (...args: unknown[]) => mockFetchJolpicaJson(...args),
}));

vi.mock('@/lib/snapshotQualifying', () => ({
  isSnapshotQualifyingSeason: (season: number) => season >= 2021 && season <= 2025,
  loadSnapshotQualifying: (...args: unknown[]) => mockLoadSnapshotQualifying(...args),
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
    // Default: no usable snapshot, so qualifying exercises the Jolpica route.
    mockLoadSnapshotQualifying.mockResolvedValue(null);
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

  it('serves archive-season qualifying from the bundled snapshot without touching Jolpica', async () => {
    mockLoadSnapshotQualifying.mockResolvedValue([
      {
        round: '1',
        raceName: 'Bahrain Grand Prix',
        QualifyingResults: [
          { position: '1', Driver: { code: 'VER' } },
          { position: '2', Driver: { code: 'PER' } },
        ],
      },
    ]);
    mockFetchJolpicaJson.mockRejectedValue(new Error('Jolpica must not be called'));

    const quali = await getQualifying(2023);
    expect(mockLoadSnapshotQualifying).toHaveBeenCalledWith(2023);
    expect(mockFetchJolpicaJson).not.toHaveBeenCalled();
    expect(quali.MRData?.total).toBe('2');
    expect(quali.MRData?.RaceTable?.Races).toHaveLength(1);
  });

  it('falls back to Jolpica when the snapshot qualifying is missing/invalid, and errors propagate', async () => {
    mockLoadSnapshotQualifying.mockResolvedValue(null);
    mockFetchJolpicaJson.mockResolvedValueOnce({
      MRData: {
        total: '20',
        limit: '1000',
        RaceTable: { Races: [{ round: '1', QualifyingResults: [{ position: '1' }] }] },
      },
    });
    const quali = await getQualifying(2023);
    expect(mockFetchJolpicaJson).toHaveBeenCalledWith('/2023/qualifying.json?limit=1000&offset=0');
    expect(quali.MRData?.RaceTable?.Races).toHaveLength(1);

    // Both snapshot and Jolpica failing must reject so the H2H error/retry
    // UI (with its timeout) still surfaces instead of an empty result.
    localStorage.clear();
    const upstream = new Error('rate limited');
    mockFetchJolpicaJson.mockRejectedValueOnce(upstream);
    await expect(getQualifying(2023)).rejects.toBe(upstream);
  });

  it('keeps 2026 qualifying on the existing Jolpica route (no bundled data)', async () => {
    mockFetchJolpicaJson.mockResolvedValue({
      MRData: { total: '0', limit: '1000', RaceTable: { Races: [] } },
    });
    await getQualifying(2026);
    expect(mockLoadSnapshotQualifying).not.toHaveBeenCalled();
    expect(mockFetchJolpicaJson).toHaveBeenCalledWith('/2026/qualifying.json?limit=1000&offset=0');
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
