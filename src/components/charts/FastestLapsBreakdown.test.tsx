// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { FastestLapsBreakdown } from './FastestLapsBreakdown';

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

describe('FastestLapsBreakdown component', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
  });

  it('renders driver bar chart card and constructor breakdown percentages', () => {
    render(
      <FastestLapsBreakdown
        season={2026}
        totalRaces={4}
        driverStats={[
          { code: 'NOR', name: 'Lando Norris', team: 'McLaren', count: 2, rounds: [1, 3] },
          { code: 'VER', name: 'Max Verstappen', team: 'Red Bull Racing', count: 2, rounds: [2, 4] },
        ]}
        teamStats={[
          { team: 'McLaren', count: 2, color: '#FF8000' },
          { team: 'Red Bull Racing', count: 2, color: '#3671C6' },
        ]}
      />,
    );

    expect(screen.getByText(/2026 Fastest Laps by Driver/i)).toBeInTheDocument();
    expect(screen.getByText(/Constructor Breakdown/i)).toBeInTheDocument();
    expect(screen.getByText('McLaren')).toBeInTheDocument();
    expect(screen.getAllByText('2 (50%)').length).toBe(2);
    expect(screen.getByText(/tied at the top: lando norris and max verstappen \(2 each\)/i)).toBeInTheDocument();
    expect(screen.getByText(/tied at the top: mclaren and red bull racing/i)).toBeInTheDocument();
  });
});
