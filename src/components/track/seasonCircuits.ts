import type { GrandPrixRace } from '@/models/grandPrix';

/**
 * Season-correct circuit list for /track-map.
 *
 * circuits.json only describes the current (2026) archive, so listing it for
 * every season shows circuits that were not on that year's calendar (Madrid,
 * Sepang in 2025) and hides ones that were (Imola, Bahrain, Jeddah). The list
 * is therefore derived from the selected season's calendar: each non-cancelled
 * race is matched to an archive circuit, and circuits missing from the
 * archive fall back to the verified supplemental specs below.
 */

export interface SeasonCircuit {
  id: string;
  name: string;
  country: string;
  city: string;
  length: number;
  laps: number;
  turns: number;
  raceDistance?: number;
  capacity: number;
  lapRecord: string;
  maxGForce: string;
  maxGForceHistorical?: boolean;
  sectors: number;
  flag?: string;
  latitude?: number;
  longitude?: number;
  corners: Array<{
    number: number;
    name: string;
    type: string;
    speed: string;
    gear: string | number;
    notes?: string;
  }>;
}

/** Race distance is always length x laps when the dataset omits it. */
export function computeRaceDistanceKm(circuit: {
  length?: number | null;
  laps?: number | null;
  raceDistance?: number | null;
}): number | null {
  if (circuit.raceDistance && circuit.raceDistance > 0) return circuit.raceDistance;
  if (circuit.length && circuit.length > 0 && circuit.laps && circuit.laps > 0) {
    return Number((circuit.length * circuit.laps).toFixed(3));
  }
  return null;
}

/**
 * Circuits on 2021-2025 calendars that are absent from the 2026 archive.
 * Length/laps/turns/record are the published Grand Prix layout figures;
 * capacity and G-force are left unknown (0 / "—") rather than estimated.
 */
export const SUPPLEMENTAL_CIRCUITS: SeasonCircuit[] = [
  {
    id: 'bahrain',
    name: 'Bahrain International Circuit',
    country: 'Bahrain',
    city: 'Sakhir',
    length: 5.412,
    laps: 57,
    turns: 15,
    capacity: 0,
    lapRecord: '1:31.447 (Pedro de la Rosa, 2005)',
    maxGForce: '—',
    sectors: 3,
    latitude: 26.0325,
    longitude: 50.5106,
    corners: [],
  },
  {
    id: 'jeddah',
    name: 'Jeddah Corniche Circuit',
    country: 'Saudi Arabia',
    city: 'Jeddah',
    length: 6.174,
    laps: 50,
    turns: 27,
    capacity: 0,
    lapRecord: '1:30.734 (Lewis Hamilton, 2021)',
    maxGForce: '—',
    sectors: 3,
    latitude: 21.631944,
    longitude: 39.104444,
    corners: [],
  },
  {
    id: 'imola',
    name: 'Autodromo Enzo e Dino Ferrari',
    country: 'Italy',
    city: 'Imola',
    length: 4.909,
    laps: 63,
    turns: 19,
    capacity: 0,
    lapRecord: '1:15.484 (Lewis Hamilton, 2020)',
    maxGForce: '—',
    sectors: 3,
    latitude: 44.3439,
    longitude: 11.7167,
    corners: [],
  },
  {
    id: 'paul_ricard',
    name: 'Circuit Paul Ricard',
    country: 'France',
    city: 'Le Castellet',
    length: 5.842,
    laps: 53,
    turns: 15,
    capacity: 0,
    lapRecord: '1:32.740 (Sebastian Vettel, 2019)',
    maxGForce: '—',
    sectors: 3,
    latitude: 43.2506,
    longitude: 5.7917,
    corners: [],
  },
  {
    id: 'portimao',
    name: 'Autódromo Internacional do Algarve',
    country: 'Portugal',
    city: 'Portimão',
    length: 4.653,
    laps: 66,
    turns: 15,
    capacity: 0,
    lapRecord: '1:18.750 (Lewis Hamilton, 2020)',
    maxGForce: '—',
    sectors: 3,
    latitude: 37.227,
    longitude: -8.6267,
    corners: [],
  },
  {
    id: 'sochi',
    name: 'Sochi Autodrom',
    country: 'Russia',
    city: 'Sochi',
    length: 5.848,
    laps: 53,
    turns: 18,
    capacity: 0,
    lapRecord: '1:35.761 (Lewis Hamilton, 2019)',
    maxGForce: '—',
    sectors: 3,
    latitude: 43.4057,
    longitude: 39.9578,
    corners: [],
  },
  {
    id: 'istanbul_park',
    name: 'Istanbul Park',
    country: 'Turkey',
    city: 'Istanbul',
    length: 5.338,
    laps: 58,
    turns: 14,
    capacity: 0,
    lapRecord: '1:24.770 (Juan Pablo Montoya, 2005)',
    maxGForce: '—',
    sectors: 3,
    latitude: 40.9517,
    longitude: 29.405,
    corners: [],
  },
];

