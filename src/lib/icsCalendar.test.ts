import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildGoogleCalendarUrl,
  buildSeasonIcs,
  buildSessionUid,
  escapeIcsText,
  extractSessionsFromJolpica,
  foldIcsLine,
  formatIcsUtcDateTime,
  formatSessionLocalTime,
  mergeJolpicaSessionTimes,
  resolveRaceSessions,
} from './icsCalendar';
import type { GrandPrixCalendar, GrandPrixRace, JolpicaRace } from '@/models/grandPrix';

const encoder = new TextEncoder();

function unfoldIcs(ics: string): string {
  return ics.replace(/\r\n /g, '');
}

const sampleRace: GrandPrixRace = {
  round: 1,
  name: 'Australian Grand Prix',
  circuit: 'Albert Park Circuit',
  locality: 'Melbourne',
  country: 'Australia',
  flag: '🇦🇺',
  date: '2026-03-08',
  weekendDates: '06 - 08 Mar',
  isSprint: false,
  status: 'upcoming',
  sessions: [
    { id: 'fp1', label: 'Practice 1', date: '2026-03-06', startUtc: '2026-03-06T01:30:00Z', durationMinutes: 60 },
    { id: 'quali', label: 'Qualifying', date: '2026-03-07', startUtc: '2026-03-07T05:00:00Z', durationMinutes: 60 },
    { id: 'race', label: 'Race', date: '2026-03-08', startUtc: '2026-03-08T04:00:00Z', durationMinutes: 120 },
  ],
};

const sprintRaceDateOnly: GrandPrixRace = {
  round: 2,
  name: 'Chinese Grand Prix',
  circuit: 'Shanghai International Circuit',
  locality: 'Shanghai',
  country: 'China',
  flag: '🇨🇳',
  date: '2026-03-15',
  weekendDates: '13 - 15 Mar',
  isSprint: true,
  status: 'upcoming',
};

describe('escapeIcsText', () => {
  it('escapes backslashes, semicolons, commas, and newlines per RFC 5545', () => {
    const raw = 'Circuit\\A, B; C\nLine 2\r\nLine 3\rLine 4';
    expect(escapeIcsText(raw)).toBe('Circuit\\\\A\\, B\\; C\\nLine 2\\nLine 3\\nLine 4');
  });
});

describe('foldIcsLine', () => {
  it('folds lines longer than 75 UTF-8 octets without breaking multi-byte characters', () => {
    const line = `SUMMARY:${'Montréal Grand Prix — '.repeat(6)}End`;
    const folded = foldIcsLine(line);
    const segments = folded.split('\r\n');
    expect(segments.length).toBeGreaterThan(1);
    for (const seg of segments) {
      expect(encoder.encode(seg).length).toBeLessThanOrEqual(75);
    }
    expect(unfoldIcs(folded)).toBe(line);
  });
});

describe('formatIcsUtcDateTime', () => {
  it('converts timezone-offset ISO strings to UTC YYYYMMDDTHHMMSSZ', () => {
    expect(formatIcsUtcDateTime('2026-03-08T15:00:00+11:00')).toBe('20260308T040000Z');
    expect(formatIcsUtcDateTime('2026-11-22T22:00:00-08:00')).toBe('20261123T060000Z');
    expect(formatIcsUtcDateTime(new Date('2026-05-03T19:00:00.000Z'))).toBe('20260503T190000Z');
  });

  it('throws on invalid dates', () => {
    expect(() => formatIcsUtcDateTime('not-a-date')).toThrow();
  });
});

describe('buildSessionUid', () => {
  it('returns stable deterministic UIDs unique by season, round, and session', () => {
    const uid1 = buildSessionUid(2026, 1, 'race');
    const uid2 = buildSessionUid(2026, 1, 'race');
    expect(uid1).toBe(uid2);
    expect(uid1).toBe('f1-2026-r01-race@f1-dashboard.app');
    expect(buildSessionUid(2026, 1, 'quali')).not.toBe(uid1);
    expect(buildSessionUid(2026, 2, 'race')).not.toBe(uid1);
    expect(buildSessionUid(2025, 1, 'race')).not.toBe(uid1);
  });
});

