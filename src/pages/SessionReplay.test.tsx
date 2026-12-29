// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { SessionReplay } from './SessionReplay';
import { useAppStore } from '@/hooks/useAppStore';
import { buildJolpicaLapReplayDataset, buildOpenF1ReplayDataset } from '@/lib/sessionReplay';

const mockUseSeasonBundle = vi.fn();
const mockLoadReplay = vi.fn();

vi.mock('@/lib/seasonData', async () => {
  const actual = await vi.importActual<typeof import('@/lib/seasonData')>('@/lib/seasonData');
  return {
    ...actual,
    useSeasonBundle: (...args: unknown[]) => mockUseSeasonBundle(...args),
  };
});

vi.mock('@/lib/sessionReplay', async () => {
  const actual = await vi.importActual<typeof import('@/lib/sessionReplay')>('@/lib/sessionReplay');
  return {
    ...actual,
    loadSessionReplayDataset: (...args: unknown[]) => mockLoadReplay(...args),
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

function renderReplay(initialEntry = '/replay?round=1') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <SessionReplay />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('SessionReplay page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({ selectedSeason: 2026 });
    mockUseSeasonBundle.mockReturnValue({
      data: sampleBundle,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
  });

  it('renders timestamped OpenF1 replay controls, timing tower, weather, and race control', async () => {
    const dataset = buildOpenF1ReplayDataset({
      season: 2026,
      round: 1,
      raceName: 'Australian Grand Prix',
      sessionName: 'Race',
      drivers: [
        { driver_number: 1, name_acronym: 'VER', full_name: 'Max Verstappen', team_name: 'Red Bull Racing', team_colour: '3671C6' },
        { driver_number: 4, name_acronym: 'NOR', full_name: 'Lando Norris', team_name: 'McLaren', team_colour: 'FF8000' },
      ],
      positions: [
        { driver_number: 1, date: '2026-03-08T04:00:00Z', position: 1 },
        { driver_number: 4, date: '2026-03-08T04:00:00Z', position: 2 },
      ],
      laps: [
        { driver_number: 1, lap_number: 1, date_start: '2026-03-08T04:00:00Z', lap_duration: 85.0 },
      ],
      stints: [
        { driver_number: 1, stint_number: 1, lap_start: 1, lap_end: 20, compound: 'MEDIUM', tyre_age_at_start: 0 },
      ],
      raceControl: [
        { date: '2026-03-08T04:00:10Z', lap_number: 1, flag: 'GREEN', message: 'GREEN LIGHT' },
      ],
      weather: [
        { date: '2026-03-08T04:00:00Z', air_temperature: 21.0, track_temperature: 32.0, humidity: 45, wind_speed: 3.0, rainfall: 0 },
      ],
    });
    mockLoadReplay.mockResolvedValue(dataset);

    renderReplay();

    await waitFor(() => {
      expect(screen.getByText(/timestamped · openf1/i)).toBeInTheDocument();
    });

    expect(screen.getByRole('link', { name: 'VER' })).toHaveAttribute('href', '/drivers/ver');
    expect(screen.getByText(/Air 21.0°C/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /play replay/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '30x' })).toBeInTheDocument();

    // Seek to end and confirm race control message appears
    const slider = screen.getByRole('slider', { name: /seek replay position/i });
    fireEvent.change(slider, { target: { value: '1000' } });
    expect(screen.getByText('GREEN LIGHT')).toBeInTheDocument();

    // Switch playback speed
    fireEvent.click(screen.getByRole('button', { name: '30x' }));
    expect(screen.getByRole('button', { name: '30x' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('labels Jolpica lap-by-lap fallback granularity honestly', async () => {
    const dataset = buildJolpicaLapReplayDataset({
      season: 2026,
      round: 1,
      raceName: 'Australian Grand Prix',
      laps: [
        {
          number: '1',
          Timings: [{ driverId: 'verstappen', position: '1', time: '1:28.000' }],
        },
      ],
      results: [
        { pos: 1, driver: 'Max Verstappen', code: 'VER', team: 'Red Bull Racing', points: 25, status: 'Finished' },
      ],
    });
    mockLoadReplay.mockResolvedValue(dataset);

    renderReplay();

    await waitFor(() => {
      expect(screen.getByText(/lap-by-lap · jolpica/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/race control messages are only available when openf1/i)).toBeInTheDocument();
  });

  it('shows empty state when no replay data exists and error state on failure', async () => {
    mockLoadReplay.mockResolvedValueOnce(null);
    const { unmount } = renderReplay();
    await waitFor(() => {
      expect(screen.getByText(/no replay data for this session/i)).toBeInTheDocument();
    });
    unmount();

    mockLoadReplay.mockRejectedValueOnce(new Error('Upstream offline'));
    renderReplay();
    await waitFor(() => {
      expect(screen.getByText(/replay data unavailable/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/upstream offline/i)).toBeInTheDocument();
  });

  it('renders pit-wall circuit schematic, Circle of Doom, and jumps to next race event', async () => {
    const dataset = buildOpenF1ReplayDataset({
      season: 2026,
      round: 1,
      raceName: 'Australian Grand Prix',
      sessionName: 'Race',
      drivers: [
        { driver_number: 1, name_acronym: 'VER', full_name: 'Max Verstappen', team_name: 'Red Bull Racing', team_colour: '3671C6' },
        { driver_number: 4, name_acronym: 'NOR', full_name: 'Lando Norris', team_name: 'McLaren', team_colour: 'FF8000' },
      ],
      positions: [
        { driver_number: 1, date: '2026-03-08T04:00:00Z', position: 1 },
        { driver_number: 4, date: '2026-03-08T04:00:00Z', position: 2 },
      ],
      intervals: [
        { driver_number: 1, date: '2026-03-08T04:01:04Z', gap_to_leader: 0, interval: 0 },
        { driver_number: 4, date: '2026-03-08T04:01:04Z', gap_to_leader: 4.25, interval: 4.25 },
      ],
      laps: [
        { driver_number: 1, lap_number: 1, date_start: '2026-03-08T04:00:00Z', lap_duration: 60.0, duration_sector_1: 19.1, duration_sector_2: 21.2, duration_sector_3: 19.7 },
        { driver_number: 4, lap_number: 1, date_start: '2026-03-08T04:00:01Z', lap_duration: 64.2, duration_sector_1: 20.4, duration_sector_2: 22.5, duration_sector_3: 21.3 },
      ],
      stints: [],
      raceControl: [
        { date: '2026-03-08T04:01:05Z', lap_number: 2, category: 'SafetyCar', flag: 'YELLOW', message: 'SAFETY CAR DEPLOYED' },
      ],
      weather: [],
    });
    mockLoadReplay.mockResolvedValue(dataset);

    renderReplay();

    await waitFor(() => {
      expect(screen.getByText(/circle of doom/i)).toBeInTheDocument();
    });

    // Honest OpenF1 location disclosure & circuit name
    expect(screen.getByText(/openf1 location data is unavailable/i)).toBeInTheDocument();

    // Event marker track and Jump to Next Event button seek directly to the SC message
    expect(screen.getByLabelText(/replay timeline event markers/i)).toBeInTheDocument();
    const nextBtn = screen.getByRole('button', { name: /jump to next race event/i });
    expect(nextBtn).toBeEnabled();
    fireEvent.click(nextBtn);

    expect(screen.getByText('SAFETY CAR DEPLOYED')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /circular gap wheel/i })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: /^timing tower$/i })).toHaveAttribute('tabindex', '0');
    expect(screen.getByLabelText(/session purple benchmarks so far/i)).toHaveTextContent('19.100');
  });

  it('keeps drivers with missing gap visibly accounted for in Circle of Doom', async () => {
    const dataset = buildOpenF1ReplayDataset({
      season: 2026,
      round: 1,
      raceName: 'Australian Grand Prix',
      sessionName: 'Race',
      drivers: [
        { driver_number: 1, name_acronym: 'VER', full_name: 'Max Verstappen', team_name: 'Red Bull Racing', team_colour: '3671C6' },
        { driver_number: 4, name_acronym: 'NOR', full_name: 'Lando Norris', team_name: 'McLaren', team_colour: 'FF8000' },
      ],
      positions: [
        { driver_number: 1, date: '2026-03-08T04:00:00Z', position: 1 },
        { driver_number: 4, date: '2026-03-08T04:00:00Z', position: 2 },
      ],
      intervals: [
        { driver_number: 1, date: '2026-03-08T04:01:04Z', gap_to_leader: 0, interval: 0 },
      ],
      laps: [
        { driver_number: 1, lap_number: 1, date_start: '2026-03-08T04:00:00Z', lap_duration: 60.0 },
      ],
      stints: [],
      raceControl: [],
      weather: [],
    });
    mockLoadReplay.mockResolvedValue(dataset);

    renderReplay();

    await waitFor(() => {
      expect(screen.getByText(/circle of doom/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByRole('slider', { name: /seek replay position/i }), {
      target: { value: '1000' },
    });

    expect(screen.getByText('1/2 plotted · 1 unplotted')).toBeInTheDocument();
    const unplottedGroup = screen.getByLabelText(/unplotted drivers without numeric gap/i);
    expect(unplottedGroup).toHaveTextContent('NOR');
    expect(unplottedGroup).toHaveTextContent('No gap data');
  });

  it('does not trap page scroll: timing tower pans both axes, inner lists contain overscroll', async () => {
    const dataset = buildOpenF1ReplayDataset({
      season: 2026,
      round: 1,
      raceName: 'Australian Grand Prix',
      sessionName: 'Race',
      drivers: [
        { driver_number: 1, name_acronym: 'VER', full_name: 'Max Verstappen', team_name: 'Red Bull Racing', team_colour: '3671C6' },
      ],
      positions: [{ driver_number: 1, date: '2026-03-08T04:00:00Z', position: 1 }],
      laps: [{ driver_number: 1, lap_number: 1, date_start: '2026-03-08T04:00:00Z', lap_duration: 85.0 }],
      raceControl: [
        { date: '2026-03-08T04:00:10Z', lap_number: 1, flag: 'GREEN', message: 'GREEN LIGHT' },
      ],
    });
    mockLoadReplay.mockResolvedValue(dataset);
    renderReplay();

    const tower = await screen.findByRole('region', { name: /^timing tower$/i });
    // touch-pan-x alone would block vertical touch scrolling over the table.
    expect(tower.className).not.toContain('touch-pan-x');
    expect(tower.className).toContain('[touch-action:pan-x_pan-y]');
    expect(tower.className).toContain('overscroll-x-contain');

    fireEvent.change(screen.getByRole('slider', { name: /seek replay position/i }), {
      target: { value: '1000' },
    });
    const rcItem = await screen.findByText('GREEN LIGHT');
    const rcList = rcItem.closest('ul');
    expect(rcList?.className).toContain('overflow-y-auto');
    expect(rcList?.className).toContain('overscroll-contain');
  });

  it('defaults to the latest completed race with data, stepping back when the newest has none', async () => {
    const twoRaceBundle = {
      ...sampleBundle,
      calendar: {
        season: 2026,
        races: [
          ...sampleBundle.calendar.races,
          {
            round: 2,
            officialRound: 2,
            name: 'Chinese Grand Prix',
            circuit: 'Shanghai International Circuit',
            locality: 'Shanghai',
            country: 'China',
            date: '2026-03-15',
            weekendDates: 'Mar 13–15',
            isSprint: false,
            status: 'completed',
          },
        ],
      },
    };
    mockUseSeasonBundle.mockReturnValue({
      data: twoRaceBundle,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    const dataset = buildJolpicaLapReplayDataset({
      season: 2026,
      round: 1,
      raceName: 'Australian Grand Prix',
      laps: [{ number: '1', Timings: [{ driverId: 'verstappen', position: '1', time: '1:28.000' }] }],
      results: [
        { pos: 1, driver: 'Max Verstappen', code: 'VER', team: 'Red Bull Racing', points: 25, status: 'Finished' },
      ],
    });
    mockLoadReplay.mockImplementation((params: { race: { round: number } }) =>
      Promise.resolve(params.race.round === 2 ? null : dataset),
    );

    renderReplay('/replay'); // no round param: default view

    await waitFor(() => {
      expect(screen.getByText(/no replay data for chinese grand prix yet/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/lap-by-lap · jolpica/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/grand prix/i)).toHaveValue('1');
  });

  it('keeps the mobile tower POS label clear of the team-color inset bar', async () => {
    const dataset = buildOpenF1ReplayDataset({
      season: 2026,
      round: 1,
      raceName: 'Australian Grand Prix',
      sessionName: 'Race',
      drivers: [
        { driver_number: 1, name_acronym: 'VER', full_name: 'Max Verstappen', team_name: 'Red Bull Racing', team_colour: '3671C6' },
      ],
      positions: [{ driver_number: 1, date: '2026-03-08T04:00:00Z', position: 1 }],
      laps: [{ driver_number: 1, lap_number: 1, date_start: '2026-03-08T04:00:00Z', lap_duration: 85.0 }],
    });
    mockLoadReplay.mockResolvedValue(dataset);
    renderReplay();

    const tower = await screen.findByRole('region', { name: /^timing tower$/i });
    const table = tower.querySelector('table');
    expect(table?.className).toContain('responsive-card-table');
    const row = tower.querySelector('tbody > tr.team-row-bar');
    expect(row).not.toBeNull();
    const posCell = row?.querySelector('td[data-label="Pos"]');
    expect(posCell).not.toBeNull();

    const css = readFileSync(path.resolve(process.cwd(), 'src/styles/mobile-accessibility.css'), 'utf8');
    expect(css).toMatch(/\.responsive-card-table\s*>\s*tbody\s*>\s*tr\.team-row-bar\s*\{[\s\S]*?box-shadow:\s*inset 3px 0 0 var\(--team-color\);[\s\S]*?padding-inline-start:\s*calc\(0\.75rem \+ 4px\);/);
    expect(css).toMatch(/\.responsive-card-table\s*>\s*tbody\s*>\s*tr\.team-row-bar\s*>\s*td:first-child[\s\S]*?box-shadow:\s*none;/);
  });
});
