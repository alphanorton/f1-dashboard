// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import {
  NextRaceCountdown,
  buildRaceIcs,
  countdownParts,
  formatLocalStart,
  zonedTimeToUtc,
  type CountdownRace,
} from './NextRaceCountdown';

const race: CountdownRace = {
  round: 1,
  name: 'Australian Grand Prix',
  circuit: 'Albert Park Circuit',
  country: 'Australia',
  locality: 'Melbourne',
  date: '2027-03-07',
  isSprint: false,
  status: 'next',
};

describe('countdown helpers', () => {
  it('breaks the remaining time into days/hours/minutes/seconds', () => {
    const now = new Date('2027-03-01T00:00:00Z');
    const target = new Date('2027-03-07T04:05:06Z');
    const parts = countdownParts(now, target);
    expect(parts).toMatchObject({ days: 6, hours: 4, minutes: 5, seconds: 6, started: false });
    expect(countdownParts(target, now).started).toBe(true);
    expect(countdownParts(target, now).totalMs).toBe(0);
  });

  it('converts circuit-local start times to UTC using the IANA zone', () => {
    // 15:00 in Melbourne (AEDT, UTC+11 in March) is 04:00 UTC.
    expect(zonedTimeToUtc('2027-03-07', '15:00', 'Australia/Melbourne')?.toISOString()).toBe(
      '2027-03-07T04:00:00.000Z',
    );
    // 20:00 in Las Vegas (PST, UTC-8 in November) is 04:00 UTC next day.
    expect(zonedTimeToUtc('2027-11-20', '20:00', 'America/Los_Angeles')?.toISOString()).toBe(
      '2027-11-21T04:00:00.000Z',
    );
    expect(zonedTimeToUtc('not-a-date', '15:00', 'Australia/Melbourne')).toBeNull();
    expect(zonedTimeToUtc('2027-03-07', '15:00', 'Not/AZone')).toBeNull();
  });

  it('formats the start in the viewer timezone', () => {
    const start = new Date('2027-03-07T04:00:00Z');
    expect(formatLocalStart(start, 'Asia/Tehran')).toContain('07:30');
    expect(formatLocalStart(start, 'UTC')).toContain('04:00');
  });

  it('generates a valid .ics with UTC start/end, location and reminder', () => {
    const ics = buildRaceIcs(race, new Date('2027-03-07T04:00:00Z'), 2027, new Date('2027-01-01T00:00:00Z'));
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('DTSTART:20270307T040000Z');
    expect(ics).toContain('DTEND:20270307T060000Z');
    expect(ics).toContain('SUMMARY:2027 Australian Grand Prix');
    expect(ics).toContain('LOCATION:Albert Park Circuit\\, Melbourne\\, Australia');
    expect(ics).toContain('TRIGGER:-PT30M');
    expect(ics.trimEnd().endsWith('END:VCALENDAR')).toBe(true);
  });
});

describe('NextRaceCountdown component', () => {
  it('shows the countdown and an add-to-calendar button for a future race', () => {
    render(
      <NextRaceCountdown
        race={race}
        season={2027}
        startAt={new Date('2027-03-07T04:00:00Z')}
        initialNow={new Date('2027-03-01T00:00:00Z')}
      />,
    );
    expect(screen.getByRole('timer')).toHaveAccessibleName(/6 days, 4 hours/);
    expect(screen.getByRole('button', { name: /add to calendar/i })).toBeInTheDocument();
    expect(screen.getByText(/in your timezone/)).toBeInTheDocument();
  });

  it('shows a graceful off-season state with no future race', () => {
    render(
      <MemoryRouter>
        <NextRaceCountdown race={null} season={2026} startAt={null} initialNow={new Date('2026-12-28T00:00:00Z')} />
      </MemoryRouter>,
    );
    expect(screen.getByText(/season complete — no upcoming grand prix/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /replay a finished session/i })).toHaveAttribute('href', '/replay');
    expect(screen.queryByRole('button', { name: /add to calendar/i })).toBeNull();
  });
});
