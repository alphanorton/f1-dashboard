export interface ClinchRace {
  round?: number;
  status?: string;
  isSprint?: boolean;
}

export interface ClinchBlock {
  round: number;
  name?: string;
  results: Array<{ code: string; points?: number }>;
  sprint?: Array<{ code: string; points?: number }>;
}

export interface ClinchInfo {
  round: number;
  name: string;
  racesLeft: number;
  pointsLeft: number;
}

const GP_MAX = 25;
const SPRINT_MAX = 8;

export function findClinchRound(blocks: ClinchBlock[], calendar: ClinchRace[]): ClinchInfo | null {
  if (calendar.length === 0 || blocks.length === 0) return null;
  const active = calendar.filter((r) => r.status !== 'cancelled');
  if (active.length === 0) return null;

  const sortedBlocks = [...blocks].sort((a, b) => a.round - b.round);
  const totals = new Map<string, number>();

  for (const block of sortedBlocks) {
    for (const row of block.results) {
      totals.set(row.code, (totals.get(row.code) ?? 0) + (row.points ?? 0));
    }
    for (const row of block.sprint ?? []) {
      totals.set(row.code, (totals.get(row.code) ?? 0) + (row.points ?? 0));
    }

    const ranking = [...totals.values()].sort((a, b) => b - a);
    if (ranking.length < 2) continue;

    const gap = ranking[0] - ranking[1];
    const remainingAfter = active.filter((r) => (r.round ?? 0) > block.round);
    const pointsLeft = remainingAfter.reduce(
      (sum, r) => sum + GP_MAX + (r.isSprint ? SPRINT_MAX : 0),
      0,
    );

    if (gap > pointsLeft || remainingAfter.length === 0) {
      return {
        round: block.round,
        name: block.name ?? `Round ${block.round}`,
        racesLeft: remainingAfter.length,
        pointsLeft,
      };
    }
  }

  return null;
}

export function clinchSentence(input: {
  clinch: ClinchInfo | null;
  remainingCount: number;
  gap: number;
  second: string;
  maxLeft: number;
}): string {
  const { clinch, remainingCount, gap, second, maxLeft } = input;

  if (clinch && clinch.racesLeft > 0) {
    const raceWord = clinch.racesLeft === 1 ? 'race' : 'races';
    const base = `Title clinched at Round ${clinch.round} (${clinch.name}) with ${clinch.racesLeft} ${raceWord} to spare.`;
    const verb = remainingCount === 0 ? 'Finished' : 'Now';
    if (gap === 0) {
      return `${base} ${verb} ahead of ${second} on countback.`;
    }
    const ptWord = gap === 1 ? 'point' : 'points';
    return `${base} ${verb} ${gap} ${ptWord} clear of ${second}.`;
  }

  if (!clinch && remainingCount > 0) {
    const raceWord = remainingCount === 1 ? 'race' : 'races';
    const gapWord = gap === 1 ? 'point' : 'points';
    const offerWord = maxLeft === 1 ? 'point' : 'points';
    const offerVerb = maxLeft === 1 ? 'is' : 'are';
    return `Title clinched with ${remainingCount} ${raceWord} to spare: ${gap} ${gapWord} clear of ${second}, while only ${maxLeft} ${offerWord} ${offerVerb} still on offer.`;
  }

  const lead =
    gap === 0
      ? `Champion on countback over ${second}`
      : `Champion by ${gap} ${gap === 1 ? 'point' : 'points'} over ${second}`;
  return clinch ? `${lead}, decided at the final round.` : `${lead}.`;
}

export function clinchHeadline(input: {
  clinch: ClinchInfo | null;
  remainingCount: number;
}): string {
  const { clinch, remainingCount } = input;
  if (clinch && clinch.racesLeft > 0) {
    const raceWord = clinch.racesLeft === 1 ? 'race' : 'races';
    return `Title clinched at Round ${clinch.round} · ${clinch.racesLeft} ${raceWord} to spare`;
  }
  if (remainingCount > 0) {
    const raceWord = remainingCount === 1 ? 'race' : 'races';
    return `Title clinched with ${remainingCount} ${raceWord} to spare`;
  }
  return 'World Champion';
}
