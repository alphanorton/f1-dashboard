import {
  COUNTRY_FLAGS,
  isLikelySprintWeekend,
  type GrandPrixCalendar,
  type GrandPrixRace,
  type JolpicaRace,
  type JolpicaResult,
  type RaceResultEntry,
  type RaceResults,
  type SprintResultEntry,
} from '../models/grandPrix.ts';
import { carNameFor } from './carNames.ts';

export const SUPPORTED_SEASONS = [2026, 2025, 2024, 2023, 2022, 2021] as const;
export type SupportedSeason = (typeof SUPPORTED_SEASONS)[number];
export const DEFAULT_SEASON = 2026;

export function isSupportedSeason(value: number): value is SupportedSeason {
  return (SUPPORTED_SEASONS as readonly number[]).includes(value);
}

export function parseSeasonParam(raw: string | null | undefined, fallback = DEFAULT_SEASON): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return isSupportedSeason(parsed) ? parsed : fallback;
}

// ---- Shared Normalized Data Types -------------------------------------------

export interface StandingsDriver {
  position: number;
  driverNumber: number | null;
  code: string;
  name: string;
  nationality: string | null;
  team: string;
  points: number;
  wins: number | null;
  podiums: number | null;
  gap: number | null;
  sprintPoints?: number | null;
}

export interface StandingsConstructor {
  position: number;
  name: string;
  shortName: string;
  carName: string | null;
  engine: string | null;
  powerUnit: string | null;
  drivers: string[];
  points: number;
  wins: number | null;
  podiums: number | null;
  gap: number | null;
  updates: string[];
}

export interface SeasonStandingsData {
  season: number;
  asOfRound: number;
  asOfRace: string;
  lastUpdated: string;
  remainingRaces: number;
  drivers: StandingsDriver[];
  constructors: StandingsConstructor[];
}

export interface FastestLapEntry {
  round: number;
  projectRound?: number;
  grand_prix: string;
  circuit: string | null;
  date: string | null;
  driver_name: string | null;
  driver_code: string | null;
  team: string | null;
  lap_number: number | null;
  lap_time: number | null;
  average_speed_kph?: number | null;
  s1: number | null;
  s2: number | null;
  s3: number | null;
  source: string | null;
  verified: boolean;
}

export interface SeasonFastestLapsData {
  season: number;
  source: string;
  asOfDate: string;
  races: FastestLapEntry[];
  needs_review: Array<{ round: number; grand_prix: string; reason: string; [key: string]: unknown }>;
}

export interface SeasonBundle {
  season: number;
  calendar: GrandPrixCalendar;
  standings: SeasonStandingsData;
  results: RaceResults;
  fastestLaps: SeasonFastestLapsData;
  /**
   * True when core data (calendar/standings) loaded but an optional part
   * (results/sprint/fastest laps/constructors) failed or hit the load deadline.
   * Partial bundles are never persisted and are treated as immediately stale,
   * so the next mount/refetch retries the missing parts instead of serving
   * incomplete data for a whole season.
   */
  partial?: boolean;
}

// ---- Jolpica Raw Shapes -----------------------------------------------------

export interface JolpicaDriverStanding {
  position: string;
  positionText: string;
  points: string;
  wins: string;
  Driver: {
    driverId: string;
    permanentNumber?: string;
    code?: string;
    givenName: string;
    familyName: string;
    nationality?: string;
  };
  Constructors: Array<{ constructorId: string; name: string }>;
}

export interface JolpicaConstructorStanding {
  position: string;
  positionText: string;
  points: string;
  wins: string;
  Constructor: {
    constructorId: string;
    name: string;
    nationality?: string;
  };
}

export interface JolpicaRaceWithResults extends JolpicaRace {
  Results?: Array<
    JolpicaResult & {
      FastestLap?: {
        rank?: string;
        lap?: string;
        Time?: { time?: string };
        AverageSpeed?: { units?: string; speed?: string };
      };
    }
  >;
  SprintResults?: JolpicaResult[];
}

// ---- Team & Time Normalizers ------------------------------------------------

const TEAM_NAME_NORMALIZATION: Record<string, string> = {
  'Red Bull': 'Red Bull Racing',
  'Oracle Red Bull Racing': 'Red Bull Racing',
  'Alpine F1 Team': 'Alpine',
  'Haas F1 Team': 'Haas',
  'RB F1 Team': 'Racing Bulls',
};

export function normalizeTeamName(name: string | undefined | null): string {
  if (!name) return 'Unknown';
  return TEAM_NAME_NORMALIZATION[name] ?? name;
}

