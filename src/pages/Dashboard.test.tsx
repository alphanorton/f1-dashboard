// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Dashboard } from './Dashboard';
import { useAppStore } from '@/hooks/useAppStore';

const mockUseSeasonBundle = vi.fn();
const mockUseCachedData = vi.fn();

vi.mock('@/lib/seasonData', async () => {
  const actual = await vi.importActual<typeof import('@/lib/seasonData')>('@/lib/seasonData');
  return {
    ...actual,
    useSeasonBundle: (...args: unknown[]) => mockUseSeasonBundle(...args),
  };
});

vi.mock('@/hooks/useCachedData', () => ({
  useCachedData: (...args: unknown[]) => mockUseCachedData(...args),
}));

vi.mock('@/components/grandprix/WorldTourGlobe', () => ({
  NextRaceGlobe: () => <div data-testid="mock-next-globe" />,
}));

const sampleBundle = {
  season: 2026,
  calendar: {
    season: 2026,
    source: 'test',
    asOfDate: '2026-04-01',
    totalRounds: 3,
    races: [
      {
        round: 1,
        name: 'Australian Grand Prix',
        circuit: 'Albert Park Circuit',
        locality: 'Melbourne',
        country: 'Australia',
        flag: '🇦🇺',
        date: '2026-03-08',
        weekendDates: '06-08 Mar',
        isSprint: false,
        status: 'completed' as const,
        winner: 'Lando Norris (McLaren)',
        podium: ['Lando Norris (McLaren)', 'Max Verstappen (Red Bull Racing)', 'Charles Leclerc (Ferrari)'],
      },
      {
        round: 2,
        name: 'Japanese Grand Prix',
        circuit: 'Suzuka International Racing Course',
        locality: 'Suzuka',
        country: 'Japan',
        flag: '🇯🇵',
        date: '2099-03-29',
        weekendDates: '27-29 Mar',
        isSprint: true,
        status: 'next' as const,
      },
      {
        round: 3,
        name: 'Bahrain Grand Prix',
        circuit: 'Bahrain International Circuit',
        locality: 'Sakhir',
        country: 'Bahrain',
        flag: '🇧🇭',
        date: '2099-04-12',
        weekendDates: '10-12 Apr',
        isSprint: false,
        status: 'upcoming' as const,
      },
    ],
  },
  standings: {
    season: 2026,
    asOfRound: 1,
    asOfRace: 'Australian Grand Prix',
    lastUpdated: '2026-03-08',
    remainingRaces: 2,
    drivers: [
      { position: 1, code: 'NOR', name: 'Lando Norris', team: 'McLaren', points: 25, wins: 1, podiums: 1, gap: 0 },
      { position: 2, code: 'VER', name: 'Max Verstappen', team: 'Red Bull Racing', points: 18, wins: 0, podiums: 1, gap: 7 },
      { position: 3, code: 'LEC', name: 'Charles Leclerc', team: 'Ferrari', points: 15, wins: 0, podiums: 1, gap: 10 },
    ],
    constructors: [
      { position: 1, name: 'McLaren', shortName: 'McLaren', carName: 'MCL40', engine: 'Mercedes', powerUnit: 'Mercedes', drivers: ['NOR', 'PIA'], points: 35, wins: 1, podiums: 1, gap: 0, updates: [] },
      { position: 2, name: 'Red Bull Racing', shortName: 'Red Bull Racing', carName: 'RB22', engine: 'RBPT', powerUnit: 'RBPT', drivers: ['VER', 'LAW'], points: 18, wins: 0, podiums: 1, gap: 17, updates: [] },
    ],
  },
  results: {
    season: 2026,
    asOfRound: 1,
    asOfDate: '2026-03-08',
    source: 'test',
    pointsSystem: '25-18-15',
    races: {
      1: {
        round: 1,
        name: 'Australian Grand Prix',
        date: '2026-03-08',
        circuit: 'Albert Park Circuit',
        results: [
          { pos: 1, driver: 'Lando Norris', code: 'NOR', team: 'McLaren', points: 25, status: 'Finished' },
          { pos: 2, driver: 'Max Verstappen', code: 'VER', team: 'Red Bull Racing', points: 18, status: 'Finished' },
          { pos: 3, driver: 'Charles Leclerc', code: 'LEC', team: 'Ferrari', points: 15, status: 'Finished' },
        ],
      },
    },
  },
  fastestLaps: { season: 2026, source: 'test', asOfDate: '2026-03-08', races: [], needs_review: [] },
};

