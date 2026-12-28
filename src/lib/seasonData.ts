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

/**
 * Typed failure for a season bundle load, so pages can show error + retry
 * (via `useSeasonBundle`'s `error` / `refetch`) instead of an endless skeleton.
 * `kind: 'timeout'` means the overall bundle deadline was hit before core
 * calendar/standings data arrived; `'no_data'` means the upstream answered
 * without usable core data. The underlying client error is kept as `cause`.
 */
export class SeasonDataError extends Error {
  readonly kind: 'timeout' | 'no_data';
  readonly season: number;
  constructor(kind: 'timeout' | 'no_data', season: number, message: string, cause?: unknown) {
    super(message);
    this.name = 'SeasonDataError';
    this.kind = kind;
    this.season = season;
    if (cause !== undefined) {
      (this as Error & { cause?: unknown }).cause = cause;
    }
  }
}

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

async function fetchJolpicaEndpoint(pathAndQuery: string, signal?: AbortSignal): Promise<JolpicaEnvelope> {
  return fetchJolpicaJson<JolpicaEnvelope>(pathAndQuery, signal ? { signal } : {});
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

/**
 * Fetches every page of a race-table endpoint.
 *
 * Requests a large page first (a full season of results is ~500 rows, so this is
 * normally ONE request instead of five sequential waves through the rate limiter —
 * the main reason cold historical seasons took 15-20s). If the server caps the page
 * size below what was asked for, `MRData.limit` reports the cap actually applied and
 * pagination steps by that, so no rows are silently dropped.
 */
async function fetchAllJolpicaRaces(
  basePath: string,
  signal?: AbortSignal,
  pageSize = 1000,
): Promise<JolpicaRaceWithResults[]> {
  const first = await fetchJolpicaEndpoint(`${basePath}?limit=${pageSize}&offset=0`, signal);
  const firstRaces = first.MRData?.RaceTable?.Races ?? [];
  const total = Number.parseInt(first.MRData?.total ?? '0', 10);
  const appliedLimit = Number.parseInt(first.MRData?.limit ?? '', 10);
  const step = Number.isFinite(appliedLimit) && appliedLimit > 0 ? appliedLimit : pageSize;
  if (!Number.isFinite(total) || total <= step || firstRaces.length === 0) {
    return firstRaces;
  }

  const offsets: number[] = [];
  for (let offset = step; offset < total && offset < 3000; offset += step) {
    offsets.push(offset);
  }
  // All offset calls go through jolpicaClient's shared concurrency/rate limiter
  const rest = await Promise.all(
    offsets.map(async (offset) => {
      const page = await fetchJolpicaEndpoint(`${basePath}?limit=${pageSize}&offset=${offset}`, signal);
      return page.MRData?.RaceTable?.Races ?? [];
    }),
  );
  return mergePaginatedRaces([firstRaces, ...rest]);
}

/**
 * Settles `promises` but stops waiting after `deadlineMs`, calling `onDeadline`
 * (used to abort the underlying fetches). Outcomes that arrived in time are kept;
 * anything still pending is reported as a rejected timeout outcome. This bounds
 * how long a page can sit on its loading skeleton no matter what upstream does.
 */
async function settleWithin<T extends readonly unknown[]>(
  promises: { [K in keyof T]: Promise<T[K]> },
  deadlineMs: number,
  onDeadline: () => void,
): Promise<{ [K in keyof T]: PromiseSettledResult<T[K]> }> {
  const outcomes: Array<PromiseSettledResult<unknown> | undefined> = promises.map(() => undefined);
  const tracked = promises.map((p, i) =>
    p.then(
      (value) => {
        outcomes[i] = { status: 'fulfilled', value };
      },
      (reason: unknown) => {
        outcomes[i] = { status: 'rejected', reason };
      },
    ),
  );
  let timer: ReturnType<typeof setTimeout> | null = null;
  const deadline = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      onDeadline();
      resolve();
    }, deadlineMs);
  });
  await Promise.race([Promise.all(tracked), deadline]);
  if (timer) clearTimeout(timer);
  return outcomes.map(
    (outcome) =>
      outcome ?? {
        status: 'rejected' as const,
        reason: new Error('Season data load deadline exceeded.'),
      },
  ) as { [K in keyof T]: PromiseSettledResult<T[K]> };
}

