import { fetchStaticJson } from '@/hooks/useCachedData';

/**
 * Qualifying classifications bundled inside the completed-season snapshots
 * (`public/data/seasons/<year>.json`, built by tools/build-season-snapshots.mjs).
 *
 * These are Grand Prix qualifying only. Sprint qualifying / sprint shootout
 * sessions are not part of the Jolpica (Ergast) qualifying endpoint and are
 * deliberately excluded, so the DriverComparison qualifying H2H compares
 * Grand Prix qualifying sessions for every season, sprint weekends included
 * exactly once.
 *
 * Keep in sync with `SNAPSHOT_SEASONS` in src/lib/seasonData.ts (a unit test
 * asserts the two lists match). 2026 has no bundled qualifying data, so it
 * keeps using the runtime Jolpica route in src/api/dataSync.ts.
 */
export const SNAPSHOT_QUALIFYING_SEASONS = [2021, 2022, 2023, 2024, 2025] as const;

export function isSnapshotQualifyingSeason(season: number): boolean {
  return (SNAPSHOT_QUALIFYING_SEASONS as readonly number[]).includes(season);
}

export interface SnapshotQualifyingEntry {
  pos: number;
  driver: string;
  code: string;
  team: string;
  q1?: string;
  q2?: string;
  q3?: string;
}

export interface SnapshotQualifyingRace {
  round: number;
  name: string;
  results: SnapshotQualifyingEntry[];
}

/** Shape consumed by DriverComparison (same as the Jolpica qualifying table). */
export interface QualifyingRace {
  round: string;
  raceName: string;
  QualifyingResults: Array<{
    position: string;
    Driver: { code: string };
    Constructor: { name: string };
    Q1?: string;
    Q2?: string;
    Q3?: string;
  }>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * Strict completeness check for the qualifying section of a season snapshot.
 *
 * A snapshot is only trusted when it covers every calendar round exactly
 * once and every round carries a plausible full classification:
 * - 19-20 entries per round (19 is a genuine non-entry/withdrawal, e.g.
 *   Mick Schumacher Monaco 2021, Logan Sargeant Australia 2024; anything
 *   smaller means truncation, so the caller falls back to Jolpica);
 * - unique driver codes per round, integer positions in 1..20, a P1 present;
 * - duplicate positions are allowed: Jolpica keeps disqualified drivers in
 *   the classification at their on-track position (e.g. both Haas cars,
 *   Monaco 2024), which duplicates that position instead of renumbering;
 * - Q1/Q2/Q3 times are optional per entry: a driver who crashed or did not
 *   run has no time but keeps a published classification position, and one
 *   whole session (Miami 2025) has positions but no times upstream. Missing
 *   times therefore never invalidate an otherwise complete classification.
 */
export function extractSnapshotQualifying(
  raw: unknown,
  season: number,
): SnapshotQualifyingRace[] | null {
  if (!isRecord(raw) || raw.season !== season) return null;

  const calendar = isRecord(raw.calendar) ? raw.calendar : null;
  const calendarRaces = Array.isArray(calendar?.races) ? calendar.races : null;
  if (!calendarRaces || calendarRaces.length === 0) return null;
  const expectedRounds = new Set<number>();
  for (const race of calendarRaces) {
    if (!isRecord(race) || !Number.isInteger(race.round)) return null;
    expectedRounds.add(race.round as number);
  }
  if (expectedRounds.size !== calendarRaces.length) return null;

  if (!Array.isArray(raw.qualifying) || raw.qualifying.length !== expectedRounds.size) return null;

  const races: SnapshotQualifyingRace[] = [];
  const seenRounds = new Set<number>();
  for (const race of raw.qualifying) {
    if (!isRecord(race) || !Number.isInteger(race.round)) return null;
    const round = race.round as number;
    if (!expectedRounds.has(round) || seenRounds.has(round)) return null;
    seenRounds.add(round);
    if (typeof race.name !== 'string' || race.name.trim() === '') return null;
    if (!Array.isArray(race.results) || race.results.length < 19 || race.results.length > 20) {
      return null;
    }

    const codes = new Set<string>();
    const results: SnapshotQualifyingEntry[] = [];
    for (const entry of race.results) {
      if (!isRecord(entry)) return null;
      const { pos, driver, code, team, q1, q2, q3 } = entry;
      if (!Number.isInteger(pos) || (pos as number) < 1 || (pos as number) > 20) return null;
      if (typeof code !== 'string' || code.trim() === '' || codes.has(code)) return null;
      if (typeof driver !== 'string' || driver.trim() === '') return null;
      if (typeof team !== 'string' || team.trim() === '') return null;
      for (const time of [q1, q2, q3]) {
        if (time !== undefined && (typeof time !== 'string' || time.trim() === '')) return null;
      }
      codes.add(code);
      results.push({
        pos: pos as number,
        driver,
        code,
        team,
        ...(typeof q1 === 'string' ? { q1 } : {}),
        ...(typeof q2 === 'string' ? { q2 } : {}),
        ...(typeof q3 === 'string' ? { q3 } : {}),
      });
    }
    if (!results.some((entry) => entry.pos === 1)) return null;
    // Upstream row order is not always classification order (Austria and
    // São Paulo 2024 arrive scrambled); normalise by position, then code so
    // duplicate (disqualified) positions have a stable order.
    results.sort((a, b) => a.pos - b.pos || a.code.localeCompare(b.code));
    races.push({ round, name: race.name, results });
  }

  races.sort((a, b) => a.round - b.round);
  return races;
}

/** Converts validated snapshot qualifying into the Jolpica race-table shape. */
export function snapshotQualifyingToRaces(races: SnapshotQualifyingRace[]): QualifyingRace[] {
  return races.map((race) => ({
    round: String(race.round),
    raceName: race.name,
    QualifyingResults: race.results.map((entry) => ({
      position: String(entry.pos),
      Driver: { code: entry.code },
      Constructor: { name: entry.team },
      ...(entry.q1 ? { Q1: entry.q1 } : {}),
      ...(entry.q2 ? { Q2: entry.q2 } : {}),
      ...(entry.q3 ? { Q3: entry.q3 } : {}),
    })),
  }));
}

/**
 * Loads qualifying for a snapshot season from the bundled snapshot file.
 * Returns null (never throws) for non-snapshot seasons and when the file is
 * missing or fails validation, so the caller can fall back to Jolpica and,
 * if that also fails, surface the existing timeout/error/retry UI.
 *
 * `fetchStaticJson` dedupes and briefly caches by path, so when the season
 * bundle already loaded this file the qualifying H2H resolves with no extra
 * network request at all.
 */
export async function loadSnapshotQualifying(season: number): Promise<QualifyingRace[] | null> {
  if (!isSnapshotQualifyingSeason(season)) return null;
  try {
    const raw = await fetchStaticJson<unknown>(`/data/seasons/${season}.json`);
    const races = extractSnapshotQualifying(raw, season);
    return races ? snapshotQualifyingToRaces(races) : null;
  } catch {
    return null;
  }
}
