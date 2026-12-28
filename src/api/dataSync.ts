import { fetchJolpicaJson } from '@/lib/jolpicaClient';
import { isSnapshotQualifyingSeason, loadSnapshotQualifying } from '@/lib/snapshotQualifying';

const CACHE_PREFIX = 'f1_data_sync_';
const CACHE_EXPIRY_MS = 60 * 60 * 1000;

interface CacheEntry<T> {
  data: T;
  timestamp: number;
}

function getCached<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    const entry = JSON.parse(raw) as Partial<CacheEntry<T>> | null;
    // Corrupt entries are evicted, never served: a missing/NaN timestamp used
    // to look fresh forever, and a missing `data` was returned as `undefined`
    // payload to callers that only check for null.
    if (
      !entry ||
      typeof entry !== 'object' ||
      typeof entry.timestamp !== 'number' ||
      !Number.isFinite(entry.timestamp) ||
      entry.timestamp > Date.now() + 60_000 ||
      entry.data === undefined ||
      entry.data === null
    ) {
      localStorage.removeItem(CACHE_PREFIX + key);
      return null;
    }
    if (Date.now() - entry.timestamp > CACHE_EXPIRY_MS) {
      localStorage.removeItem(CACHE_PREFIX + key);
      return null;
    }
    return entry.data;
  } catch {
    try {
      localStorage.removeItem(CACHE_PREFIX + key);
    } catch {
      // Storage may be unavailable; cache cleanup is best-effort.
    }
    return null;
  }
}

function setCached<T>(key: string, data: T): void {
  try {
    const entry: CacheEntry<T> = { data, timestamp: Date.now() };
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(entry));
  } catch {
    // Storage may be unavailable or full; caching is best-effort.
  }
}

async function fetchJson<T>(pathAndQuery: string): Promise<T> {
  return fetchJolpicaJson<T>(pathAndQuery);
}

async function fetchWithCache<T>(key: string, pathAndQuery: string): Promise<T> {
  const cached = getCached<T>(key);
  if (cached !== null) return cached;
  const data = await fetchJson<T>(pathAndQuery);
  setCached(key, data);
  return data;
}

const jolpica = '';

export interface SyncStatus {
  success: boolean;
  updatedKeys: string[];
  failedKeys: string[];
  timestamp: string;
}

let inflightSync: Promise<SyncStatus> | null = null;

/**
 * Refreshes only the small core datasets (seasons, calendar, qualifying,
 * standings) — at most a handful of Jolpica requests through the shared
 * rate limiter.
 *
 * This previously fired 77 tasks at once (results + pitstops + laps for all
 * 24 rounds), saturating the limiter's concurrency slots and its
 * 22-requests-per-10s window and starving the season bundle the pages were
 * actually waiting on. Per-round data is fetched on demand by the
 * getRaceResults/getPitStops/getLaps getters instead. Concurrent calls
 * share one in-flight sync.
 */
export async function syncAllData(season: number = 2026): Promise<SyncStatus> {
  if (inflightSync) return inflightSync;
  const run = (async (): Promise<SyncStatus> => {
    const updatedKeys: string[] = [];
    const failedKeys: string[] = [];

    const tasks: Array<{ label: string; run: () => Promise<unknown> }> = [
      { label: 'seasons', run: () => getSeasons() },
      { label: 'races', run: () => getRaces(season) },
      { label: 'qualifying', run: () => getQualifying(season) },
      { label: 'driverStandings', run: () => getDriverStandings(season) },
      { label: 'constructorStandings', run: () => getConstructorStandings(season) },
    ];

    await Promise.allSettled(
      tasks.map(async (t) => {
        try {
          await t.run();
          updatedKeys.push(t.label);
        } catch {
          failedKeys.push(t.label);
        }
      })
    );

    return {
      success: failedKeys.length === 0,
      updatedKeys,
      failedKeys,
      timestamp: new Date().toISOString(),
    };
  })();
  inflightSync = run.finally(() => {
    inflightSync = null;
  });
  return inflightSync;
}

export interface JolpicaMRDataResponse<T = Record<string, unknown>> {
  MRData?: {
    total?: string;
    limit?: string;
    offset?: string;
    RaceTable?: {
      Races?: T[];
    };
    [key: string]: unknown;
  };
}

interface PaginatableRace {
  round?: string;
  QualifyingResults?: unknown[];
  SprintResults?: unknown[];
  Results?: unknown[];
}

function mergeRacePages<T extends PaginatableRace>(pages: T[][]): T[] {
  const byRound = new Map<string, T>();
  for (const list of pages) {
    for (const race of list) {
      const key = String(race.round ?? '');
      const existing = byRound.get(key);
      if (!existing) {
        byRound.set(key, {
          ...race,
          ...(race.QualifyingResults ? { QualifyingResults: [...race.QualifyingResults] } : {}),
          ...(race.SprintResults ? { SprintResults: [...race.SprintResults] } : {}),
          ...(race.Results ? { Results: [...race.Results] } : {}),
        });
      } else {
        if (race.QualifyingResults?.length) {
          existing.QualifyingResults = [...(existing.QualifyingResults ?? []), ...race.QualifyingResults];
        }
        if (race.SprintResults?.length) {
          existing.SprintResults = [...(existing.SprintResults ?? []), ...race.SprintResults];
        }
        if (race.Results?.length) {
          existing.Results = [...(existing.Results ?? []), ...race.Results];
        }
      }
    }
  }
  return Array.from(byRound.values()).sort((a, b) => Number(a.round ?? 0) - Number(b.round ?? 0));
}

