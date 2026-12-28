// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { FastestLaps } from './FastestLaps';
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

vi.mock('@/components/charts/FastestLapsBreakdown', () => ({
  FastestLapsBreakdown: ({ season }: { season: number }) => (
    <div data-testid="fastest-laps-breakdown">{season} Breakdown</div>
  ),
}));

const sampleBundle = {
  season: 2026,
  fastestLaps: {
    season: 2026,
    source: 'test',
    asOfDate: '2026-04-01',
    needs_review: [],
    races: [
      {
        round: 1,
        grand_prix: 'Australian Grand Prix',
        circuit: 'albert_park',
        date: '2026-03-08',
        driver_name: 'Lando Norris',
        driver_code: 'NOR',
        team: 'McLaren',
        lap_number: 52,
        lap_time: 80.5,
        average_speed_kph: 236.1,
        s1: 27.1,
        s2: 22.4,
        s3: 31.0,
        source: 'openf1',
        verified: true,
      },
      {
        round: 2,
        grand_prix: 'Japanese Grand Prix',
        circuit: 'suzuka',
        date: '2026-03-29',
        driver_name: 'Max Verstappen',
        driver_code: 'VER',
        team: 'Red Bull Racing',
        lap_number: 44,
        lap_time: 91.2,
        average_speed_kph: null,
        s1: null,
        s2: null,
        s3: null,
        source: 'jolpica',
        verified: true,
      },
    ],
  },
};

describe('FastestLaps page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({ selectedSeason: 2026 });
    mockUseCachedData.mockReturnValue({
      data: {
        circuits: [
          { id: 'albert_park', name: 'Albert Park', length: 5.278, laps: 58, lapRecord: '1:19.813 (Charles Leclerc, 2024)' },
          { id: 'suzuka', name: 'Suzuka', length: 5.807, laps: 53, lapRecord: '1:30.983 (Lewis Hamilton, 2019)' },
        ],
      },
      loading: false,
      error: null,
      refetch: vi.fn(),
    });
  });

  it('renders KPI strip, filters races, expands sector details, and loads breakdown tab', async () => {
    mockUseSeasonBundle.mockReturnValue({ data: sampleBundle, isLoading: false, error: null, refetch: vi.fn() });

    render(
      <MemoryRouter>
        <FastestLaps />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: /2026 fastest laps/i })).toBeInTheDocument();
    expect(screen.getByText(/Fastest Lap Leader/i)).toBeInTheDocument();

    const search = screen.getByLabelText(/search fastest laps/i);
    fireEvent.change(search, { target: { value: 'Australian' } });
    expect(screen.queryByText(/Japanese Grand Prix/i)).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: '' } });
    const teamSelect = screen.getByLabelText(/filter by constructor/i);
    fireEvent.change(teamSelect, { target: { value: 'McLaren' } });
    expect(screen.getAllByText(/Australian Grand Prix/i).length).toBeGreaterThan(0);

    // Switch to breakdown tab
    fireEvent.click(screen.getByRole('tab', { name: /driver & team/i }));
    expect(await screen.findByTestId('fastest-laps-breakdown')).toBeInTheDocument();
  });

  it('shows error state and triggers retry', () => {
    const refetch = vi.fn();
    mockUseSeasonBundle.mockReturnValue({ data: undefined, isLoading: false, error: new Error('timeout'), refetch });

    render(
      <MemoryRouter>
        <FastestLaps />
      </MemoryRouter>,
    );

    expect(screen.getByText(/could not load fastest laps/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });
});


describe('FastestLaps ties and sector coverage', () => {
  const race = (round: number, code: string, name: string, sectors: boolean) => ({
    round,
    grand_prix: `Grand Prix ${round}`,
    circuit: 'albert_park',
    date: '2025-03-16',
    driver_name: name,
    driver_code: code,
    team: 'McLaren',
    lap_number: 40,
    lap_time: 80 + round,
    average_speed_kph: 240,
    s1: sectors ? 27 : null,
    s2: sectors ? 22 : null,
    s3: sectors ? 31 : null,
    source: 'test',
    verified: true,
  });

  it('shows both drivers when tied and counts coverage over recorded laps only', () => {
    const races = [
      race(1, 'NOR', 'Lando Norris', true),
      race(2, 'PIA', 'Oscar Piastri', false),
      race(3, 'NOR', 'Lando Norris', false),
      race(4, 'PIA', 'Oscar Piastri', false),
      // Placeholder row with no recorded lap must not inflate the denominator.
      { ...race(5, 'NOR', 'Lando Norris', false), driver_code: null, driver_name: null, lap_time: null },
    ];
    mockUseSeasonBundle.mockReturnValue({
      data: {
        season: 2025,
        fastestLaps: { season: 2025, source: 'test', asOfDate: '', needs_review: [], races },
      },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });

    render(
      <MemoryRouter>
        <FastestLaps />
      </MemoryRouter>,
    );

    expect(screen.getByText(/are tied with 2 fastest laps each/i)).toBeInTheDocument();
    expect(screen.getByText(/fastest lap leaders \(tied\)/i)).toBeInTheDocument();
    expect(screen.getAllByText('Lando Norris').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Oscar Piastri').length).toBeGreaterThan(0);
    // 1 of 4 recorded laps has full sectors (placeholder excluded).
    expect(screen.getByText('1/4')).toBeInTheDocument();
    // View controls exist exactly once (toolbar tabs, no hero duplicates).
    expect(screen.getAllByRole('tab', { name: /race telemetry/i })).toHaveLength(1);
    expect(screen.getAllByRole('tab', { name: /driver & team/i })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /^race telemetry$/i })).toBeNull();
  });

  it('explains zero sector coverage instead of implying missing data', () => {
    mockUseSeasonBundle.mockReturnValue({
      data: {
        season: 2025,
        fastestLaps: {
          season: 2025,
          source: 'Jolpica F1 API (Ergast)',
          asOfDate: '',
          needs_review: [],
          races: [race(1, 'NOR', 'Lando Norris', false), race(2, 'PIA', 'Oscar Piastri', false)],
        },
      },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });

    render(
      <MemoryRouter>
        <FastestLaps />
      </MemoryRouter>,
    );

    expect(screen.getByText('0/2')).toBeInTheDocument();
    expect(screen.getByText(/sector splits are not published in the 2025 source data/i)).toBeInTheDocument();
  });
});
