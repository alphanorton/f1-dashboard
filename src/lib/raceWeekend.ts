import { countdownParts } from '@/components/dashboard/NextRaceCountdown';
import type { GrandPrixRace, RaceSession } from '@/models/grandPrix';
import type { QualifyingRace } from '@/lib/snapshotQualifying';

export interface CircuitTimezoneEntry {
  match: RegExp;
  zone: string;
  label: string;
}

/** IANA timezones for F1 host circuits (matching Dashboard.tsx start times plus archive venues). */
export const CIRCUIT_TIMEZONES: CircuitTimezoneEntry[] = [
  { match: /australian|albert park|melbourne/, zone: 'Australia/Melbourne', label: 'Melbourne' },
  { match: /chinese|shanghai/, zone: 'Asia/Shanghai', label: 'Shanghai' },
  { match: /japanese|suzuka/, zone: 'Asia/Tokyo', label: 'Suzuka' },
  { match: /bahrain|sakhir/, zone: 'Asia/Bahrain', label: 'Sakhir' },
  { match: /saudi|jeddah/, zone: 'Asia/Riyadh', label: 'Jeddah' },
  { match: /miami/, zone: 'America/New_York', label: 'Miami' },
  { match: /canadian|montreal|montréal|villeneuve/, zone: 'America/Toronto', label: 'Montréal' },
  { match: /monaco|monte carlo/, zone: 'Europe/Monaco', label: 'Monaco' },
  { match: /spanish|barcelona|catalunya|montmel[oó]/, zone: 'Europe/Madrid', label: 'Barcelona' },
  { match: /madrid|madring/, zone: 'Europe/Madrid', label: 'Madrid' },
  { match: /austrian|spielberg|red bull ring/, zone: 'Europe/Vienna', label: 'Spielberg' },
  { match: /british|silverstone/, zone: 'Europe/London', label: 'Silverstone' },
  { match: /belgian|spa-francorchamps|spa/, zone: 'Europe/Brussels', label: 'Spa' },
  { match: /hungarian|hungaroring|budapest/, zone: 'Europe/Budapest', label: 'Budapest' },
  { match: /dutch|zandvoort|netherlands/, zone: 'Europe/Amsterdam', label: 'Zandvoort' },
  { match: /italian|monza/, zone: 'Europe/Rome', label: 'Monza' },
  { match: /emilia|imola|enzo e dino/, zone: 'Europe/Rome', label: 'Imola' },
  { match: /azerbaijan|baku/, zone: 'Asia/Baku', label: 'Baku' },
  { match: /malaysian|sepang/, zone: 'Asia/Kuala_Lumpur', label: 'Sepang' },
  { match: /singapore|marina bay/, zone: 'Asia/Singapore', label: 'Singapore' },
  { match: /united states|austin|cota|circuit of the americas/, zone: 'America/Chicago', label: 'Austin' },
  { match: /mexico|hermanos rodr[ií]guez/, zone: 'America/Mexico_City', label: 'Mexico City' },
  { match: /brazil|s[aã]o paulo|interlagos|jos[eé] carlos pace/, zone: 'America/Sao_Paulo', label: 'São Paulo' },
  { match: /las vegas/, zone: 'America/Los_Angeles', label: 'Las Vegas' },
  { match: /qatar|lusail|losail/, zone: 'Asia/Qatar', label: 'Lusail' },
  { match: /abu dhabi|yas marina|yas island|uae/, zone: 'Asia/Dubai', label: 'Abu Dhabi' },
  { match: /french|paul ricard|le castellet/, zone: 'Europe/Paris', label: 'Le Castellet' },
  { match: /portuguese|portim[aã]o|algarve/, zone: 'Europe/Lisbon', label: 'Portimão' },
  { match: /russian|sochi/, zone: 'Europe/Moscow', label: 'Sochi' },
  { match: /turkish|istanbul/, zone: 'Europe/Istanbul', label: 'Istanbul' },
];

/** Deep link to the dedicated Race Weekend Hub page for a Grand Prix round. */
export function buildRaceWeekendPath(season: number, round: number): string {
  return season === 2026 ? `/grand-prix/${round}` : `/grand-prix/${round}?season=${season}`;
}

/** Looks up the host circuit's IANA timezone, or null if unrecognized. */
export function getCircuitTimezone(race: Pick<GrandPrixRace, 'name' | 'circuit' | 'locality'>): string | null {
  const haystack = `${race.name} ${race.circuit} ${race.locality}`.toLowerCase();
  return CIRCUIT_TIMEZONES.find((entry) => entry.match.test(haystack))?.zone ?? null;
}

