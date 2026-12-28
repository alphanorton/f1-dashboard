import { useMemo } from 'react';
import { useSeasonBundle } from '@/lib/seasonData';
import { getTeamColor2026 } from '@/lib/teamColors';
import { seasonTotals, weekendPoints, tookPart } from '@/lib/weekendPoints';
import { normalizeTeamId } from '@/lib/profiles';
import type { RaceResults } from '@/models/grandPrix';

interface ResultEntry {
  pos: number | null;
  driver: string;
  code: string;
  team: string;
  points: number;
}

interface RaceBlock {
  round: number;
  name: string;
  results: ResultEntry[];
  /** points-scoring places of the sprint, on sprint weekends only */
  sprint?: ResultEntry[];
}

interface PointsSeries {
  key: string;
  driver: string;
  team: string;
  color: string;
  points: Array<{ round: number; race: string; value: number | null }>;
}

export { buildRoundAxisTicks } from './roundAxisTicks';

/**
 * Builds a cumulative points-progression series for the top-N drivers, from
 * per-round results (Grand Prix plus sprint points). Drivers not classified in a round carry a null value so
 * the chart line simply skips them instead of implying zero.
 */
export function usePointsProgression(
  topN = 5,
  officialOrder?: Array<{ code: string; driver: string; team: string }>,
  season = 2026,
  externalResults?: RaceResults | null,
  /**
   * When set (team profile pages), each series only accumulates points the
   * driver scored FOR this team, so a mid-season mover's line ends on their
   * for-team total (Lawson: 14 for Red Bull), not their season total (91).
   * Rounds before joining / after leaving the team are null.
   */
  teamScope?: string,
): {
  loading: boolean;
  error: string | null;
  series: PointsSeries[];
  rounds: Array<{ round: number; race: string }>;
} {
  const bundleQuery = useSeasonBundle(season);
  const data = externalResults ?? bundleQuery.data?.results ?? null;
  const loading = externalResults ? false : bundleQuery.isLoading;
  const error = externalResults
    ? null
    : bundleQuery.error
      ? (bundleQuery.error instanceof Error ? bundleQuery.error.message : 'Failed to load results')
      : null;

  return useMemo(() => {
    const empty = { loading: true, error: null, series: [] as PointsSeries[], rounds: [] as PointsSeries['points'] };
    if (loading || error || !data) return { ...empty, loading, error };

    const blocks = Object.values(data.races as Record<string, RaceBlock>)
      .filter((b) => Array.isArray(b.results) && b.results.length > 0)
      .sort((a, b) => a.round - b.round);
    if (blocks.length === 0) return empty;

    // Identify the top-N drivers by summed points across all available rounds.
    const totals = new Map<string, number>();
    for (const [code, t] of seasonTotals(blocks)) totals.set(code, t.total);
    // Prefer the official standings order when supplied, falling back to summed points.
    const topKeys = officialOrder && officialOrder.length > 0
      ? officialOrder.slice(0, topN).map((o) => o.code)
      : [...totals.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, topN)
          .map(([code]) => code);

    const meta = new Map<string, { driver: string; team: string }>();
    for (const block of blocks) {
      for (const entry of block.results) {
        if (!meta.has(entry.code)) {
          meta.set(entry.code, { driver: entry.driver, team: entry.team });
        }
      }
    }
    // Backfill driver/team names from the official order for drivers not present in results.
    for (const o of officialOrder ?? []) {
      if (!meta.has(o.code)) meta.set(o.code, { driver: o.driver, team: o.team });
    }

    const rounds = blocks.map((b) => ({ round: b.round, race: b.name }));
    const scopeId = teamScope ? normalizeTeamId(teamScope) : null;
    const series = topKeys.map((code) => {
      const info = meta.get(code) ?? { driver: code, team: '' };
      const points: PointsSeries['points'] = [];
      let running = 0;
      // Team-scoped lines only exist while the driver raced for that team.
      const scopedIndexes = scopeId
        ? blocks
            .map((block, i) => (block.results.some((r) => r.code === code && normalizeTeamId(r.team) === scopeId) ? i : -1))
            .filter((i) => i >= 0)
        : [];
      const firstScoped = scopedIndexes[0] ?? -1;
      const lastScoped = scopedIndexes[scopedIndexes.length - 1] ?? -1;
      blocks.forEach((block, i) => {
        if (scopeId) {
          if (i < firstScoped || i > lastScoped) {
            points.push({ round: block.round, race: block.name, value: null });
            return;
          }
          running +=
            (block.results.find((r) => r.code === code && normalizeTeamId(r.team) === scopeId)?.points ?? 0) +
            ((block.sprint ?? []).find((r) => r.code === code && normalizeTeamId(r.team) === scopeId)?.points ?? 0);
          points.push({ round: block.round, race: block.name, value: running });
        } else if (tookPart(block, code)) {
          running += weekendPoints(block, code); // Grand Prix + sprint, so the line ends on the championship total
          points.push({ round: block.round, race: block.name, value: running });
        } else {
          points.push({ round: block.round, race: block.name, value: null });
        }
      });
      const team = scopeId ? (teamScope as string) : info.team;
      return {
        key: code,
        driver: info.driver,
        team,
        color: getTeamColor2026(team),
        points,
      };
    });

    return { loading: false, error: null, series, rounds };
  }, [data, loading, error, topN, officialOrder, teamScope]);
}
