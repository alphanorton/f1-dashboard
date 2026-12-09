// When was the drivers' title really decided, and how should the champion card say so?
// The round is worked out from the points (Grand Prix + sprint), not from the wording of race notes.
import type { WeekendBlock } from './weekendPoints.ts';

export interface ClinchRace { round?: number; status?: string; isSprint?: boolean }
export interface ClinchBlock extends WeekendBlock { round: number; name?: string }
export interface ClinchInfo {
  /** first round after which no rival could catch the leader any more */
  round: number;
  name: string | null;
  /** races still to run at that point (cancelled rounds are not counted) */
  racesLeft: number;
  /** most points still available at that point */
  pointsLeft: number;
}

const GP_MAX = 25;     // Grand Prix win
const SPRINT_MAX = 8;  // sprint win

const maxPoints = (r: ClinchRace): number => GP_MAX + (r.isSprint ? SPRINT_MAX : 0);

/** First round after which the leader's lead is bigger than the points still available. Null if that never happens
 *  (or if the calendar has no round numbers to count the remaining races from). */
export function findClinchRound(blocks: ClinchBlock[], calendar: ClinchRace[]): ClinchInfo | null {
  const numbered = calendar.filter((r) => r.round != null);
  if (numbered.length === 0) return null;
  const played = blocks
    .filter((b) => Array.isArray(b.results) && b.results.length > 0)
    .sort((a, b) => a.round - b.round);
  const totals = new Map<string, number>();
  const add = (code: string, pts?: number | null) => totals.set(code, (totals.get(code) ?? 0) + (pts ?? 0));

  for (const block of played) {
    for (const r of block.results) add(r.code, r.points);
    for (const r of block.sprint ?? []) add(r.code, r.points);
    const ranked = [...totals.values()].sort((a, b) => b - a);
    if (ranked.length < 2) continue;
    const left = numbered.filter((r) => (r.round as number) > block.round && r.status !== 'cancelled');
    const pointsLeft = left.reduce((sum, r) => sum + maxPoints(r), 0);
    if (ranked[0] - ranked[1] > pointsLeft) {
      return { round: block.round, name: block.name ?? null, racesLeft: left.length, pointsLeft };
    }
  }
  return null;
}

const races = (n: number): string => `${n} ${n === 1 ? 'race' : 'races'}`;
const points = (n: number): string => `${n} ${n === 1 ? 'point' : 'points'}`;

interface SentenceInput {
  clinch: ClinchInfo | null;
  /** races still to run today (calendar) */
  remainingCount: number;
  gap: number;
  second: string;
  /** points still on offer today */
  maxLeft: number;
}

/** The sentence under the champion's name. Never says "0 races to spare" and never repeats the margin. */
export function clinchSentence({ clinch, remainingCount, gap, second, maxLeft }: SentenceInput): string {
  const marginText = gap > 0 ? `${points(gap)} clear of ${second}` : `ahead of ${second} on countback`;
  if (clinch && clinch.racesLeft > 0) {
    const where = `Round ${clinch.round}${clinch.name ? ` (${clinch.name})` : ''}`;
    return `Title clinched at ${where} with ${races(clinch.racesLeft)} to spare. ${remainingCount === 0 ? 'Finished' : 'Now'} ${marginText}.`;
  }
  if (!clinch && remainingCount > 0) {
    return `Title clinched with ${races(remainingCount)} to spare: ${marginText}, while only ${points(maxLeft)} ${maxLeft === 1 ? 'is' : 'are'} still on offer.`;
  }
  if (clinch) {
    return gap > 0
      ? `Champion by ${points(gap)} over ${second}, decided at the final round.`
      : `Champion on countback over ${second}, decided at the final round.`;
  }
  return gap > 0 ? `Champion by ${points(gap)} over ${second}.` : `Champion on countback over ${second}.`;
}

/** Short line for the share card. */
export function clinchHeadline({ clinch, remainingCount }: { clinch: ClinchInfo | null; remainingCount: number }): string {
  if (clinch && clinch.racesLeft > 0) return `Title clinched at Round ${clinch.round} · ${races(clinch.racesLeft)} to spare`;
  if (!clinch && remainingCount > 0) return `Title clinched with ${races(remainingCount)} to spare`;
  return 'World Champion';
}
