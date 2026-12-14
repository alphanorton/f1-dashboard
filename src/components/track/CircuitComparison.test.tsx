// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CircuitComparison } from './CircuitComparison';

const circuits = [
  { id: 'monaco', name: 'Circuit de Monaco', country: 'Monaco', city: 'Monte Carlo', length: 3.337, laps: 78, turns: 19, sectors: 3, raceDistance: 260.286, capacity: 37000 },
  { id: 'monza', name: 'Autodromo Nazionale Monza', country: 'Italy', city: 'Monza', length: 5.793, laps: 53, turns: 11, sectors: 3, raceDistance: 306.72, capacity: 118865 },
  { id: 'suzuka', name: 'Suzuka International Racing Course', country: 'Japan', city: 'Suzuka', length: 5.807, laps: 53, turns: 18, sectors: 3, raceDistance: 307.471, capacity: 155000 },
];

describe('CircuitComparison', () => {
  it('compares two circuits and updates when a selection changes', () => {
    render(<CircuitComparison circuits={circuits} selectedCircuitId="monaco" />);

    expect(screen.getByRole('columnheader', { name: /circuit de monaco/i })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /autodromo nazionale monza/i })).toBeInTheDocument();
    expect(screen.getByText('3.337 km')).toBeInTheDocument();

    fireEvent.change(screen.getByRole('combobox', { name: /first circuit/i }), {
      target: { value: 'suzuka' },
    });
    expect(screen.getByRole('columnheader', { name: /suzuka international racing course/i })).toBeInTheDocument();
  });

  it('shows unavailable telemetry as dashes instead of inventing values', () => {
    render(<CircuitComparison circuits={circuits} selectedCircuitId="monaco" />);
    const row = screen.getByRole('row', { name: /average corner speed/i });
    expect(row).toHaveTextContent('—');
  });
});
