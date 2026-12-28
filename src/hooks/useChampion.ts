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
    let winCount = 0;
    if (champion && results) {
      for (const race of Object.values(results.races)) {
        const row = race.results.find((r) => r.code === champion.code);
        if (row?.pos !== 1) continue;
        winCount += 1;
        const slug = circuitSlug(race.circuit);
        if (slug) wins.set(slug, { round: race.round, race: race.name });
      }
    }
    return { champion, wins, winCount, season };
  }, [standings, calendar, results, season]);
}

// ---- Season-isolated champion imagery ----------------------------------------
//
// The manifest lives in src/lib/championImages.ts (owned by another agent):
//   championImages: Record<number, {
//     driver?: { src: string; alt: string; credit?: string };
//     constructor?: { src: string; alt: string; credit?: string };
//   }>
// It is loaded through import.meta.glob so this module still builds before
// that file lands, and picks the manifest up automatically once it does.
// Only the exact season's entry is ever returned — a missing entry means
// "no photo" (callers fall back to a team logo / gradient), never another
// season's celebration picture.

export interface ChampionImage {
  src: string;
  alt: string;
  credit?: string;
  license?: string;
  sourceUrl?: string;
  objectPosition?: string;
}

export type ChampionImageManifest = Record<
  number,
  { driver?: ChampionImage; constructor?: ChampionImage }
>;

const championImageModules = import.meta.glob('../lib/championImages.ts', {
  eager: true,
}) as Record<string, { championImages?: ChampionImageManifest; default?: ChampionImageManifest }>;

const championImageManifest: ChampionImageManifest =
  Object.values(championImageModules)[0]?.championImages ??
  Object.values(championImageModules)[0]?.default ??
  {};

/** Photo for one season's champion, or null when that season has none. */
export function championImageFor(
  season: number,
  kind: 'driver' | 'constructor',
  manifest: ChampionImageManifest = championImageManifest,
): ChampionImage | null {
  const image = manifest[season]?.[kind];
  if (!image || typeof image.src !== 'string' || !image.src) return null;
  return image;
}
