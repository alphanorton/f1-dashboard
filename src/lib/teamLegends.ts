import rawLegends from '../../public/data/team-legends.json';
import { normalizeTeamId } from '@/lib/profiles';

export interface TeamLegendStat {
  label: string;
  value: string;
}

export interface TeamLegendEntry {
  teamId: string;
  team: string;
  eraLabel: string | null;
  legend: string | null;
  foundingDrivers?: string[];
  years: string;
  isFirstSeason: boolean;
  stats: TeamLegendStat[];
  rationale: string;
  note?: string;
  imagePath: string;
  imageAlt: string;
  imageTitle: string;
  imageAuthor: string;
  imageLicense: string;
  imageLicenseUrl: string;
  imageSourceUrl: string;
  imageDimensions: string;
  imageSizeKb: number;
  imageObjectPosition?: string;
}

export const TEAM_LEGENDS: readonly TeamLegendEntry[] = rawLegends as readonly TeamLegendEntry[];

const LEGENDS_BY_TEAM_ID = new Map<string, TeamLegendEntry>(
  TEAM_LEGENDS.map((entry) => [entry.teamId, entry]),
);

/**
 * Look up a team's legend card entry by route teamId or team display name.
 * Predecessor team IDs (e.g. alphatauri, sauber) resolve to their matching
 * modern constructor's lineage legend card only when explicitly aliased.
 */
const LINEAGE_LEGEND_ALIASES: Record<string, string> = {
  alphatauri: 'racing_bulls',
  sauber: 'audi',
  renault: 'alpine',
};

export function getTeamLegendByTeamId(rawTeamId: string | null | undefined): TeamLegendEntry | null {
  if (!rawTeamId) return null;
  const normalized = normalizeTeamId(rawTeamId);
  const direct = LEGENDS_BY_TEAM_ID.get(normalized);
  if (direct) return direct;
  const lineageTarget = LINEAGE_LEGEND_ALIASES[normalized];
  return lineageTarget ? (LEGENDS_BY_TEAM_ID.get(lineageTarget) ?? null) : null;
}
