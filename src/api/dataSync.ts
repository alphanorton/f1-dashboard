import axios from 'axios';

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
    const entry: CacheEntry<T> = JSON.parse(raw);
    if (Date.now() - entry.timestamp > CACHE_EXPIRY_MS) {
      localStorage.removeItem(CACHE_PREFIX + key);
      return null;
    }
    return entry.data;
  } catch {
    return null;
  }
}

function setCached<T>(key: string, data: T): void {
  try {
    const entry: CacheEntry<T> = { data, timestamp: Date.now() };
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(entry));
  } catch {}
}

const JOLPICA_PROXY = '/api/jolpica';
const JOLPICA_DIRECT = 'https://api.jolpi.ca/ergast/f1';
let jolpicaProxyState: 'unknown' | 'ok' | 'unavailable' = 'unknown';

async function fetchJson<T>(pathAndQuery: string): Promise<T> {
  const path = pathAndQuery.startsWith('/') ? pathAndQuery : `/${pathAndQuery}`;
  if (jolpicaProxyState !== 'unavailable') {
    try {
      const res = await axios.get<T>(`${JOLPICA_PROXY}${path}`, {
        timeout: 15000,
        headers: { Accept: 'application/json' },
      });
      const contentType = String(res.headers?.['content-type'] ?? '');
      if (contentType.includes('text/html') || typeof res.data === 'string') {
        jolpicaProxyState = 'unavailable';
      } else {
        jolpicaProxyState = 'ok';
        return res.data;
      }
    } catch {
      jolpicaProxyState = 'unavailable';
    }
  }
  const res = await axios.get<T>(`${JOLPICA_DIRECT}${path}`, {
    timeout: 15000,
    headers: { Accept: 'application/json' },
  });
  return res.data;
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

export async function syncAllData(season: number = 2026): Promise<SyncStatus> {
  const updatedKeys: string[] = [];
  const failedKeys: string[] = [];

  const tasks: Array<{ key: string; url: string; label: string }> = [
    { key: 'seasons', url: `${jolpica}/seasons.json?limit=100`, label: 'seasons' },
    { key: `races_${season}`, url: `${jolpica}/${season}/races.json?limit=30`, label: 'races' },
    { key: `qualifying_${season}`, url: `${jolpica}/${season}/qualifying.json?limit=500`, label: 'qualifying' },
    { key: `driverStandings_${season}`, url: `${jolpica}/${season}/driverStandings.json`, label: 'driverStandings' },
    { key: `constructorStandings_${season}`, url: `${jolpica}/${season}/constructorStandings.json`, label: 'constructorStandings' },
  ];

  for (let round = 1; round <= 24; round++) {
    tasks.push({
      key: `results_${season}_${round}`,
      url: `${jolpica}/${season}/${round}/results.json`,
      label: `results round ${round}`,
    });
    tasks.push({
      key: `pitstops_${season}_${round}`,
      url: `${jolpica}/${season}/${round}/pitstops.json?limit=100`,
      label: `pitstops round ${round}`,
    });
    tasks.push({
      key: `laps_${season}_${round}`,
      url: `${jolpica}/${season}/${round}/laps.json?limit=2000`,
      label: `laps round ${round}`,
    });
  }

  await Promise.allSettled(
    tasks.map(async (t) => {
      try {
        await fetchWithCache(t.key, t.url);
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
  pageSize = 100
): Promise<JolpicaMRDataResponse<T>> {
  const cached = getCached<JolpicaMRDataResponse<T>>(cacheKey);
  if (cached !== null) return cached;

  const first = await fetchJson<JolpicaMRDataResponse<T>>(`${basePath}?limit=${pageSize}&offset=0`);
  const firstRaces = first.MRData?.RaceTable?.Races ?? [];
  const total = Number.parseInt(first.MRData?.total ?? '0', 10);

  if (!Number.isFinite(total) || total <= pageSize) {
    setCached(cacheKey, first);
    return first;
  }

  const offsets: number[] = [];
  for (let offset = pageSize; offset < total && offset < 1200; offset += pageSize) {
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

export async function getQualifying<T extends PaginatableRace = Record<string, unknown>>(season: number) {
  return fetchPaginatedRaceTable<T>(`qualifying_v2_${season}`, `${jolpica}/${season}/qualifying.json`, 100);
}

export async function getSprint<T extends PaginatableRace = Record<string, unknown>>(season: number) {
  return fetchPaginatedRaceTable<T>(`sprint_v2_${season}`, `${jolpica}/${season}/sprint.json`, 100);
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
  } catch {}
}