async function fetchPaginatedRaceTable<T extends PaginatableRace>(
  cacheKey: string,
  basePath: string,
  pageSize = 1000
): Promise<JolpicaMRDataResponse<T>> {
  const cached = getCached<JolpicaMRDataResponse<T>>(cacheKey);
  if (cached !== null) return cached;

  // Ask for a large page first (a season of qualifying/sprint rows fits in one
  // request); if the server caps the page size, MRData.limit reports the cap
  // actually applied and pagination steps by that so no rows are dropped.
  const first = await fetchJson<JolpicaMRDataResponse<T>>(`${basePath}?limit=${pageSize}&offset=0`);
  const firstRaces = first.MRData?.RaceTable?.Races ?? [];
  const total = Number.parseInt(first.MRData?.total ?? '0', 10);
  const appliedLimit = Number.parseInt(first.MRData?.limit ?? '', 10);
  const step = Number.isFinite(appliedLimit) && appliedLimit > 0 ? appliedLimit : pageSize;

  if (!Number.isFinite(total) || total <= step || firstRaces.length === 0) {
    setCached(cacheKey, first);
    return first;
  }

  const offsets: number[] = [];
  for (let offset = step; offset < total && offset < 3000; offset += step) {
    offsets.push(offset);
  }

  const restPages = await Promise.all(
    offsets.map(async (offset) => {
      const page = await fetchJson<JolpicaMRDataResponse<T>>(`${basePath}?limit=${pageSize}&offset=${offset}`);
      return page.MRData?.RaceTable?.Races ?? [];
    })
  );

  const merged: JolpicaMRDataResponse<T> = {
    MRData: {
      ...(first.MRData ?? {}),
      RaceTable: {
        ...(first.MRData?.RaceTable ?? {}),
        Races: mergeRacePages([firstRaces, ...restPages]),
      },
    },
  };
  setCached(cacheKey, merged);
  return merged;
}

export async function getSeasons() {
  return fetchWithCache<JolpicaMRDataResponse>('seasons', `${jolpica}/seasons.json?limit=100`);
}

export async function getRaces(season: number) {
  return fetchWithCache<JolpicaMRDataResponse>(`races_${season}`, `${jolpica}/${season}/races.json?limit=30`);
}

export async function getRaceResults(season: number, round: number) {
  return fetchWithCache<JolpicaMRDataResponse>(`results_${season}_${round}`, `${jolpica}/${season}/${round}/results.json`);
}

/**
 * Season qualifying classifications (Grand Prix qualifying only; sprint
 * qualifying/shootout is not in the Jolpica qualifying endpoint).
 *
 * Completed seasons 2021-2025 are served from the bundled season snapshot
 * (offline, instant, no Jolpica rate-limit exposure); runtime Jolpica is
 * only a fallback when the snapshot is missing or fails validation, and its
 * errors still propagate so callers keep their timeout/error/retry UI.
 * 2026 has no bundled qualifying data and keeps the existing Jolpica route.
 */
export async function getQualifying<T extends PaginatableRace = Record<string, unknown>>(season: number) {
  if (isSnapshotQualifyingSeason(season)) {
    const snapshotRaces = await loadSnapshotQualifying(season);
    if (snapshotRaces) {
      const total = snapshotRaces.reduce((sum, race) => sum + race.QualifyingResults.length, 0);
      const response: JolpicaMRDataResponse<T> = {
        MRData: {
          total: String(total),
          limit: String(total),
          offset: '0',
          RaceTable: { Races: snapshotRaces as unknown as T[] },
        },
      };
      return response;
    }
  }
  return fetchPaginatedRaceTable<T>(`qualifying_v2_${season}`, `${jolpica}/${season}/qualifying.json`);
}

export async function getSprint<T extends PaginatableRace = Record<string, unknown>>(season: number) {
  return fetchPaginatedRaceTable<T>(`sprint_v2_${season}`, `${jolpica}/${season}/sprint.json`);
}

export async function getDriverStandings(season: number) {
  return fetchWithCache<JolpicaMRDataResponse>(`driverStandings_${season}`, `${jolpica}/${season}/driverStandings.json`);
}

export async function getConstructorStandings(season: number) {
  return fetchWithCache<JolpicaMRDataResponse>(`constructorStandings_${season}`, `${jolpica}/${season}/constructorStandings.json`);
}

export async function getPitStops(season: number, round: number) {
  return fetchWithCache<JolpicaMRDataResponse>(`pitstops_${season}_${round}`, `${jolpica}/${season}/${round}/pitstops.json?limit=100`);
}

export async function getLaps(season: number, round: number) {
  return fetchWithCache<JolpicaMRDataResponse>(`laps_${season}_${round}`, `${jolpica}/${season}/${round}/laps.json?limit=2000`);
}

export function getLastSyncStatus(): SyncStatus | null {
  return getCached<SyncStatus>('lastSyncStatus');
}

export function setLastSyncStatus(status: SyncStatus): void {
  setCached('lastSyncStatus', status);
}

export function isCacheExpired(key: string): boolean {
  return getCached(key) === null;
}

export function clearDataSyncCache(): void {
  try {
    const keys = Object.keys(localStorage);
    keys.forEach((key) => {
      if (key.startsWith(CACHE_PREFIX)) {
        localStorage.removeItem(key);
      }
    });
  } catch {
    // Storage may be unavailable; cache cleanup is best-effort.
  }
}
