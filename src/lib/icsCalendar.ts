import {
  buildRaceReportPath,
  type GrandPrixRace,
  type JolpicaRace,
  type RaceSession,
} from '@/models/grandPrix';

const CRLF = '\r\n';
const MAX_LINE_OCTETS = 75;
const DEFAULT_ORIGIN = 'https://f1-dashboard-taupe.vercel.app';
const UID_DOMAIN = 'f1-dashboard.app';

const textEncoder = new TextEncoder();

export interface IcsSessionFilters {
  includePractice?: boolean;
  includeQualifying?: boolean;
  includeSprint?: boolean;
  includeCancelled?: boolean;
}

export interface BuildSeasonIcsOptions extends IcsSessionFilters {
  season: number;
  races: GrandPrixRace[];
  origin?: string;
  dtstamp?: Date | string;
  calendarName?: string;
}

/** RFC 5545 §3.3.11 text escaping. */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/**
 * RFC 5545 §3.1 content-line folding at 75 UTF-8 octets without splitting
 * multi-byte characters. Continuation lines begin with a single space.
 */
export function foldIcsLine(line: string): string {
  if (textEncoder.encode(line).length <= MAX_LINE_OCTETS) {
    return line;
  }

  const chunks: string[] = [];
  let current = '';
  let currentBytes = 0;

  for (const char of line) {
    const charBytes = textEncoder.encode(char).length;
    const limit = chunks.length === 0 ? MAX_LINE_OCTETS : MAX_LINE_OCTETS - 1;
    if (currentBytes + charBytes > limit && current.length > 0) {
      chunks.push(current);
      current = char;
      currentBytes = charBytes;
    } else {
      current += char;
      currentBytes += charBytes;
    }
  }

  if (current.length > 0) {
    chunks.push(current);
  }

  return chunks.join(`${CRLF} `);
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** Formats a Date or ISO timestamp as RFC 5545 UTC DATE-TIME (`YYYYMMDDTHHMMSSZ`). */
export function formatIcsUtcDateTime(input: Date | string): string {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid date for ICS timestamp: ${String(input)}`);
  }
  return (
    `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}` +
    `T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`
  );
}

/** Formats a YYYY-MM-DD calendar date as RFC 5545 DATE (`YYYYMMDD`). */
export function formatIcsDate(dateStr: string): string {
  const match = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    const parsed = new Date(dateStr);
    if (Number.isNaN(parsed.getTime())) {
      throw new Error(`Invalid date for ICS all-day value: ${dateStr}`);
    }
    return `${parsed.getUTCFullYear()}${pad2(parsed.getUTCMonth() + 1)}${pad2(parsed.getUTCDate())}`;
  }
  return `${match[1]}${match[2]}${match[3]}`;
}

/** Returns YYYY-MM-DD offset by `deltaDays` in UTC calendar arithmetic. */
export function addCalendarDays(dateStr: string, deltaDays: number): string {
  const match = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return dateStr;
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + deltaDays));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

/** Deterministic, stable RFC 5545 UID for a specific season, round, and session. */
export function buildSessionUid(season: number, round: number, sessionId: string): string {
  const roundPart = String(round).padStart(2, '0');
  const cleanSession = sessionId.toLowerCase().replace(/[^a-z0-9-]/g, '');
  return `f1-${season}-r${roundPart}-${cleanSession}@${UID_DOMAIN}`;
}

function toIsoUtc(date: string, time?: string): string | undefined {
  if (!time) return undefined;
  const normalizedTime = /Z$|[+-]\d{2}:\d{2}$/i.test(time.trim()) ? time.trim() : `${time.trim()}Z`;
  const parsed = new Date(`${date}T${normalizedTime}`);
  if (Number.isNaN(parsed.getTime())) return undefined;
  return parsed.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** Extracts weekend sessions with exact UTC timestamps from a Jolpica race record. */
export function extractSessionsFromJolpica(jr: JolpicaRace): RaceSession[] {
  const sessions: RaceSession[] = [];
  const pushIfPresent = (
    id: RaceSession['id'],
    label: string,
    slot: { date: string; time?: string } | undefined,
    durationMinutes: number,
  ) => {
    if (!slot?.date) return;
    const startUtc = toIsoUtc(slot.date, slot.time);
    sessions.push({
      id,
      label,
      date: slot.date,
      ...(startUtc ? { startUtc } : {}),
      durationMinutes,
    });
  };

  pushIfPresent('fp1', 'Practice 1', jr.FirstPractice, 60);
  pushIfPresent('fp2', 'Practice 2', jr.SecondPractice, 60);
  pushIfPresent('fp3', 'Practice 3', jr.ThirdPractice, 60);
  pushIfPresent('sq', 'Sprint Qualifying', jr.SprintQualifying, 45);
  pushIfPresent('sprint', 'Sprint', jr.Sprint, 60);
  pushIfPresent('quali', 'Qualifying', jr.Qualifying, 60);
  pushIfPresent('race', 'Race', { date: jr.date, time: jr.time }, 120);

  sessions.sort((a, b) => {
    const ta = a.startUtc ? new Date(a.startUtc).getTime() : new Date(`${a.date}T00:00:00Z`).getTime();
    const tb = b.startUtc ? new Date(b.startUtc).getTime() : new Date(`${b.date}T00:00:00Z`).getTime();
    return ta - tb;
  });

  return sessions;
}

function normalizeName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Enriches calendar races with exact UTC session start times from Jolpica.
 * Matches by `officialRound ?? round` first, then falls back to exact date or
 * normalized race name to handle seasons with cancelled/renumbered rounds.
 */
export function mergeJolpicaSessionTimes(
  races: GrandPrixRace[],
  jolpicaRaces: JolpicaRace[],
): GrandPrixRace[] {
  const byRound = new Map<number, JolpicaRace>();
  const byDate = new Map<string, JolpicaRace>();
  const byName = new Map<string, JolpicaRace>();

  for (const jr of jolpicaRaces) {
    const roundNum = Number.parseInt(jr.round, 10);
    if (Number.isFinite(roundNum)) byRound.set(roundNum, jr);
    if (jr.date) byDate.set(jr.date, jr);
    if (jr.raceName) byName.set(normalizeName(jr.raceName), jr);
  }

  return races.map((race) => {
    if (race.status === 'cancelled') return race;
    const match =
      byDate.get(race.date) ??
      byRound.get(race.officialRound ?? race.round) ??
      byName.get(normalizeName(race.name));
    if (!match) return race;

    const sessions = extractSessionsFromJolpica(match);
    if (sessions.length === 0) return race;
    return { ...race, sessions };
  });
}

/**
 * Resolves all weekend sessions for a race. Uses exact UTC session data when
 * present; otherwise derives weekend dates relative to `race.date` and
 * `race.isSprint` (all-day fallback, never inventing clock times).
 */
export function resolveRaceSessions(race: GrandPrixRace): RaceSession[] {
  if (race.sessions && race.sessions.length > 0) {
    return race.sessions;
  }

  const fri = addCalendarDays(race.date, -2);
  const sat = addCalendarDays(race.date, -1);
  const sun = race.date;

  if (race.isSprint) {
    return [
      { id: 'fp1', label: 'Practice 1', date: fri, durationMinutes: 60 },
      { id: 'sq', label: 'Sprint Qualifying', date: fri, durationMinutes: 45 },
      { id: 'sprint', label: 'Sprint', date: sat, durationMinutes: 60 },
      { id: 'quali', label: 'Qualifying', date: sat, durationMinutes: 60 },
      { id: 'race', label: 'Race', date: sun, durationMinutes: 120 },
    ];
  }

  return [
    { id: 'fp1', label: 'Practice 1', date: fri, durationMinutes: 60 },
    { id: 'fp2', label: 'Practice 2', date: fri, durationMinutes: 60 },
    { id: 'fp3', label: 'Practice 3', date: sat, durationMinutes: 60 },
    { id: 'quali', label: 'Qualifying', date: sat, durationMinutes: 60 },
    { id: 'race', label: 'Race', date: sun, durationMinutes: 120 },
  ];
}

function shouldIncludeSession(session: RaceSession, filters: IcsSessionFilters): boolean {
  if (session.id === 'race') return true;
  if (session.id === 'fp1' || session.id === 'fp2' || session.id === 'fp3') {
    return filters.includePractice !== false;
  }
  if (session.id === 'quali') {
    return filters.includeQualifying !== false;
  }
  if (session.id === 'sq' || session.id === 'sprint') {
    return filters.includeSprint !== false;
  }
  return true;
}

export function isValidOrigin(origin: string | undefined): string {
  if (!origin) return DEFAULT_ORIGIN;
  const trimmed = origin.replace(/\/+$/, '');
  return /^https?:\/\/[^/\s]+$/i.test(trimmed) ? trimmed : DEFAULT_ORIGIN;
}

/** Builds a dashboard deep link for a specific Grand Prix. */
export function buildDashboardRaceUrl(season: number, round: number, origin?: string): string {
  const base = isValidOrigin(origin);
  return `${base}${buildRaceReportPath(season, round)}`;
}

function buildLocation(race: GrandPrixRace): string {
  return [race.circuit, race.locality, race.country].filter(Boolean).join(', ');
}

function buildDescription(
  race: GrandPrixRace,
  season: number,
  session: RaceSession,
  dashboardUrl: string,
): string {
  const lines = [
    `${season} Formula 1 World Championship — Round ${race.round}`,
    `${race.name} (${session.label})`,
    `Circuit: ${buildLocation(race)}`,
  ];
  if (race.weekendDates) {
    lines.push(`Weekend: ${race.weekendDates} ${season}`);
  }
  if (race.status === 'cancelled') {
    lines.push(`Status: Cancelled${race.notes ? ` — ${race.notes}` : ''}`);
  } else if (session.startUtc) {
    lines.push('Time is stored in UTC and automatically converted to your local timezone.');
  } else {
    lines.push('All-day placeholder (official session start time not published in offline schedule).');
  }
  lines.push(`Dashboard: ${dashboardUrl}`);
  return lines.join('\n');
}

/** Generates a standards-compliant RFC 5545 `.ics` calendar string. */
export function buildSeasonIcs(options: BuildSeasonIcsOptions): string {
  const {
    season,
    races,
    origin,
    dtstamp = new Date(),
    calendarName = `Formula 1 ${season} Season`,
    includePractice = true,
    includeQualifying = true,
    includeSprint = true,
    includeCancelled = false,
  } = options;

  const stamp = formatIcsUtcDateTime(dtstamp);
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//F1 Dashboard//Race Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
    'X-WR-TIMEZONE:UTC',
  ];

  const filters: IcsSessionFilters = { includePractice, includeQualifying, includeSprint };

  for (const race of races) {
    if (race.status === 'cancelled' && !includeCancelled) continue;

    const dashboardUrl = buildDashboardRaceUrl(season, race.round, origin);
    const location = buildLocation(race);
    const sessions = resolveRaceSessions(race).filter((s) => shouldIncludeSession(s, filters));

    for (const session of sessions) {
      const uid = buildSessionUid(season, race.round, session.id);
      const summary = `${race.name} — ${session.label}`;
      const description = buildDescription(race, season, session, dashboardUrl);

      lines.push('BEGIN:VEVENT');
      lines.push(`UID:${uid}`);
      lines.push(`DTSTAMP:${stamp}`);

      if (session.startUtc) {
        const startDate = new Date(session.startUtc);
        const endDate = new Date(startDate.getTime() + session.durationMinutes * 60 * 1000);
        lines.push(`DTSTART:${formatIcsUtcDateTime(startDate)}`);
        lines.push(`DTEND:${formatIcsUtcDateTime(endDate)}`);
      } else {
        const startDay = formatIcsDate(session.date);
        const endDay = formatIcsDate(addCalendarDays(session.date, 1));
        lines.push(`DTSTART;VALUE=DATE:${startDay}`);
        lines.push(`DTEND;VALUE=DATE:${endDay}`);
      }

      lines.push(`SUMMARY:${escapeIcsText(summary)}`);
      if (location) {
        lines.push(`LOCATION:${escapeIcsText(location)}`);
      }
      lines.push(`DESCRIPTION:${escapeIcsText(description)}`);
      lines.push(`URL:${dashboardUrl}`);
      lines.push(`STATUS:${race.status === 'cancelled' ? 'CANCELLED' : 'CONFIRMED'}`);
      lines.push('END:VEVENT');
    }
  }

  lines.push('END:VCALENDAR');
  return `${lines.map(foldIcsLine).join(CRLF)}${CRLF}`;
}

/** Builds a Google Calendar "Add event" URL for a race (defaults to the Race session). */
export function buildGoogleCalendarUrl(
  race: GrandPrixRace,
  season: number,
  options: { session?: RaceSession; origin?: string } = {},
): string {
  const sessions = resolveRaceSessions(race);
  const session =
    options.session ?? sessions.find((s) => s.id === 'race') ?? sessions[sessions.length - 1];
  const dashboardUrl = buildDashboardRaceUrl(season, race.round, options.origin);

  let dates: string;
  if (session.startUtc) {
    const start = new Date(session.startUtc);
    const end = new Date(start.getTime() + session.durationMinutes * 60 * 1000);
    dates = `${formatIcsUtcDateTime(start)}/${formatIcsUtcDateTime(end)}`;
  } else {
    dates = `${formatIcsDate(session.date)}/${formatIcsDate(addCalendarDays(session.date, 1))}`;
  }

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `${race.name} — ${session.label}`,
    dates,
    details: buildDescription(race, season, session, dashboardUrl),
    location: buildLocation(race),
  });

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

/** Triggers a browser download of an `.ics` calendar file. */
export function downloadIcsFile(content: string, filename: string): void {
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '-');
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = safeName.endsWith('.ics') ? safeName : `${safeName}.ics`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Detects the user's IANA timezone, falling back to UTC. */
export function getUserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** Returns true if at least one race session has an exact UTC start timestamp. */
export function hasExactSessionTimes(races: GrandPrixRace[]): boolean {
  return races.some(
    (r) => r.status !== 'cancelled' && Boolean(r.sessions?.some((s) => Boolean(s.startUtc))),
  );
}

/** Formats a race session start in the user's local timezone (or date-only label). */
export function formatSessionLocalTime(session: RaceSession, timeZone?: string): string {
  if (session.startUtc) {
    const dt = new Date(session.startUtc);
    if (!Number.isNaN(dt.getTime())) {
      try {
        return new Intl.DateTimeFormat('en-US', {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
          timeZoneName: 'short',
          ...(timeZone ? { timeZone } : {}),
        }).format(dt);
      } catch {
        return `${session.startUtc.slice(0, 16).replace('T', ' ')} UTC`;
      }
    }
  }
  const dt = new Date(`${session.date}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return session.date;
  return `${new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(dt)} (all-day)`;
}
