import { useQuery } from '@tanstack/react-query';
import { fetchStaticJson } from '@/hooks/useCachedData';
import type { GrandPrixCalendar, RaceResults } from '@/models/grandPrix';
import { circuitSlug } from '@/lib/trackPaths';
import { fetchJolpicaJson } from '@/lib/jolpicaClient';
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

// ---- Jolpica Network Client (Shared Rate-Limited + Paginated) -------------

async function fetchJolpicaEndpoint(pathAndQuery: string): Promise<JolpicaEnvelope> {
  return fetchJolpicaJson<JolpicaEnvelope>(pathAndQuery);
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
  // All offset calls go through jolpicaClient's shared concurrency/rate limiter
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
const HISTORICAL_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const inflightBundles = new Map<number, Promise<SeasonBundle>>();

function isValidBundle(data: SeasonBundle | null | undefined): data is SeasonBundle {
  return Boolean(
    data &&
      Array.isArray(data.calendar?.races) &&
      data.calendar.races.length > 0 &&
      Array.isArray(data.standings?.drivers) &&
      data.standings.drivers.length > 0,
  );
}

function readStoredBundle(season: number, allowStale = false): SeasonBundle | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${BUNDLE_CACHE_PREFIX}${season}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { timestamp: number; data: SeasonBundle };
    if (!isValidBundle(parsed?.data)) {
      localStorage.removeItem(`${BUNDLE_CACHE_PREFIX}${season}`);
      return null;
    }
    const isExpired = Date.now() - parsed.timestamp > HISTORICAL_TTL_MS;
    if (isExpired && !allowStale) {
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

function writeStoredBundle(season: number, data: SeasonBundle): void {
  if (typeof localStorage === 'undefined' || !isValidBundle(data)) return;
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
  const cached = readStoredBundle(season, false);
  if (cached) return cached;

  try {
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
  } catch (err) {
    // Serve stale cached snapshot if the upstream API is temporarily unavailable or rate-limited
    const staleFallback = readStoredBundle(season, true);
    if (staleFallback) return staleFallback;
    throw err;
  }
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
    staleTime: season === 2026 ? 1000 * 60 * 5 : 1000 * 60 * 60 * 24,
    gcTime: 1000 * 60 * 60 * 24,
    retry: 2,
    retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 6000),
    refetchOnWindowFocus: false,
  });
}