export function parseLapTimeSeconds(raw: string | undefined | null): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const minMatch = trimmed.match(/^(\d+):(\d{1,2}\.\d+)$/);
  if (minMatch) {
    const mins = Number.parseInt(minMatch[1], 10);
    const secs = Number.parseFloat(minMatch[2]);
    return Number.isFinite(mins) && Number.isFinite(secs) ? Number((mins * 60 + secs).toFixed(3)) : null;
  }
  const secOnly = Number.parseFloat(trimmed);
  return Number.isFinite(secOnly) ? Number(secOnly.toFixed(3)) : null;
}

function formatWeekendDates(dateStr: string): string {
  const raceDateObj = new Date(`${dateStr}T12:00:00Z`);
  if (Number.isNaN(raceDateObj.getTime())) return dateStr;
  const startDate = new Date(raceDateObj);
  startDate.setUTCDate(startDate.getUTCDate() - 2);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const startDay = String(startDate.getUTCDate()).padStart(2, '0');
  const endDay = String(raceDateObj.getUTCDate()).padStart(2, '0');
  return `${startDay} - ${endDay} ${months[raceDateObj.getUTCMonth()]}`;
}

function normalizeStatus(rawStatus: string, posText: string): { pos: number | null; status: string } {
  const numericPos = Number.parseInt(posText, 10);
  const pos = Number.isFinite(numericPos) ? numericPos : null;
  if (rawStatus === 'Finished' || rawStatus.startsWith('+')) {
    return { pos, status: 'Finished' };
  }
  if (/disqualified|dsq/i.test(rawStatus)) {
    return { pos: null, status: 'DSQ' };
  }
  if (/did not start|withdrew|dns/i.test(rawStatus)) {
    return { pos: null, status: 'DNS' };
  }
  if (
    pos !== null &&
    !/accident|collision|engine|gearbox|retired|spin|brake|hydraulics|suspension|electrical|power|water|oil|fuel|puncture|damage|mechanical|overheating|transmission|battery|exhaust|steering|throttle|wheel|illness/i.test(
      rawStatus,
    )
  ) {
    return { pos, status: 'Finished' };
  }
  return { pos: null, status: 'DNF' };
}

function toResultEntry(r: JolpicaResult): RaceResultEntry {
  const { pos, status } = normalizeStatus(r.status ?? '', r.positionText ?? r.position ?? '');
  const driver = `${r.Driver.givenName} ${r.Driver.familyName}`.trim();
  const code = r.Driver.code || r.Driver.driverId.slice(0, 3).toUpperCase();
  const team = normalizeTeamName(r.Constructor?.name);
  const points = Number.parseFloat(r.points) || 0;
  const laps = r.laps ? Number.parseInt(r.laps, 10) : null;
  const gap = r.Time?.time ?? (status === 'DNF' && laps ? `DNF (${laps} laps)` : null);
  return { pos, driver, code, team, points, status, gap, laps: Number.isFinite(laps) ? laps : null };
}

function toSprintEntry(r: JolpicaResult): SprintResultEntry {
  const pos = Number.parseInt(r.position, 10) || 0;
  const driver = `${r.Driver.givenName} ${r.Driver.familyName}`.trim();
  const code = r.Driver.code || r.Driver.driverId.slice(0, 3).toUpperCase();
  const team = normalizeTeamName(r.Constructor?.name);
  const points = Number.parseFloat(r.points) || 0;
  return { pos, driver, code, team, points };
}

// ---- Jolpica Normalized Adapters (Pure, Unit-Testable) ----------------------

export function normalizeJolpicaResults(
  season: number,
  resultRaces: JolpicaRaceWithResults[],
  sprintRaces: JolpicaRaceWithResults[] = [],
): RaceResults {
  const sprintByRound = new Map<number, SprintResultEntry[]>();
  for (const sr of sprintRaces) {
    const round = Number.parseInt(sr.round, 10);
    if (!Number.isFinite(round)) continue;
    const entries = (sr.SprintResults ?? []).map(toSprintEntry);
    if (entries.length > 0) sprintByRound.set(round, entries);
  }

  const races: RaceResults['races'] = {};
  let maxRound = 0;
  let lastDate = `${season}-12-31`;

  const sorted = [...resultRaces].sort((a, b) => Number(a.round) - Number(b.round));
  for (const r of sorted) {
    const round = Number.parseInt(r.round, 10);
    if (!Number.isFinite(round)) continue;
    const entries = (r.Results ?? []).map(toResultEntry);
    const sprint = sprintByRound.get(round);
    races[String(round)] = {
      round,
      name: r.raceName,
      date: r.date,
      circuit: r.Circuit?.circuitName ?? '',
      results: entries,
      ...(sprint ? { sprint } : {}),
    };
    if (round > maxRound) {
      maxRound = round;
      lastDate = r.date || lastDate;
    }
  }

  return {
    season,
    asOfRound: maxRound,
    asOfDate: lastDate,
    source: 'Jolpica F1 API (Ergast)',
    pointsSystem: '25-18-15-12-10-8-6-4-2-1',
    races,
  };
}

