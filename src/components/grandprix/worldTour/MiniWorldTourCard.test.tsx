// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MiniWorldTourCard, formatGlobeCoordinates } from './MiniWorldTourCard';

let mockReducedMotion = true;

vi.mock('@/lib/motionPrefs', () => ({
  isReducedMotionActive: () => mockReducedMotion,
  subscribeReducedMotion: () => () => undefined,
}));

vi.mock('./geoMath', async () => {
  const actual = await vi.importActual<typeof import('./geoMath')>('./geoMath');
  return {
    ...actual,
    fetchCachedGlobeJson: vi.fn(async (url: string) => {
      if (url.includes('world-countries')) {
        return { type: 'FeatureCollection', features: [] };
      }
      if (url.includes('world-tour-locations')) {
        return {
          season: 2026,
          locations: [
            {
              calendarCircuit: 'Suzuka International Racing Course',
              trackMapId: 'suzuka',
              sourceCircuitId: 'suzuka',
              latitude: 34.8431,
              longitude: 136.541,
            },
          ],
        };
      }
      throw new Error(`Unexpected URL: ${url}`);
    }),
  };
});

describe('MiniWorldTourCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockReducedMotion = true;
  });

  it('formats latitude and longitude with hemisphere suffixes', () => {
    expect(formatGlobeCoordinates(34.8431, 136.541)).toBe('34.8431° N, 136.5410° E');
    expect(formatGlobeCoordinates(-23.7036, -46.6997)).toBe('23.7036° S, 46.6997° W');
  });

  it('renders No Race standby state when no upcoming race exists', () => {
    render(<MiniWorldTourCard race={null} season={2026} />);

    expect(screen.getByRole('heading', { name: /no race/i })).toBeInTheDocument();
    expect(screen.getByText(/standby · continuous orbit/i)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /no-race standby mode/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /boost standby globe rotation/i })).toBeInTheDocument();
  });

  it('displays next Grand Prix coordinates once located and supports re-spin and drag interaction', async () => {
    mockReducedMotion = false;
    render(
      <MiniWorldTourCard
        season={2026}
        race={{
          round: 3,
          name: 'Japanese Grand Prix',
          circuit: 'Suzuka International Racing Course',
          country: 'Japan',
          locality: 'Suzuka',
        }}
      />,
    );

    expect(screen.getByRole('heading', { name: /japanese grand prix/i })).toBeInTheDocument();
    const globe = screen.getByRole('img', { name: /interactive mini globe focused on suzuka/i });

    // Drag gesture enters free exploration without throwing
    fireEvent.pointerDown(globe, { pointerId: 1, button: 0, clientX: 80, clientY: 80, pointerType: 'mouse' });
    fireEvent.pointerMove(globe, { pointerId: 1, clientX: 110, clientY: 95 });
    fireEvent.pointerUp(globe, { pointerId: 1, clientX: 110, clientY: 95 });

    const respinBtn = await screen.findByRole('button', { name: /re-spin globe to suzuka/i });
    fireEvent.click(respinBtn);

    await waitFor(() => {
      expect(screen.getByText(/scanning coordinates/i)).toBeInTheDocument();
    });
  });

  it('locks immediately onto coordinates when reduced motion is enabled', async () => {
    mockReducedMotion = true;
    render(
      <MiniWorldTourCard
        season={2026}
        race={{
          round: 3,
          name: 'Japanese Grand Prix',
          circuit: 'Suzuka International Racing Course',
          country: 'Japan',
          locality: 'Suzuka',
        }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('34.8431° N, 136.5410° E')).toBeInTheDocument();
    });
    expect(screen.getByText('Locked')).toBeInTheDocument();
  });
});
