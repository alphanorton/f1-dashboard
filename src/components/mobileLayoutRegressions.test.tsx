// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SelectedDriverStintsCard } from './tyres/StintTimelineSection';
import { PointsProgressionChart } from './standings/PointsProgressionChart';

globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as typeof ResizeObserver;

vi.mock('@/lib/pointsProgression', () => ({
  buildRoundAxisTicks: (rounds: number[]) => rounds,
  usePointsProgression: () => ({
    loading: false,
    error: null,
    rounds: [{ round: 1, race: 'Australian Grand Prix' }],
    series: Array.from({ length: 22 }, (_, i) => ({
      key: `D${i}`,
      driver: `Driver ${i} Longname`,
      team: `Team ${i}`,
      color: '#ffffff',
      points: [{ value: i }],
    })),
  }),
}));

describe('mobile layout regressions', () => {
  it('stacks selected-driver identity above a 3-column stats grid', () => {
    const { container } = render(
      <SelectedDriverStintsCard
        driver={{
          driverNumber: 3,
          position: 2,
          stints: [],
          maxLap: 58,
          name: 'Max Verstappen',
          acronym: 'VER',
          team: 'Red Bull Racing',
          teamColour: '3671C6',
          totalStints: 3,
          pitLaps: [14, 34],
        }}
        expandedStintKey={null}
        onToggleStint={() => {}}
      />,
    );
    const name = screen.getByText(/Max Verstappen/);
    expect(name.className).toContain('[overflow-wrap:normal]');
    expect(name.className).not.toContain('truncate');
    expect(screen.getByText('Red Bull Racing').className).not.toContain('truncate');
    const stats = screen.getByText('Laps covered').closest('div')?.parentElement;
    expect(stats?.className).toContain('grid-cols-3');
    expect(stats?.className).toContain('w-full');
    expect(container.querySelector('.flex-col')).not.toBeNull();
  });

  it('renders the 22-driver legend in flow below the chart, not inside it', () => {
    const { container } = render(<PointsProgressionChart championCode="D21" />);
    const legend = screen.getByRole('list', { name: /chart legend/i });
    expect(legend.className).toContain('grid');
    expect(screen.getAllByRole('button', { name: /highlight driver/i })).toHaveLength(22);
    // Legend is a sibling after the fixed-height chart container.
    const chartBox = container.querySelector('.h-64');
    expect(chartBox).not.toBeNull();
    expect(chartBox?.contains(legend)).toBe(false);
    expect(chartBox?.nextElementSibling).toBe(legend);
    expect(container.querySelector('.recharts-legend-wrapper')).toBeNull();
  });

  it('mobile truncate wrapping never uses overflow-wrap:anywhere', () => {
    const css = readFileSync(
      path.resolve(process.cwd(), 'src/styles/mobile-accessibility.css'),
      'utf8',
    );
    expect(css).not.toContain('overflow-wrap: anywhere');
    expect(css).toMatch(/\.truncate\s*\{[^}]*overflow-wrap: break-word;/);
  });
});