export function normalizeJolpicaCalendar(
  season: number,
  scheduleRaces: JolpicaRace[],
  results?: RaceResults | null,
): GrandPrixCalendar {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const sorted = [...scheduleRaces].sort((a, b) => Number(a.round) - Number(b.round));
  let assignedNext = false;

  const races: GrandPrixRace[] = sorted.map((jr) => {
    const round = Number.parseInt(jr.round, 10);
    const raceDate = new Date(`${jr.date}T12:00:00`);
    const raceDay = new Date(raceDate);
    raceDay.setHours(0, 0, 0, 0);

    const raceBlock = results?.races?.[String(round)];
    const hasResults = Boolean(raceBlock && raceBlock.results.length > 0);

    let status: GrandPrixRace['status'];
    if (hasResults || raceDay < today) {
      status = 'completed';
    } else if (!assignedNext) {
      status = 'next';
      assignedNext = true;
    } else {
      status = 'upcoming';
    }

    const podiumEntries = (raceBlock?.results ?? [])
      .filter((entry) => entry.pos != null && entry.pos <= 3)
      .sort((a, b) => (a.pos ?? 99) - (b.pos ?? 99))
      .map((entry) => `${entry.driver} (${entry.team})`);

    const country = jr.Circuit?.Location?.country ?? '';
    const circuitName = jr.Circuit?.circuitName ?? '';

    return {
      round,
      name: jr.raceName,
      circuit: circuitName,
      locality: jr.Circuit?.Location?.locality ?? '',
      country,
      flag: COUNTRY_FLAGS[country] || '🏁',
      date: jr.date,
      weekendDates: formatWeekendDates(jr.date),
      isSprint:
        Boolean(jr.Sprint) ||
        Boolean(raceBlock?.sprint?.length) ||
        (season >= 2026 && isLikelySprintWeekend(circuitName)),
      status,
      ...(podiumEntries[0] ? { winner: podiumEntries[0] } : {}),
      ...(podiumEntries.length > 0 ? { podium: podiumEntries } : {}),
    };
  });

  return {
    season,
    source: 'Jolpica F1 API (Ergast)',
    asOfDate: races[races.length - 1]?.date ?? `${season}-12-31`,
    totalRounds: races.length,
    races,
  };
}

