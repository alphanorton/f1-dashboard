/**
 * Chassis (car) names by season and constructor short name.
 *
 * Jolpica/Ergast standings carry no chassis designation, so historical
 * bundles arrived with `carName: null` and the Standings "Car" column was
 * a column of dashes. These are the published chassis names for each
 * completed season in the dashboard window (2026 names ship in
 * public/data/standings.json). Keyed by the normalized short name used in
 * standings data (see normalizeTeamName), with raw Jolpica names accepted
 * via the alias map below.
 */
const CAR_NAMES: Record<number, Record<string, string>> = {
  2021: {
    Mercedes: 'W12',
    'Red Bull Racing': 'RB16B',
    Ferrari: 'SF21',
    McLaren: 'MCL35M',
    Alpine: 'A521',
    AlphaTauri: 'AT02',
    'Aston Martin': 'AMR21',
    Williams: 'FW43B',
    'Alfa Romeo': 'C41',
    Haas: 'VF-21',
  },
  2022: {
    'Red Bull Racing': 'RB18',
    Ferrari: 'F1-75',
    Mercedes: 'W13',
    Alpine: 'A522',
    McLaren: 'MCL36',
    'Alfa Romeo': 'C42',
    'Aston Martin': 'AMR22',
    Haas: 'VF-22',
    AlphaTauri: 'AT03',
    Williams: 'FW44',
  },
  2023: {
    'Red Bull Racing': 'RB19',
    Mercedes: 'W14',
    Ferrari: 'SF-23',
    McLaren: 'MCL60',
    'Aston Martin': 'AMR23',
    Alpine: 'A523',
    Williams: 'FW45',
    AlphaTauri: 'AT04',
    'Alfa Romeo': 'C43',
    Haas: 'VF-23',
  },
  2024: {
    McLaren: 'MCL38',
    Ferrari: 'SF-24',
    'Red Bull Racing': 'RB20',
    Mercedes: 'W15',
    'Aston Martin': 'AMR24',
    Alpine: 'A524',
    Haas: 'VF-24',
    'Racing Bulls': 'VCARB 01',
    Williams: 'FW46',
    Sauber: 'C44',
  },
  2025: {
    McLaren: 'MCL39',
    Mercedes: 'W16',
    'Red Bull Racing': 'RB21',
    Ferrari: 'SF-25',
    Williams: 'FW47',
    'Racing Bulls': 'VCARB 02',
    'Aston Martin': 'AMR25',
    Haas: 'VF-25',
    Sauber: 'C45',
    Alpine: 'A525',
  },
};

const TEAM_ALIASES: Record<string, string> = {
  'Red Bull': 'Red Bull Racing',
  'Oracle Red Bull Racing': 'Red Bull Racing',
  'Alpine F1 Team': 'Alpine',
  'Haas F1 Team': 'Haas',
  'RB F1 Team': 'Racing Bulls',
  RB: 'Racing Bulls',
  'Kick Sauber': 'Sauber',
};

/** Published chassis name for a constructor in a season, or null if unknown. */
export function carNameFor(season: number, teamName: string | null | undefined): string | null {
  if (!teamName) return null;
  const table = CAR_NAMES[season];
  if (!table) return null;
  return table[teamName] ?? table[TEAM_ALIASES[teamName] ?? ''] ?? null;
}

/**
 * Fill missing `carName` on constructor standings in place (snapshot and
 * cached bundles predate the table). Existing names are never overwritten.
 */
export function enrichConstructorCarNames<
  T extends { name?: string; shortName?: string; carName?: string | null },
>(season: number, constructors: T[] | null | undefined): void {
  if (!Array.isArray(constructors)) return;
  for (const team of constructors) {
    if (!team.carName) {
      team.carName = carNameFor(season, team.shortName) ?? carNameFor(season, team.name);
    }
  }
}
