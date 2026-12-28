// ==================== F1 Data Service ====================
// Centralized service for fetching, normalizing, and caching F1 data
// Abstracts API calls and provides fallback to local data

import type { 
  GrandPrixCalendar, 
  GrandPrixRace, 
  RaceResults, 
  RaceResultEntry,
  JolpicaRace,
  JolpicaRaceResultsResponse,
  JolpicaResult,
} from '@/models/grandPrix';
import { COUNTRY_FLAGS, isLikelySprintWeekend } from '@/models/grandPrix';
import { logger } from '@/lib/logger';
import { fetchStaticJson } from '@/hooks/useCachedData';
import { fetchJolpicaJson } from '@/lib/jolpicaClient';
import { getSeasonBundle } from '@/lib/seasonData';

const CACHE_PREFIX = 'f1_gp_cache_';
const CACHE_EXPIRY_MS = 30 * 60 * 1000; // 30 minutes

// ==================== Cache Utilities ====================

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
    // to look fresh forever, and missing data was returned as `undefined`.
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
      // Ignore storage access errors in restricted contexts
    }
    return null;
  }
}

/** Wraps a failure without losing the typed upstream error (kept as `cause`). */
function loadError(message: string, cause: unknown): Error {
  const err = new Error(message);
  (err as Error & { cause?: unknown }).cause = cause;
  return err;
}

function setCached<T>(key: string, data: T): void {
  try {
    const entry: CacheEntry<T> = { data, timestamp: Date.now() };
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(entry));
  } catch (err) {
    logger.warn('Cache write failed', { key, error: String(err) });
  }
}

// ==================== Normalizers ====================
// Convert API responses to internal data models

function normalizeRaceFromJolpica(jolpicaRace: JolpicaRace): GrandPrixRace {
  const round = parseInt(jolpicaRace.round);
  const raceDate = new Date(`${jolpicaRace.date}T12:00:00`);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const raceDay = new Date(raceDate);
  raceDay.setHours(0, 0, 0, 0);

  let status: 'completed' | 'cancelled' | 'upcoming' | 'next';
  if (raceDay < today) {
    status = 'completed';
  } else if (raceDay.getTime() === today.getTime()) {
    status = 'next';
  } else {
    status = 'upcoming';
  }

  const country = jolpicaRace.Circuit.Location.country;
  const flag = COUNTRY_FLAGS[country] || '🏁';
  
  const isSprint = !!jolpicaRace.Sprint || isLikelySprintWeekend(jolpicaRace.Circuit.circuitName);

  // Calculate weekend dates (typically Fri-Sun or Thu-Sat for some races)
  const raceDateObj = new Date(jolpicaRace.date);
  const startDate = new Date(raceDateObj);
  startDate.setDate(startDate.getDate() - 2); // Assume weekend starts 2 days before race
  
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const weekendDates = `${startDate.getDate().toString().padStart(2, '0')} - ${raceDateObj.getDate().toString().padStart(2, '0')} ${monthNames[raceDateObj.getMonth()]}`;

  return {
    round,
    name: jolpicaRace.raceName,
    circuit: jolpicaRace.Circuit.circuitName,
    locality: jolpicaRace.Circuit.Location.locality,
    country,
    flag,
    date: jolpicaRace.date,
    weekendDates,
    isSprint,
    status,
  };
}

function normalizeResultFromJolpica(jolpicaResult: JolpicaResult): RaceResultEntry {
  const position = jolpicaResult.positionText === 'R' || jolpicaResult.positionText === 'D' 
    ? null 
    : parseInt(jolpicaResult.position);

  let status = jolpicaResult.status;
  
  // Normalize status codes
  if (status === 'Finished' || status === '+1 Lap' || status === '+2 Laps' || status.startsWith('+')) {
    status = 'Finished';
  } else if (status.includes('Lap')) {
    status = 'DNF';
  }

  const driverName = `${jolpicaResult.Driver.givenName} ${jolpicaResult.Driver.familyName}`;

  return {
    pos: position,
    driver: driverName,
    code: jolpicaResult.Driver.code || jolpicaResult.Driver.driverId.toUpperCase().slice(0, 3),
    team: jolpicaResult.Constructor.name,
    points: parseFloat(jolpicaResult.points),
    status,
  };
}

// ==================== API Fetchers ====================

async function fetchJolpicaRaces(season: number): Promise<JolpicaRace[]> {
  const data = await fetchJolpicaJson<{ MRData?: { RaceTable?: { Races?: JolpicaRace[] } } }>(`/${season}.json`);
  return data.MRData?.RaceTable?.Races ?? [];
}

