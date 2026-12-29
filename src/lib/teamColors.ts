// Constructor colours by season.
//
// Values are the teams' livery colours for that season. Where a team's livery
// is carried by a light or neutral shade (Cadillac runs black and white) the
// visible-on-dark surface colour is used and flagged in the note below,
// because a black stripe is invisible on the dashboard's dark background.
// Racing Bulls runs race-specific liveries; the season colour is used.
//
// Season rollover: add the new season's palette to TEAM_COLORS_BY_SEASON
// (and any text overrides), then bump CURRENT_TEAM_COLOR_SEASON. Until that
// happens, getTeamColor(team, 2027) falls back to the most recent earlier
// palette, so a new season renders with last year's colours instead of grey.
// See docs/season-rollover.md for the full checklist.

export const CURRENT_TEAM_COLOR_SEASON = 2026;

export const TEAM_COLORS_BY_SEASON: Record<number, Record<string, string>> = {
  2026: {
    'Red Bull Racing': '#3671C6',
    Mercedes: '#27F4D2',
    Ferrari: '#E80020',
    McLaren: '#FF8000',
    'Racing Bulls': '#6692FF',
    Alpine: '#0090FF',
    Haas: '#E6002B',
    Audi: '#F50537',
    Williams: '#64C4FF',
    'Aston Martin': '#00665E',
    // Black and white livery - white is the part that reads on a dark background.
    Cadillac: '#FFFFFF',
  },
};

/** @deprecated Use TEAM_COLORS_BY_SEASON[CURRENT_TEAM_COLOR_SEASON]. */
export const TEAM_COLORS_2026: Record<string, string> = TEAM_COLORS_BY_SEASON[2026];

const HISTORICAL_TEAM_COLORS: Record<string, string> = {
  'Red Bull': '#3671C6',
  'Oracle Red Bull Racing': '#3671C6',
  'Alpine F1 Team': '#0090FF',
  'Haas F1 Team': '#E6002B',
  'RB F1 Team': '#6692FF',
  RB: '#6692FF',
  AlphaTauri: '#4E7C9B',
  'Scuderia AlphaTauri': '#4E7C9B',
  'Toro Rosso': '#469BFF',
  Sauber: '#52E252',
  'Kick Sauber': '#52E252',
  'Stake F1 Team Kick Sauber': '#52E252',
  'Alfa Romeo': '#C92D4B',
  'Alfa Romeo Racing': '#C92D4B',
  Renault: '#FFF500',
  'Racing Point': '#F596C8',
};

export const UNKNOWN_TEAM_COLOR = '#6B7280';

// Team colours read as text on the dashboard's dark surface (gray-900/60 over gray-900, #111827).
// Aston Martin's livery teal sits at roughly 2.5:1 there, too low to read as small bold text, so
// only its text colour is lifted along the same hue. Chips, bars and fills keep the livery value.
const TEAM_TEXT_COLOR_OVERRIDES_BY_SEASON: Record<number, Record<string, string>> = {
  2026: {
    'Aston Martin': '#00A17E',
  },
};

/** Palette for a season: exact match, else the most recent earlier season. */
function paletteForSeason(
  palettes: Record<number, Record<string, string>>,
  season: number,
): Record<string, string> {
  if (palettes[season]) return palettes[season];
  const earlier = Object.keys(palettes)
    .map(Number)
    .filter((year) => year < season)
    .sort((a, b) => b - a);
  return earlier.length > 0 ? palettes[earlier[0]] : {};
}

export function getTeamColor(
  teamName: string | null | undefined,
  season: number = CURRENT_TEAM_COLOR_SEASON,
): string {
  if (!teamName) return UNKNOWN_TEAM_COLOR;
  const palette = paletteForSeason(TEAM_COLORS_BY_SEASON, season);
  return palette[teamName] ?? HISTORICAL_TEAM_COLORS[teamName] ?? UNKNOWN_TEAM_COLOR;
}

// The same colours, with the legibility fix applied, for team names set as text.
export function getTeamTextColor(
  teamName: string | null | undefined,
  season: number = CURRENT_TEAM_COLOR_SEASON,
): string {
  if (!teamName) return UNKNOWN_TEAM_COLOR;
  const overrides = paletteForSeason(TEAM_TEXT_COLOR_OVERRIDES_BY_SEASON, season);
  return overrides[teamName] ?? getTeamColor(teamName, season);
}

/** @deprecated Use getTeamColor(team, 2026). Kept for external callers. */
export function getTeamColor2026(teamName: string | null | undefined): string {
  return getTeamColor(teamName, 2026);
}

/** @deprecated Use getTeamTextColor(team, 2026). Kept for external callers. */
export function getTeamTextColor2026(teamName: string | null | undefined): string {
  return getTeamTextColor(teamName, 2026);
}

// A translucent fill for table rows and chips: keeps the team colour visible while leaving the
// dark surface readable underneath.
export function teamTint(color: string, alpha = 0.14): string {
  const hex = color.replace('#', '');
  if (hex.length !== 6) return color;
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// Picks black or white text for a chip filled with the team colour, so light team colours
// (Mercedes turquoise, Williams, Cadillac) stay legible.
export function contrastText(color: string): string {
  const hex = color.replace('#', '');
  if (hex.length !== 6) return '#FFFFFF';
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.6 ? '#0B0B12' : '#FFFFFF';
}
