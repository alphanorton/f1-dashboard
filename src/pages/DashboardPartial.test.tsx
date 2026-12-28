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

function race(round: number, name: string, status: string, extra: Record<string, unknown> = {}) {
  return {
    round,
    name,
    circuit: 'Yas Marina Circuit',
    locality: 'Abu Dhabi',
    country: 'UAE',
    flag: '',
    date: '2023-11-26',
    weekendDates: '24 - 26 Nov',
    isSprint: false,
    status,
    ...extra,
  };
}

const drivers = [
  { position: 1, code: 'VER', name: 'Max Verstappen', team: 'Red Bull Racing', points: 575, wins: 19, podiums: 21, gap: 0 },
  { position: 2, code: 'PER', name: 'Sergio Pérez', team: 'Red Bull Racing', points: 285, wins: 2, podiums: 9, gap: 290 },
];

/** The reported production failure: core standings arrived, results/constructors did not. */
const partial2023 = {
  season: 2023,
  partial: true,
  calendar: {
    season: 2023,
    source: 'test',
    asOfDate: '2023-11-26',
    totalRounds: 2,
    races: [race(1, 'Bahrain Grand Prix', 'completed'), race(2, 'Abu Dhabi Grand Prix', 'completed')],
  },
  standings: {
    season: 2023,
    asOfRound: 2,
    asOfRace: 'Abu Dhabi Grand Prix',
    lastUpdated: '2023-11-26',
    remainingRaces: 0,
    drivers,
    // Points without names: previously rendered as a bare "| 860 points" card.
    constructors: [
      { position: 1, name: '', shortName: '', carName: null, engine: null, powerUnit: null, drivers: [], points: 860, wins: 21, podiums: 30, gap: 0, updates: [] },
    ],
  },
  results: { season: 2023, asOfRound: 0, asOfDate: '', source: '', pointsSystem: '25-18', races: {} },
  fastestLaps: { season: 2023, source: '', asOfDate: '', races: [], needs_review: [] },
};

const complete2023 = {
  ...partial2023,
  partial: false,
  calendar: {
    ...partial2023.calendar,
    races: [
      race(1, 'Bahrain Grand Prix', 'completed', {
        winner: 'Max Verstappen (Red Bull Racing)',
        podium: ['Max Verstappen (Red Bull Racing)'],
      }),
      race(2, 'Abu Dhabi Grand Prix', 'completed', {
        winner: 'Max Verstappen (Red Bull Racing)',
        podium: ['Max Verstappen (Red Bull Racing)'],
      }),
    ],
  },
  standings: {
    ...partial2023.standings,
    constructors: [
      { position: 1, name: 'Red Bull', shortName: 'Red Bull Racing', carName: null, engine: null, powerUnit: null, drivers: ['Max Verstappen', 'Sergio Pérez'], points: 860, wins: 21, podiums: 30, gap: 0, updates: [] },
    ],
  },
  results: {
    season: 2023,
    asOfRound: 2,
    asOfDate: '2023-11-26',
    source: 'test',
    pointsSystem: '25-18',
    races: {
      1: { round: 1, name: 'Bahrain Grand Prix', date: '2023-03-05', circuit: 'Bahrain', results: [{ pos: 1, driver: 'Max Verstappen', code: 'VER', team: 'Red Bull Racing', points: 25, status: 'Finished' }] },
      2: { round: 2, name: 'Abu Dhabi Grand Prix', date: '2023-11-26', circuit: 'Yas Marina', results: [{ pos: 1, driver: 'Max Verstappen', code: 'VER', team: 'Red Bull Racing', points: 25, status: 'Finished' }] },
    },
  },
};

describe('Dashboard partial-data and season label handling', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Pin "current year" so label assertions stay valid after 2026.
    vi.spyOn(Date.prototype, 'getFullYear').mockReturnValue(2026);
    useAppStore.setState({ selectedSeason: 2023, favouriteDriver: null, favouriteTeam: null });
    mockUseCachedData.mockReturnValue({ data: { circuits: [] }, loading: false, error: null, refetch: vi.fn() });
  });

  it('labels unavailable sections instead of rendering empty/zero cards for a partial archive bundle', () => {
    const refetch = vi.fn();
    mockUseSeasonBundle.mockReturnValue({ data: partial2023, isLoading: false, error: null, refetch });

    render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
    );

    expect(screen.getByText(/Latest winner unavailable/i)).toBeInTheDocument();
    expect(screen.getByText(/Form guide unavailable/i)).toBeInTheDocument();
    expect(screen.queryByText(/Last 0 Grands Prix/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Constructors' standings unavailable/i)).toBeInTheDocument();
    expect(screen.getByText(/Race winners unavailable/i)).toBeInTheDocument();
    // No nameless points-only constructors card.
    expect(screen.queryByText(/860/)).not.toBeInTheDocument();
    // Archive wording, never "live".
    expect(screen.getAllByText(/2023 Season Archive/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Season Live/i)).not.toBeInTheDocument();
    // Partial banner explains the background retry, and retry buttons work.
    expect(screen.getAllByText(/Retrying automatically/i).length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByRole('button', { name: /retry loading/i })[0]);
    expect(refetch).toHaveBeenCalled();
  });

  it('renders the complete archive bundle with winners, form guide and constructors', () => {
    mockUseSeasonBundle.mockReturnValue({ data: complete2023, isLoading: false, error: null, refetch: vi.fn() });

    render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
    );

    expect(screen.getAllByText(/2023 Season Archive/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Season Live/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/unavailable/i)).not.toBeInTheDocument();
    expect(screen.getAllByText(/Max Verstappen/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/860/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Last 2 Grands Prix/i)).toBeInTheDocument();
  });

  it('calls a finished current season complete, and only an in-progress one live', () => {
    useAppStore.setState({ selectedSeason: 2026 });
    const finished2026 = {
      ...complete2023,
      season: 2026,
      calendar: {
        ...complete2023.calendar,
        season: 2026,
        races: [
          race(1, 'Australian Grand Prix', 'completed', { winner: 'Max Verstappen (Red Bull Racing)', podium: ['Max Verstappen (Red Bull Racing)'] }),
          race(2, 'Bahrain Grand Prix', 'cancelled'),
        ],
      },
    };
    mockUseSeasonBundle.mockReturnValue({ data: finished2026, isLoading: false, error: null, refetch: vi.fn() });
    const { unmount } = render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
    );
    expect(screen.getAllByText(/2026 Season Complete/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Season Live/i)).not.toBeInTheDocument();
    unmount();

    const live2026 = {
      ...finished2026,
      calendar: {
        ...finished2026.calendar,
        races: [finished2026.calendar.races[0], race(2, 'Japanese Grand Prix', 'next')],
      },
    };
    mockUseSeasonBundle.mockReturnValue({ data: live2026, isLoading: false, error: null, refetch: vi.fn() });
    render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
    );
    expect(screen.getAllByText(/2026 Season Live/i).length).toBeGreaterThan(0);
  });
});
