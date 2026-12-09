// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { TELEMETRY_INTRO_DURATION_MS, TelemetryIntro } from './TelemetryIntro';

describe('TelemetryIntro component', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('plays once per session for 1.5s and skips subsequent mounts in the same session', () => {
    const first = render(<TelemetryIntro reducedMotion={false} />);
    expect(screen.getByTestId('telemetry-intro')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(TELEMETRY_INTRO_DURATION_MS - 50);
    });
    expect(screen.getByTestId('telemetry-intro')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(60);
    });
    expect(screen.queryByTestId('telemetry-intro')).not.toBeInTheDocument();
    first.unmount();

    // Subsequent visit in the same session should not auto-play
    render(<TelemetryIntro reducedMotion={false} />);
    expect(screen.queryByTestId('telemetry-intro')).not.toBeInTheDocument();
  });

  it('skips auto-play when reduced motion is enabled and supports manual replay', () => {
    const { rerender } = render(<TelemetryIntro reducedMotion={true} replayNonce={0} />);
    expect(screen.queryByTestId('telemetry-intro')).not.toBeInTheDocument();

    rerender(<TelemetryIntro reducedMotion={true} replayNonce={1} />);
    expect(screen.getByTestId('telemetry-intro')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(TELEMETRY_INTRO_DURATION_MS);
    });
    expect(screen.queryByTestId('telemetry-intro')).not.toBeInTheDocument();
  });
});