// ---- Unified Season Bundle & Cache ------------------------------------------

const BUNDLE_CACHE_PREFIX = 'f1_season_bundle_v1_';
const HISTORICAL_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CURRENT_SEASON_CACHE_MS = 5 * 60 * 1000;
/**
 * Hard cap on how long a cold historical bundle load may block the UI.
 * Core calendar/standings normally land in 1-3s; if optional parts are still
 * missing at the deadline the bundle resolves as `partial` instead of hanging,
 * and if core data is missing it throws a typed timeout error for error+retry UI.
 */
export const SEASON_BUNDLE_DEADLINE_MS = 12_000;
const inflightBundles = new Map<number, Promise<SeasonBundle>>();

function isValidBundle(data: SeasonBundle | null | undefined, season?: number): data is SeasonBundle {
  return Boolean(
    data &&
      typeof data === 'object' &&
      (season === undefined || data.season === season) &&
      Array.isArray(data.calendar?.races) &&
      data.calendar.races.length > 0 &&
      Array.isArray(data.standings?.drivers) &&
      data.standings.drivers.length > 0 &&
      Array.isArray(data.standings?.constructors) &&
      data.results !== null &&
      typeof data.results === 'object' &&
      data.results.races !== null &&
      typeof data.results.races === 'object' &&
      Array.isArray(data.fastestLaps?.races),
  );
}

function readStoredBundle(
  season: number,
  options: { allowStale?: boolean; maxAgeMs?: number } = {},
): SeasonBundle | null {
  if (typeof localStorage === 'undefined') return null;
  const key = `${BUNDLE_CACHE_PREFIX}${season}`;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { timestamp?: unknown; data?: SeasonBundle } | null;
    const timestamp = typeof parsed?.timestamp === 'number' ? parsed.timestamp : NaN;
    // Corrupt entries (bad JSON shape, missing/NaN/future timestamp, incomplete
    // bundle, wrong season) are evicted, never served and never left to wedge
    // every future load. Previously a missing timestamp made the entry look
    // fresh forever (Date.now() - undefined is NaN, and NaN > TTL is false).
    if (
      !parsed ||
      !Number.isFinite(timestamp) ||
      timestamp > Date.now() + 60_000 ||
      !isValidBundle(parsed.data, season) ||
      parsed.data.partial
    ) {
      localStorage.removeItem(key);
      return null;
    }
    // Completed seasons are immutable: a valid cached bundle never expires.
    const isCompletedSeason = season < new Date().getFullYear();
    const maxAge = options.maxAgeMs ?? (isCompletedSeason ? Infinity : HISTORICAL_TTL_MS);
    const isExpired = Date.now() - timestamp > maxAge;
    if (isExpired && !options.allowStale) {
      return null;
    }
    return parsed.data;
  } catch {
    try {
      localStorage.removeItem(key);
    } catch {
      // Ignore storage errors
    }
    return null;
  }
}

function writeStoredBundle(season: number, data: SeasonBundle): void {
  if (typeof localStorage === 'undefined' || !isValidBundle(data, season) || data.partial) return;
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
  // Fresh-enough snapshot wins immediately; static JSON is only re-fetched
  // once the snapshot is older than the current-season cache window.
  const fresh = readStoredBundle(2026, { maxAgeMs: CURRENT_SEASON_CACHE_MS });
  if (fresh) return fresh;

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
    const partial =
      standingsRes.status !== 'fulfilled' || resultsRes.status !== 'fulfilled' || fastestRes.status !== 'fulfilled';

    const bundle: SeasonBundle = { season: 2026, calendar, standings, results, fastestLaps, partial };
    if (!partial) {
      writeStoredBundle(2026, bundle);
    }
    return bundle;
  } catch (err) {
    const staleFallback = readStoredBundle(2026, { allowStale: true });
    if (staleFallback) return staleFallback;
    throw err;
  }
}

