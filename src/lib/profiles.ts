import { useQueries } from '@tanstack/react-query';
import { getQualifying } from '@/api/dataSync';
import {
  getSeasonBundle,
  SUPPORTED_SEASONS,
  type SeasonBundle,
  type StandingsConstructor,
  type StandingsDriver,
} from '@/lib/seasonData';
import { loadSnapshotQualifying, type QualifyingRace } from '@/lib/snapshotQualifying';
import { seasonDriverNumber } from '@/lib/points';
import { DEFAULT_SEASON } from '@/lib/jolpicaNormalize';
import { tookPart, weekendPoints } from '@/lib/weekendPoints';
import type { RaceResultEntry, SprintResultEntry } from '@/models/grandPrix';

// ==================== Routing & ID Helpers ====================

const TEAM_ID_ALIASES: Record<string, string> = {
  'red bull racing': 'red_bull',
  'red bull': 'red_bull',
  'oracle red bull racing': 'red_bull',
  'red_bull': 'red_bull',
  mercedes: 'mercedes',
  'mercedes-amg': 'mercedes',
  'mercedes-amg petronas': 'mercedes',
  'mercedes-amg petronas f1 team': 'mercedes',
  ferrari: 'ferrari',
  'scuderia ferrari': 'ferrari',
  'scuderia ferrari hp': 'ferrari',
  mclaren: 'mclaren',
  'mclaren f1 team': 'mclaren',
  'racing bulls': 'racing_bulls',
  'racing_bulls': 'racing_bulls',
  rb: 'racing_bulls',
  'rb f1 team': 'racing_bulls',
  'visa cash app rb': 'racing_bulls',
  'visa cash app rb f1 team': 'racing_bulls',
  'visa cash app racing bulls': 'racing_bulls',
  alphatauri: 'alphatauri',
  'scuderia alphatauri': 'alphatauri',
  alpine: 'alpine',
  'alpine f1 team': 'alpine',
  'bwt alpine f1 team': 'alpine',
  haas: 'haas',
  'haas f1 team': 'haas',
  'moneygram haas f1 team': 'haas',
  audi: 'audi',
  'audi f1 team': 'audi',
  sauber: 'sauber',
  'kick sauber': 'sauber',
  'stake f1 team kick sauber': 'sauber',
  'alfa romeo': 'alfa_romeo',
  'alfa romeo racing': 'alfa_romeo',
  'alfa_romeo': 'alfa_romeo',
  williams: 'williams',
  'williams racing': 'williams',
  'aston martin': 'aston_martin',
  'aston martin aramco': 'aston_martin',
  'aston martin aramco f1 team': 'aston_martin',
  'aston_martin': 'aston_martin',
  cadillac: 'cadillac',
  'cadillac f1': 'cadillac',
  'cadillac f1 team': 'cadillac',
  renault: 'renault',
  'racing point': 'racing_point',
  'racing_point': 'racing_point',
};

const TEAM_DISPLAY_NAMES: Record<string, string> = {
  red_bull: 'Red Bull Racing',
  mercedes: 'Mercedes',
  ferrari: 'Ferrari',
  mclaren: 'McLaren',
  racing_bulls: 'Racing Bulls',
  alphatauri: 'AlphaTauri',
  alpine: 'Alpine',
  haas: 'Haas',
  audi: 'Audi',
  sauber: 'Sauber',
  alfa_romeo: 'Alfa Romeo',
  williams: 'Williams',
  aston_martin: 'Aston Martin',
  cadillac: 'Cadillac',
  renault: 'Renault',
  racing_point: 'Racing Point',
};

/**
 * Normalizes a driver identifier (3-letter code preferred, e.g. "VER" -> "ver").
 * Keeps URLs stable and typo-free across all supported seasons (2021–2026).
 */
export function normalizeDriverId(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '');
}

/**
 * Normalizes a team name or slug to a stable constructor profile ID.
 * Distinct historical team identities (AlphaTauri, Alfa Romeo, Sauber) keep
 * their own IDs rather than silently merging with later rebrands.
 */
