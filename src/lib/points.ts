// 2026 F1 points system and the helpers the results data depends on.
//
// No fastest-lap point is awarded in 2026, so a classified top-ten finish is the only
// way to score. The same table is used by gen-round-16-results.cjs and checked by
// points.test.ts.

export const POINTS_SYSTEM = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1] as const;

export const POINTS_SYSTEM_LABEL = '25-18-15-12-10-8-6-4-2-1';

/**
 * Points for a classified position. `null` covers DNF, DNS and NC entries, which score
 * nothing even when the car is listed in the classification.
 */
export function pointsForPosition(position: number | null | undefined): number {
  if (position === null || position === undefined) return 0;
  if (!Number.isInteger(position) || position < 1) return 0;
  return position <= 10 ? POINTS_SYSTEM[position - 1] : 0;
}

/** True when a classified position is inside the points. */
export function isPointsPosition(position: number | null | undefined): boolean {
  return pointsForPosition(position) > 0;
}

/**
 * Total for a constructor from its drivers' results. Used to keep constructor totals
 * equal to the sum of the points actually scored by the cars running that season.
 */
export function constructorPoints(
  results: Array<{ team: string; pos: number | null; points?: number }>
): Map<string, number> {
  const totals = new Map<string, number>();
  for (const result of results) {
    const gained = result.points ?? pointsForPosition(result.pos);
    totals.set(result.team, (totals.get(result.team) ?? 0) + gained);
  }
  return totals;
}

// ---- Championship gap wording ------------------------------------------------

/**
 * Wording for the gap between first and second in a championship table.
 * The leader is ahead of second place; second place is behind the leader.
 * (The old stat cards read "N points behind second place" under the leader.)
 */
export function leaderGapLabel(gap: number | null | undefined): string {
  if (gap === null || gap === undefined || !Number.isFinite(gap)) return 'gap to second place unavailable';
  if (gap === 0) return 'level on points with second place';
  const pts = Math.abs(gap) === 1 ? 'point' : 'points';
  return gap > 0
    ? `${gap} ${pts} ahead of second place`
    : `${Math.abs(gap)} ${pts} behind second place`;
}

/** Short form used in compact cards: "+2 ahead" / "Level". */
export function leaderGapShort(gap: number | null | undefined): string {
  if (gap === null || gap === undefined || !Number.isFinite(gap)) return '—';
  if (gap === 0) return 'Level';
  return gap > 0 ? `+${gap} ahead` : `${gap} behind`;
}

// ---- Season-correct driver numbers -------------------------------------------
//
// Historical standings come from Jolpica, whose `permanentNumber` is the
// driver's *current* number, so 2026 numbers leak into older seasons
// (2025 showed Norris #1 and Verstappen #3). Numbers only change when a
// champion takes #1 or a driver picks a new permanent number, so a small
// map covers the supported seasons; anything unknown is omitted for
// historical seasons rather than guessed from the current number.

const PERMANENT_NUMBERS: Record<string, number> = {
  HAM: 44, LEC: 16, RUS: 63, PIA: 81, SAI: 55, ALO: 14, STR: 18, GAS: 10,
  OCO: 31, ALB: 23, TSU: 22, HAD: 6, LAW: 30, BEA: 87, HUL: 27, BOR: 5,
  COL: 43, DOO: 7, ANT: 12, BOT: 77, PER: 11, RIC: 3, MAG: 20, ZHO: 24,
  VET: 5, RAI: 7, GIO: 99, LAT: 6, MAZ: 9, MSC: 47, SAR: 2, DEV: 21,
  KUB: 88, AIT: 89, FIT: 51,
};

/** Per-season overrides where the number differed from the permanent one. */
const SEASON_NUMBER_OVERRIDES: Record<string, Record<number, number>> = {
  // Verstappen: #33 in 2021, champion's #1 2022-2025, #3 from 2026.
  VER: { 2021: 33, 2022: 1, 2023: 1, 2024: 1, 2025: 1, 2026: 3 },
  // Norris: #4 until his title, champion's #1 from 2026.
  NOR: { 2021: 4, 2022: 4, 2023: 4, 2024: 4, 2025: 4, 2026: 1 },
  // Lindblad only appears from 2026.
  LIN: { 2026: 41 },
};

export const CURRENT_NUMBER_SEASON = 2026;

/**
 * The number a driver actually raced with in `season`, or null when it is
 * not known for that season (callers then show the driver code instead).
 * `reportedNumber` is only trusted for the current season, because the
 * historical feed reports today's permanent number for every season.
 */
export function seasonDriverNumber(
  season: number,
  code: string,
  reportedNumber?: number | null,
): number | null {
  const key = (code ?? '').toUpperCase();
  const override = SEASON_NUMBER_OVERRIDES[key]?.[season];
  if (override !== undefined) return override;
  if (key in SEASON_NUMBER_OVERRIDES && season < CURRENT_NUMBER_SEASON) {
    // A driver whose number changed has no safe historical fallback.
    return PERMANENT_NUMBERS[key] ?? null;
  }
  if (PERMANENT_NUMBERS[key] !== undefined) return PERMANENT_NUMBERS[key];
  if (season >= CURRENT_NUMBER_SEASON && reportedNumber != null && Number.isFinite(reportedNumber)) {
    return reportedNumber;
  }
  return null;
}

// ---- Scheduled / held / cancelled race counts --------------------------------

export interface SeasonRaceCounts {
  scheduled: number;
  held: number;
  cancelled: number;
  remaining: number;
}

/** Counts that keep "23 of 23" and "round 25" from contradicting each other. */
export function seasonRaceCounts(
  races: Array<{ status?: string }>,
): SeasonRaceCounts {
  const scheduled = races.length;
  const cancelled = races.filter((r) => r.status === 'cancelled').length;
  const held = races.filter((r) => r.status === 'completed').length;
  const remaining = races.filter((r) => r.status === 'upcoming' || r.status === 'next').length;
  return { scheduled, held, cancelled, remaining };
}

/**
 * 1-based position of a race among the races that are (or will be) held,
 * ignoring cancelled rounds. Abu Dhabi 2026 is scheduled round 25 but the
 * 23rd held race, because Bahrain and Saudi Arabia were cancelled.
 * Returns null for a cancelled race itself.
 */
export function heldRaceNumber(
  races: Array<{ round: number; status?: string; officialRound?: number }>,
  round: number,
): number | null {
  const race = races.find((r) => r.round === round);
  if (!race || race.status === 'cancelled') return null;
  if (typeof race.officialRound === 'number') return race.officialRound;
  const heldBefore = races.filter((r) => r.round < round && r.status !== 'cancelled').length;
  return heldBefore + 1;
}

/** One-line explanation, e.g. "23 of 23 held races · 25 scheduled · 2 cancelled". */
export function seasonCountsLabel(races: Array<{ status?: string }>): string {
  const { scheduled, held, cancelled } = seasonRaceCounts(races);
  const heldTotal = scheduled - cancelled;
  const base = `${held} of ${heldTotal} held races`;
  return cancelled > 0 ? `${base} · ${scheduled} scheduled · ${cancelled} cancelled` : base;
}

/**
 * Primary round label used across the site: the SCHEDULED round number
 * (Abu Dhabi 2026 = Round 25), with the held-race number explained only
 * when cancellations make it differ ("Round 25 (held race 23)"). Form
 * chips, calendars and hubs already label by scheduled round; counts of
 * races actually run are phrased as "held races", never as round numbers.
 */
export function scheduledRoundLabel(round: number, held?: number | null): string {
  return held != null && held !== round ? `Round ${round} (held race ${held})` : `Round ${round}`;
}
