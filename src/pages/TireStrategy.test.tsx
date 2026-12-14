// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { TireStrategy } from './TireStrategy';
import { useAppStore } from '@/hooks/useAppStore';

const mockFetchMeetings = vi.fn();
const mockFetchCalendarRaces = vi.fn();
const mockFetchSessions = vi.fn();
const mockFetchDrivers = vi.fn();
const mockFetchStints = vi.fn();
const mockFetchJolpicaPitStops = vi.fn();

vi.mock('@/lib/tyreStrategyApi', async () => {
  const actual = await vi.importActual<typeof import('@/lib/tyreStrategyApi')>('@/lib/tyreStrategyApi');
  return {
    ...actual,
    fetchMeetings: (...args: unknown[]) => mockFetchMeetings(...args),
    fetchCalendarRaces: (...args: unknown[]) => mockFetchCalendarRaces(...args),
    fetchSessions: (...args: unknown[]) => mockFetchSessions(...args),
    fetchDrivers: (...args: unknown[]) => mockFetchDrivers(...args),
    fetchStints: (...args: unknown[]) => mockFetchStints(...args),
    fetchJolpicaPitStops: (...args: unknown[]) => mockFetchJolpicaPitStops(...args),
  };
});

function renderTireStrategy(route = '/tyres') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[route]}>
        <TireStrategy />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('TireStrategy page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({ selectedSeason: 2026 });
    mockFetchCalendarRaces.mockResolvedValue([
      { round: 1, name: 'Australian Grand Prix', circuit: 'Albert Park', country: 'Australia', date: '2026-03-08' },
    ]);
    mockFetchMeetings.mockResolvedValue({
      openF1LiveLocked: false,
      meetings: [
        {
          meeting_key: 1001,
          meeting_name: 'Australian Grand Prix',
          meeting_official_name: 'Formula 1 Australian Grand Prix 2026',
          location: 'Melbourne',
          country_name: 'Australia',
          country_code: 'AUS',
          circuit_short_name: 'Melbourne',
          date_start: '2026-03-06T00:00:00Z',
        },
      ],
    });
    mockFetchSessions.mockResolvedValue([
      {
        session_key: 2001,
        meeting_key: 1001,
        session_name: 'Race',
        session_type: 'Race',
        date_start: '2026-03-08T04:00:00Z',
        date_end: '2026-03-08T06:00:00Z',
      },
    ]);
    mockFetchDrivers.mockResolvedValue([
      {
        driver_number: 4,
        broadcast_name: 'L NORRIS',
        full_name: 'Lando Norris',
        first_name: 'Lando',
        last_name: 'Norris',
        name_acronym: 'NOR',
        team_name: 'McLaren',
        team_colour: 'FF8000',
        country_code: 'GBR',
      },
      {
        driver_number: 1,
        broadcast_name: 'M VERSTAPPEN',
        full_name: 'Max Verstappen',
        first_name: 'Max',
        last_name: 'Verstappen',
        name_acronym: 'VER',
        team_name: 'Red Bull Racing',
        team_colour: '3671C6',
        country_code: 'NED',
      },
    ]);
    mockFetchStints.mockResolvedValue([
      { driver_number: 4, stint_number: 1, lap_start: 1, lap_end: 24, compound: 'MEDIUM', tyre_age_at_start: 0 },
      { driver_number: 4, stint_number: 2, lap_start: 25, lap_end: 58, compound: 'HARD', tyre_age_at_start: 1 },
      { driver_number: 1, stint_number: 1, lap_start: 1, lap_end: 20, compound: 'SOFT', tyre_age_at_start: 0 },
    ]);
    mockFetchJolpicaPitStops.mockResolvedValue([]);
  });

  it('renders stint timeline, compound summary, and driver search filter', async () => {
    renderTireStrategy();

    expect((await screen.findAllByText(/Lando Norris/i, {}, { timeout: 5000 })).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Max Verstappen/i).length).toBeGreaterThan(0);

    const search = screen.getByPlaceholderText(/search driver or team/i);
    fireEvent.change(search, { target: { value: 'Verstappen' } });
    expect(screen.getAllByText(/Max Verstappen/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Lando Norris/i)).not.toBeInTheDocument();
  });

  it('inspects a specific stint when its timeline bar is clicked', async () => {
    renderTireStrategy();

    const verStintBtns = await screen.findAllByRole('button', {
      name: /Max Verstappen Stint 1: Soft, laps 1 to 20/i,
    });
    expect(verStintBtns.length).toBeGreaterThan(0);
    fireEvent.click(verStintBtns[0]);

    expect(await screen.findByText(/Compound code/i)).toBeInTheDocument();
    expect(screen.getAllByText('SOFT').length).toBeGreaterThan(0);
  });

  it('renders error state when meetings fail to load', async () => {
    mockFetchMeetings.mockRejectedValue(new Error('OpenF1 down'));
    renderTireStrategy();
    expect(await screen.findByText(/could not load tyre data/i)).toBeInTheDocument();
  });

  it('renders retryable pit-stop error state when pit stops fail to load', async () => {
    mockFetchSessions.mockResolvedValue([]);
    mockFetchJolpicaPitStops.mockRejectedValue(new Error('Unexpected non-JSON pit stop response'));
    renderTireStrategy();
    expect(await screen.findByText(/could not load pit-stop timing/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
  });
});
