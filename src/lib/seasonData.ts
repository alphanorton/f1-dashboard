import axios from 'axios';
import { useQuery } from '@tanstack/react-query';
import { fetchStaticJson } from '@/hooks/useCachedData';
import type { GrandPrixCalendar, RaceResults } from '@/models/grandPrix';
import { circuitSlug } from '@/lib/trackPaths';
import {
  normalizeJolpicaCalendar,
  normalizeJolpicaFastestLaps,
  normalizeJolpicaResults,
  normalizeJolpicaStandings,
  type JolpicaConstructorStanding,
  type JolpicaDriverStanding,
  type JolpicaRaceWithResults,
  type SeasonBundle,
  type SeasonFastestLapsData,
  type SeasonStandingsData,
} from '@/lib/jolpicaNormalize';

export {
  SUPPORTED_SEASONS,
  DEFAULT_SEASON,
  isSupportedSeason,
  parseSeasonParam,
  normalizeTeamName,
  parseLapTimeSeconds,
  normalizeJolpicaResults,
  normalizeJolpicaCalendar,
  normalizeJolpicaStandings,
  normalizeJolpicaFastestLaps,
  type SupportedSeason,
  type StandingsDriver,
  type StandingsConstructor,
  type SeasonStandingsData,
  type FastestLapEntry,
  type SeasonFastestLapsData,
  type JolpicaDriverStanding,
  type JolpicaConstructorStanding,
  type JolpicaRaceWithResults,
  type SeasonBundle,
} from '@/lib/jolpicaNormalize';

interface JolpicaEnvelope {
  MRData?: {
    total?: string;
    limit?: string;
    offset?: string;
    RaceTable?: { Races?: JolpicaRaceWithResults[] };
    StandingsTable?: {
      StandingsLists?: Array<{
        round?: string;
        DriverStandings?: JolpicaDriverStanding[];
        ConstructorStandings?: JolpicaConstructorStanding[];
      }>;
    };
  };
}

// ---- Jolpica Network Client (Proxy-first + Paginated) -----------------------

const JOLPICA_PROXY = '/api/jolpica';
const JOLPICA_DIRECT = 'https://api.jolpi.ca/ergast/f1';
let jolpicaProxyState: 'unknown' | 'ok' | 'unavailable' = 'unknown';

async function fetchJolpicaEndpoint(pathAndQuery: string): Promise<JolpicaEnvelope> {
  const path = pathAndQuery.startsWith('/') ? pathAndQuery : `/${pathAndQuery}`;
  if (jolpicaProxyState !== 'unavailable') {
    try {
      const res = await axios.get<JolpicaEnvelope>(`${JOLPICA_PROXY}${path}`, {
        timeout: 15000,
        headers: { Accept: 'application/json' },
      });
      const contentType = String(res.headers?.['content-type'] ?? '');
      if (contentType.includes('text/html') || typeof res.data === 'string' || !res.data?.MRData) {
        jolpicaProxyState = 'unavailable';
      } else {
        jolpicaProxyState = 'ok';
        return res.data;
      }
    } catch {
      jolpicaProxyState = 'unavailable';
    }
  }

  const res = await axios.get<JolpicaEnvelope>(`${JOLPICA_DIRECT}${path}`, {
    timeout: 15000,
    headers: { Accept: 'application/json' },
  });
  return res.data;
}

function mergePaginatedRaces(pages: JolpicaRaceWithResults[][]): JolpicaRaceWithResults[] {
  const byRound = new Map<string, JolpicaRaceWithResults>();
  for (const list of pages) {
    for (const race of list) {
      const existing = byRound.get(race.round);
      if (!existing) {
        byRound.set(race.round, {
          ...race,
          Results: race.Results ? [...race.Results] : undefined,
          SprintResults: race.SprintResults ? [...race.SprintResults] : undefined,
        });
      } else {
        if (race.Results?.length) {
          existing.Results = [...(existing.Results ?? []), ...race.Results];
        }
        if (race.SprintResults?.length) {
          existing.SprintResults = [...(existing.SprintResults ?? []), ...race.SprintResults];
        }
      }
    }
  }
  return Array.from(byRound.values()).sort((a, b) => Number(a.round) - Number(b.round));
}

async function fetchAllJolpicaRaces(basePath: string, pageSize = 100): Promise<JolpicaRaceWithResults[]> {
  const first = await fetchJolpicaEndpoint(`${basePath}?limit=${pageSize}&offset=0`);
  const firstRaces = first.MRData?.RaceTable?.Races ?? [];
  const total = Number.parseInt(first.MRData?.total ?? '0', 10);
  if (!Number.isFinite(total) || total <= pageSize) {
    return firstRaces;
  }

  const offsets: number[] = [];
  for (let offset = pageSize; offset < total && offset < 1200; offset += pageSize) {
    offsets.push(offset);
  }
  const rest = await Promise.all(
    offsets.map(async (offset) => {
      const page = await fetchJolpicaEndpoint(`${basePath}?limit=${pageSize}&offset=${offset}`);
      return page.MRData?.RaceTable?.Races ?? [];
    }),
  );
  return mergePaginatedRaces([firstRaces, ...rest]);
}

