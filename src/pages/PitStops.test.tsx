// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { PitStops } from './PitStops';
import { useAppStore } from '@/hooks/useAppStore';

const mockUseSeasonBundle = vi.fn();
const mockFetchRacePitStopDataset = vi.fn();
const mockFetchJolpicaLapPositions = vi.fn();
const mockLoadSeasonPitStopDatasets = vi.fn();

vi.mock('@/lib/seasonData', async () => {
  const actual = await vi.importActual<typeof import('@/lib/seasonData')>('@/lib/seasonData');
  return {
    ...actual,
    useSeasonBundle: (...args: unknown[]) => mockUseSeasonBundle(...args),
  };
});

vi.mock('@/lib/pitStops', async () => {
  const actual = await vi.importActual<typeof import('@/lib/pitStops')>('@/lib/pitStops');
  return {
    ...actual,
    fetchRacePitStopDataset: (...args: unknown[]) => mockFetchRacePitStopDataset(...args),
    fetchJolpicaLapPositions: (...args: unknown[]) => mockFetchJolpicaLapPositions(...args),
    loadSeasonPitStopDatasets: (...args: unknown[]) => mockLoadSeasonPitStopDatasets(...args),
  };
});

vi.mock('recharts', async () => {
  const actual = await vi.importActual<typeof import('recharts')>('recharts');
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
      <div style={{ width: 640, height: 280 }}>{children}</div>
    ),
  };
});

const sampleBundle = {
  calendar: {
    season: 2026,
    races: [
      {
        round: 1,
        officialRound: 1,
        name: 'Australian Grand Prix',
        circuit: 'Albert Park',
        locality: 'Melbourne',
        country: 'Australia',
        date: '2026-03-08',
        weekendDates: 'Mar 6–8',
        isSprint: false,
        status: 'completed',
      },
    ],
  },
  results: {
    races: {
      '1': {
        round: 1,
        results: [
          { pos: 1, driver: 'Max Verstappen', code: 'VER', team: 'Red Bull Racing', points: 25, status: 'Finished' },
          { pos: 2, driver: 'Lando Norris', code: 'NOR', team: 'McLaren', points: 18, status: 'Finished' },
        ],
      },
    },
  },
};

