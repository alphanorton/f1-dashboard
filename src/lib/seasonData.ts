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

function emptyStandings(season: number, calendar: GrandPrixCalendar): SeasonStandingsData {
  return {
    season,
    asOfRound: 0,
    asOfRace: '',
    lastUpdated: calendar.asOfDate ?? '',
    remainingRaces: calendar.races.filter((r) => r.status === 'upcoming' || r.status === 'next').length,
    drivers: [],
    constructors: [],
  };
}

function emptyResults(season: number): RaceResults {
  return {
    season,
    asOfRound: 0,
    asOfDate: '',
    source: '',
    pointsSystem: '25-18-15-12-10-8-6-4-2-1',
    races: {},
  };
}

function emptyFastestLaps(season: number): SeasonFastestLapsData {
  return {
    season,
    source: '',
    asOfDate: '',
    races: [],
    needs_review: [],
  };
}

async function load2026Bundle(): Promise<SeasonBundle> {
  try {
    const [calendarRes, standingsRes, resultsRes, fastestRes] = await Promise.allSettled([
      fetchStaticJson<GrandPrixCalendar>('/data/calendar.json'),
      fetchStaticJson<SeasonStandingsData>('/data/standings.json'),
      fetchStaticJson<RaceResults>('/data/results.json'),
      fetchStaticJson<SeasonFastestLapsData>('/data/fastest_laps_2026.json'),
    ]);

    if (calendarRes.status !== 'fulfilled' || !Array.isArray(calendarRes.value?.races)) {
      throw calendarRes.status === 'rejected'
        ? calendarRes.reason
        : new Error('Invalid 2026 calendar payload.');
    }

    const calendar = calendarRes.value;
    const standings = standingsRes.status === 'fulfilled' ? standingsRes.value : emptyStandings(2026, calendar);
    const results = resultsRes.status === 'fulfilled' ? resultsRes.value : emptyResults(2026);
    const fastestLaps = fastestRes.status === 'fulfilled' ? fastestRes.value : emptyFastestLaps(2026);

    const bundle: SeasonBundle = { season: 2026, calendar, standings, results, fastestLaps };
    if (standingsRes.status === 'fulfilled' && resultsRes.status === 'fulfilled') {
      writeStoredBundle(2026, bundle);
    }
    return bundle;
  } catch (err) {
    const staleFallback = readStoredBundle(2026, true);
    if (staleFallback) return staleFallback;
    throw err;
  }
}

async function loadHistoricalBundle(season: number): Promise<SeasonBundle> {
  const cached = readStoredBundle(season, false);
  if (cached) return cached;

  try {
    const [scheduleRes, driverStandingsRes, constructorStandingsRes, resultRacesRes, sprintRacesRes, fastestRes] =
      await Promise.allSettled([
        fetchJolpicaEndpoint(`/${season}.json?limit=100`),
        fetchJolpicaEndpoint(`/${season}/driverStandings.json?limit=100`),
        fetchJolpicaEndpoint(`/${season}/constructorStandings.json?limit=100`),
        fetchAllJolpicaRaces(`/${season}/results.json`, 100),
        fetchAllJolpicaRaces(`/${season}/sprint.json`, 100),
        fetchJolpicaEndpoint(`/${season}/fastest/1/results.json?limit=100`),
      ]);

    const scheduleRaces =
      scheduleRes.status === 'fulfilled' ? (scheduleRes.value.MRData?.RaceTable?.Races ?? []) : [];
    const driverStandings =
      driverStandingsRes.status === 'fulfilled'
        ? (driverStandingsRes.value.MRData?.StandingsTable?.StandingsLists?.[0]?.DriverStandings ?? [])
        : [];
    const constructorStandings =
      constructorStandingsRes.status === 'fulfilled'
        ? (constructorStandingsRes.value.MRData?.StandingsTable?.StandingsLists?.[0]?.ConstructorStandings ?? [])
        : [];
    const resultRaces = resultRacesRes.status === 'fulfilled' ? resultRacesRes.value : [];
    const sprintRaces = sprintRacesRes.status === 'fulfilled' ? sprintRacesRes.value : [];
    const fastestRaces =
      fastestRes.status === 'fulfilled' ? (fastestRes.value.MRData?.RaceTable?.Races ?? []) : [];

    if (scheduleRaces.length === 0 && driverStandings.length === 0) {
      if (scheduleRes.status === 'rejected') throw scheduleRes.reason;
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
    if (
      scheduleRes.status === 'fulfilled' &&
      driverStandingsRes.status === 'fulfilled' &&
      resultRacesRes.status === 'fulfilled'
    ) {
      writeStoredBundle(season, bundle);
    }
    return bundle;
  } catch (err) {
    // Serve stale cached snapshot if the upstream API is temporarily unavailable or rate-limited
    const staleFallback = readStoredBundle(season, true);
    if (staleFallback) return staleFallback;
    throw err;
  }
}

export async function getSeasonBundle(season: number): Promise<SeasonBundle> {
  const safeSeason = Number.isFinite(season) ? season : 2026;
  const existing = inflightBundles.get(safeSeason);
  if (existing) return existing;

  const promise = (safeSeason === 2026 ? load2026Bundle() : loadHistoricalBundle(safeSeason)).finally(() => {
    inflightBundles.delete(safeSeason);
  });
  inflightBundles.set(safeSeason, promise);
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