// ---- Unified Season Bundle & Cache ------------------------------------------

const BUNDLE_CACHE_PREFIX = 'f1_season_bundle_v1_';
const HISTORICAL_TTL_MS = 24 * 60 * 60 * 1000;
const inflightBundles = new Map<number, Promise<SeasonBundle>>();

function readStoredBundle(season: number): SeasonBundle | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${BUNDLE_CACHE_PREFIX}${season}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { timestamp: number; data: SeasonBundle };
    if (!parsed?.data || Date.now() - parsed.timestamp > HISTORICAL_TTL_MS) {
      localStorage.removeItem(`${BUNDLE_CACHE_PREFIX}${season}`);
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

function writeStoredBundle(season: number, data: SeasonBundle): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(`${BUNDLE_CACHE_PREFIX}${season}`, JSON.stringify({ timestamp: Date.now(), data }));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearSeasonBundleCache(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith(BUNDLE_CACHE_PREFIX))
      .forEach((k) => localStorage.removeItem(k));
  } catch {
    // Ignore storage errors
  }
}

async function load2026Bundle(): Promise<SeasonBundle> {
  const [calendar, standings, results, fastestLaps] = await Promise.all([
    fetchStaticJson<GrandPrixCalendar>('/data/calendar.json'),
    fetchStaticJson<SeasonStandingsData>('/data/standings.json'),
    fetchStaticJson<RaceResults>('/data/results.json'),
    fetchStaticJson<SeasonFastestLapsData>('/data/fastest_laps_2026.json'),
  ]);
  return { season: 2026, calendar, standings, results, fastestLaps };
}

async function loadHistoricalBundle(season: number): Promise<SeasonBundle> {
  const cached = readStoredBundle(season);
  if (cached) return cached;

  const [scheduleEnv, driverStandingsEnv, constructorStandingsEnv, resultRaces, sprintRaces, fastestEnv] =
    await Promise.all([
      fetchJolpicaEndpoint(`/${season}.json?limit=100`),
      fetchJolpicaEndpoint(`/${season}/driverStandings.json?limit=100`),
      fetchJolpicaEndpoint(`/${season}/constructorStandings.json?limit=100`),
      fetchAllJolpicaRaces(`/${season}/results.json`, 100),
      fetchAllJolpicaRaces(`/${season}/sprint.json`, 100).catch(() => [] as JolpicaRaceWithResults[]),
      fetchJolpicaEndpoint(`/${season}/fastest/1/results.json?limit=100`).catch(() => ({} as JolpicaEnvelope)),
    ]);

  const scheduleRaces = scheduleEnv.MRData?.RaceTable?.Races ?? [];
  const driverStandings = driverStandingsEnv.MRData?.StandingsTable?.StandingsLists?.[0]?.DriverStandings ?? [];
  const constructorStandings =
    constructorStandingsEnv.MRData?.StandingsTable?.StandingsLists?.[0]?.ConstructorStandings ?? [];
  const fastestRaces = fastestEnv.MRData?.RaceTable?.Races ?? [];

  if (scheduleRaces.length === 0 && driverStandings.length === 0) {
    throw new Error(`No Formula 1 data returned for ${season}.`);
  }

  const results = normalizeJolpicaResults(season, resultRaces, sprintRaces);
  const calendar = normalizeJolpicaCalendar(season, scheduleRaces, results);
  const standings = normalizeJolpicaStandings(season, driverStandings, constructorStandings, calendar, results);
  const fastestLaps = normalizeJolpicaFastestLaps(
    season,
    fastestRaces.length > 0 ? fastestRaces : resultRaces,
    calendar,
    circuitSlug,
  );

  const bundle: SeasonBundle = { season, calendar, standings, results, fastestLaps };
  writeStoredBundle(season, bundle);
  return bundle;
}

export async function getSeasonBundle(season: number): Promise<SeasonBundle> {
  const existing = inflightBundles.get(season);
  if (existing) return existing;

  const promise = (season === 2026 ? load2026Bundle() : loadHistoricalBundle(season)).finally(() => {
    inflightBundles.delete(season);
  });
  inflightBundles.set(season, promise);
  return promise;
}

export function useSeasonBundle(season: number) {
  return useQuery({
    queryKey: ['season-bundle', season],
    queryFn: () => getSeasonBundle(season),
    staleTime: season === 2026 ? 1000 * 60 * 5 : 1000 * 60 * 60,
    gcTime: 1000 * 60 * 60,
    retry: 1,
  });
}
