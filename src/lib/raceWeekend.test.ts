import { describe, expect, it } from 'vitest';
import {
  buildRaceWeekendPath,
  findNextSession,
  findQualifyingForRace,
  formatSessionCountdown,
  formatTimeInZone,
  getCircuitTimezone,
  getSessionStatus,
} from './raceWeekend';
import type { RaceSession } from '@/models/grandPrix';

const raceSession: RaceSession = {
  id: 'race',
  label: 'Race',
  date: '2026-03-08',
  startUtc: '2026-03-08T04:00:00Z',
  durationMinutes: 120,
};

const qualiSession: RaceSession = {
  id: 'quali',
  label: 'Qualifying',
  date: '2026-03-07',
  startUtc: '2026-03-07T05:00:00Z',
  durationMinutes: 60,
};

describe('buildRaceWeekendPath', () => {
  it('omits season query param for 2026 and includes it for archive seasons', () => {
    expect(buildRaceWeekendPath(2026, 1)).toBe('/grand-prix/1');
    expect(buildRaceWeekendPath(2025, 16)).toBe('/grand-prix/16?season=2025');
  });
});

describe('getCircuitTimezone', () => {
  it('returns the circuit IANA timezone from race name, circuit, or locality', () => {
    expect(
      getCircuitTimezone({ name: 'Australian Grand Prix', circuit: 'Albert Park Circuit', locality: 'Melbourne' }),
    ).toBe('Australia/Melbourne');
    expect(
      getCircuitTimezone({ name: 'Las Vegas Grand Prix', circuit: 'Las Vegas Strip Circuit', locality: 'Las Vegas' }),
    ).toBe('America/Los_Angeles');
    expect(
      getCircuitTimezone({ name: 'Unknown Grand Prix', circuit: 'Mystery Track', locality: 'Nowhere' }),
    ).toBeNull();
  });
});

describe('formatTimeInZone', () => {
  it('converts UTC instants accurately across timezones including date rollovers and DST', () => {
    const melbourne = formatTimeInZone('2026-03-08T04:00:00Z', 'Australia/Melbourne');
    expect(melbourne?.dateLabel).toContain('Mar 8');
    expect(melbourne?.timeLabel).toBe('15:00');

    // Note: 2026-03-08 04:00 UTC is still Sat Mar 7 20:00 PST in Los Angeles (before US DST flip at 10:00 UTC).
    const la = formatTimeInZone('2026-03-08T04:00:00Z', 'America/Los_Angeles');
    expect(la?.dateLabel).toContain('Mar 7');
    expect(la?.timeLabel).toBe('20:00');

    // Invalid timestamp / zone safely returns null.
    expect(formatTimeInZone('invalid', 'UTC')).toBeNull();
    expect(formatTimeInZone('2026-03-08T04:00:00Z', 'Invalid/Zone')).toBeNull();
  });
});

describe('getSessionStatus', () => {
  it('classifies timed sessions as upcoming, live, or finished based on duration', () => {
    expect(getSessionStatus(raceSession, new Date('2026-03-08T03:59:59Z'))).toBe('upcoming');
    expect(getSessionStatus(raceSession, new Date('2026-03-08T04:00:00Z'))).toBe('live');
    expect(getSessionStatus(raceSession, new Date('2026-03-08T05:59:59Z'))).toBe('live');
    expect(getSessionStatus(raceSession, new Date('2026-03-08T06:00:00Z'))).toBe('finished');
  });

  it('always marks sessions cancelled when race status is cancelled', () => {
    expect(getSessionStatus(raceSession, new Date('2026-03-08T03:00:00Z'), 'cancelled')).toBe('cancelled');
  });

  it('falls back to UTC date comparison when startUtc is absent', () => {
    const dateOnly: RaceSession = { id: 'race', label: 'Race', date: '2026-06-07', durationMinutes: 120 };
    expect(getSessionStatus(dateOnly, new Date('2026-06-06T12:00:00Z'))).toBe('upcoming');
    expect(getSessionStatus(dateOnly, new Date('2026-06-07T12:00:00Z'))).toBe('live');
    expect(getSessionStatus(dateOnly, new Date('2026-06-08T12:00:00Z'))).toBe('finished');
    expect(getSessionStatus(dateOnly, new Date('2026-06-06T12:00:00Z'), 'completed')).toBe('finished');
  });
});

describe('findNextSession & formatSessionCountdown', () => {
  it('prefers a currently live session, otherwise picks the next upcoming session', () => {
    const sessions = [qualiSession, raceSession];
    expect(findNextSession(sessions, new Date('2026-03-07T04:00:00Z'))?.session.id).toBe('quali');
    expect(findNextSession(sessions, new Date('2026-03-07T05:30:00Z'))).toMatchObject({
      state: 'live',
      session: { id: 'quali' },
    });
    expect(findNextSession(sessions, new Date('2026-03-07T07:00:00Z'))).toMatchObject({
      state: 'upcoming',
      session: { id: 'race' },
    });
    expect(findNextSession(sessions, new Date('2026-03-08T07:00:00Z'))).toBeNull();
    expect(findNextSession(sessions, new Date('2026-03-07T04:00:00Z'), 'cancelled')).toBeNull();
  });

  it('formats multi-day, hour, minute, and started countdowns cleanly', () => {
    const target = new Date('2026-03-08T04:00:00Z');
    expect(formatSessionCountdown(new Date('2026-03-06T01:54:51Z'), target)).toBe('2d 02h 05m 09s');
    expect(formatSessionCountdown(new Date('2026-03-08T01:54:51Z'), target)).toBe('02h 05m 09s');
    expect(formatSessionCountdown(new Date('2026-03-08T03:54:51Z'), target)).toBe('05m 09s');
    expect(formatSessionCountdown(new Date('2026-03-08T04:00:05Z'), target)).toBe('Starting now');
  });
});

describe('findQualifyingForRace', () => {
  it('matches by officialRound first, then falls back to normalized race name', () => {
    const qRaces = [
      { round: '23', raceName: 'Abu Dhabi Grand Prix', QualifyingResults: [] },
      { round: '7', raceName: 'São Paulo Grand Prix', QualifyingResults: [] },
    ];
    expect(
      findQualifyingForRace(qRaces, { round: 25, officialRound: 23, name: 'Abu Dhabi Grand Prix' })?.round,
    ).toBe('23');
    expect(findQualifyingForRace(qRaces, { round: 21, name: 'Sao Paulo Grand Prix' })?.round).toBe('7');
    expect(findQualifyingForRace(qRaces, { round: 99, name: 'Unknown GP' })).toBeNull();
  });
});
