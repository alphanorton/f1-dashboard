// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { WorldTourGlobe } from './WorldTourGlobe';

const circuits = [
  { id: 'monaco', name: 'Circuit de Monaco', country: 'Monaco', city: 'Monte Carlo' },
  { id: 'suzuka', name: 'Suzuka International Racing Course', country: 'Japan', city: 'Suzuka' },
];

const locations = [
  { calendarCircuit: 'Circuit de Monaco', trackMapId: 'monaco', latitude: 43.7347, longitude: 7.42056 },
  { calendarCircuit: 'Suzuka International Racing Course', trackMapId: 'suzuka', latitude: 34.8431, longitude: 136.541 },
];

describe('WorldTourGlobe', () => {
  it('renders visible circuit markers and selects a circuit', () => {
    const onSelectCircuit = vi.fn();
    render(
      <WorldTourGlobe
        circuits={circuits}
        locations={locations}
        selectedCircuitId="monaco"
        onSelectCircuit={onSelectCircuit}
      />,
    );

    expect(screen.getByRole('group', { name: /interactive globe showing/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /circuit de monaco, monaco/i }));
    expect(onSelectCircuit).toHaveBeenCalledWith(circuits[0]);
    expect(screen.getByRole('button', { name: /center selection/i })).toBeEnabled();
  });

  it('rotates the globe to expose locations on the far side', () => {
    render(
      <WorldTourGlobe
        circuits={circuits}
        locations={locations}
        onSelectCircuit={vi.fn()}
      />,
    );

    expect(screen.getByTestId('visible-circuit-count').textContent).toContain('1');
    fireEvent.click(screen.getByRole('button', { name: /rotate globe east/i }));
    expect(screen.getByTestId('visible-circuit-count').textContent).toContain('2');
  });

  it('handles missing coordinates without inventing markers', () => {
    render(
      <WorldTourGlobe
        circuits={circuits}
        locations={[]}
        onSelectCircuit={vi.fn()}
      />,
    );

    expect(screen.getByRole('group', { name: /interactive globe showing 0 visible/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /center selection/i })).toBeDisabled();
  });
});
