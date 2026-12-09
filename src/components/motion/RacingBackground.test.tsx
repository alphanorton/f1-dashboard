// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { RacingBackground } from './RacingBackground';
import { useAppStore } from '@/hooks/useAppStore';

describe('RacingBackground component', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useAppStore.setState({ motionMode: 'full' });
  });

  afterEach(() => {
    vi.useRealTimers();
    delete document.documentElement.dataset.scrolling;
  });

  it('renders SVG ribbons in full mode and throttles scroll pause attributes', () => {
    const rafQueue: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    const { container, unmount } = render(<RacingBackground />);
    const root = screen.getByTestId('racing-background');
    expect(root).toHaveAttribute('data-mode', 'full');
    expect(container.querySelectorAll('svg path').length).toBeGreaterThan(0);

    fireEvent.scroll(window);
    expect(rafQueue.length).toBe(1);
    act(() => {
      rafQueue.shift()?.(16);
    });
    expect(root.dataset.scrolling).toBe('1');

    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(root.dataset.scrolling).toBeUndefined();

    unmount();
    vi.restoreAllMocks();
  });

  it('skips SVG ribbon rendering and scroll listeners in reduced motion mode', () => {
    useAppStore.setState({ motionMode: 'reduced' });
    const { container } = render(<RacingBackground />);

    const root = screen.getByTestId('racing-background');
    expect(root).toHaveAttribute('data-mode', 'lite');
    expect(container.querySelectorAll('svg path').length).toBe(0);
  });
});
