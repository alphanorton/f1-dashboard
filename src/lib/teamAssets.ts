const TEAM_SLUG_MAP: Record<string, string> = {
  'red bull racing': 'red_bull',
  'red bull': 'red_bull',
  'oracle red bull racing': 'red_bull',
  mercedes: 'mercedes',
  'mercedes-amg': 'mercedes',
  'mercedes-amg petronas': 'mercedes',
  ferrari: 'ferrari',
  'scuderia ferrari': 'ferrari',
  mclaren: 'mclaren',
  'racing bulls': 'racing_bulls',
  rb: 'racing_bulls',
  'rb f1 team': 'racing_bulls',
  'visa cash app rb': 'racing_bulls',
  'visa cash app racing bulls': 'racing_bulls',
  alpine: 'alpine',
  'alpine f1 team': 'alpine',
  haas: 'haas',
  'haas f1 team': 'haas',
  audi: 'audi',
  sauber: 'audi',
  'kick sauber': 'audi',
  'stake f1 team kick sauber': 'audi',
  williams: 'williams',
  'williams racing': 'williams',
  'aston martin': 'aston_martin',
  'aston martin aramco': 'aston_martin',
  cadillac: 'cadillac',
  'cadillac f1': 'cadillac',
};

export const TEAM_BADGE_TEXT: Record<string, string> = {
  red_bull: 'RBR',
  mercedes: 'MER',
  ferrari: 'FER',
  mclaren: 'MCL',
  racing_bulls: 'RB',
  alpine: 'ALP',
  haas: 'HAA',
  audi: 'AUD',
  williams: 'WIL',
  aston_martin: 'AMR',
  cadillac: 'CAD',
};

export function teamSlug(team: string | null | undefined): string | null {
  if (!team) return null;
  const normalized = team.trim().toLowerCase();
  if (TEAM_SLUG_MAP[normalized]) return TEAM_SLUG_MAP[normalized];
  const underscored = normalized.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  if (TEAM_SLUG_MAP[underscored] || TEAM_BADGE_TEXT[underscored]) {
    return TEAM_SLUG_MAP[underscored] ?? underscored;
  }
  return null;
}

export function assetUrl(relativePath: string): string {
  const base = (import.meta.env?.BASE_URL ?? '/').replace(/\/?$/, '/');
  return `${base}${relativePath.replace(/^\/+/, '')}`;
}
