// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Standings } from './Standings';
import { useAppStore } from '@/hooks/useAppStore';

const mockUseSeasonBundle = vi.fn();

vi.mock('@/lib/seasonData', async () => {
  const actual = await vi.importActual<typeof import('@/lib/seasonData')>('@/lib/seasonData');
  return {
    ...actual,
    useSeasonBundle: (...args: unknown[]) => mockUseSeasonBundle(...args),
  };
});

vi.mock('@/components/standings/BarChartRace', () => ({
  BarChartRace: () => <div data-testid="mock-bar-chart-race" />,
}));
vi.mock('@/components/standings/PointsProgressionChart', () => ({
  PointsProgressionChart: () => <div data-testid="mock-points-progression" />,
}));
vi.mock('@/components/standings/TeammateBattle', () => ({
  TeammateBattle: () => <div data-testid="mock-teammate-battle" />,
}));
vi.mock('@/components/standings/DriverComparison', () => ({
  DriverComparison: () => <div data-testid="mock-driver-comparison" />,
}));
vi.mock('@/components/standings/ConstructorComparison', () => ({
  ConstructorComparison: () => <div data-testid="mock-constructor-comparison" />,
}));

const sampleBundle = {
  season: 2026,
  calendar: {
    season: 2026,
    source: 'test',
    asOfDate: '2026-04-01',
    totalRounds: 2,
    races: [
      { round: 1, name: 'Bahrain GP', circuit: 'Bahrain', country: 'Bahrain', flag: '', date: '2026-03-08', weekendDates: '6-8 Mar', isSprint: false, status: 'completed' as const },
      { round: 2, name: 'Saudi GP', circuit: 'Jeddah', country: 'Saudi Arabia', flag: '', date: '2099-03-15', weekendDates: '13-15 Mar', isSprint: false, status: 'next' as const },
    ],
  },
  standings: {
    season: 2026,
    asOfRound: 1,
    asOfRace: 'Bahrain GP',
    lastUpdated: '2026-03-08',
    remainingRaces: 1,
    drivers: [
      { position: 1, code: 'VER', name: 'Max Verstappen', team: 'Red Bull Racing', driverNumber: 1, points: 25, wins: 1, podiums: 1, gap: 0 },
      { position: 2, code: 'NOR', name: 'Lando Norris', team: 'McLaren', driverNumber: 4, points: 18, wins: 0, podiums: 1, gap: 7 },
    ],
    constructors: [
      { position: 1, name: 'Red Bull Racing', shortName: 'Red Bull Racing', carName: 'RB22', engine: 'RBPT', powerUnit: 'RBPT', drivers: ['VER', 'LAW'], points: 25, wins: 1, podiums: 1, gap: 0, updates: ['Floor upgrade'] },
      { position: 2, name: 'McLaren', shortName: 'McLaren', carName: 'MCL40', engine: 'Mercedes', powerUnit: 'Mercedes', drivers: ['NOR', 'PIA'], points: 18, wins: 0, podiums: 1, gap: 7, updates: [] },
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
        name: 'Bahrain GP',
        date: '2026-03-08',
        circuit: 'Bahrain',
        results: [
          { pos: 1, driver: 'Max Verstappen', code: 'VER', team: 'Red Bull Racing', points: 25, status: 'Finished' },
          { pos: 2, driver: 'Lando Norris', code: 'NOR', team: 'McLaren', points: 18, status: 'Finished' },
          { pos: 10, driver: 'Oliver Bearman', code: 'BEA', team: 'Ferrari', points: 1, status: 'Finished' },
        ],
      },
    },
  },
  fastestLaps: { season: 2026, source: 'test', asOfDate: '2026-03-08', races: [], needs_review: [] },
};

