// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { CircuitMapToolbar, CircuitTelemetryHud } from './CircuitTelemetryOverlay';
import type { MeasuredCornerTelemetry } from '@/lib/cornerTelemetry';

const sampleCorner: MeasuredCornerTelemetry = {
  number: 1,
  lapPct: 5,
  x: 100,
  y: 200,
  nx: 0,
  ny: -1,
  avgSpeedKmh: 84,
  minSpeedKmh: 69,
  entrySpeedKmh: 295,
  gear: 2,
  gearLabel: '2',
  apexThrottlePct: 24,
  peakBrakePct: 92,
  turnAngleDeg: 112,
  direction: 'right',
  speedTier: 'slow',
  brakingDemand: 'heavy',
  profileRange: [4, 18],
};

describe('CircuitTelemetryOverlay components', () => {
  it('switches telemetry overlay modes and corner filters through accessible radio controls', () => {
    const onOverlayModeChange = vi.fn();
    const onCornerFilterChange = vi.fn();

    render(
      <CircuitMapToolbar
        overlayMode="corners"
        onOverlayModeChange={onOverlayModeChange}
        hasTelemetry={true}
        cornerFilter="all"
        onCornerFilterChange={onCornerFilterChange}
      />,
    );

    const speedRadio = screen.getByRole('radio', { name: 'Speed Heatmap' });
    expect(speedRadio).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(speedRadio);
    expect(onOverlayModeChange).toHaveBeenCalledWith('speed');

    const heavyBrakeRadio = screen.getByRole('radio', { name: 'Heavy Brake' });
    fireEvent.click(heavyBrakeRadio);
    expect(onCornerFilterChange).toHaveBeenCalledWith('heavy_brake');
  });

  it('hides corner filters when Clean Layout is active and renders corner telemetry in HUD', () => {
    render(
      <>
        <CircuitMapToolbar overlayMode="clean" hasTelemetry={true} cornerFilter="all" />
        <CircuitTelemetryHud inspectedCorner={sampleCorner} probeSample={null} overlayMode="corners" />
      </>,
    );

    expect(screen.queryByRole('radiogroup', { name: /filter corners/i })).not.toBeInTheDocument();
    expect(screen.getByText('C1')).toBeInTheDocument();
    expect(screen.getByText('Right-hander')).toBeInTheDocument();
    expect(screen.getByText('84')).toBeInTheDocument();
    expect(screen.getByText('G2')).toBeInTheDocument();
  });
});