async function fetchJolpicaRaceResults(season: number, round: number): Promise<JolpicaResult[]> {
  const data = await fetchJolpicaJson<JolpicaRaceResultsResponse>(`/${season}/${round}/results.json`);
  const races = data.MRData?.RaceTable?.Races ?? [];
  return races.length > 0 ? races[0].Results : [];
}

async function fetchLocalCalendar(): Promise<GrandPrixCalendar> {
  return fetchStaticJson<GrandPrixCalendar>('/data/calendar.json');
}

async function fetchLocalResults(): Promise<RaceResults> {
  return fetchStaticJson<RaceResults>('/data/results.json');
}

// ==================== Public API ====================

export async function getGrandPrixCalendar(season: number = 2026): Promise<GrandPrixCalendar> {
  const cacheKey = `calendar_${season}`;

  if (season === 2026) {
    try {
      return await fetchLocalCalendar();
    } catch {
      logger.warn('Local calendar not available, trying API...', { season });
    }
  } else {
    try {
      const bundle = await getSeasonBundle(season);
      return bundle.calendar;
    } catch {
      logger.warn('Historical bundle unavailable, falling back to direct API...', { season });
    }
  }

  // Fall back to cache only if local data is unavailable
  const cached = getCached<GrandPrixCalendar>(cacheKey);
  if (cached) {
    return cached;
  }

  // Fall back to API
  try {
    const jolpicaRaces = await fetchJolpicaRaces(season);
    
    if (!jolpicaRaces || jolpicaRaces.length === 0) {
      throw new Error('No races found for this season');
    }
    
    // Determine which race is "next"
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    const nextRaceIndex = jolpicaRaces.findIndex(race => {
      const raceDate = new Date(`${race.date}T12:00:00`);
      raceDate.setHours(0, 0, 0, 0);
      return raceDate >= today;
    });

    const normalizedRaces = jolpicaRaces.map((race, index) => {
      const normalized = normalizeRaceFromJolpica(race);

      // Mark the next upcoming race
      if (index === nextRaceIndex) {
        normalized.status = 'next';
      } else if (nextRaceIndex !== -1 && index > nextRaceIndex) {
        normalized.status = 'upcoming';
      }

      return normalized;
    });

    const calendar: GrandPrixCalendar = {
      season,
      source: 'Jolpica F1 API (Ergast)',
      asOfDate: new Date().toISOString().split('T')[0],
      totalRounds: normalizedRaces.length,
      races: normalizedRaces,
    };

    setCached(cacheKey, calendar);
    return calendar;

  } catch (error) {
    logger.error('Failed to load calendar', { season, error: String(error) });
    throw loadError('Failed to load Grand Prix calendar', error);
  }
}

export async function getRaceResults(season: number = 2026, round?: number): Promise<RaceResults> {
  const cacheKey = round ? `results_${season}_${round}` : `results_${season}`;

  if (season === 2026) {
    try {
      return await fetchLocalResults();
    } catch {
      logger.warn('Local results not available, trying API...', { season, round });
    }
  } else if (!round) {
    try {
      const bundle = await getSeasonBundle(season);
      return bundle.results;
    } catch {
      logger.warn('Historical results bundle unavailable, falling back to direct API...', { season, round });
    }
  }

  // Fall back to cache only if local data is unavailable
  const cached = getCached<RaceResults>(cacheKey);
  if (cached) {
    return cached;
  }

  // Fall back to API
  try {
    
    if (round) {
      // Fetch single round
      const jolpicaResults = await fetchJolpicaRaceResults(season, round);
      const normalized = jolpicaResults.map(normalizeResultFromJolpica);
      
      const calendar = await getGrandPrixCalendar(season);
      const race = calendar.races.find(r => r.round === round);
      
      const results: RaceResults = {
        season,
        asOfRound: round,
        asOfDate: new Date().toISOString().split('T')[0],
        source: 'Jolpica F1 API (Ergast)',
        pointsSystem: '25-18-15-12-10-8-6-4-2-1',
        races: {
          [round]: {
            round,
            name: race?.name || `Round ${round}`,
            date: race?.date || '',
            circuit: race?.circuit || '',
            results: normalized,
          },
        },
      };

      setCached(cacheKey, results);
      return results;
    } else {
      // Fetch all available rounds
      const calendar = await getGrandPrixCalendar(season);
      const completedRaces = calendar.races.filter(r => r.status === 'completed');
      
      const racesData: RaceResults['races'] = {};

      await Promise.all(
        completedRaces.map(async (race) => {
          try {
            const jolpicaResults = await fetchJolpicaRaceResults(season, race.round);
            const normalized = jolpicaResults.map(normalizeResultFromJolpica);

            racesData[race.round] = {
              round: race.round,
              name: race.name,
              date: race.date,
              circuit: race.circuit,
              results: normalized,
            };

            // Update podium info in calendar
            if (normalized.length >= 3) {
              const podium = normalized
                .filter(r => r.pos && r.pos <= 3)
                .sort((a, b) => (a.pos || 0) - (b.pos || 0))
                .map(r => `${r.driver} (${r.team})`);

              race.podium = podium;
              race.winner = podium[0];
            }
          } catch (err) {
            logger.warn('Failed to fetch results for round', { round: race.round, error: String(err) });
          }
        })
      );

      const results: RaceResults = {
        season,
        asOfRound: completedRaces.length,
        asOfDate: new Date().toISOString().split('T')[0],
        source: 'Jolpica F1 API (Ergast)',
        pointsSystem: '25-18-15-12-10-8-6-4-2-1',
        races: racesData,
      };

      setCached(cacheKey, results);
      return results;
    }

  } catch (error) {
    logger.error('Failed to load results', { season, round, error: String(error) });
    throw loadError('Failed to load race results', error);
  }
}

