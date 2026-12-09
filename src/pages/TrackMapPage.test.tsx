// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { TrackMapPage } from './TrackMapPage';

const mockUseCachedData = vi.fn();

vi.mock('@/hooks/useCachedData', () => ({
  useCachedData: (...args: unknown[]) => mockUseCachedData(...args),
}));

vi.mock('@/hooks/useChampion', () => ({
  useChampion: () => ({
    champion: { code: 'NOR', name: 'Lando Norris', team: 'McLaren', points: 400 },
    wins: new Map([['albert_park', { round: 1, race: 'Australian Grand Prix' }]]),
    season: 2026,
  }),
}));

vi.mock('@/components/track/CircuitInteractiveMap', () => ({
  CircuitInteractiveMap: ({ circuit }: { circuit: { name: string } }) => (
    <div data-testid="mock-circuit-map">{circuit.name}</div>
  ),
}));

vi.mock('@/components/track/TrackWeatherWidget', () => ({
  TrackWeatherWidget: ({ circuitName }: { circuitName: string }) => (
    <div data-testid="mock-weather-widget">{circuitName}</div>
  ),
}));

const circuitsPayload = {
  season: 2026,
  circuits: [
    {
      id: 'albert_park',
      name: 'Albert Park Circuit',
      country: 'Australia',
      city: 'Melbourne',
      length: 5.278,
      laps: 58,
      turns: 14,
      raceDistance: 306.124,
      capacity: 130000,
      lapRecord: '1:19.813 (Charles Leclerc, 2024)',
      maxGForce: '5.2G',
      sectors: 3,
      corners: [{ number: 1, name: 'Jones', type: 'Medium', speed: 'medium', gear: 4 }],
    },
    {
      id: 'monza',
      name: 'Autodromo Nazionale Monza',
      country: 'Italy',
      city: 'Monza',
      length: 5.793,
      laps: 53,
      turns: 11,
      capacity: 110000,
      lapRecord: '1:21.046 (Rubens Barrichello, 2004)',
      maxGForce: '5.5G',
      sectors: 3,
      corners: [{ number: 1, name: 'Variante del Rettifilo', type: 'Slow', speed: 'slow', gear: 1 }],
    },
  ],
};

describe('TrackMapPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders circuit selector, interactive map, corner breakdown, and switches circuits', async () => {
    mockUseCachedData.mockImplementation((key: string) => {
      if (key === 'circuits') return { data: circuitsPayload, loading: false, error: null, refetch: vi.fn() };
      if (key === 'world_tour_locations_2026') {
        return {
          data: {
            locations: [
              { calendarCircuit: 'Albert Park Circuit', trackMapId: 'albert_park', latitude: -37.8497, longitude: 144.968 },
            ],
          },
          loading: false,
          error: null,
          refetch: vi.fn(),
        };
      }
      return { data: { season: 2026, generatedAt: '2026-04-01', circuits: {} }, loading: false, error: null, refetch: vi.fn() };
    });

    render(
      <MemoryRouter>
        <TrackMapPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: /circuit maps/i })).toBeInTheDocument();
    expect(screen.getByTestId('mock-circuit-map')).toHaveTextContent('Albert Park Circuit');
    expect(await screen.findByTestId('mock-weather-widget')).toHaveTextContent('Albert Park Circuit');

    const select = screen.getByLabelText(/select a circuit/i);
    fireEvent.change(select, { target: { value: 'monza' } });
    expect(screen.getByTestId('mock-circuit-map')).toHaveTextContent('Autodromo Nazionale Monza');
  });

  it('renders error state when circuits fail to load', () => {
    const refetch = vi.fn();
    mockUseCachedData.mockReturnValue({ data: null, loading: false, error: 'fail', refetch });

    render(
      <MemoryRouter>
        <TrackMapPage />
      </MemoryRouter>,
    );

    expect(screen.getByText(/could not load circuits/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });
});
