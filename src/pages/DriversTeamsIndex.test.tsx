// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { DriversIndex, TeamsIndex } from './DriversTeamsIndex';

const mockUseSeasonBundle = vi.fn();

vi.mock('@/lib/seasonData', async () => {
  const actual = await vi.importActual<typeof import('@/lib/seasonData')>('@/lib/seasonData');
  return {
    ...actual,
    useSeasonBundle: (...args: unknown[]) => mockUseSeasonBundle(...args),
  };
});

const bundle = {
  season: 2026,
  standings: {
    drivers: [
      { position: 2, driverNumber: 3, code: 'VER', name: 'Max Verstappen', nationality: 'Netherlands', team: 'Red Bull Racing', points: 341, wins: 5, podiums: 14, gap: 101 },
      { position: 1, driverNumber: 12, code: 'ANT', name: 'Kimi Antonelli', nationality: 'Italy', team: 'Mercedes', points: 442, wins: 10, podiums: 18, gap: 0 },
    ],
    constructors: [
      { position: 2, name: 'Scuderia Ferrari HP', shortName: 'Ferrari', carName: 'SF-26', engine: null, powerUnit: 'Ferrari', drivers: ['Lewis Hamilton', 'Charles Leclerc'], points: 545, wins: 2, podiums: 13, gap: 191, updates: [] },
      { position: 1, name: 'Mercedes-AMG Petronas F1 Team', shortName: 'Mercedes', carName: 'W17 E Performance', engine: null, powerUnit: 'Mercedes', drivers: ['Kimi Antonelli', 'George Russell'], points: 736, wins: 13, podiums: 27, gap: 0, updates: [] },
    ],
  },
};

describe('DriversIndex / TeamsIndex', () => {
  beforeEach(() => {
    mockUseSeasonBundle.mockReset();
  });

  it('lists current-season drivers in championship order linking to profiles with stats', () => {
    mockUseSeasonBundle.mockReturnValue({ data: bundle, isLoading: false, isError: false, refetch: vi.fn() });
    render(
      <MemoryRouter initialEntries={['/drivers']}>
        <DriversIndex />
      </MemoryRouter>,
    );
    expect(mockUseSeasonBundle).toHaveBeenCalledWith(2026);
    expect(screen.getByRole('heading', { name: /2026 Formula 1 Drivers/i })).toBeInTheDocument();
    const ant = screen.getByRole('link', { name: /Kimi Antonelli driver profile/i });
    const ver = screen.getByRole('link', { name: /Max Verstappen driver profile/i });
    expect(ant).toHaveAttribute('href', '/drivers/ant');
    expect(ver).toHaveAttribute('href', '/drivers/ver');
    // Championship order, not bundle order.
    expect(ant.compareDocumentPosition(ver) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText('442')).toBeInTheDocument();
    expect(screen.getByText(/Red Bull Racing/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /2026 teams/i })).toHaveAttribute('href', '/teams');
  });

  it('lists current-season teams in championship order linking to profiles with stats', () => {
    mockUseSeasonBundle.mockReturnValue({ data: bundle, isLoading: false, isError: false, refetch: vi.fn() });
    render(
      <MemoryRouter initialEntries={['/teams']}>
        <TeamsIndex />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: /2026 Formula 1 Teams/i })).toBeInTheDocument();
    const mercedes = screen.getByRole('link', { name: /Mercedes team profile/i });
    const ferrari = screen.getByRole('link', { name: /Ferrari team profile/i });
    expect(mercedes).toHaveAttribute('href', '/teams/mercedes');
    expect(ferrari).toHaveAttribute('href', '/teams/ferrari');
    expect(mercedes.compareDocumentPosition(ferrari) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText('736')).toBeInTheDocument();
    expect(screen.getByText(/Kimi Antonelli · George Russell/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /2026 drivers/i })).toHaveAttribute('href', '/drivers');
    expect(screen.getByRole('link', { name: /Team Legends Archive/i })).toHaveAttribute('href', '/teams/legends');
  });

  it('shows loading, error and empty states', () => {
    mockUseSeasonBundle.mockReturnValue({ data: undefined, isLoading: true, isError: false, refetch: vi.fn() });
    const { unmount } = render(
      <MemoryRouter>
        <DriversIndex />
      </MemoryRouter>,
    );
    expect(screen.getByLabelText(/Loading drivers/i)).toBeInTheDocument();
    unmount();

    mockUseSeasonBundle.mockReturnValue({ data: undefined, isLoading: false, isError: true, refetch: vi.fn() });
    const second = render(
      <MemoryRouter>
        <TeamsIndex />
      </MemoryRouter>,
    );
    expect(screen.getByText(/Could not load teams/i)).toBeInTheDocument();
    second.unmount();

    mockUseSeasonBundle.mockReturnValue({
      data: { season: 2026, standings: { drivers: [], constructors: [] } },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    render(
      <MemoryRouter>
        <DriversIndex />
      </MemoryRouter>,
    );
    expect(screen.getByText(/No drivers available/i)).toBeInTheDocument();
  });
});
