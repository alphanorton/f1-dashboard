import { useMemo } from 'react';
import { computeTitleFight } from '@/components/dashboard/TitleFightCard';
import { circuitSlug } from '@/lib/trackPaths';
import { useAppStore } from '@/hooks/useAppStore';
import { useSeasonBundle } from '@/lib/seasonData';

export interface CircuitWin { round: number; race: string }

/** The champion (once the title is mathematically decided) and the circuits where he won a Grand Prix,
 *  keyed by the same slug the track maps use, so circuit names spelled differently still match. */
export function useChampion(seasonOverride?: number) {
  const selectedSeason = useAppStore((s) => s.selectedSeason);
  const season = seasonOverride ?? selectedSeason;
  const { data } = useSeasonBundle(season);

  const standings = data?.standings;
  const calendar = data?.calendar;
  const results = data?.results;

  return useMemo(() => {
    const fight = standings && calendar ? computeTitleFight(standings.drivers, calendar.races) : null;
    const champion = fight?.clinched ? fight.leader : null;
    const wins = new Map<string, CircuitWin>();
    if (champion && results) {
      for (const race of Object.values(results.races)) {
        const row = race.results.find((r) => r.code === champion.code);
        const slug = circuitSlug(race.circuit);
        if (row?.pos === 1 && slug) wins.set(slug, { round: race.round, race: race.name });
      }
    }
    return { champion, wins, season };
  }, [standings, calendar, results, season]);
}
