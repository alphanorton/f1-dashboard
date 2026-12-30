// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RaceWeekendHub } from './RaceWeekendHub';
import type { GrandPrixCalendar, RaceResults } from '@/models/grandPrix';

const calendar: GrandPrixCalendar = {
  season: 2026,
  source: 'test',
  asOfDate: '2026-01-01',
  totalRounds: 2,
  races: [
    {
      round: 1,
      name: 'Australian Grand Prix',
      circuit: 'Albert Park Circuit',
      locality: 'Melbourne',
      country: 'Australia',
      flag: '🇦🇺',
      date: '2099-03-08',
      weekendDates: '06 - 08 Mar',
      isSprint: false,
      status: 'next',
    },
    {
      round: 2,
      name: 'Chinese Grand Prix',
      circuit: 'Shanghai International Circuit',
      locality: 'Shanghai',
      country: 'China',
      flag: '🇨🇳',
      date: '2099-03-15',
      weekendDates: '13 - 15 Mar',
      isSprint: true,
      status: 'upcoming',
    },
  ],
};

const emptyResults: RaceResults = {
  season: 2026,
  asOfRound: 0,
  asOfDate: '2026-01-01',
  source: 'test',
  pointsSystem: '25-18-15-12-10-8-6-4-2-1',
  races: {},
};

vi.mock('@/services/f1DataService', () => ({
  getGrandPrixCalendar: vi.fn(async () => calendar),
  getRaceResults: vi.fn(async () => emptyResults),
}));
vi.mock('@/lib/seasonData', async () => {
  const actual = await vi.importActual<typeof import('@/lib/seasonData')>('@/lib/seasonData');
  return {
    ...actual,
    getSeasonBundle: vi.fn(async () => ({
      season: 2026,
      fastestLaps: { season: 2026, source: 'test', asOfDate: '', races: [], needs_review: [] },
    })),
  };
});
vi.mock('@/lib/jolpicaClient', () => ({
  fetchJolpicaJson: vi.fn(async (endpoint: string) => {
    if (endpoint.includes('qualifying.json')) {
      return { MRData: { RaceTable: { Races: [] } } };
    }
    return {
      MRData: {
        RaceTable: {
          Races: [
            {
              season: '2026',
              round: '1',
              raceName: 'Australian Grand Prix',
              Circuit: {
                circuitId: 'albert_park',
                circuitName: 'Albert Park Circuit',
                Location: { lat: '-37.8497', long: '144.968', locality: 'Melbourne', country: 'Australia' },
              },
              date: '2099-03-08',
              time: '04:00:00Z',
              FirstPractice: { date: '2099-03-06', time: '01:30:00Z' },
              SecondPractice: { date: '2099-03-06', time: '05:00:00Z' },
              ThirdPractice: { date: '2099-03-07', time: '01:30:00Z' },
              Qualifying: { date: '2099-03-07', time: '05:00:00Z' },
            },
          ],
        },
      },
    };
  }),
}));
vi.mock('@/lib/snapshotQualifying', () => ({
  loadSnapshotQualifying: vi.fn(async () => null),
}));
vi.mock('@/hooks/useCachedData', () => ({
  fetchStaticJson: vi.fn(async () => ({ locations: [] })),
}));
vi.mock('@/components/track/TrackLoop', () => ({ TrackLoop: () => <div data-testid="track-loop" /> }));
vi.mock('@/components/track/TrackWeatherWidget', () => ({
  TrackWeatherWidget: ({ circuitName }: { circuitName: string }) => (
    <div data-testid="weather-widget">{circuitName} weather</div>
  ),
}));

function renderHub(initialEntry: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/grand-prix/:round" element={<RaceWeekendHub />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('RaceWeekendHub page', () => {
  it('renders schedule, circuit info, weather, empty result states, and related links', async () => {
    renderHub('/grand-prix/1');

    expect(await screen.findByRole('heading', { name: /australian grand prix/i })).toBeTruthy();
    expect(screen.getAllByText(/Australia\/Melbourne/i).length).toBeGreaterThan(0);
    expect(await screen.findByText(/Next: Practice 1/i)).toBeTruthy();
    expect(screen.getByTestId('weather-widget')).toBeTruthy();
    expect(screen.getByTestId('track-loop')).toBeTruthy();
    expect(screen.getByText('5.278 km')).toBeTruthy();
    expect(screen.getByText('58')).toBeTruthy();
    expect(screen.getByText(/1:19\.813/i)).toBeTruthy();

    // Empty states across result tabs before sessions run.
    expect(screen.getByText(/race classification pending/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /qualifying/i }));
    expect(await screen.findByText(/qualifying results not available yet/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /fastest lap/i }));
    expect(screen.getByText(/fastest lap not recorded yet/i)).toBeTruthy();

    // Related tool links and calendar actions.
    expect(screen.getByRole('link', { name: /tyre strategy/i }).getAttribute('href')).toBe('/tyres?round=1');
    expect(screen.getByRole('link', { name: /lap telemetry/i }).getAttribute('href')).toBe('/telemetry');
    expect(screen.getByRole('link', { name: /add australian grand prix to google calendar/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /download australian grand prix weekend schedule/i })).toBeTruthy();
    // The merged race report's share link lives on the hub now; the old
    // self-linking Race Report card is gone.
    expect(screen.getByRole('button', { name: /copy share link/i })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /race report/i })).toBeNull();
  });

  it('shows a not-found state for an invalid round number', async () => {
    renderHub('/grand-prix/99');
    expect(await screen.findByText(/grand prix not found/i)).toBeTruthy();
    expect(screen.getByRole('link', { name: /back to 2026 calendar/i })).toBeTruthy();
  });
});
