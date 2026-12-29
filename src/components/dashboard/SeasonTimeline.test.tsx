// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { SeasonTimeline } from './SeasonTimeline';
import type { TimelineCalendarRace, TimelineResults } from '@/lib/seasonTimeline';

const calendar: TimelineCalendarRace[] = [
  { round: 1, name: 'Australian Grand Prix', status: 'completed' },
  { round: 2, name: 'Bahrain Grand Prix', status: 'cancelled' },
  { round: 3, name: 'Dutch Grand Prix', status: 'completed', isSprint: true },
  { round: 4, name: 'Italian Grand Prix', status: 'completed' },
];

const win = (round: number, driver: string, team: string) => ({
  round,
  results: [{ pos: 1, code: 'XXX', driver, team, status: 'Finished', points: 25 }],
});

const results: TimelineResults = {
  races: {
    '1': win(1, 'Lando Norris', 'McLaren'),
    '3': win(3, 'Lando Norris', 'McLaren'),
    '4': win(4, 'Kimi Antonelli', 'Mercedes'),
  },
};

describe('SeasonTimeline selection', () => {
  it('labels by scheduled round with held race explained, and a stationary-pointer mouseenter cannot steal a click', () => {
    const { container } = render(<SeasonTimeline calendar={calendar} results={results} />);
    const seg = (round: number) => container.querySelector(`.st-seg[data-round="${round}"]`)!;
    const status = () => screen.getByRole('status').textContent ?? '';

    // Pointer moves onto round 3 and clicks it.
    fireEvent.mouseMove(seg(3), { clientX: 100, clientY: 50 });
    fireEvent.click(seg(3));
    expect(status()).toContain('Round 3 (held race 2)');
    expect(status()).toContain('Dutch Grand Prix');
    expect(status()).toContain('Won by Lando Norris (McLaren)');

    // Entrance animation / layout shift slides round 4 under the stationary
    // pointer: mouseenter fires with unchanged coordinates and must be ignored.
    fireEvent.mouseEnter(seg(4), { clientX: 100, clientY: 50 });
    expect(status()).toContain('Round 3 (held race 2)');

    // A genuine hover (pointer actually moved) still previews the round.
    fireEvent.mouseEnter(seg(4), { clientX: 140, clientY: 50 });
    expect(status()).toContain('Round 4 (held race 3)');
    expect(status()).toContain('Italian Grand Prix');
  });
});