describe('Standings page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({ selectedSeason: 2026 });
  });

  it('renders drivers table, filters by search, and supports / keyboard shortcut', () => {
    mockUseSeasonBundle.mockReturnValue({ data: sampleBundle, isLoading: false, error: null, refetch: vi.fn() });

    render(
      <MemoryRouter initialEntries={['/standings']}>
        <Standings />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: /2026 championship standings/i })).toBeInTheDocument();
    expect(screen.getByText(/Oliver Bearman/i)).toBeInTheDocument();

    const search = screen.getByLabelText(/filter this table/i) as HTMLInputElement;
    expect(search.placeholder).toBe('Filter this table…  ( / )');
    fireEvent.keyDown(document, { key: '/' });
    expect(document.activeElement).toBe(search);

    fireEvent.change(search, { target: { value: 'Norris' } });
    expect(screen.getByText('1 of 2 drivers')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /clear table filter/i }));
    expect(search.value).toBe('');
  });

  it('arranges section tabs in logical order on an even mobile grid', () => {
    mockUseSeasonBundle.mockReturnValue({ data: sampleBundle, isLoading: false, error: null, refetch: vi.fn() });

    render(
      <MemoryRouter initialEntries={['/standings']}>
        <Standings />
      </MemoryRouter>,
    );

    const tablist = screen.getByRole('tablist', { name: /standings sections/i });
    // Below lg: 6-column grid (3 standings tabs, then 2 comparison tabs);
    // lg keeps the original inline row.
    expect(tablist.className).toContain('grid-cols-6');
    expect(tablist.className).toContain('lg:inline-flex');

    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent?.trim())).toEqual([
      'Drivers',
      'Constructors',
      'Teammates',
      'Driver Comparison',
      'Team Comparison',
    ]);
    // Row one: three equal thirds; row two: two equal halves; 44px targets.
    expect(tabs.slice(0, 3).every((tab) => tab.className.includes('col-span-2'))).toBe(true);
    expect(tabs.slice(3).every((tab) => tab.className.includes('col-span-3'))).toBe(true);
    expect(tabs.every((tab) => tab.className.includes('min-h-[44px]'))).toBe(true);
  });

  it('renders error state when standings fail to load', () => {
    const refetch = vi.fn();
    mockUseSeasonBundle.mockReturnValue({ data: undefined, isLoading: false, error: new Error('fail'), refetch });

    render(
      <MemoryRouter initialEntries={['/standings']}>
        <Standings />
      </MemoryRouter>,
    );

    expect(screen.getByText(/could not load standings/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('aligns every column header with its matching data cell in the drivers table', () => {
    mockUseSeasonBundle.mockReturnValue({ data: sampleBundle, isLoading: false, error: null, refetch: vi.fn() });

    render(
      <MemoryRouter initialEntries={['/standings']}>
        <Standings />
      </MemoryRouter>,
    );

    const table = screen.getByRole('table');
    const headers = Array.from(table.querySelectorAll('thead th')).map((th) => th.textContent?.trim());
    expect(headers).toEqual(['Position', 'Driver', 'Team', 'Points', 'Wins', 'Podium finishes', 'Gap']);

    const firstRowCells = Array.from(table.querySelectorAll('tbody tr')[0].querySelectorAll('td'));
    expect(firstRowCells).toHaveLength(headers.length);
    expect(firstRowCells[0].textContent?.trim()).toBe('1');
    expect(firstRowCells[1].textContent).toContain('Max Verstappen');
    expect(firstRowCells[2].textContent?.trim()).toBe('Red Bull Racing');
    expect(firstRowCells[3].textContent?.replace(/\s+/g, '')).toBe('25pts');
    expect(firstRowCells[4].textContent?.trim()).toBe('1');
    expect(firstRowCells[5].textContent?.trim()).toBe('1');
    expect(firstRowCells[6].textContent?.trim()).toBe('Leader');
  });

  it('shows points for every driver tied on the same total, with season-correct numbers', () => {
    const tiedBundle = {
      ...sampleBundle,
      season: 2025,
      calendar: { ...sampleBundle.calendar, season: 2025 },
      standings: {
        ...sampleBundle.standings,
        season: 2025,
        drivers: [
          { position: 1, code: 'NOR', name: 'Lando Norris', team: 'McLaren', driverNumber: 1, points: 423, wins: 7, podiums: 18, gap: 0 },
          { position: 2, code: 'VER', name: 'Max Verstappen', team: 'Red Bull Racing', driverNumber: 3, points: 421, wins: 8, podiums: 15, gap: 2 },
          { position: 3, code: 'HUL', name: 'Nico Hulkenberg', team: 'Sauber', driverNumber: 27, points: 51, wins: 0, podiums: 1, gap: 372 },
          { position: 4, code: 'HAD', name: 'Isack Hadjar', team: 'Racing Bulls', driverNumber: 6, points: 51, wins: 0, podiums: 1, gap: 372 },
          { position: 5, code: 'LAW', name: 'Liam Lawson', team: 'Racing Bulls', driverNumber: 30, points: 38, wins: 0, podiums: 0, gap: 385 },
          { position: 6, code: 'OCO', name: 'Esteban Ocon', team: 'Haas', driverNumber: 31, points: 38, wins: 0, podiums: 0, gap: 385 },
          { position: 7, code: 'STR', name: 'Lance Stroll', team: 'Aston Martin', driverNumber: 18, points: 33, wins: 0, podiums: 0, gap: 390 },
          { position: 8, code: 'TSU', name: 'Yuki Tsunoda', team: 'Red Bull Racing', driverNumber: 22, points: 33, wins: 0, podiums: 0, gap: 390 },
          { position: 9, code: 'COL', name: 'Franco Colapinto', team: 'Alpine', driverNumber: 43, points: 0, wins: 0, podiums: 0, gap: 423 },
          { position: 10, code: 'DOO', name: 'Jack Doohan', team: 'Alpine', driverNumber: 7, points: 0, wins: 0, podiums: 0, gap: 423 },
        ],
      },
    };
    useAppStore.setState({ selectedSeason: 2025 });
    mockUseSeasonBundle.mockReturnValue({ data: tiedBundle, isLoading: false, error: null, refetch: vi.fn() });

    const { container } = render(
      <MemoryRouter initialEntries={['/standings']}>
        <Standings />
      </MemoryRouter>,
    );

    // Both drivers on each tied total keep a visible, individually labelled points value.
    for (const [code, points] of [['HAD', 51], ['OCO', 38], ['TSU', 33], ['DOO', 0]] as const) {
      const cells = container.querySelectorAll(`[data-points-for="${code}"]`);
      expect(cells.length).toBeGreaterThan(0);
      expect(cells[0].textContent).toContain(String(points));
    }
    expect(screen.getAllByLabelText(/Isack Hadjar: 51 points/).length).toBeGreaterThan(0);
    expect(screen.getAllByLabelText(/Jack Doohan: 0 points/).length).toBeGreaterThan(0);

    // 2025 numbers, not the leaked 2026 ones (Norris #4, Verstappen #1).
    expect(screen.getAllByText('#4').length).toBeGreaterThan(0);
    expect(screen.getAllByText('#1').length).toBeGreaterThan(0);
    expect(screen.queryByText('#3')).toBeNull();

    // The leader is ahead of second place, not behind it.
    expect(screen.getByText(/Lando Norris is 2 points ahead of second place/)).toBeInTheDocument();
    expect(screen.queryByText(/points behind second place/)).toBeNull();

    // Exactly one clear-search control (no native type=search clear button).
    const search = screen.getByLabelText(/filter this table/i) as HTMLInputElement;
    expect(search.type).toBe('text');
    fireEvent.change(search, { target: { value: 'Hadjar' } });
    expect(screen.getAllByRole('button', { name: /clear table filter/i })).toHaveLength(1);
  });
});
