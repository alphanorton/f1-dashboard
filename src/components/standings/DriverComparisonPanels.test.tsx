// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { DriverFaceOffCards, HeadToHeadSummaryStrip, MetricsTugOfWarCard, RecentFormCards } from './DriverComparisonPanels';
import { withTimeout } from './DriverComparison';
import type { ComparisonDriver } from './driverComparisonStats';

const drivers: ComparisonDriver[] = [
  { position: 1, driverNumber: 12, code: 'ANT', name: 'Kimi Antonelli', nationality: 'IT', team: 'Mercedes', points: 442, wins: 10, podiums: 18, gap: 0 },
  { position: 2, driverNumber: 3, code: 'VER', name: 'Max Verstappen', nationality: 'NL', team: 'Red Bull Racing', points: 341, wins: 4, podiums: 12, gap: 101 },
  { position: 3, driverNumber: 63, code: 'RUS', name: 'George Russell', nationality: 'GB', team: 'Mercedes', points: 335, wins: 3, podiums: 11, gap: 107 },
];

describe('DriverFaceOffCards component', () => {
  it('renders driver selectors, displays points gap, and invokes selection/swap callbacks', () => {
    const selectLeft = vi.fn();
    const selectRight = vi.fn();
    const swapDrivers = vi.fn();

    render(
      <MemoryRouter>
        <DriverFaceOffCards
          drivers={drivers}
          left={drivers[0]}
          right={drivers[1]}
          leftCode="ANT"
          rightCode="VER"
          selectLeft={selectLeft}
          selectRight={selectRight}
          swapDrivers={swapDrivers}
          leftColor="#27F4D2"
          rightColor="#3671C6"
          leftTextColor="#27F4D2"
          rightTextColor="#60A5FA"
          pointsGap={101}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText('101 PTS')).toBeInTheDocument();
    expect(screen.getByText('Kimi Antonelli')).toBeInTheDocument();
    expect(screen.getByText('Max Verstappen')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Swap drivers' }));
    expect(swapDrivers).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByLabelText('Select first driver'), { target: { value: 'RUS' } });
    expect(selectLeft).toHaveBeenCalledWith('RUS');

    fireEvent.change(screen.getByLabelText('Select second driver'), { target: { value: 'RUS' } });
    expect(selectRight).toHaveBeenCalledWith('RUS');
  });
});

describe('qualifying head-to-head states', () => {
  const computed = {
    raceH2H: { left: 5, right: 3, total: 8 },
    qualiH2H: { left: 0, right: 0, total: 0, leftAvg: null, rightAvg: null },
    sprintAvailable: false,
    leftStats: { sprintPoints: null, sprintWins: null },
    rightStats: { sprintPoints: null, sprintWins: null },
  } as never;

  it('shows an error with retry instead of loading forever', () => {
    const onRetry = vi.fn();
    render(
      <HeadToHeadSummaryStrip
        left={drivers[0]}
        right={drivers[1]}
        leftColor="#27F4D2"
        rightColor="#3671C6"
        computed={computed}
        qualifyingAvailable={false}
        qualifyingState="error"
        onRetryQualifying={onRetry}
        hasLocalSprints={false}
        apiSprintAvailable={false}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/could not be loaded/);
    expect(screen.queryByText(/Fetching qualifying/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /retry qualifying data/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('shows an empty state when no qualifying sessions exist yet', () => {
    render(
      <HeadToHeadSummaryStrip
        left={drivers[0]}
        right={drivers[1]}
        leftColor="#27F4D2"
        rightColor="#3671C6"
        computed={computed}
        qualifyingAvailable={false}
        qualifyingState="empty"
        hasLocalSprints={false}
        apiSprintAvailable={false}
      />,
    );
    expect(screen.getByText(/No shared qualifying sessions/)).toBeInTheDocument();
  });

  it('withTimeout rejects a fetch that never settles', async () => {
    vi.useFakeTimers();
    try {
      const promise = withTimeout(new Promise(() => undefined), 12_000, 'Qualifying data');
      const assertion = expect(promise).rejects.toThrow(/timed out/);
      await vi.advanceTimersByTimeAsync(12_000);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('comparison mobile layout structure', () => {
  it('stacks the face-off cards until md with a full-width swap row', () => {
    const { container } = render(
      <MemoryRouter>
        <DriverFaceOffCards
          drivers={drivers}
          left={drivers[0]}
          right={drivers[1]}
          leftCode="ANT"
          rightCode="VER"
          selectLeft={vi.fn()}
          selectRight={vi.fn()}
          swapDrivers={vi.fn()}
          leftColor="#27F4D2"
          rightColor="#3671C6"
          leftTextColor="#27F4D2"
          rightTextColor="#60A5FA"
          pointsGap={101}
        />
      </MemoryRouter>,
    );
    const grid = container.querySelector('.comparison-faceoff-grid');
    expect(grid?.className).toContain('grid-cols-1');
    expect(grid?.className).toContain('md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]');
    expect(grid?.className).not.toContain('min-[520px]');
    expect(screen.getByRole('button', { name: 'Swap drivers' }).className).toContain('w-full');
    expect(screen.getByRole('button', { name: 'Swap drivers' }).className).toContain('md:w-auto');
  });

  it('puts each metric label on its own row above the values on mobile', () => {
    const { container } = render(
      <MetricsTugOfWarCard
        season={2026}
        leftCode="ANT"
        rightCode="VER"
        leftColor="#27F4D2"
        rightColor="#3671C6"
        metrics={[
          { label: 'Average classified finish', a: 2.4, b: 5.1, higherWins: false, prefix: 'P' },
          { label: 'Championship points', a: 442, b: 341, higherWins: true, unit: 'pts' },
        ]}
      />,
    );
    const rows = container.querySelectorAll('.comparison-metric-row');
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.className).toContain('grid-cols-2');
      expect(row.className).toContain('sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]');
    }
    const labelCell = screen.getByText('Average classified finish').parentElement;
    expect(labelCell?.className).toContain('order-first');
    expect(labelCell?.className).toContain('col-span-2');
    expect(labelCell?.className).toContain('sm:col-span-1');
    expect(screen.getByText('ANT +101 pts')).toBeInTheDocument();
  });

  it('tags the recent-form grid so an odd last card can span the mobile row', () => {
    const items = [1, 2, 3, 4, 5].map((round) => ({
      round,
      race: `Race ${round} Grand Prix`,
      leftPos: 1,
      rightPos: 2,
      leftStatus: 'Finished',
      rightStatus: 'Finished',
      winner: 'left' as const,
    }));
    const { container } = render(<RecentFormCards leftCode="ANT" rightCode="VER" items={items} />);
    const grid = container.querySelector('.comparison-recent-grid');
    expect(grid?.className).toContain('grid-cols-2');
    expect(grid?.className).toContain('sm:grid-cols-5');
    expect(grid?.children).toHaveLength(5);
  });
});
