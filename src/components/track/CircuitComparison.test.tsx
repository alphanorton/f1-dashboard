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

  it('shows each circuit its own specs (Miami vs Bahrain share length/laps only)', () => {
    // Regression: live check thought Circuit B copied Circuit A. Miami and
    // Bahrain genuinely share 5.412 km / 57 laps, but turns and capacity
    // differ and must render per-circuit.
    const pair = [
      { id: 'miami', name: 'Miami International Autodrome', country: 'United States', city: 'Miami Gardens', length: 5.412, laps: 57, turns: 19, sectors: 3, capacity: 85000 },
      { id: 'bahrain', name: 'Bahrain International Circuit', country: 'Bahrain', city: 'Sakhir', length: 5.412, laps: 57, turns: 15, sectors: 3, capacity: 0 },
    ];
    render(<CircuitComparison circuits={pair} selectedCircuitId="miami" />);
    expect(screen.getByRole('columnheader', { name: /miami international/i })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /bahrain international/i })).toBeInTheDocument();
    const turns = screen.getByRole('row', { name: /turns/i });
    expect(turns).toHaveTextContent('19');
    expect(turns).toHaveTextContent('15');
    const capacity = screen.getByRole('row', { name: /spectator capacity/i });
    expect(capacity).toHaveTextContent('85,000');
    expect(capacity).toHaveTextContent('—'); // Bahrain capacity unknown, not Miami's
  });

  it('shows unavailable telemetry as dashes instead of inventing values', () => {
    render(<CircuitComparison circuits={circuits} selectedCircuitId="monaco" />);
    const row = screen.getByRole('row', { name: /average corner speed/i });
    expect(row).toHaveTextContent('—');
  });
});
