/**
 * Official Grand Prix lights-out times by season, in each host circuit's
 * local time.
 *
 * Season rollover: add the new season's table when the FIA publishes start
 * times, then it is used exactly. Until then, a future season falls back to
 * the most recent earlier table and the result is marked `provisional`, so
 * the UI can label it as based on the previous season instead of presenting
 * last year's time as confirmed. See docs/season-rollover.md.
 */

export interface RaceStartTime {
  /** Local lights-out time at the circuit, "HH:MM". */
  time: string;
  /** Display abbreviation for the circuit timezone, e.g. "CEST". */
  timezone: string;
  /** IANA zone for converting the local time to an instant. */
  zone: string;
  /** Season whose table this entry came from. */
  tableSeason: number;
  /** True when the table is from a different season than the race. */
  provisional: boolean;
}

interface RaceStartTimeEntry {
  match: RegExp;
  time: string;
  timezone: string;
  zone: string;
}

const RACE_START_TIMES_2026: RaceStartTimeEntry[] = [
  { match: /australian|albert park/, time: '15:00', timezone: 'AEDT', zone: 'Australia/Melbourne' },
  { match: /chinese|shanghai/, time: '15:00', timezone: 'CST', zone: 'Asia/Shanghai' },
  { match: /japanese|suzuka/, time: '14:00', timezone: 'JST', zone: 'Asia/Tokyo' },
  // Sepang must precede Bahrain: the 2026 "Bahrain Grand Prix in Malaysia"
  // ran at Sepang (scheduled 15:00 local, delayed by rain), not Sakhir.
  { match: /sepang|malaysia|kuala lumpur/, time: '15:00', timezone: 'MYT', zone: 'Asia/Kuala_Lumpur' },
  { match: /bahrain|sakhir/, time: '18:00', timezone: 'AST', zone: 'Asia/Bahrain' },
  { match: /saudi|jeddah/, time: '20:00', timezone: 'AST', zone: 'Asia/Riyadh' },
  { match: /miami/, time: '16:00', timezone: 'EDT', zone: 'America/New_York' },
  { match: /canadian|montreal/, time: '16:00', timezone: 'EDT', zone: 'America/Toronto' },
  { match: /monaco/, time: '15:00', timezone: 'CEST', zone: 'Europe/Monaco' },
  { match: /spanish|barcelona|catalunya/, time: '15:00', timezone: 'CEST', zone: 'Europe/Madrid' },
  { match: /austrian|spielberg|red bull ring/, time: '15:00', timezone: 'CEST', zone: 'Europe/Vienna' },
  { match: /british|silverstone/, time: '15:00', timezone: 'BST', zone: 'Europe/London' },
  { match: /belgian|spa-francorchamps/, time: '15:00', timezone: 'CEST', zone: 'Europe/Brussels' },
  { match: /hungarian|hungaroring|budapest/, time: '15:00', timezone: 'CEST', zone: 'Europe/Budapest' },
  { match: /dutch|zandvoort|netherlands/, time: '15:00', timezone: 'CEST', zone: 'Europe/Amsterdam' },
  { match: /italian|monza/, time: '15:00', timezone: 'CEST', zone: 'Europe/Rome' },
  { match: /madrid|madring/, time: '15:00', timezone: 'CEST', zone: 'Europe/Madrid' },
  { match: /azerbaijan|baku/, time: '15:00', timezone: 'AZT', zone: 'Asia/Baku' },
  { match: /singapore|marina bay/, time: '20:00', timezone: 'SGT', zone: 'Asia/Singapore' },
  { match: /united states|austin|cota|circuit of the americas/, time: '15:00', timezone: 'CDT', zone: 'America/Chicago' },
  { match: /mexico|hermanos rodr[ií]guez/, time: '14:00', timezone: 'CST', zone: 'America/Mexico_City' },
  { match: /brazil|s[aã]o paulo|interlagos/, time: '14:00', timezone: 'BRT', zone: 'America/Sao_Paulo' },
  { match: /las vegas/, time: '20:00', timezone: 'PST', zone: 'America/Los_Angeles' },
  { match: /qatar|lusail/, time: '19:00', timezone: 'AST', zone: 'Asia/Qatar' },
  { match: /abu dhabi|yas marina|uae/, time: '17:00', timezone: 'GST', zone: 'Asia/Dubai' },
];

export const RACE_START_TIMES_BY_SEASON: Record<number, RaceStartTimeEntry[]> = {
  2026: RACE_START_TIMES_2026,
};

export const LATEST_RACE_START_TIME_SEASON = Math.max(
  ...Object.keys(RACE_START_TIMES_BY_SEASON).map(Number),
);

export interface RaceStartTimeQuery {
  name: string;
  circuit?: string;
  locality?: string;
}

/**
 * Lights-out time for a race in `season`. Uses that season's table when it
 * exists; otherwise the most recent earlier table (or, for seasons before
 * every table, the earliest one), marked provisional. Returns undefined
 * when no entry matches the circuit.
 */
export function getRaceStartTime(
  race: RaceStartTimeQuery,
  season: number = LATEST_RACE_START_TIME_SEASON,
): RaceStartTime | undefined {
  const seasons = Object.keys(RACE_START_TIMES_BY_SEASON).map(Number).sort((a, b) => a - b);
  const tableSeason =
    seasons.filter((year) => year <= season).pop() ?? seasons[0];
  const table = RACE_START_TIMES_BY_SEASON[tableSeason] ?? [];
  const description = `${race.name} ${race.circuit ?? ''} ${race.locality ?? ''}`.toLowerCase();
  const entry = table.find((candidate) => candidate.match.test(description));
  if (!entry) return undefined;
  return {
    time: entry.time,
    timezone: entry.timezone,
    zone: entry.zone,
    tableSeason,
    provisional: tableSeason !== season,
  };
}
