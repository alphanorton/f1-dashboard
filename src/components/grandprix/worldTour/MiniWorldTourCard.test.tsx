// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MiniWorldTourCard, formatGlobeCoordinates } from './MiniWorldTourCard';

vi.mock('@/lib/motionPrefs', () => ({
  isReducedMotionActive: () => true,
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
  });

  it('displays next Grand Prix coordinates once located', async () => {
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
    await waitFor(() => {
      expect(screen.getByText('34.8431° N, 136.5410° E')).toBeInTheDocument();
    });
    expect(screen.getByText('Locked')).toBeInTheDocument();
  });
});