async function loadHistoricalBundle(season: number, deadlineMs: number): Promise<SeasonBundle> {
  const cached = readStoredBundle(season);
  if (cached) return cached;

  const controller = new AbortController();
  let deadlineHit = false;
  try {
    const [scheduleRes, driverStandingsRes, constructorStandingsRes, resultRacesRes, sprintRacesRes, fastestRes] =
      await settleWithin(
        [
          fetchJolpicaEndpoint(`/${season}.json?limit=100`, controller.signal),
          fetchJolpicaEndpoint(`/${season}/driverStandings.json?limit=100`, controller.signal),
          fetchJolpicaEndpoint(`/${season}/constructorStandings.json?limit=100`, controller.signal),
          fetchAllJolpicaRaces(`/${season}/results.json`, controller.signal),
          fetchAllJolpicaRaces(`/${season}/sprint.json`, controller.signal),
          fetchJolpicaEndpoint(`/${season}/fastest/1/results.json?limit=100`, controller.signal),
        ],
        deadlineMs,
        () => {
          deadlineHit = true;
          controller.abort();
        },
      );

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
      const coreError =
        scheduleRes.status === 'rejected'
          ? scheduleRes.reason
          : driverStandingsRes.status === 'rejected'
            ? driverStandingsRes.reason
            : undefined;
      if (deadlineHit) {
        throw new SeasonDataError(
          'timeout',
          season,
          `Loading the ${season} season timed out. Please retry.`,
          coreError,
        );
      }
      if (coreError) throw coreError;
      throw new SeasonDataError('no_data', season, `No Formula 1 data returned for ${season}.`);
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

    const partial =
      deadlineHit ||
      scheduleRes.status !== 'fulfilled' ||
      driverStandingsRes.status !== 'fulfilled' ||
      constructorStandingsRes.status !== 'fulfilled' ||
      resultRacesRes.status !== 'fulfilled' ||
      sprintRacesRes.status !== 'fulfilled' ||
      fastestRes.status !== 'fulfilled';

    const bundle: SeasonBundle = { season, calendar, standings, results, fastestLaps, partial };
    if (!partial) {
      writeStoredBundle(season, bundle);
    }
    return bundle;
  } catch (err) {
    // Serve stale cached snapshot if the upstream API is temporarily unavailable or rate-limited
    const staleFallback = readStoredBundle(season, { allowStale: true });
    if (staleFallback) return staleFallback;
    throw err;
  }
}

export async function getSeasonBundle(
  season: number,
  options: { deadlineMs?: number } = {},
): Promise<SeasonBundle> {
  const safeSeason = Number.isFinite(season) ? season : 2026;
  const existing = inflightBundles.get(safeSeason);
  if (existing) return existing;

  const deadlineMs = options.deadlineMs ?? SEASON_BUNDLE_DEADLINE_MS;
  const promise = (safeSeason === 2026 ? load2026Bundle() : loadHistoricalBundle(safeSeason, deadlineMs)).finally(
    () => {
      inflightBundles.delete(safeSeason);
    },
  );
  inflightBundles.set(safeSeason, promise);
  return promise;
}

/**
 * Season bundle query. Contract for pages:
 * - `data` is the bundle once core data lands; check `data.partial` if a section
 *   needs results/fastest laps and should show a subtle "incomplete, retry" note.
 * - `isLoading` is bounded: the load deadline (12s) plus the client's bounded
 *   retries guarantee it settles. No extra react-query retry is stacked on top
 *   (that previously tripled the wait before any error could surface).
 * - On failure `error` is set (often `SeasonDataError` or `JolpicaClientError`
 *   with a `kind`) and `refetch()` is the retry action for error UI.
 */
export function useSeasonBundle(season: number) {
  return useQuery({
    queryKey: ['season-bundle', season],
    queryFn: () => getSeasonBundle(season),
    staleTime: (query) => {
      if (query.state.data?.partial) return 0;
      return season === 2026 ? CURRENT_SEASON_CACHE_MS : 1000 * 60 * 60 * 24;
    },
    gcTime: 1000 * 60 * 60 * 24,
    retry: false,
    refetchOnWindowFocus: false,
  });
}