export function clearCache(): void {
  try {
    const keys = Object.keys(localStorage);
    keys.forEach(key => {
      if (key.startsWith(CACHE_PREFIX)) {
        localStorage.removeItem(key);
      }
    });
  } catch {
    // Ignore storage access errors in restricted contexts
  }
}

export function getCacheStatus(): { keys: string[]; totalSize: number } {
  try {
    const keys = Object.keys(localStorage).filter(k => k.startsWith(CACHE_PREFIX));
    const totalSize = keys.reduce((sum, key) => {
      return sum + (localStorage.getItem(key)?.length || 0);
    }, 0);
    return { keys, totalSize };
  } catch {
    return { keys: [], totalSize: 0 };
  }
}

// ==================== Manual Results Management ====================

const MANUAL_RESULTS_KEY = 'f1_manual_results_';

export function saveManualResults(season: number, round: number, results: RaceResultEntry[]): void {
  try {
    const key = `${MANUAL_RESULTS_KEY}${season}_${round}`;
    localStorage.setItem(key, JSON.stringify(results));
    // Clear cache so fresh data is loaded next time
    clearCache();
  } catch (err) {
    logger.error('Failed to save manual results', { season, round, error: String(err) });
  }
}

export function getManualResults(season: number, round: number): RaceResultEntry[] | null {
  try {
    const key = `${MANUAL_RESULTS_KEY}${season}_${round}`;
    const data = localStorage.getItem(key);
    if (!data) return null;
    const parsed: unknown = JSON.parse(data);
    return Array.isArray(parsed) ? (parsed as RaceResultEntry[]) : null;
  } catch {
    return null;
  }
}

export function getAllManualResults(season: number): Record<string, RaceResultEntry[]> {
  const results: Record<string, RaceResultEntry[]> = {};
  try {
    const keys = Object.keys(localStorage).filter(k => k.startsWith(`${MANUAL_RESULTS_KEY}${season}_`));
    keys.forEach(key => {
      const round = key.replace(`${MANUAL_RESULTS_KEY}${season}_`, '');
      try {
        const data = localStorage.getItem(key);
        if (data) {
          results[round] = JSON.parse(data);
        }
      } catch {
        // skip invalid entries
      }
    });
  } catch {
    // Ignore storage access errors in restricted contexts
  }
  return results;
}

export function deleteManualResults(season: number, round: number): void {
  try {
    const key = `${MANUAL_RESULTS_KEY}${season}_${round}`;
    localStorage.removeItem(key);
    clearCache();
  } catch {
    // Ignore storage access errors in restricted contexts
  }
}

export function deleteAllManualResults(season: number): void {
  try {
    const keys = Object.keys(localStorage).filter(k => k.startsWith(`${MANUAL_RESULTS_KEY}${season}_`));
    keys.forEach(key => localStorage.removeItem(key));
    clearCache();
  } catch {
    // Ignore storage access errors in restricted contexts
  }
}

export function exportResultsAsJson(season: number): string {
  const allResults = getAllManualResults(season);
  const calendar = getCached<GrandPrixCalendar>(`calendar_${season}`);
  
  const exportData = {
    season,
    asOfDate: new Date().toISOString().split('T')[0],
    source: 'Manual Entry',
    pointsSystem: '25-18-15-12-10-8-6-4-2-1',
    races: Object.entries(allResults).reduce((acc, [round, results]) => {
      const race = calendar?.races.find(r => r.round === parseInt(round));
      acc[round] = {
        round: parseInt(round),
        name: race?.name || `Round ${round}`,
        date: race?.date || '',
        circuit: race?.circuit || '',
        results,
      };
      return acc;
    }, {} as RaceResults['races']),
  };
  
  return JSON.stringify(exportData, null, 2);
}