export function normalizeJolpicaStandings(
  season: number,
  driverStandings: JolpicaDriverStanding[],
  constructorStandings: JolpicaConstructorStanding[],
  calendar: GrandPrixCalendar,
  results: RaceResults,
): SeasonStandingsData {
  const podiumCounts = new Map<string, number>();
  const sprintTotals = new Map<string, number>();
  const teamPodiumCounts = new Map<string, number>();
  const teamDrivers = new Map<string, Set<string>>();

  for (const race of Object.values(results.races)) {
    for (const r of race.results) {
      if (r.pos != null && r.pos <= 3 && r.status !== 'DNF') {
        podiumCounts.set(r.code, (podiumCounts.get(r.code) ?? 0) + 1);
        teamPodiumCounts.set(r.team, (teamPodiumCounts.get(r.team) ?? 0) + 1);
      }
      const set = teamDrivers.get(r.team) ?? new Set<string>();
      set.add(r.driver);
      teamDrivers.set(r.team, set);
    }
    for (const sr of race.sprint ?? []) {
      sprintTotals.set(sr.code, (sprintTotals.get(sr.code) ?? 0) + (sr.points ?? 0));
    }
  }

  const leaderPts = driverStandings[0] ? Number.parseFloat(driverStandings[0].points) || 0 : 0;
  const drivers: StandingsDriver[] = driverStandings.map((ds, index) => {
    const pos = Number.parseInt(ds.position, 10) || index + 1;
    const points = Number.parseFloat(ds.points) || 0;
    const wins = Number.parseInt(ds.wins, 10);
    const code = ds.Driver.code || ds.Driver.driverId.slice(0, 3).toUpperCase();
    const latestConstructor = ds.Constructors?.[ds.Constructors.length - 1];
    const team = normalizeTeamName(latestConstructor?.name);
    const num = ds.Driver.permanentNumber ? Number.parseInt(ds.Driver.permanentNumber, 10) : null;
    return {
      position: pos,
      driverNumber: num && Number.isFinite(num) ? num : null,
      code,
      name: `${ds.Driver.givenName} ${ds.Driver.familyName}`.trim(),
      nationality: ds.Driver.nationality ?? null,
      team,
      points,
      wins: Number.isFinite(wins) ? wins : null,
      podiums: podiumCounts.get(code) ?? 0,
      gap: index === 0 ? 0 : Math.max(0, Number((leaderPts - points).toFixed(1))),
      sprintPoints: sprintTotals.get(code) ?? null,
    };
  });

  const ctorLeaderPts = constructorStandings[0] ? Number.parseFloat(constructorStandings[0].points) || 0 : 0;
  const constructors: StandingsConstructor[] = constructorStandings.map((cs, index) => {
    const pos = Number.parseInt(cs.position, 10) || index + 1;
    const points = Number.parseFloat(cs.points) || 0;
    const wins = Number.parseInt(cs.wins, 10);
    const shortName = normalizeTeamName(cs.Constructor.name);
    const roster = Array.from(teamDrivers.get(shortName) ?? []);
    return {
      position: pos,
      name: cs.Constructor.name,
      shortName,
      carName: carNameFor(season, shortName) ?? carNameFor(season, cs.Constructor.name),
      engine: null,
      powerUnit: null,
      drivers: roster,
      points,
      wins: Number.isFinite(wins) ? wins : null,
      podiums: teamPodiumCounts.get(shortName) ?? 0,
      gap: index === 0 ? 0 : Math.max(0, Number((ctorLeaderPts - points).toFixed(1))),
      updates: [],
    };
  });

  const completedRaces = calendar.races.filter((r) => r.status === 'completed');
  const lastRace = completedRaces[completedRaces.length - 1] ?? calendar.races[calendar.races.length - 1];
  const remainingRaces = calendar.races.filter((r) => r.status === 'upcoming' || r.status === 'next').length;

  return {
    season,
    asOfRound: lastRace?.round ?? results.asOfRound,
    asOfRace: lastRace?.name ?? `${season} Finale`,
    lastUpdated: calendar.asOfDate,
    remainingRaces,
    drivers,
    constructors,
  };
}

export function normalizeJolpicaFastestLaps(
  season: number,
  fastestRaces: JolpicaRaceWithResults[],
  calendar?: GrandPrixCalendar | null,
  resolveCircuitSlug?: (circuitName: string) => string | null,
): SeasonFastestLapsData {
  const entries: FastestLapEntry[] = [];
  const sorted = [...fastestRaces].sort((a, b) => Number(a.round) - Number.parseInt(b.round, 10));

  for (const race of sorted) {
    const round = Number.parseInt(race.round, 10);
    if (!Number.isFinite(round)) continue;
    const flRow =
      (race.Results ?? []).find((r) => r.FastestLap?.rank === '1') ??
      (race.Results ?? []).find((r) => Boolean(r.FastestLap?.Time?.time));
    const lapTime = parseLapTimeSeconds(flRow?.FastestLap?.Time?.time);
    const speedKph = flRow?.FastestLap?.AverageSpeed?.speed
      ? Number.parseFloat(flRow.FastestLap.AverageSpeed.speed)
      : null;
    const circuitName = race.Circuit?.circuitName ?? '';
    const slug = (resolveCircuitSlug ? resolveCircuitSlug(circuitName) : null) ?? (race.Circuit?.circuitId ?? null);

    entries.push({
      round,
      grand_prix: race.raceName,
      circuit: slug,
      date: race.date ?? null,
      driver_name: flRow ? `${flRow.Driver.givenName} ${flRow.Driver.familyName}`.trim() : null,
      driver_code: flRow ? (flRow.Driver.code || flRow.Driver.driverId.slice(0, 3).toUpperCase()) : null,
      team: flRow ? normalizeTeamName(flRow.Constructor?.name) : null,
      lap_number: flRow?.FastestLap?.lap ? Number.parseInt(flRow.FastestLap.lap, 10) : null,
      lap_time: lapTime,
      average_speed_kph: speedKph && Number.isFinite(speedKph) ? speedKph : null,
      s1: null,
      s2: null,
      s3: null,
      source: 'Jolpica F1 API',
      verified: lapTime !== null,
    });
  }

  return {
    season,
    source: 'Jolpica F1 API (Ergast)',
    asOfDate: calendar?.asOfDate ?? `${season}-12-31`,
    races: entries,
    needs_review: [],
  };
}
