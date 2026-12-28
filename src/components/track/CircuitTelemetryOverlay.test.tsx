// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { CircuitMapToolbar, CircuitSchematicLegend, CircuitTelemetryHud } from './CircuitTelemetryOverlay';
import { CircuitImage } from './CircuitImage';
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
    // Cumulative turn angles (>180°) are not shown as bend angles.
    expect(screen.queryByText(/112°/)).not.toBeInTheDocument();
  });

  it('labels reference-season braking zones and detected bends vs official turns', () => {
    render(
      <CircuitSchematicLegend
        hasTelemetry={false}
        measuredCorners={13}
        officialTurns={19}
        brakingZoneCount={5}
        brakingSourceSeason={2026}
        lengthKm={7.004}
        laps={44}
      />,
    );
    expect(
      screen.getByText(/Braking zones \(5\) derived from the 2026 OpenF1 brake trace \(reference lap, same layout\)/),
    ).toBeInTheDocument();
    expect(screen.getByText(/13 bends detected from the outline geometry, not official corner numbers \(19 turns\)/)).toBeInTheDocument();
  });

  it('legend states derived sector/DRS source season, or the honest reason', () => {
    const { rerender } = render(
      <CircuitSchematicLegend
        hasTelemetry={false}
        measuredCorners={11}
        officialTurns={15}
        brakingZoneCount={0}
        lengthKm={5.412}
        laps={57}
        zones={{ season: 2025, sessionName: 'Qualifying', drsZoneCount: 3 }}
        outlineSource="Outline generated from the 2025 OpenF1 location trace"
      />,
    );
    expect(screen.getByText(/Sectors S1\/S2\/S3 derived from 2025 Qualifying sector times \(OpenF1\)/)).toBeInTheDocument();
    expect(screen.getByText(/DRS zones \(3\) derived from the 2025 qualifying flap-open trace/)).toBeInTheDocument();
    expect(screen.getByText(/Outline generated from the 2025 OpenF1 location trace/)).toBeInTheDocument();

    rerender(
      <CircuitSchematicLegend
        hasTelemetry={false}
        measuredCorners={0}
        officialTurns={15}
        brakingZoneCount={0}
        lengthKm={5.842}
        laps={53}
        zonesUnavailableReason="Last Grand Prix was 2022, before OpenF1 coverage begins (2023)"
      />,
    );
    expect(screen.getByText(/Sector boundaries & DRS zones: Last Grand Prix was 2022/)).toBeInTheDocument();
  });

  it('no-outline panel is compact, not a 16/10 empty stage', () => {
    const { container } = render(<CircuitImage circuitId="bahrain" name="Bahrain International Circuit" />);
    expect(screen.getByText(/No circuit outline is available/)).toBeInTheDocument();
    expect(container.firstChild).not.toHaveClass('aspect-[16/10]');
  });
});
