import {
  formatClassificationEntry,
  winnerLapCount,
  type GrandPrixRace,
  type RaceResults,
} from '@/models/grandPrix';

export type RaceResultBlock = RaceResults['races'][string];

export interface ReportFastestLap {
  driver_name: string | null;
  driver_code: string | null;
  team: string | null;
  lap_number: number | null;
  lap_time: number | null;
  grand_prix: string;
  date?: string | null;
}

export function formatReportLapTime(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) return '—';
  const mins = Math.floor(seconds / 60);
  const secs = seconds - mins * 60;
  return `${mins}:${secs.toFixed(3).padStart(6, '0')}`;
}

function normalizeRaceName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Fastest-lap rows are numbered by held round, while the calendar round can
 * include cancelled races, so match on the Grand Prix name (and date when
 * both sides publish one) rather than the round number.
 */
export function findFastestLapForRace<T extends ReportFastestLap>(
  fastestLaps: T[] | null | undefined,
  race: Pick<GrandPrixRace, 'name' | 'date'>,
): T | null {
  if (!fastestLaps?.length) return null;
  const target = normalizeRaceName(race.name);
  const byName = fastestLaps.filter((fl) => normalizeRaceName(fl.grand_prix) === target);
  if (byName.length === 0) return null;
  if (byName.length === 1) return byName[0];
  return byName.find((fl) => fl.date && race.date && fl.date === race.date) ?? byName[0];
}

function parseGapSeconds(gap: string | null | undefined): number | null {
  if (!gap) return null;
  const m = gap.trim().match(/^\+\s*(?:(\d+):)?(\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const total = (m[1] ? Number(m[1]) * 60 : 0) + Number(m[2]);
  return Number.isFinite(total) ? total : null;
}

function surname(name: string): string {
  const clean = name.replace(/\s*\([^)]*\)\s*$/, '').trim();
  return clean.split(/\s+/).slice(-1)[0] ?? clean;
}

/**
 * Three insights derived only from the published classification, sprint
 * result and fastest lap. Returns fewer when the data cannot support three
 * honest statements (never invents strategy or pace claims).
 */
export function buildRaceInsights(
  race: GrandPrixRace,
  result: RaceResultBlock | undefined,
  fastestLap?: ReportFastestLap | null,
): string[] {
  const entries = result?.results ?? [];
  const insights: string[] = [];
  if (entries.length === 0) return insights;

  const winnerLaps = winnerLapCount(entries, result?.raceLaps);
  const classified = entries.filter((e) => e.pos !== null).sort((a, b) => (a.pos ?? 99) - (b.pos ?? 99));
  const winner = classified[0];
  const second = classified[1];
  const podium = classified.slice(0, 3);
  const retirements = entries.filter((e) => formatClassificationEntry(e, winnerLaps).isRetirement);
  const lapped = entries.filter((e) => formatClassificationEntry(e, winnerLaps).lapsDown > 0);

  // 1. Winning margin.
  if (winner && second) {
    const margin = parseGapSeconds(second.gap);
    const secondDisplay = formatClassificationEntry(second, winnerLaps);
    if (margin !== null && secondDisplay.lapsDown === 0) {
      insights.push(
        margin < 1
          ? `${surname(winner.driver)} beat ${surname(second.driver)} by just ${margin.toFixed(3)}s — the closest possible finish at the flag.`
          : margin < 5
            ? `${surname(winner.driver)} kept ${surname(second.driver)} within ${margin.toFixed(3)}s at the flag.`
            : `${surname(winner.driver)} won by ${margin.toFixed(3)}s over ${surname(second.driver)}.`,
      );
    } else if (secondDisplay.lapsDown > 0) {
      insights.push(
        `${surname(winner.driver)} lapped the entire field — runner-up ${surname(second.driver)} finished ${secondDisplay.primary.toLowerCase()} down.`,
      );
    }
  }

  // 2. Fastest lap vs the winner.
  if (fastestLap?.driver_name && fastestLap.lap_time) {
    const holder = entries.find(
      (e) => (fastestLap.driver_code && e.code === fastestLap.driver_code) || e.driver === fastestLap.driver_name,
    );
    const lapText = `${formatReportLapTime(fastestLap.lap_time)}${fastestLap.lap_number ? ` on lap ${fastestLap.lap_number}` : ''}`;
    if (winner && holder && holder.code === winner.code) {
      insights.push(`${surname(winner.driver)} also set the fastest lap (${lapText}), completing a win-plus-fastest-lap weekend.`);
    } else if (holder?.pos) {
      insights.push(
        `Fastest lap went to ${surname(fastestLap.driver_name)} (${lapText}), who finished P${holder.pos} — outright pace did not convert into the win.`,
      );
    } else {
      insights.push(`Fastest lap: ${fastestLap.driver_name}, ${lapText}.`);
    }
  }

  // 3. Podium shape.
  if (podium.length === 3) {
    const teams = new Set(podium.map((e) => e.team));
    if (teams.size === 1) {
      insights.push(`${podium[0].team} swept the podium: ${podium.map((e) => surname(e.driver)).join(', ')}.`);
    } else if (teams.size === 3) {
      insights.push(`Three different teams shared the podium (${podium.map((e) => e.team).join(', ')}).`);
    } else {
      const leadTeam = podium.find((e) => podium.filter((p) => p.team === e.team).length === 2)?.team;
      if (leadTeam) insights.push(`${leadTeam} put two cars on the podium.`);
    }
  }

  // 4. Attrition / lapped traffic.
  if (retirements.length > 0) {
    insights.push(
      `${retirements.length} of ${entries.length} starters did not finish (${retirements
        .map((e) => e.code)
        .join(', ')}), leaving ${classified.length} classified.`,
    );
  } else if (entries.length > 0) {
    insights.push(`Every starter was classified — no retirements from ${entries.length} entries.`);
  }
  if (lapped.length > 0) {
    insights.push(
      `${lapped.length} finisher${lapped.length === 1 ? ' was' : 's were'} lapped by the winner, underlining the pace spread through the field.`,
    );
  }

  // 5. Points haul by team / sprint crossover.
  const pointsByTeam = new Map<string, number>();
  for (const e of entries) pointsByTeam.set(e.team, (pointsByTeam.get(e.team) ?? 0) + (e.points || 0));
  const topTeam = [...pointsByTeam.entries()].sort((a, b) => b[1] - a[1])[0];
  if (topTeam && topTeam[1] > 0) {
    insights.push(`${topTeam[0]} scored the most points of any team in this race (${topTeam[1]} pts).`);
  }
  const sprintWinner = result?.sprint?.find((s) => s.pos === 1);
  if (sprintWinner && winner) {
    insights.push(
      sprintWinner.code === winner.code
        ? `${surname(winner.driver)} won both the sprint and the Grand Prix.`
        : `${surname(sprintWinner.driver)} won the sprint, but ${surname(winner.driver)} took the Grand Prix.`,
    );
  }
  if (race.isSprint && !sprintWinner) {
    insights.push('This was a sprint weekend, so points were on offer across both Saturday and Sunday.');
  }

  return insights.slice(0, 3);
}