export function normalizeTeamId(raw: string | null | undefined): string {
  if (!raw) return '';
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  if (TEAM_ID_ALIASES[cleaned]) return TEAM_ID_ALIASES[cleaned];
  const underscored = cleaned.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  if (TEAM_ID_ALIASES[underscored]) return TEAM_ID_ALIASES[underscored];
  return underscored;
}

export function buildDriverProfilePath(code: string, season?: number): string {
  const id = normalizeDriverId(code);
  const base = `/drivers/${encodeURIComponent(id)}`;
  if (season && season !== DEFAULT_SEASON) {
    return `${base}?season=${season}`;
  }
  return base;
}

export function buildTeamProfilePath(teamNameOrId: string, season?: number): string {
  const id = normalizeTeamId(teamNameOrId);
  const base = `/teams/${encodeURIComponent(id)}`;
  if (season && season !== DEFAULT_SEASON) {
    return `${base}?season=${season}`;
  }
  return base;
}

export function formatTeamDisplayName(teamId: string): string {
  const normalized = normalizeTeamId(teamId);
  if (TEAM_DISPLAY_NAMES[normalized]) return TEAM_DISPLAY_NAMES[normalized];
  return normalized
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function teamMatchesId(teamName: string | null | undefined, teamId: string): boolean {
  if (!teamName || !teamId) return false;
  return normalizeTeamId(teamName) === normalizeTeamId(teamId);
}

export function driverMatchesId(
  code: string | null | undefined,
  driverId: string,
  name?: string | null,
): boolean {
  const target = normalizeDriverId(driverId);
  if (!target) return false;
  if (code && normalizeDriverId(code) === target) return true;
  if (name) {
    const slugName = name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    if (slugName === target) return true;
    const parts = slugName.split('_');
    if (parts.length > 0 && parts[parts.length - 1] === target) return true;
  }
  return false;
}

/**
 * Checks whether all non-cancelled rounds in a season bundle are completed.
 * Used to avoid counting an in-progress leader as a championship title winner.
 */
export function isSeasonComplete(bundle: SeasonBundle): boolean {
  const activeRaces = bundle.calendar.races.filter((r) => r.status !== 'cancelled');
  if (activeRaces.length === 0) return false;
  return activeRaces.every((r) => r.status === 'completed');
}

function isRetirement(entry: RaceResultEntry): boolean {
  if (entry.pos != null) return false;
  const s = (entry.status ?? '').toUpperCase();
  if (s === 'DNS' || s === 'WD' || s === 'EX' || s === 'EXCLUDED') return false;
  return true;
}

// ==================== Driver Aggregation ====================

export interface DriverSeasonSummary {
  season: number;
  code: string;
  name: string;
  team: string;
  nationality: string | null;
  driverNumber: number | null;
  position: number | null;
  points: number;
  wins: number;
  podiums: number;
  poles: number | null;
  fastestLaps: number | null;
  sprintPoints: number | null;
  starts: number;
  dnfs: number;
  bestFinish: number | null;
  seasonComplete: boolean;
  isReserve: boolean;
}

export interface DriverCareerTotals {
  seasonsCount: number;
  firstSeason: number | null;
  lastSeason: number | null;
  titles: number;
  totalPoints: number;
  totalWins: number;
  totalPodiums: number;
  totalPoles: { value: number; seasonsWithData: number } | null;
  totalFastestLaps: { value: number; seasonsWithData: number } | null;
  totalStarts: number;
  totalDnfs: number;
  bestChampionshipPos: number | null;
  bestFinish: number | null;
}

export interface DriverRecentResult {
  round: number;
  raceName: string;
  circuit: string;
  country: string;
  date: string;
  team: string;
  pos: number | null;
  status: string;
  points: number;
  sprintPoints: number;
}

export function resolveDriverCodeInBundle(bundle: SeasonBundle, driverId: string): string | null {
  const standingMatch = bundle.standings.drivers.find((d) =>
    driverMatchesId(d.code, driverId, d.name),
  );
  if (standingMatch) return standingMatch.code;

  for (const race of Object.values(bundle.results.races)) {
    for (const row of race.results) {
      if (driverMatchesId(row.code, driverId, row.driver)) {
        return row.code;
      }
    }
    for (const row of race.sprint ?? []) {
      if (driverMatchesId(row.code, driverId, row.driver)) {
        return row.code;
      }
    }
  }
  return null;
}

export function aggregateDriverSeasonStats(
  bundle: SeasonBundle,
  code: string,
  qualifyingRaces?: QualifyingRace[] | null,
): DriverSeasonSummary | null {
  const upperCode = code.trim().toUpperCase();
  const standing: StandingsDriver | undefined = bundle.standings.drivers.find(
    (d) => d.code.toUpperCase() === upperCode,
  );

  const raceBlocks = Object.values(bundle.results.races).sort((a, b) => a.round - b.round);
  const gpEntries: Array<{ round: number; entry: RaceResultEntry }> = [];
  let sprintPtsSum = 0;
  let hasSprintData = false;
  let derivedName = '';
  let derivedTeam = '';

  for (const block of raceBlocks) {
    if (Array.isArray(block.sprint)) hasSprintData = true;
    const gpMatch = block.results.find((r) => r.code.toUpperCase() === upperCode);
    if (gpMatch) {
      gpEntries.push({ round: block.round, entry: gpMatch });
      derivedName = gpMatch.driver;
      derivedTeam = gpMatch.team;
    }
    const sprintMatch = (block.sprint ?? []).find((r) => r.code.toUpperCase() === upperCode);
    if (sprintMatch) {
      sprintPtsSum += sprintMatch.points ?? 0;
      if (!derivedName) derivedName = sprintMatch.driver;
      if (!derivedTeam) derivedTeam = sprintMatch.team;
    }
  }

  if (!standing && gpEntries.length === 0 && sprintPtsSum === 0) {
    return null;
  }

  const starts = gpEntries.filter(({ entry }) => (entry.status ?? '').toUpperCase() !== 'DNS').length;
  const dnfs = gpEntries.filter(({ entry }) => isRetirement(entry)).length;
  const gpWins = gpEntries.filter(({ entry }) => entry.pos === 1).length;
  const gpPodiums = gpEntries.filter(({ entry }) => entry.pos != null && entry.pos <= 3).length;
  const gpPoints = gpEntries.reduce((sum, { entry }) => sum + (entry.points ?? 0), 0);
  const classifiedPositions = gpEntries
    .map(({ entry }) => entry.pos)
    .filter((pos): pos is number => pos != null && pos >= 1);
  const bestFinish = classifiedPositions.length > 0 ? Math.min(...classifiedPositions) : null;

  let poles: number | null = null;
  if (Array.isArray(qualifyingRaces) && qualifyingRaces.length > 0) {
    poles = qualifyingRaces.reduce((count, race) => {
      const p1 = race.QualifyingResults.some(
        (q) => q.position === '1' && q.Driver.code.toUpperCase() === upperCode,
      );
      return count + (p1 ? 1 : 0);
    }, 0);
  }

  const flRaces = bundle.fastestLaps?.races ?? [];
  const fastestLaps: number | null =
    flRaces.length > 0
      ? flRaces.filter((fl) => (fl.driver_code ?? '').toUpperCase() === upperCode).length
      : null;

  const team = standing?.team || derivedTeam;
  const name = standing?.name || derivedName || upperCode;
  const points = standing?.points ?? gpPoints + sprintPtsSum;
  const wins = standing?.wins ?? gpWins;
  const podiums = standing?.podiums ?? gpPodiums;
  const sprintPoints = standing?.sprintPoints ?? (hasSprintData ? sprintPtsSum : null);

  return {
    season: bundle.season,
    code: standing?.code ?? upperCode,
    name,
    team,
    nationality: standing?.nationality ?? null,
    driverNumber: seasonDriverNumber(bundle.season, standing?.code ?? upperCode, standing?.driverNumber),
    position: standing?.position ?? null,
    points,
    wins,
    podiums,
    poles,
    fastestLaps,
    sprintPoints,
    starts,
    dnfs,
    bestFinish,
    seasonComplete: isSeasonComplete(bundle),
    isReserve: !standing,
  };
}

export function aggregateDriverCareerTotals(seasons: DriverSeasonSummary[]): DriverCareerTotals {
  if (seasons.length === 0) {
    return {
      seasonsCount: 0,
      firstSeason: null,
      lastSeason: null,
      titles: 0,
      totalPoints: 0,
      totalWins: 0,
      totalPodiums: 0,
      totalPoles: null,
      totalFastestLaps: null,
      totalStarts: 0,
      totalDnfs: 0,
      bestChampionshipPos: null,
      bestFinish: null,
    };
  }

  const years = seasons.map((s) => s.season).sort((a, b) => a - b);
  const polesSeasons = seasons.filter((s) => s.poles != null);
  const flSeasons = seasons.filter((s) => s.fastestLaps != null);
  const positions = seasons
    .map((s) => s.position)
    .filter((p): p is number => p != null && p >= 1);
  const bestFinishes = seasons
    .map((s) => s.bestFinish)
    .filter((p): p is number => p != null && p >= 1);

  return {
    seasonsCount: seasons.length,
    firstSeason: years[0],
    lastSeason: years[years.length - 1],
    titles: seasons.filter((s) => s.seasonComplete && s.position === 1).length,
    totalPoints: Number(seasons.reduce((sum, s) => sum + s.points, 0).toFixed(1)),
    totalWins: seasons.reduce((sum, s) => sum + s.wins, 0),
    totalPodiums: seasons.reduce((sum, s) => sum + s.podiums, 0),
    totalPoles:
      polesSeasons.length > 0
        ? {
            value: polesSeasons.reduce((sum, s) => sum + (s.poles ?? 0), 0),
            seasonsWithData: polesSeasons.length,
          }
        : null,
    totalFastestLaps:
      flSeasons.length > 0
        ? {
            value: flSeasons.reduce((sum, s) => sum + (s.fastestLaps ?? 0), 0),
            seasonsWithData: flSeasons.length,
          }
        : null,
    totalStarts: seasons.reduce((sum, s) => sum + s.starts, 0),
    totalDnfs: seasons.reduce((sum, s) => sum + s.dnfs, 0),
    bestChampionshipPos: positions.length > 0 ? Math.min(...positions) : null,
    bestFinish: bestFinishes.length > 0 ? Math.min(...bestFinishes) : null,
  };
}

export function getDriverRecentResults(
  bundle: SeasonBundle,
  code: string,
  limit = 8,
): DriverRecentResult[] {
  const upperCode = code.trim().toUpperCase();
  const calByRound = new Map(bundle.calendar.races.map((r) => [r.round, r]));

  const rows: DriverRecentResult[] = [];
  for (const block of Object.values(bundle.results.races)) {
    const gp = block.results.find((r) => r.code.toUpperCase() === upperCode);
    const sp = (block.sprint ?? []).find((r) => r.code.toUpperCase() === upperCode);
    if (!gp && !sp) continue;
    const cal = calByRound.get(block.round);
    rows.push({
      round: block.round,
      raceName: cal?.name || block.name,
      circuit: cal?.circuit || block.circuit,
      country: cal?.country || '',
      date: cal?.date || block.date,
      team: gp?.team || sp?.team || '',
      pos: gp?.pos ?? null,
      status: gp?.status ?? 'Sprint only',
      points: gp?.points ?? 0,
      sprintPoints: sp?.points ?? 0,
    });
  }

  return rows.sort((a, b) => b.round - a.round).slice(0, limit);
}

// ==================== Team Aggregation ====================

export interface TeamDriverRow {
  code: string;
  name: string;
  driverNumber: number | null;
  /** Points scored FOR this team only (same value as pointsForTeam). */
  points: number;
  /** Points scored for this team; differs from the season total after a mid-season move. */
  pointsForTeam: number;
  /** Championship season total across all teams, when standings carry it. */
  seasonTotalPoints: number | null;
  wins: number;
  podiums: number;
  position: number | null;
}

/**
 * Unambiguous team-page points label, e.g. Lawson at Red Bull in 2026:
 * "14 pts for Red Bull Racing (91 season total)". The parenthetical only
 * appears when the driver also scored for another team that season.
 */
export function formatTeamDriverPointsLabel(
  row: Pick<TeamDriverRow, 'pointsForTeam' | 'seasonTotalPoints'>,
  teamShortName: string,
): string {
  const base = `${row.pointsForTeam} pts for ${teamShortName}`;
  return row.seasonTotalPoints != null && row.seasonTotalPoints !== row.pointsForTeam
    ? `${base} (${row.seasonTotalPoints} season total)`
    : base;
}

export interface TeamSeasonSummary {
  season: number;
  teamId: string;
  name: string;
  shortName: string;
  carName: string | null;
  engine: string | null;
  powerUnit: string | null;
  position: number | null;
  points: number;
  wins: number;
  podiums: number;
  poles: number | null;
  fastestLaps: number | null;
  oneTwoFinishes: number;
  doublePoints: number;
  dnfs: number;
  bestWeekendPoints: number;
  drivers: TeamDriverRow[];
  updates: string[];
  seasonComplete: boolean;
}

export interface TeamCareerTotals {
  seasonsCount: number;
  firstSeason: number | null;
  lastSeason: number | null;
  titles: number;
  totalPoints: number;
  totalWins: number;
  totalPodiums: number;
  totalPoles: { value: number; seasonsWithData: number } | null;
  totalFastestLaps: { value: number; seasonsWithData: number } | null;
  totalOneTwos: number;
  totalDoublePoints: number;
  totalDnfs: number;
  bestChampionshipPos: number | null;
}

export interface TeamRecentResult {
  round: number;
  raceName: string;
  circuit: string;
  country: string;
  date: string;
  weekendPoints: number;
  entries: Array<{ code: string; driver: string; pos: number | null; status: string; points: number }>;
  sprintEntries: SprintResultEntry[];
}

export function aggregateTeamSeasonStats(
  bundle: SeasonBundle,
  teamId: string,
  qualifyingRaces?: QualifyingRace[] | null,
): TeamSeasonSummary | null {
  const normalizedTarget = normalizeTeamId(teamId);
  const standing: StandingsConstructor | undefined = bundle.standings.constructors.find(
    (c) => teamMatchesId(c.shortName, normalizedTarget) || teamMatchesId(c.name, normalizedTarget),
  );

  const raceBlocks = Object.values(bundle.results.races).sort((a, b) => a.round - b.round);
  let gpPoints = 0;
  let sprintPoints = 0;
  let gpWins = 0;
  let gpPodiums = 0;
  let oneTwoFinishes = 0;
  let doublePoints = 0;
  let dnfs = 0;
  let bestWeekendPoints = 0;
  let derivedName = '';
  let foundAnyResult = false;

  const driverTotals = new Map<string, { code: string; name: string; points: number; wins: number; podiums: number }>();

  for (const block of raceBlocks) {
    const teamGpRows = block.results.filter((r) => teamMatchesId(r.team, normalizedTarget));
    const teamSprintRows = (block.sprint ?? []).filter((r) => teamMatchesId(r.team, normalizedTarget));
    if (teamGpRows.length === 0 && teamSprintRows.length === 0) continue;

    foundAnyResult = true;
    if (!derivedName) derivedName = teamGpRows[0]?.team || teamSprintRows[0]?.team || '';

    const hasP1 = teamGpRows.some((r) => r.pos === 1);
    const hasP2 = teamGpRows.some((r) => r.pos === 2);
    if (hasP1 && hasP2) oneTwoFinishes += 1;

    const top10Count = teamGpRows.filter((r) => r.pos != null && r.pos <= 10).length;
    if (top10Count >= 2) doublePoints += 1;

    const roundPts =
      teamGpRows.reduce((s, r) => s + (r.points ?? 0), 0) +
      teamSprintRows.reduce((s, r) => s + (r.points ?? 0), 0);
    if (roundPts > bestWeekendPoints) bestWeekendPoints = roundPts;

    for (const r of teamGpRows) {
      gpPoints += r.points ?? 0;
      if (r.pos === 1) gpWins += 1;
      if (r.pos != null && r.pos <= 3) gpPodiums += 1;
      if (isRetirement(r)) dnfs += 1;

      const prev = driverTotals.get(r.code) ?? { code: r.code, name: r.driver, points: 0, wins: 0, podiums: 0 };
      prev.points += r.points ?? 0;
      if (r.pos === 1) prev.wins += 1;
      if (r.pos != null && r.pos <= 3) prev.podiums += 1;
      driverTotals.set(r.code, prev);
    }

    for (const r of teamSprintRows) {
      sprintPoints += r.points ?? 0;
      const prev = driverTotals.get(r.code) ?? { code: r.code, name: r.driver, points: 0, wins: 0, podiums: 0 };
      prev.points += r.points ?? 0;
      driverTotals.set(r.code, prev);
    }
  }

  if (!standing && !foundAnyResult) {
    return null;
  }

  let poles: number | null = null;
  if (Array.isArray(qualifyingRaces) && qualifyingRaces.length > 0) {
    poles = qualifyingRaces.reduce((count, race) => {
      const p1 = race.QualifyingResults.some(
        (q) => q.position === '1' && teamMatchesId(q.Constructor?.name, normalizedTarget),
      );
      return count + (p1 ? 1 : 0);
    }, 0);
  }

  const flRaces = bundle.fastestLaps?.races ?? [];
  const fastestLaps: number | null =
    flRaces.length > 0
      ? flRaces.filter((fl) => teamMatchesId(fl.team, normalizedTarget)).length
      : null;

  // Prefer driver standings info for number & position, paired with team-scored points
  const drivers: TeamDriverRow[] = [...driverTotals.values()]
    .map((d) => {
      const st = bundle.standings.drivers.find((s) => s.code.toUpperCase() === d.code.toUpperCase());
      const pointsForTeam = Number(d.points.toFixed(1));
      return {
        code: d.code,
        name: st?.name ?? d.name,
        driverNumber: seasonDriverNumber(bundle.season, d.code, st?.driverNumber),
        points: pointsForTeam,
        pointsForTeam,
        seasonTotalPoints: st ? st.points : null,
        wins: d.wins,
        podiums: d.podiums,
        position: st?.position ?? null,
      };
    })
    .sort((a, b) => b.points - a.points || (a.position ?? 99) - (b.position ?? 99));

  // If results are empty (e.g. pre-season), fall back to standing.drivers names
  if (drivers.length === 0 && standing?.drivers?.length) {
    for (const driverName of standing.drivers) {
      const st = bundle.standings.drivers.find(
        (s) => s.name.toLowerCase() === driverName.toLowerCase() || s.code.toLowerCase() === driverName.toLowerCase(),
      );
      if (st) {
        drivers.push({
          code: st.code,
          name: st.name,
          driverNumber: seasonDriverNumber(bundle.season, st.code, st.driverNumber),
          points: st.points,
          pointsForTeam: st.points,
          seasonTotalPoints: st.points,
          wins: st.wins ?? 0,
          podiums: st.podiums ?? 0,
          position: st.position,
        });
      }
    }
  }

  const shortName = standing?.shortName || derivedName || formatTeamDisplayName(normalizedTarget);
  const name = standing?.name || shortName;

  return {
    season: bundle.season,
    teamId: normalizedTarget,
    name,
    shortName,
    carName: standing?.carName ?? null,
    engine: standing?.engine ?? null,
    powerUnit: standing?.powerUnit ?? null,
    position: standing?.position ?? null,
    points: standing?.points ?? Number((gpPoints + sprintPoints).toFixed(1)),
    wins: standing?.wins ?? gpWins,
    podiums: standing?.podiums ?? gpPodiums,
    poles,
    fastestLaps,
    oneTwoFinishes,
    doublePoints,
    dnfs,
    bestWeekendPoints: Number(bestWeekendPoints.toFixed(1)),
    drivers,
    updates: standing?.updates ?? [],
    seasonComplete: isSeasonComplete(bundle),
  };
}

export function aggregateTeamCareerTotals(seasons: TeamSeasonSummary[]): TeamCareerTotals {
  if (seasons.length === 0) {
    return {
      seasonsCount: 0,
      firstSeason: null,
      lastSeason: null,
      titles: 0,
      totalPoints: 0,
      totalWins: 0,
      totalPodiums: 0,
      totalPoles: null,
      totalFastestLaps: null,
      totalOneTwos: 0,
      totalDoublePoints: 0,
      totalDnfs: 0,
      bestChampionshipPos: null,
    };
  }

  const years = seasons.map((s) => s.season).sort((a, b) => a - b);
  const polesSeasons = seasons.filter((s) => s.poles != null);
  const flSeasons = seasons.filter((s) => s.fastestLaps != null);
  const positions = seasons
    .map((s) => s.position)
    .filter((p): p is number => p != null && p >= 1);

  return {
    seasonsCount: seasons.length,
    firstSeason: years[0],
    lastSeason: years[years.length - 1],
    titles: seasons.filter((s) => s.seasonComplete && s.position === 1).length,
    totalPoints: Number(seasons.reduce((sum, s) => sum + s.points, 0).toFixed(1)),
    totalWins: seasons.reduce((sum, s) => sum + s.wins, 0),
    totalPodiums: seasons.reduce((sum, s) => sum + s.podiums, 0),
    totalPoles:
      polesSeasons.length > 0
        ? {
            value: polesSeasons.reduce((sum, s) => sum + (s.poles ?? 0), 0),
            seasonsWithData: polesSeasons.length,
          }
        : null,
    totalFastestLaps:
      flSeasons.length > 0
        ? {
            value: flSeasons.reduce((sum, s) => sum + (s.fastestLaps ?? 0), 0),
            seasonsWithData: flSeasons.length,
          }
        : null,
    totalOneTwos: seasons.reduce((sum, s) => sum + s.oneTwoFinishes, 0),
    totalDoublePoints: seasons.reduce((sum, s) => sum + s.doublePoints, 0),
    totalDnfs: seasons.reduce((sum, s) => sum + s.dnfs, 0),
    bestChampionshipPos: positions.length > 0 ? Math.min(...positions) : null,
  };
}

export function getTeamRecentResults(
  bundle: SeasonBundle,
  teamId: string,
  limit = 8,
): TeamRecentResult[] {
  const normalizedTarget = normalizeTeamId(teamId);
  const calByRound = new Map(bundle.calendar.races.map((r) => [r.round, r]));

  const rows: TeamRecentResult[] = [];
  for (const block of Object.values(bundle.results.races)) {
    const entries = block.results
      .filter((r) => teamMatchesId(r.team, normalizedTarget))
      .map((r) => ({
        code: r.code,
        driver: r.driver,
        pos: r.pos,
        status: r.status,
        points: r.points,
      }));
    const sprintEntries = (block.sprint ?? []).filter((r) => teamMatchesId(r.team, normalizedTarget));
    if (entries.length === 0 && sprintEntries.length === 0) continue;

    const cal = calByRound.get(block.round);
    const totalPts =
      entries.reduce((s, r) => s + (r.points ?? 0), 0) +
      sprintEntries.reduce((s, r) => s + (r.points ?? 0), 0);

    rows.push({
      round: block.round,
      raceName: cal?.name || block.name,
      circuit: cal?.circuit || block.circuit,
      country: cal?.country || '',
      date: cal?.date || block.date,
      weekendPoints: Number(totalPts.toFixed(1)),
      entries,
      sprintEntries,
    });
  }

  return rows.sort((a, b) => b.round - a.round).slice(0, limit);
}

/** Convenience helper returning a driver's teammate code in the same season for H2H links. */
export function findTeammateCode(bundle: SeasonBundle, driverCode: string): string | null {
  const upper = driverCode.toUpperCase();
  const me = bundle.standings.drivers.find((d) => d.code.toUpperCase() === upper);
  if (!me) return null;
  const mate = bundle.standings.drivers.find(
    (d) => d.code.toUpperCase() !== upper && teamMatchesId(d.team, normalizeTeamId(me.team)),
  );
  return mate?.code ?? null;
}

/** Returns cumulative weekend points for a driver across a season bundle (for tests/charts). */
export function buildDriverRoundProgression(bundle: SeasonBundle, code: string) {
  const upper = code.toUpperCase();
  const blocks = Object.values(bundle.results.races)
    .filter((b) => Array.isArray(b.results) && b.results.length > 0)
    .sort((a, b) => a.round - b.round);

  let cumulative = 0;
  return blocks
    .filter((block) => tookPart(block, upper))
    .map((block) => {
      const gained = weekendPoints(block, upper);
      cumulative += gained;
      return {
        round: block.round,
        race: block.name,
        roundPoints: gained,
        cumulativePoints: Number(cumulative.toFixed(1)),
      };
    });
}

// ==================== Multi-Season Profile Hook ====================

export function useAllSeasonProfilesData() {
  const bundleQueries = useQueries({
    queries: SUPPORTED_SEASONS.map((season) => ({
      queryKey: ['season-bundle', season],
      queryFn: () => getSeasonBundle(season),
      staleTime: season === DEFAULT_SEASON ? 1000 * 60 * 5 : 1000 * 60 * 60 * 24,
      gcTime: 1000 * 60 * 60 * 24,
      retry: false,
      refetchOnWindowFocus: false,
    })),
  });

  const qualifyingQueries = useQueries({
    queries: SUPPORTED_SEASONS.map((season) => ({
      queryKey: ['profile-qualifying', season],
      queryFn: async (): Promise<QualifyingRace[] | null> => {
        if (season < DEFAULT_SEASON) {
          return loadSnapshotQualifying(season);
        }
        try {
          const res = await getQualifying(season);
          const list = res?.MRData?.RaceTable?.Races;
          if (!Array.isArray(list)) return null;
          const valid = (list as unknown[]).filter(
            (item): item is QualifyingRace =>
              typeof item === 'object' &&
              item !== null &&
              Array.isArray((item as { QualifyingResults?: unknown }).QualifyingResults),
          );
          return valid.length > 0 ? valid : null;
        } catch {
          return null;
        }
      },
      staleTime: season === DEFAULT_SEASON ? 1000 * 60 * 15 : 1000 * 60 * 60 * 24,
      gcTime: 1000 * 60 * 60 * 24,
      retry: false,
      refetchOnWindowFocus: false,
    })),
  });

  const bundles: SeasonBundle[] = [];
  for (const q of bundleQueries) {
    if (q.data) bundles.push(q.data);
  }
  bundles.sort((a, b) => b.season - a.season);

  const qualifyingBySeason = new Map<number, QualifyingRace[]>();
  SUPPORTED_SEASONS.forEach((season, idx) => {
    const data = qualifyingQueries[idx]?.data;
    if (data && data.length > 0) {
      qualifyingBySeason.set(season, data);
    }
  });

  const isLoading = bundleQueries.some((q) => q.isLoading);
  const isInitialLoading = bundles.length === 0 && isLoading;
  const allFailed = bundles.length === 0 && !isLoading && bundleQueries.every((q) => Boolean(q.error));

  const refetch = () => {
    bundleQueries.forEach((q) => {
      void q.refetch();
    });
    qualifyingQueries.forEach((q) => {
      void q.refetch();
    });
  };

  return {
    bundles,
    qualifyingBySeason,
    isLoading,
    isInitialLoading,
    allFailed,
    refetch,
  };
}
