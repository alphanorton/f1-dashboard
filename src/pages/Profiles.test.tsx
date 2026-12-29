// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { DriverProfile } from './DriverProfile';
import { TeamProfile } from './TeamProfile';

const mockUseAllSeasonProfilesData = vi.fn();

vi.mock('@/lib/profiles', async () => {
  const actual = await vi.importActual<typeof import('@/lib/profiles')>('@/lib/profiles');
  return {
    ...actual,
    useAllSeasonProfilesData: () => mockUseAllSeasonProfilesData(),
  };
});

vi.mock('@/components/standings/PointsProgressionChart', () => ({
  PointsProgressionChart: ({ title }: { title?: string }) => (
    <div data-testid="mock-points-chart">{title}</div>
  ),
}));

const sampleBundles = [
  {
    season: 2026,
    calendar: {
      season: 2026,
      source: 'test',
      asOfDate: '2026-12-06',
      totalRounds: 1,
      races: [
        {
          round: 1,
          name: 'Australian Grand Prix',
          circuit: 'Albert Park',
          locality: 'Melbourne',
          country: 'Australia',
          flag: '',
          date: '2026-03-08',
          weekendDates: '06 - 08 Mar',
          isSprint: false,
          status: 'completed' as const,
        },
      ],
    },
    standings: {
      season: 2026,
      asOfRound: 1,
      asOfRace: 'Australian Grand Prix',
      lastUpdated: '2026-03-08',
      remainingRaces: 0,
      drivers: [
        { position: 1, driverNumber: 3, code: 'VER', name: 'Max Verstappen', nationality: 'Dutch', team: 'Red Bull Racing', points: 25, wins: 1, podiums: 1, gap: 0 },
        { position: 2, driverNumber: 6, code: 'HAD', name: 'Isack Hadjar', nationality: 'French', team: 'Red Bull Racing', points: 18, wins: 0, podiums: 1, gap: 7 },
      ],
      constructors: [
        {
          position: 1,
          name: 'Oracle Red Bull Racing',
          shortName: 'Red Bull Racing',
          carName: 'RB22',
          engine: 'RBPT-02',
          powerUnit: 'Red Bull Powertrains (Ford)',
          drivers: ['Max Verstappen', 'Isack Hadjar'],
          points: 43,
          wins: 1,
          podiums: 2,
          gap: 0,
          updates: ['Front wing update'],
        },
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
          circuit: 'Albert Park',
          results: [
            { pos: 1, driver: 'Max Verstappen', code: 'VER', team: 'Red Bull Racing', points: 25, status: 'Finished' },
            { pos: 2, driver: 'Isack Hadjar', code: 'HAD', team: 'Red Bull Racing', points: 18, status: 'Finished' },
          ],
        },
      },
    },
    fastestLaps: {
      season: 2026,
      source: 'test',
      asOfDate: '2026-03-08',
      races: [
        {
          round: 1,
          grand_prix: 'Australian Grand Prix',
          circuit: 'albert_park',
          date: '2026-03-08',
          driver_name: 'Max Verstappen',
          driver_code: 'VER',
          team: 'Red Bull Racing',
          lap_number: 42,
          lap_time: 81.2,
          s1: null,
          s2: null,
          s3: null,
          source: 'test',
          verified: true,
        },
      ],
      needs_review: [],
    },
  },
];

describe('DriverProfile page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseAllSeasonProfilesData.mockReturnValue({
      bundles: sampleBundles,
      qualifyingBySeason: new Map(),
      isLoading: false,
      isInitialLoading: false,
      allFailed: false,
      refetch: vi.fn(),
    });
  });

  it('renders driver identity, stats, coverage note, progression chart, and race links', () => {
    render(
      <MemoryRouter initialEntries={['/drivers/ver']}>
        <Routes>
          <Route path="/drivers/:driverId" element={<DriverProfile />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Max Verstappen' })).toBeInTheDocument();
    expect(screen.getByText(/cover the seasons available in this dashboard \(2021–2026\)/i)).toBeInTheDocument();
    expect(screen.getByTestId('mock-points-chart')).toHaveTextContent('Max Verstappen');
    expect(screen.getByRole('link', { name: /australian grand prix/i })).toHaveAttribute('href', '/grand-prix/1');
    expect(screen.getByRole('link', { name: /compare max verstappen head-to-head/i })).toHaveAttribute(
      'href',
      '/standings?season=2026&tab=comparison&d1=VER&d2=HAD',
    );
  });

  it('shows empty state when driver is not found', () => {
    render(
      <MemoryRouter initialEntries={['/drivers/unknown']}>
        <Routes>
          <Route path="/drivers/:driverId" element={<DriverProfile />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText(/driver not found/i)).toBeInTheDocument();
  });
});

describe('TeamProfile page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseAllSeasonProfilesData.mockReturnValue({
      bundles: sampleBundles,
      qualifyingBySeason: new Map(),
      isLoading: false,
      isInitialLoading: false,
      allFailed: false,
      refetch: vi.fn(),
    });
  });

  it('renders team identity, current drivers, stats, chart, technical updates, and links', () => {
    render(
      <MemoryRouter initialEntries={['/teams/red_bull']}>
        <Routes>
          <Route path="/teams/:teamId" element={<TeamProfile />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Oracle Red Bull Racing' })).toBeInTheDocument();
    expect(screen.getByText(/cover the seasons available in this dashboard \(2021–2026\)/i)).toBeInTheDocument();
    expect(screen.getByTestId('mock-points-chart')).toHaveTextContent('Red Bull Racing');
    expect(screen.getByText('Front wing update')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /australian grand prix/i })).toHaveAttribute('href', '/grand-prix/1');
    expect(screen.getAllByRole('link', { name: /max verstappen/i })[0]).toHaveAttribute('href', '/drivers/ver');
    expect(screen.getByRole('region', { name: /Red Bull Racing team legend/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /View all 11 team legends/i })).toHaveAttribute('href', '/teams/legends');
  });

  it('shows empty state when team is not found', () => {
    render(
      <MemoryRouter initialEntries={['/teams/does_not_exist']}>
        <Routes>
          <Route path="/teams/:teamId" element={<TeamProfile />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText(/team not found/i)).toBeInTheDocument();
  });
});
