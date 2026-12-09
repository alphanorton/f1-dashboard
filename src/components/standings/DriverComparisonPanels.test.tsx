// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { DriverFaceOffCards } from './DriverComparisonPanels';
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
      />,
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