describe('Dashboard page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({ selectedSeason: 2026, favouriteDriver: null, favouriteTeam: null });
    mockUseCachedData.mockReturnValue({ data: { circuits: [] }, loading: false, error: null, refetch: vi.fn() });
  });

  it('renders loading skeleton while season bundle is loading', () => {
    mockUseSeasonBundle.mockReturnValue({ data: undefined, isLoading: true, error: null, refetch: vi.fn() });
    const { container } = render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
    );
    expect(container.querySelector('[aria-hidden="true"]')).toBeInTheDocument();
  });

  it('renders error state with retry and season fallback when non-2026 season fails', () => {
    const refetch = vi.fn();
    useAppStore.setState({ selectedSeason: 2022 });
    mockUseSeasonBundle.mockReturnValue({ data: undefined, isLoading: false, error: new Error('network'), refetch });

    render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
    );

    expect(screen.getByText(/could not load the dashboard/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(refetch).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /switch to 2026 season/i }));
    expect(useAppStore.getState().selectedSeason).toBe(2026);
  });

  it('renders season overview, next race, championship leaders, and recent results', () => {
    mockUseSeasonBundle.mockReturnValue({ data: sampleBundle, isLoading: false, error: null, refetch: vi.fn() });

    render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: /2026 season overview/i })).toBeInTheDocument();
    expect(screen.getAllByText(/Australian Grand Prix/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Japanese Grand Prix/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/Upcoming races/i)).toBeInTheDocument();
    expect(screen.getByText(/Recent results/i)).toBeInTheDocument();
    expect(screen.queryByAltText(/F1 Engineering Components/i)).not.toBeInTheDocument();
  });

  it('replays the home and sidebar intro sequence when Replay intro is clicked', () => {
    useAppStore.getState().setMotionMode('full');
    useAppStore.setState({ introReplayTick: 0 });
    mockUseSeasonBundle.mockReturnValue({ data: sampleBundle, isLoading: false, error: null, refetch: vi.fn() });

    render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
    );

    const replayButton = screen.getByRole('button', { name: /replay intro/i });
    fireEvent.click(replayButton);

    expect(useAppStore.getState().introReplayTick).toBe(1);
    expect(screen.getByRole('heading', { name: /2026 season overview/i })).toBeInTheDocument();
  });

  it('shows a local-timezone countdown with .ics download and highlights favourites', () => {
    useAppStore.setState({ favouriteDriver: 'NOR', favouriteTeam: 'McLaren' });
    mockUseSeasonBundle.mockReturnValue({ data: sampleBundle, isLoading: false, error: null, refetch: vi.fn() });

    render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
    );

    expect(screen.getByRole('timer')).toHaveAccessibleName(/until the Japanese Grand Prix/);
    expect(screen.getByRole('button', { name: /add to calendar/i })).toBeInTheDocument();
    expect(screen.getByText(/in your timezone/)).toBeInTheDocument();
    // Favourite summary + picker reflect the stored choice.
    expect(screen.getByLabelText(/your favourites this season/i)).toHaveTextContent(/Lando Norris is P1 with 25 points/);
    // Picker starts collapsed with both favourites set; expand to see the pressed chip.
    fireEvent.click(screen.getByRole('button', { name: /your favourites/i }));
    expect(screen.getByRole('button', { name: /lando norris.*favourite driver/i })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByText('Favourite').length).toBeGreaterThan(0);
  });

  it('explains scheduled vs held vs cancelled races instead of contradicting round numbers', () => {
    const cancelledBundle = {
      ...sampleBundle,
      calendar: {
        ...sampleBundle.calendar,
        races: [
          sampleBundle.calendar.races[0],
          { round: 2, name: 'Bahrain Grand Prix', circuit: 'Bahrain International Circuit', locality: 'Sakhir', country: 'Bahrain', flag: '', date: '2026-04-12', weekendDates: '10-12 Apr', isSprint: false, status: 'cancelled' as const },
          { ...sampleBundle.calendar.races[1], round: 3, status: 'completed' as const, winner: 'Max Verstappen (Red Bull Racing)', podium: ['Max Verstappen (Red Bull Racing)'] },
        ],
      },
    };
    mockUseSeasonBundle.mockReturnValue({ data: cancelledBundle, isLoading: false, error: null, refetch: vi.fn() });

    render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
    );

    expect(screen.getAllByText(/2 of 2 held races · 3 scheduled · 1 cancelled/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Latest winner · R2/).length).toBeGreaterThan(0);
    expect(screen.getByText(/season is complete or in its off-season/)).toBeInTheDocument();
  });
});
