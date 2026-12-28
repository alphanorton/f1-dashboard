/**
 * Curated official corner names, cross-checked against the Wikipedia
 * circuit articles (retrieved 2026-12-28) and the standard FIA circuit-map
 * numbering. Only names with a confident turn number are listed; circuits
 * whose corners are not officially named in common use (Jeddah, Miami,
 * Las Vegas, Lusail, Sochi, Istanbul, Sepang, Albert Park, Shanghai,
 * Yas Marina, Portimao) and the new Madrid circuit have an empty list
 * rather than invented names. Sponsor names (Catalunya, Red Bull Ring,
 * Zandvoort) change over time and are the ones in the cited articles.
 *
 * Mapping rule (never fake): a name is attached to a map marker only when
 * the marker count equals the official turn count, so sequential marker
 * numbering corresponds to official numbering by order. Otherwise the
 * names are shown as a documented list, explicitly not attached to
 * markers, because detected bends merge/split official turns.
 */

export interface OfficialCorner {
  /** Official turn number (first turn of a complex when `span` is set). */
  number: number;
  name: string;
  /** Turn range for a named complex, e.g. "3–6". */
  span?: string;
}

export interface CircuitCornerNames {
  /** Official turn count the numbering refers to. */
  turns: number;
  corners: OfficialCorner[];
  /** Source note: Wikipedia article the names were checked against. */
  source: string;
  note?: string;
}

const wiki = (title: string) =>
  `Wikipedia, "${title}" (en.wikipedia.org/wiki/${title.replace(/ /g, '_')})`;