describe('extractSessionsFromJolpica & mergeJolpicaSessionTimes', () => {
  const jolpicaRace: JolpicaRace = {
    season: '2026',
    round: '23',
    raceName: 'Abu Dhabi Grand Prix',
    Circuit: {
      circuitId: 'yas_marina',
      circuitName: 'Yas Marina Circuit',
      Location: { lat: '24.4672', long: '54.6031', locality: 'Abu Dhabi', country: 'UAE' },
    },
    date: '2026-12-06',
    time: '13:00:00Z',
    FirstPractice: { date: '2026-12-04', time: '09:30:00Z' },
    SecondPractice: { date: '2026-12-04', time: '13:00:00Z' },
    ThirdPractice: { date: '2026-12-05', time: '10:30:00Z' },
    Qualifying: { date: '2026-12-05', time: '14:00:00Z' },
  };

  it('extracts sorted UTC sessions from Jolpica data', () => {
    const sessions = extractSessionsFromJolpica(jolpicaRace);
    expect(sessions.map((s) => s.id)).toEqual(['fp1', 'fp2', 'fp3', 'quali', 'race']);
    expect(sessions[4].startUtc).toBe('2026-12-06T13:00:00Z');
  });

  it('matches officialRound when project round differs due to cancelled races', () => {
    const projectRace: GrandPrixRace = {
      round: 25,
      officialRound: 23,
      name: 'Abu Dhabi Grand Prix',
      circuit: 'Yas Marina Circuit',
      locality: 'Yas Island',
      country: 'UAE',
      flag: '🇦🇪',
      date: '2026-12-06',
      weekendDates: '04 - 06 Dec',
      isSprint: false,
      status: 'completed',
    };
    const merged = mergeJolpicaSessionTimes([projectRace], [jolpicaRace]);
    expect(merged[0].sessions?.find((s) => s.id === 'race')?.startUtc).toBe('2026-12-06T13:00:00Z');
  });
});