/** Keyword aliases mapping calendar circuit names to archive/supplemental ids. */
const CIRCUIT_ALIASES: Array<[RegExp, string]> = [
  [/albert park/i, 'albert_park'],
  [/shanghai/i, 'shanghai'],
  [/suzuka/i, 'suzuka'],
  [/bahrain|sakhir/i, 'bahrain'],
  [/jeddah|corniche/i, 'jeddah'],
  [/miami/i, 'miami'],
  [/villeneuve|montreal/i, 'gilles_villeneuve'],
  [/monaco/i, 'monaco'],
  [/barcelona|catalunya/i, 'catalunya'],
  [/red bull ring|spielberg/i, 'red_bull_ring'],
  [/silverstone/i, 'silverstone'],
  [/francorchamps/i, 'spa'],
  [/hungaroring/i, 'hungaroring'],
  [/zandvoort/i, 'zandvoort'],
  [/monza/i, 'monza'],
  [/madring|madrid/i, 'madring'],
  [/baku/i, 'baku'],
  [/sepang/i, 'sepang'],
  [/marina bay|singapore/i, 'marina_bay'],
  [/americas|cota/i, 'cota'],
  [/rodr[ií]guez|mexico/i, 'rodriguez'],
  [/interlagos|jos[eé] carlos pace/i, 'interlagos'],
  [/las vegas/i, 'las_vegas'],
  [/lusail|losail/i, 'lusail'],
  [/yas marina/i, 'yas_marina'],
  [/enzo e dino|imola/i, 'imola'],
  [/paul ricard/i, 'paul_ricard'],
  [/algarve|portim/i, 'portimao'],
  [/sochi/i, 'sochi'],
  [/istanbul/i, 'istanbul_park'],
];

export function circuitIdForCalendarName(circuitName: string): string | null {
  for (const [pattern, id] of CIRCUIT_ALIASES) {
    if (pattern.test(circuitName)) return id;
  }
  return null;
}

function normalizeName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Circuits for one season, in calendar order, cancelled races excluded.
 * Races whose circuit cannot be matched to any known spec are skipped and
 * reported via `unmatched` so the UI can say so instead of silently dropping.
 */
export function buildSeasonCircuitList<T extends SeasonCircuit>(
  archiveCircuits: T[],
  races: GrandPrixRace[],
): { circuits: Array<T | SeasonCircuit>; unmatched: GrandPrixRace[] } {
  const byId = new Map<string, T | SeasonCircuit>();
  for (const c of archiveCircuits) byId.set(c.id, c);
  for (const c of SUPPLEMENTAL_CIRCUITS) {
    if (!byId.has(c.id)) byId.set(c.id, c);
  }
  const byName = new Map<string, T | SeasonCircuit>();
  for (const c of byId.values()) byName.set(normalizeName(c.name), c);

  const circuits: Array<T | SeasonCircuit> = [];
  const unmatched: GrandPrixRace[] = [];
  const seen = new Set<string>();

  for (const race of [...races].sort((a, b) => a.round - b.round)) {
    if (race.status === 'cancelled') continue;
    const aliasId = circuitIdForCalendarName(race.circuit);
    const match =
      (aliasId ? byId.get(aliasId) : undefined) ?? byName.get(normalizeName(race.circuit));
    if (!match) {
      unmatched.push(race);
      continue;
    }
    if (seen.has(match.id)) continue;
    seen.add(match.id);
    circuits.push(match);
  }
  return { circuits, unmatched };
}

/**
 * Layouts that changed inside the 2021-2026 window. The bundled outline and
 * archive specs describe the current layout, so earlier seasons must say so
 * instead of presenting the modern schematic as that season's circuit.
 */
const LAYOUT_CHANGED_FROM: Record<string, { fromSeason: number; note: string }> = {
  albert_park: { fromSeason: 2022, note: 'Albert Park was reprofiled for 2022; the outline and specs shown are the current layout, not the pre-2022 circuit.' },
  catalunya: { fromSeason: 2023, note: 'Barcelona removed the final chicane for 2023; the outline and specs shown are the current layout, not the chicane layout.' },
  marina_bay: { fromSeason: 2023, note: 'Marina Bay was shortened for 2023; the outline and specs shown are the current layout, not the longer pre-2023 circuit.' },
  // Red Bull Ring is deliberately absent: the Turn 2 chicane added in 2022
  // is for motorcycle racing, and the Formula 1 layout (10 turns) did not
  // change in 2021-2026 apart from a length re-measurement.
};

export function layoutVintageNote(circuitId: string, season: number): string | null {
  const entry = LAYOUT_CHANGED_FROM[circuitId];
  if (!entry || season >= entry.fromSeason) return null;
  return entry.note;
}

/**
 * Whether two seasons used the same circuit layout, per the known layout
 * changes above. Reference-lap braking zones from another season may only
 * be drawn when this holds; across a layout change they would mark braking
 * points for corners that did not exist in that form.
 */
export function sameLayoutAsSeason(
  circuitId: string,
  season: number,
  referenceSeason: number,
): boolean {
  const entry = LAYOUT_CHANGED_FROM[circuitId];
  if (!entry) return true;
  return season >= entry.fromSeason === referenceSeason >= entry.fromSeason;
}