export const CORNER_NAMES: Record<string, CircuitCornerNames> = {
  albert_park: { turns: 14, corners: [], source: wiki('Albert Park Circuit'), note: 'Corners are not officially named in common use.' },
  shanghai: { turns: 16, corners: [], source: wiki('Shanghai International Circuit'), note: 'Corners are not officially named in common use.' },
  suzuka: {
    turns: 18,
    corners: [
      { number: 1, name: 'First Curve', span: '1–2' },
      { number: 3, name: 'S Curves', span: '3–6' },
      { number: 7, name: 'Dunlop Curve' },
      { number: 8, name: 'Degner', span: '8–9' },
      { number: 11, name: 'Hairpin' },
      { number: 13, name: 'Spoon Curve', span: '13–14' },
      { number: 15, name: '130R' },
      { number: 16, name: 'Casio Triangle', span: '16–17' },
    ],
    source: wiki('Suzuka Circuit'),
  },
  bahrain: {
    turns: 15,
    corners: [{ number: 1, name: 'Michael Schumacher Corner' }],
    source: wiki('Bahrain International Circuit'),
    note: 'Turn 1 was renamed for Michael Schumacher in 2014; other corners are unnamed.',
  },
  jeddah: { turns: 27, corners: [], source: wiki('Jeddah Corniche Circuit'), note: 'Corners are not officially named.' },
  miami: { turns: 19, corners: [], source: wiki('Miami International Autodrome'), note: 'Corners are not officially named.' },
  imola: {
    turns: 19,
    corners: [
      { number: 2, name: 'Tamburello', span: '2–3' },
      { number: 4, name: 'Villeneuve', span: '4–5' },
      { number: 6, name: 'Tosa' },
      { number: 7, name: 'Piratella' },
      { number: 9, name: 'Acque Minerali', span: '9–10' },
      { number: 14, name: 'Variante Alta', span: '14–15' },
      { number: 17, name: 'Rivazza', span: '17–18' },
    ],
    source: wiki('Imola Circuit'),
  },
  gilles_villeneuve: {
    turns: 14,
    corners: [
      { number: 1, name: 'Virage Senna', span: '1–2' },
      { number: 10, name: 'Épingle (hairpin)' },
      { number: 13, name: 'Wall of Champions', span: '13–14' },
    ],
    source: wiki('Circuit Gilles Villeneuve'),
  },
  monaco: {
    turns: 19,
    corners: [
      { number: 1, name: 'Sainte Dévote' },
      { number: 3, name: 'Massenet' },
      { number: 4, name: 'Casino' },
      { number: 5, name: 'Mirabeau' },
      { number: 6, name: 'Grand Hotel Hairpin' },
      { number: 8, name: 'Portier' },
      { number: 10, name: 'Nouvelle Chicane', span: '10–11' },
      { number: 12, name: 'Tabac' },
      { number: 14, name: 'Piscine', span: '14–15' },
      { number: 16, name: 'Rascasse' },
      { number: 18, name: 'Anthony Noghès', span: '18–19' },
    ],
    source: wiki('Circuit de Monaco'),
  },
  catalunya: {
    turns: 14,
    corners: [
      { number: 1, name: 'Elf' },
      { number: 4, name: 'Repsol' },
      { number: 5, name: 'Seat' },
      { number: 9, name: 'Campsa' },
      { number: 10, name: 'La Caixa' },
    ],
    source: wiki('Circuit de Barcelona-Catalunya'),
    note: 'Long-standing corner names; sponsor names change over time.',
  },
  red_bull_ring: {
    turns: 10,
    corners: [
      { number: 1, name: 'Castrol Edge' },
      { number: 3, name: 'Remus' },
      { number: 7, name: 'Jochen Rindt' },
    ],
    source: wiki('Red Bull Ring'),
    note: 'Sponsor corner names change over time; Remus is Turn 3 since the 2022 chicane was added.',
  },
  silverstone: {
    turns: 18,
    corners: [
      { number: 1, name: 'Abbey' },
      { number: 2, name: 'Farm' },
      { number: 3, name: 'Village' },
      { number: 4, name: 'The Loop' },
      { number: 5, name: 'Aintree' },
      { number: 6, name: 'Brooklands' },
      { number: 7, name: 'Luffield' },
      { number: 8, name: 'Woodcote' },
      { number: 9, name: 'Copse' },
      { number: 10, name: 'Maggotts' },
      { number: 11, name: 'Becketts', span: '11–13' },
      { number: 14, name: 'Chapel' },
      { number: 15, name: 'Stowe' },
      { number: 16, name: 'Vale' },
      { number: 17, name: 'Club', span: '17–18' },
    ],
    source: wiki('Silverstone Circuit'),
  },
  spa: {
    turns: 19,
    corners: [
      { number: 1, name: 'La Source' },
      { number: 3, name: 'Eau Rouge' },
      { number: 4, name: 'Raidillon' },
      { number: 5, name: 'Les Combes' },
      { number: 9, name: 'Pouhon' },
      { number: 13, name: 'Stavelot' },
      { number: 15, name: 'Blanchimont' },
      { number: 18, name: 'Bus Stop Chicane', span: '18–19' },
    ],
    source: wiki('Circuit de Spa-Francorchamps'),
  },
  hungaroring: {
    turns: 14,
    corners: [{ number: 13, name: 'Senna' }],
    source: wiki('Hungaroring'),
    note: 'Corners were largely unnamed until recent legend namings (Turn 13 for Ayrton Senna).',
  },
  zandvoort: {
    turns: 14,
    corners: [
      { number: 1, name: 'Tarzan' },
      { number: 2, name: 'Gerlach' },
      { number: 3, name: 'Hugenholtz' },
      { number: 4, name: 'Hunserug' },
      { number: 6, name: 'Slotemaker' },
      { number: 7, name: 'Scheivlak' },
      { number: 8, name: 'Masters' },
      { number: 10, name: 'CM.com' },
      { number: 11, name: 'Hans Ernst', span: '11–12' },
      { number: 14, name: 'Arie Luyendyk' },
    ],
    source: wiki('Circuit Zandvoort'),
    note: 'Turns 5, 9 and 13 are officially "Nameless" corners.',
  },
  monza: {
    turns: 11,
    corners: [
      { number: 1, name: 'Variante del Rettifilo', span: '1–2' },
      { number: 3, name: 'Curva Grande' },
      { number: 4, name: 'Variante della Roggia', span: '4–5' },
      { number: 6, name: 'Lesmo 1' },
      { number: 7, name: 'Lesmo 2' },
      { number: 8, name: 'Variante Ascari', span: '8–10' },
      { number: 11, name: 'Parabolica Alboreto' },
    ],
    source: wiki('Monza Circuit'),
  },
  madring: { turns: 22, corners: [], source: wiki('Madring'), note: 'New circuit; no official corner names in free sources.' },
  baku: {
    turns: 20,
    corners: [{ number: 8, name: 'Castle Section', span: '8–12' }],
    source: wiki('Baku City Circuit'),
  },
  sepang: { turns: 15, corners: [], source: wiki('Sepang International Circuit'), note: 'Corners are not officially named in common use.' },
  marina_bay: {
    turns: 19,
    corners: [],
    source: wiki('Marina Bay Street Circuit'),
    note: 'Pre-2023 names (Memorial at old Turn 7, the removed Singapore Sling) do not carry over to the current numbering, so none are attached.',
  },
  cota: {
    turns: 20,
    corners: [{ number: 3, name: 'The Esses', span: '3–6' }],
    source: wiki('Circuit of the Americas'),
    note: 'Descriptive name in common use; other corners are unnamed.',
  },
  rodriguez: {
    turns: 17,
    corners: [
      { number: 1, name: 'Ese Moisés Solana', span: '1–3' },
      { number: 13, name: 'Foro Sol Stadium Section', span: '13–16' },
      { number: 17, name: 'Peraltada' },
    ],
    source: wiki('Autódromo Hermanos Rodríguez'),
  },
  interlagos: {
    turns: 15,
    corners: [
      { number: 1, name: 'Senna S', span: '1–2' },
      { number: 3, name: 'Curva do Sol' },
      { number: 4, name: 'Descida do Lago', span: '4–5' },
      { number: 6, name: 'Ferradura', span: '6–7' },
      { number: 8, name: 'Laranjinha' },
      { number: 9, name: 'Pinheirinho' },
      { number: 10, name: 'Bico de Pato' },
      { number: 11, name: 'Mergulho' },
      { number: 12, name: 'Junção' },
      { number: 13, name: 'Café' },
      { number: 15, name: 'Arquibancadas' },
    ],
    source: wiki('Interlagos Circuit'),
  },
  las_vegas: { turns: 17, corners: [], source: wiki('Las Vegas Strip Circuit'), note: 'Corners are not officially named.' },
  lusail: { turns: 16, corners: [], source: wiki('Lusail International Circuit'), note: 'Corners are not officially named.' },
  yas_marina: { turns: 16, corners: [], source: wiki('Yas Marina Circuit'), note: 'Corners are not officially named in common use.' },
  paul_ricard: {
    turns: 15,
    corners: [{ number: 10, name: 'Signes' }],
    source: wiki('Circuit Paul Ricard'),
    note: 'Signes follows the Mistral Straight; most other corners are unnamed in current use.',
  },
  portimao: { turns: 15, corners: [], source: wiki('Algarve International Circuit'), note: 'Corners are not officially named in common use.' },
  sochi: { turns: 18, corners: [], source: wiki('Sochi Autodrom'), note: 'Corners were not officially named.' },
  istanbul_park: { turns: 14, corners: [], source: wiki('Istanbul Park'), note: 'Corners are not officially named (the famous Turn 8 is unnamed).' },
};

export function cornerNamesFor(circuitId: string): CircuitCornerNames | null {
  return CORNER_NAMES[circuitId] ?? null;
}

/**
 * Official corner for a map marker, only when the mapping is confident:
 * marker count must equal the official turn count so sequential numbering
 * corresponds by order. Returns null otherwise (unmapped stays honest).
 */
export function mappedOfficialCorner(
  circuitId: string,
  markerNumber: number,
  markerCount: number,
): OfficialCorner | null {
  const entry = CORNER_NAMES[circuitId];
  if (!entry || markerCount !== entry.turns) return null;
  return entry.corners.find((c) => c.number === markerNumber) ?? null;
}