function renderPage(initialEntry = '/pit-stops?round=1') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <PitStops />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('PitStops page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({ selectedSeason: 2026 });
    mockFetchJolpicaLapPositions.mockResolvedValue(null);
    mockLoadSeasonPitStopDatasets.mockResolvedValue({ datasets: [], failed: [] });
    mockUseSeasonBundle.mockReturnValue({
      data: sampleBundle,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
  });

  it('renders fastest stops, profile links, outlier toggle, and derived impact tab', async () => {
    mockFetchRacePitStopDataset.mockResolvedValue({
      meta: { round: 1, officialRound: 1, raceName: 'Australian Grand Prix', circuit: 'Albert Park' },
      summaries: [
        {
          driverId: 'verstappen',
          name: 'Max Verstappen',
          code: 'VER',
          team: 'Red Bull Racing',
          position: 1,
          totalLaps: 58,
          stops: [{ stop: 1, lap: 20, durationSec: 21.5, durationRaw: '21.500', time: '15:30:00' }],
          stints: [],
        },
        {
          driverId: 'norris',
          name: 'Lando Norris',
          code: 'NOR',
          team: 'McLaren',
          position: 2,
          totalLaps: 58,
          stops: [{ stop: 1, lap: 21, durationSec: 75.2, durationRaw: '1:15.200', time: '15:32:00' }],
          stints: [],
        },
      ],
      stops: [
        {
          driverId: 'verstappen',
          driverName: 'Max Verstappen',
          code: 'VER',
          team: 'Red Bull Racing',
          position: 1,
          stop: 1,
          lap: 20,
          durationSec: 21.5,
          durationRaw: '21.500',
          time: '15:30:00',
          isOutlier: false,
          round: 1,
          officialRound: 1,
          raceName: 'Australian Grand Prix',
        },
        {
          driverId: 'norris',
          driverName: 'Lando Norris',
          code: 'NOR',
          team: 'McLaren',
          position: 2,
          stop: 1,
          lap: 21,
          durationSec: 75.2,
          durationRaw: '1:15.200',
          time: '15:32:00',
          isOutlier: true,
          round: 1,
          officialRound: 1,
          raceName: 'Australian Grand Prix',
        },
      ],
      lapPositions: {
        19: { verstappen: 3 },
        22: { verstappen: 1 },
      },
    });

    renderPage();

    await waitFor(() => {
      expect(screen.getAllByText('21.500s').length).toBeGreaterThanOrEqual(1);
    });

    expect(screen.getByRole('link', { name: 'Max Verstappen' })).toHaveAttribute('href', '/drivers/ver');
    expect(screen.getByRole('link', { name: 'Red Bull Racing' })).toHaveAttribute('href', '/teams/red_bull');
    expect(screen.getByText(/pit-lane transit time/i)).toBeInTheDocument();

    // Outlier hidden by default in fastest stops table, shown when checked
    expect(screen.queryByText('1:15.200')).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/show outliers/i));
    expect(screen.getByText('1:15.200')).toBeInTheDocument();

    // Position Impact tab clearly labels derived/estimated metrics
    fireEvent.click(screen.getByRole('tab', { name: /position impact/i }));
    expect(screen.getByText(/derived \/ estimated metric/i)).toBeInTheDocument();
    expect(screen.getByText('+2')).toBeInTheDocument();

    // Share Card dialog trigger opens accessible dialog
    fireEvent.click(screen.getByRole('button', { name: /share pit-stop analysis summary card/i }));
    expect(screen.getByRole('dialog', { name: /australian grand prix pit stops/i })).toBeInTheDocument();
  });

  it('shows empty state when race has no pit-stop records', async () => {
    mockFetchRacePitStopDataset.mockResolvedValue({
      meta: { round: 1, officialRound: 1, raceName: 'Australian Grand Prix' },
      summaries: [],
      stops: [],
      lapPositions: null,
    });

    renderPage();

    await waitFor(() => {
      expect(screen.getByText(/no pit-stop records published yet/i)).toBeInTheDocument();
    });
  });

  it('shows error state and retries when fetch fails', async () => {
    mockFetchRacePitStopDataset.mockRejectedValue(new Error('Network offline'));

    renderPage();

    await waitFor(() => {
      expect(screen.getByText(/pit-stop data unavailable/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/network offline/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /try again|retry/i })).toBeInTheDocument();
  });

  it('renders three pit-wall KPI cards, horizontal bar ranking, stint timeline strip, and green/yellow gap column', async () => {
    mockFetchRacePitStopDataset.mockResolvedValue({
      meta: { round: 1, officialRound: 1, raceName: 'Australian Grand Prix', circuit: 'Albert Park' },
      summaries: [
        {
          driverId: 'verstappen',
          name: 'Max Verstappen',
          code: 'VER',
          team: 'Red Bull Racing',
          position: 1,
          totalLaps: 58,
          stops: [{ stop: 1, lap: 20, durationSec: 21.5, durationRaw: '21.500', time: '15:30:00' }],
          stints: [
            { stintNumber: 1, lapStart: 1, lapEnd: 20, laps: 20, pitLapAfter: 20, pitDurationRaw: '21.500' },
            { stintNumber: 2, lapStart: 21, lapEnd: 58, laps: 38, pitLapAfter: null, pitDurationRaw: null },
          ],
        },
        {
          driverId: 'norris',
          name: 'Lando Norris',
          code: 'NOR',
          team: 'McLaren',
          position: 2,
          totalLaps: 58,
          stops: [{ stop: 1, lap: 22, durationSec: 22.9, durationRaw: '22.900', time: '15:33:00' }],
          stints: [
            { stintNumber: 1, lapStart: 1, lapEnd: 22, laps: 22, pitLapAfter: 22, pitDurationRaw: '22.900' },
            { stintNumber: 2, lapStart: 23, lapEnd: 58, laps: 36, pitLapAfter: null, pitDurationRaw: null },
          ],
        },
      ],
      stops: [
        {
          driverId: 'verstappen',
          driverName: 'Max Verstappen',
          code: 'VER',
          team: 'Red Bull Racing',
          position: 1,
          stop: 1,
          lap: 20,
          durationSec: 21.5,
          durationRaw: '21.500',
          time: '15:30:00',
          isOutlier: false,
          round: 1,
          officialRound: 1,
          raceName: 'Australian Grand Prix',
        },
        {
          driverId: 'norris',
          driverName: 'Lando Norris',
          code: 'NOR',
          team: 'McLaren',
          position: 2,
          stop: 1,
          lap: 22,
          durationSec: 22.9,
          durationRaw: '22.900',
          time: '15:33:00',
          isOutlier: false,
          round: 1,
          officialRound: 1,
          raceName: 'Australian Grand Prix',
        },
      ],
      lapPositions: null,
    });

    renderPage();

    await waitFor(() => {
      expect(screen.getByText('Fastest Stop')).toBeInTheDocument();
    });
    expect(screen.getByText('Best Team Average')).toBeInTheDocument();
    expect(screen.getByText('Most Time Lost')).toBeInTheDocument();

    // Horizontal bar ranking + gap column (+1.400s yellow relative to 21.500s fastest)
    const barRanking = screen.getByRole('region', { name: /fastest pit stops horizontal bar ranking/i });
    expect(barRanking).toBeInTheDocument();
    expect(barRanking).toHaveTextContent('Red Bull Racing');
    expect(barRanking).toHaveTextContent('McLaren');
    expect(screen.getAllByText('FASTEST').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('+1.400s').length).toBeGreaterThanOrEqual(1);

    // Per-driver stint timeline strip omits S/M/H/I/W badges when Jolpica omits compounds
    const stintSection = screen.getByRole('region', { name: /per-driver stint timeline strip/i });
    expect(stintSection).toBeInTheDocument();
    expect(stintSection).toHaveTextContent('Stint (compound unlisted)');
    expect(stintSection).toHaveTextContent('S1 · 20L');
    expect(stintSection).toHaveTextContent('L20');
    expect(stintSection).toHaveTextContent('L22');
    expect(stintSection).not.toHaveTextContent('SOFT');
  });
  it('auto-loads season overview from the bundle and shows partial results with a coverage notice', async () => {
    mockUseSeasonBundle.mockReturnValue({
      data: {
        ...sampleBundle,
        calendar: {
          season: 2026,
          races: [
            sampleBundle.calendar.races[0],
            {
              round: 2,
              officialRound: 2,
              name: 'Chinese Grand Prix',
              circuit: 'Shanghai International Circuit',
              locality: 'Shanghai',
              country: 'China',
              date: '2026-03-15',
              weekendDates: 'Mar 13–15',
              isSprint: true,
              status: 'completed',
            },
          ],
        },
      },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    const bundledDataset = {
      meta: { round: 1, officialRound: 1, raceName: 'Australian Grand Prix' },
      summaries: [
        {
          driverId: 'verstappen',
          name: 'Max Verstappen',
          code: 'VER',
          team: 'Red Bull Racing',
          position: 1,
          totalLaps: 58,
          stops: [{ stop: 1, lap: 20, durationSec: 21.5, durationRaw: '21.500', time: '15:30:00' }],
          stints: [],
        },
      ],
      stops: [
        {
          driverId: 'verstappen',
          driverName: 'Max Verstappen',
          code: 'VER',
          team: 'Red Bull Racing',
          position: 1,
          stop: 1,
          lap: 20,
          durationSec: 21.5,
          durationRaw: '21.500',
          time: '15:30:00',
          isOutlier: false,
          round: 1,
          officialRound: 1,
          raceName: 'Australian Grand Prix',
        },
      ],
      lapPositions: null,
      source: 'bundled',
    };
    const failed = [{ round: 2, raceName: 'Chinese Grand Prix', message: 'rate limited' }];
    mockLoadSeasonPitStopDatasets.mockImplementation(
      async (_season: number, _metas: unknown, options: { onProgress?: (p: unknown) => void }) => {
        options.onProgress?.({ loaded: 2, total: 2, datasets: [bundledDataset], failed });
        return { datasets: [bundledDataset], failed };
      },
    );
    mockFetchRacePitStopDataset.mockResolvedValue(bundledDataset);

    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /season overview/i }));

    await waitFor(() => {
      expect(screen.getByText(/coverage notice: 1 round could not be loaded \(R2\)/i)).toBeInTheDocument();
    });
    expect(mockLoadSeasonPitStopDatasets).toHaveBeenCalledWith(
      2026,
      expect.arrayContaining([expect.objectContaining({ round: 1 }), expect.objectContaining({ round: 2 })]),
      expect.objectContaining({ concurrency: 4, forceApi: false }),
    );
    expect(screen.getAllByText('21.500s').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/1 of 1 loaded rounds came from the bundled snapshot/i)).toBeInTheDocument();
  });

  it('keeps bundled data on screen when an API refresh fails', async () => {
    const bundledDataset = {
      meta: { round: 1, officialRound: 1, raceName: 'Australian Grand Prix' },
      summaries: [
        {
          driverId: 'verstappen',
          name: 'Max Verstappen',
          code: 'VER',
          team: 'Red Bull Racing',
          position: 1,
          totalLaps: 58,
          stops: [{ stop: 1, lap: 20, durationSec: 21.5, durationRaw: '21.500', time: '15:30:00' }],
          stints: [],
        },
      ],
      stops: [
        {
          driverId: 'verstappen',
          driverName: 'Max Verstappen',
          code: 'VER',
          team: 'Red Bull Racing',
          position: 1,
          stop: 1,
          lap: 20,
          durationSec: 21.5,
          durationRaw: '21.500',
          time: '15:30:00',
          isOutlier: false,
          round: 1,
          officialRound: 1,
          raceName: 'Australian Grand Prix',
        },
      ],
      lapPositions: null,
      source: 'bundled',
      snapshotGeneratedAt: '2026-12-28T00:00:00.000Z',
    };
    mockFetchRacePitStopDataset.mockImplementation(
      async (_season: number, _meta: unknown, options?: { forceApi?: boolean }) => {
        if (options?.forceApi) throw new Error('rate limited');
        return bundledDataset;
      },
    );

    renderPage();

    await waitFor(() => {
      expect(screen.getByText(/showing the bundled snapshot \(generated 2026-12-28\)/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /refresh pit stops from the jolpica api/i }));

    await waitFor(() => {
      expect(screen.getByText(/could not refresh from the jolpica api \(rate limited\)/i)).toBeInTheDocument();
    });
    expect(screen.getAllByText('21.500s').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/pit-stop data unavailable/i)).not.toBeInTheDocument();
  });

});

