// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { TrackMapPage } from './TrackMapPage';
import { useAppStore } from '@/hooks/useAppStore';

const mockGetGrandPrixCalendar = vi.fn();

vi.mock('@/services/f1DataService', () => ({
  getGrandPrixCalendar: (...args: unknown[]) => mockGetGrandPrixCalendar(...args),
}));

function calendarRace(round: number, name: string, circuit: string, status = 'completed') {
  return {
    round,
    name,
    circuit,
    locality: 'L',
    country: 'C',
    flag: '',
    date: '2026-03-08',
    weekendDates: '6-8 Mar',
    isSprint: false,
    status,
  };
}

const mockUseCachedData = vi.fn();

vi.mock('@/hooks/useCachedData', () => ({
  useCachedData: (...args: unknown[]) => mockUseCachedData(...args),
}));

vi.mock('@/hooks/useChampion', () => ({
  useChampion: () => ({
    champion: { code: 'NOR', name: 'Lando Norris', team: 'McLaren', points: 400 },
    wins: new Map([['albert_park', { round: 1, race: 'Australian Grand Prix' }]]),
    winCount: 1,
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
    useAppStore.setState({ selectedSeason: 2026 });
    mockGetGrandPrixCalendar.mockImplementation(async (season: number) => ({
      season,
      source: 'test',
      asOfDate: '',
      totalRounds: 2,
      races: [
        calendarRace(1, 'Australian Grand Prix', 'Albert Park Circuit'),
        calendarRace(15, 'Italian Grand Prix', 'Autodromo Nazionale Monza'),
      ],
    }));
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

    expect(await screen.findByRole('heading', { name: /circuit maps/i })).toBeInTheDocument();
    expect(await screen.findByTestId('mock-circuit-map')).toHaveTextContent('Albert Park Circuit');
    // Race distance computed from length x laps even though the payload omits it for Monza;
    // Albert Park carries 306.124 in the payload.
    expect(screen.getByText('306.124')).toBeInTheDocument();
    expect(await screen.findByTestId('mock-weather-widget')).toHaveTextContent('Albert Park Circuit');

    const select = screen.getByLabelText(/select a circuit/i);
    fireEvent.change(select, { target: { value: 'monza' } });
    expect(screen.getByTestId('mock-circuit-map')).toHaveTextContent('Autodromo Nazionale Monza');
    // 5.793 km x 53 laps, computed because raceDistance is absent.
    expect(screen.getByText('307.029')).toBeInTheDocument();
  });

  it('lists only the selected season calendar circuits (2025: Imola/Bahrain/Jeddah, no Madrid/Sepang)', async () => {
    useAppStore.setState({ selectedSeason: 2025 });
    mockGetGrandPrixCalendar.mockImplementation(async () => ({
      season: 2025,
      source: 'test',
      asOfDate: '',
      totalRounds: 4,
      races: [
        calendarRace(4, 'Bahrain Grand Prix', 'Bahrain International Circuit'),
        calendarRace(5, 'Saudi Arabian Grand Prix', 'Jeddah Corniche Circuit'),
        calendarRace(7, 'Emilia Romagna Grand Prix', 'Autodromo Enzo e Dino Ferrari'),
        calendarRace(16, 'Italian Grand Prix', 'Autodromo Nazionale Monza'),
      ],
    }));
    mockUseCachedData.mockImplementation((key: string) => {
      if (key === 'circuits') {
        return {
          data: {
            season: 2026,
            circuits: [
              ...circuitsPayload.circuits,
              { id: 'madring', name: 'MADRING (Madrid)', country: 'Spain', city: 'Madrid', length: 5.414, laps: 57, turns: 22, capacity: 1, lapRecord: '—', maxGForce: '—', sectors: 3, corners: [] },
              { id: 'sepang', name: 'Sepang International Circuit', country: 'Malaysia', city: 'Sepang', length: 5.543, laps: 56, turns: 15, capacity: 1, lapRecord: '—', maxGForce: '—', sectors: 3, corners: [] },
            ],
          },
          loading: false,
          error: null,
          refetch: vi.fn(),
        };
      }
      if (key === 'corner_telemetry_2026') {
        return { data: { season: 2026, generatedAt: '', circuits: {} }, loading: false, error: null, refetch: vi.fn() };
      }
      return { data: { locations: [] }, loading: false, error: null, refetch: vi.fn() };
    });

    render(
      <MemoryRouter initialEntries={['/track-map?season=2025']}>
        <TrackMapPage />
      </MemoryRouter>,
    );

    const select = (await screen.findByLabelText(/select a circuit/i)) as HTMLSelectElement;
    const options = Array.from(select.options).map((o) => o.textContent ?? '');
    expect(options.join(' ')).toContain('Bahrain International Circuit');
    expect(options.join(' ')).toContain('Jeddah Corniche Circuit');
    expect(options.join(' ')).toContain('Autodromo Enzo e Dino Ferrari');
    expect(options.join(' ')).not.toContain('MADRING');
    expect(options.join(' ')).not.toContain('Sepang');
    expect(screen.getByText(/4 circuits on the 2025 calendar/i)).toBeInTheDocument();
    // 2026 telemetry must not be presented as 2025 data.
    expect(screen.getByText(/only available for 2026 Qualifying/i)).toBeInTheDocument();
    expect(screen.getByText(/hidden for 2025/i)).toBeInTheDocument();
    // The archive corner guide must not contradict that: names only, no gear.
    expect(screen.getByText(/lists documented corner names only/i)).toBeInTheDocument();
    expect(screen.queryByText('G4')).not.toBeInTheDocument();
    expect(screen.getByText(/sector-boundary and DRS-zone/i)).toBeInTheDocument();
  });

  it('renders error state when circuits fail to load', async () => {
    const refetch = vi.fn();
    mockUseCachedData.mockReturnValue({ data: null, loading: false, error: 'fail', refetch });

    render(
      <MemoryRouter>
        <TrackMapPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText(/could not load circuits/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });
});