describe('buildSeasonIcs', () => {
  it('emits valid RFC 5545 calendar with UTC times, stable UIDs, and dashboard link', () => {
    const icsA = buildSeasonIcs({
      season: 2026,
      races: [sampleRace],
      origin: 'https://example.com',
      dtstamp: '2026-01-01T00:00:00Z',
    });
    const icsB = buildSeasonIcs({
      season: 2026,
      races: [sampleRace],
      origin: 'https://example.com',
      dtstamp: '2026-06-15T12:30:00Z',
    });

    expect(icsA.endsWith('\r\n')).toBe(true);
    const unfoldedA = unfoldIcs(icsA);
    expect(unfoldedA).toContain('BEGIN:VCALENDAR\r\n');
    expect(unfoldedA).toContain('VERSION:2.0\r\n');
    expect(unfoldedA).toContain('PRODID:-//F1 Dashboard//Race Calendar//EN\r\n');
    expect(unfoldedA).toContain('DTSTAMP:20260101T000000Z\r\n');
    expect(unfoldedA).toContain('DTSTART:20260308T040000Z\r\n');
    expect(unfoldedA).toContain('DTEND:20260308T060000Z\r\n');
    expect(unfoldedA).toContain('SUMMARY:Australian Grand Prix — Race\r\n');
    expect(unfoldedA).toContain('LOCATION:Albert Park Circuit\\, Melbourne\\, Australia\r\n');
    expect(unfoldedA).toContain('URL:https://example.com/grand-prix?season=2026&race=1&report=1\r\n');
    expect(unfoldedA).toContain('END:VCALENDAR\r\n');

    // UIDs remain identical even when DTSTAMP changes
    const uidsA = unfoldedA.match(/^UID:.+$/gm);
    const uidsB = unfoldIcs(icsB).match(/^UID:.+$/gm);
    expect(uidsA).toEqual(uidsB);
    expect(uidsA).toHaveLength(3);
  });

  it('derives all-day sprint weekend sessions without inventing clock times', () => {
    const sessions = resolveRaceSessions(sprintRaceDateOnly);
    expect(sessions.map((s) => s.id)).toEqual(['fp1', 'sq', 'sprint', 'quali', 'race']);
    expect(sessions[0].date).toBe('2026-03-13');
    expect(sessions[4].date).toBe('2026-03-15');
    expect(sessions.every((s) => s.startUtc === undefined)).toBe(true);

    const ics = unfoldIcs(buildSeasonIcs({ season: 2026, races: [sprintRaceDateOnly], dtstamp: '2026-01-01T00:00:00Z' }));
    expect(ics).toContain('DTSTART;VALUE=DATE:20260315\r\n');
    expect(ics).toContain('DTEND;VALUE=DATE:20260316\r\n');
  });

  it('skips cancelled races by default and marks them CANCELLED when requested', () => {
    const cancelled: GrandPrixRace = {
      ...sampleRace,
      round: 4,
      name: 'Bahrain Grand Prix',
      status: 'cancelled',
      notes: 'Cancelled',
    };
    const defaultIcs = buildSeasonIcs({ season: 2026, races: [cancelled], dtstamp: '2026-01-01T00:00:00Z' });
    expect(defaultIcs).not.toContain('BEGIN:VEVENT');

    const withCancelled = unfoldIcs(
      buildSeasonIcs({ season: 2026, races: [cancelled], includeCancelled: true, dtstamp: '2026-01-01T00:00:00Z' }),
    );
    expect(withCancelled).toContain('STATUS:CANCELLED\r\n');
  });

  it('generates events for all active rounds in public/data/calendar.json', () => {
    const calendarPath = path.resolve(process.cwd(), 'public/data/calendar.json');
    const calendar = JSON.parse(readFileSync(calendarPath, 'utf8')) as GrandPrixCalendar;
    const activeCount = calendar.races.filter((r) => r.status !== 'cancelled').length;
    const ics = buildSeasonIcs({
      season: calendar.season,
      races: calendar.races,
      dtstamp: '2026-01-01T00:00:00Z',
    });
    const eventCount = (ics.match(/BEGIN:VEVENT/g) ?? []).length;
    expect(eventCount).toBe(activeCount * 5);
  });
});

describe('buildGoogleCalendarUrl & formatSessionLocalTime', () => {
  it('encodes UTC range for timed sessions and exclusive date range for all-day fallback', () => {
    const timedUrl = new URL(buildGoogleCalendarUrl(sampleRace, 2026, { origin: 'https://example.com' }));
    expect(timedUrl.origin + timedUrl.pathname).toBe('https://calendar.google.com/calendar/render');
    expect(timedUrl.searchParams.get('action')).toBe('TEMPLATE');
    expect(timedUrl.searchParams.get('dates')).toBe('20260308T040000Z/20260308T060000Z');
    expect(timedUrl.searchParams.get('location')).toBe('Albert Park Circuit, Melbourne, Australia');
    expect(timedUrl.searchParams.get('details')).toContain('https://example.com/grand-prix?season=2026&race=1&report=1');

    const allDayUrl = new URL(buildGoogleCalendarUrl(sprintRaceDateOnly, 2026));
    expect(allDayUrl.searchParams.get('dates')).toBe('20260315/20260316');
  });

  it('formats UTC session timestamps in the requested local timezone', () => {
    const raceSession = sampleRace.sessions![2];
    expect(formatSessionLocalTime(raceSession, 'America/Los_Angeles')).toContain('Mar 7');
    expect(formatSessionLocalTime(raceSession, 'Australia/Melbourne')).toContain('Mar 8');
    expect(formatSessionLocalTime({ id: 'race', label: 'Race', date: '2026-03-15', durationMinutes: 120 })).toContain(
      'all-day',
    );
  });
});