export interface FormattedZoneTime {
  dateLabel: string;
  timeLabel: string;
  tzLabel: string;
  fullLabel: string;
}

/** Formats an ISO UTC instant in a specific IANA timezone using Intl (DST-aware). */
export function formatTimeInZone(isoUtc: string, timeZone: string): FormattedZoneTime | null {
  const dt = new Date(isoUtc);
  if (Number.isNaN(dt.getTime())) return null;

  try {
    const dateLabel = new Intl.DateTimeFormat('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      timeZone,
    }).format(dt);
    const timeLabel = new Intl.DateTimeFormat('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone,
    }).format(dt);
    const tzPart = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'short',
    })
      .formatToParts(dt)
      .find((p) => p.type === 'timeZoneName')?.value;
    const tzLabel = tzPart || timeZone;
    return {
      dateLabel,
      timeLabel,
      tzLabel,
      fullLabel: `${dateLabel}, ${timeLabel} ${tzLabel}`,
    };
  } catch {
    return null;
  }
}

export function formatAllDayDate(dateStr: string): string {
  const match = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return dateStr;
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export type SessionState = 'upcoming' | 'live' | 'finished' | 'cancelled';

/** Determines whether a session is upcoming, live, finished, or cancelled. */
export function getSessionStatus(
  session: RaceSession,
  now: Date,
  raceStatus?: GrandPrixRace['status'],
): SessionState {
  if (raceStatus === 'cancelled') return 'cancelled';

  if (session.startUtc) {
    const startMs = new Date(session.startUtc).getTime();
    if (!Number.isNaN(startMs)) {
      const endMs = startMs + session.durationMinutes * 60_000;
      const nowMs = now.getTime();
      if (nowMs < startMs) return 'upcoming';
      if (nowMs < endMs) return 'live';
      return 'finished';
    }
  }

  // Date-only fallback when exact UTC session times are unavailable.
  if (raceStatus === 'completed') return 'finished';
  const todayUtc = now.toISOString().slice(0, 10);
  if (session.date < todayUtc) return 'finished';
  if (session.date === todayUtc) return 'live';
  return 'upcoming';
}

export interface NextSessionInfo {
  session: RaceSession;
  state: 'live' | 'upcoming';
  target: Date | null;
}

/** Finds the currently live session, or the next upcoming session for the weekend. */
export function findNextSession(
  sessions: RaceSession[],
  now: Date,
  raceStatus?: GrandPrixRace['status'],
): NextSessionInfo | null {
  if (raceStatus === 'cancelled') return null;

  for (const session of sessions) {
    const state = getSessionStatus(session, now, raceStatus);
    if (state === 'live') {
      const target = session.startUtc ? new Date(session.startUtc) : null;
      return { session, state: 'live', target };
    }
  }

  for (const session of sessions) {
    const state = getSessionStatus(session, now, raceStatus);
    if (state === 'upcoming') {
      const target = session.startUtc
        ? new Date(session.startUtc)
        : /^\d{4}-\d{2}-\d{2}$/.test(session.date)
          ? new Date(`${session.date}T00:00:00Z`)
          : null;
      return { session, state: 'upcoming', target };
    }
  }

  return null;
}

/** Formats a live countdown string from `now` to `target` (never negative). */
export function formatSessionCountdown(now: Date, target: Date): string {
  const parts = countdownParts(now, target);
  if (parts.started) return 'Starting now';
  const hh = String(parts.hours).padStart(2, '0');
  const mm = String(parts.minutes).padStart(2, '0');
  const ss = String(parts.seconds).padStart(2, '0');
  if (parts.days > 0) {
    return `${parts.days}d ${hh}h ${mm}m ${ss}s`;
  }
  if (parts.hours > 0) {
    return `${hh}h ${mm}m ${ss}s`;
  }
  return `${mm}m ${ss}s`;
}

function normalizeRaceName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Finds qualifying classification matching a race (handles officialRound vs round). */
export function findQualifyingForRace(
  qualifyingRaces: QualifyingRace[] | null | undefined,
  race: Pick<GrandPrixRace, 'round' | 'officialRound' | 'name'>,
): QualifyingRace | null {
  if (!qualifyingRaces || qualifyingRaces.length === 0) return null;
  const targetRound = String(race.officialRound ?? race.round);
  const byRound = qualifyingRaces.find((q) => q.round === targetRound);
  if (byRound) return byRound;
  const targetName = normalizeRaceName(race.name);
  return qualifyingRaces.find((q) => normalizeRaceName(q.raceName) === targetName) ?? null;
}
