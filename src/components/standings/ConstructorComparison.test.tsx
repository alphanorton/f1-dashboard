// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ConstructorComparison, type ComparisonConstructor } from './ConstructorComparison';

const constructors: ComparisonConstructor[] = [
  {
    position: 1,
    name: 'Mercedes',
    shortName: 'Mercedes',
    carName: 'W17',
    powerUnit: 'Mercedes',
    drivers: ['Kimi Antonelli', 'George Russell'],
    points: 777,
    wins: 14,
    podiums: 30,
  },
  {
    position: 2,
    name: 'Red Bull Racing',
    shortName: 'Red Bull Racing',
    carName: 'RB22',
    powerUnit: 'Red Bull Ford',
    drivers: ['Max Verstappen', 'Isack Hadjar'],
    points: 600,
    wins: 4,
    podiums: 15,
  },
  {
    position: 3,
    name: 'Ferrari',
    shortName: 'Ferrari',
    points: 500,
    wins: 2,
    podiums: 10,
  },
];

describe('ConstructorComparison mobile layout structure', () => {
  it('stacks presets and face-off cards full-width on mobile, restoring desktop from sm/md', () => {
    const { container } = render(
      <MemoryRouter>
        <ConstructorComparison constructors={constructors} results={null} season={2026} />
      </MemoryRouter>,
    );

    const root = container.querySelector('.comparison-workspace');
    expect(root?.className).toContain('min-w-0');

    const presets = container.querySelector('.comparison-matchups');
    expect(presets?.className).toContain('grid-cols-1');
    expect(presets?.className).toContain('sm:flex');
    const presetButton = screen.getByRole('button', { name: /Title Fight/ });
    expect(presetButton.className).toContain('w-full');
    expect(presetButton.className).toContain('whitespace-normal');
    expect(presetButton.className).toContain('sm:w-auto');
    expect(presetButton.className).toContain('sm:whitespace-nowrap');

    const faceoff = container.querySelector('.comparison-faceoff-grid');
    expect(faceoff?.className).toContain('grid-cols-1');
    expect(faceoff?.className).toContain('md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]');

    const swap = screen.getByRole('button', { name: 'Swap constructors' });
    expect(swap.className).toContain('w-full');
    expect(swap.className).toContain('md:w-auto');
    expect(screen.getByText('177 PTS')).toBeInTheDocument();

    // Metric rows: label spans its own row on mobile, 3 columns from sm.
    const rows = container.querySelectorAll('.comparison-metric-row');
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.className).toContain('grid-cols-2');
      expect(row.className).toContain('sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]');
    }
    const labelCell = screen.getByText('Double-points finishes').parentElement;
    expect(labelCell?.className).toContain('order-first');
    expect(labelCell?.className).toContain('col-span-2');
  });

  it('still swaps the selected teams', () => {
    render(
      <MemoryRouter>
        <ConstructorComparison constructors={constructors} results={null} season={2026} />
      </MemoryRouter>,
    );
    expect(screen.getByLabelText('Select team 1')).toHaveValue('Mercedes');
    fireEvent.click(screen.getByRole('button', { name: 'Swap constructors' }));
    expect(screen.getByLabelText('Select team 1')).toHaveValue('Red Bull Racing');
    expect(screen.getByLabelText('Select team 2')).toHaveValue('Mercedes');
  });
});
