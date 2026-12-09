import { describe, expect, it, vi } from 'vitest';
import {
  clamp,
  debounce,
  formatDate,
  formatDateTime,
  formatGap,
  formatLapTime,
  formatRPM,
  formatShortDate,
  formatSpeed,
  formatTime,
  generateId,
  getCompoundColor,
  getCompoundLabel,
  getFlagColor,
  getFlagLabel,
  getSessionTypeLabel,
  getTeamColor,
  getTeamColorClass,
  getTireCompoundColor,
  lerp,
  mapRange,
  throttle,
} from './utils';

describe('utils helpers', () => {
  it('formats race times, speeds, rpm, gaps, and dates', () => {
    expect(formatTime(0)).toBe('--:--.---');
    expect(formatLapTime(90512)).toBe('1:30.512');
    expect(formatSpeed(312.6)).toBe('313 km/h');
    expect(formatRPM(11500)).toBe('11.5k');
    expect(formatRPM(950)).toBe('950');
    expect(formatGap(0)).toBe('LEADER');
    expect(formatGap(1234)).toBe('+1.234s');
    expect(formatGap(65400)).toBe('1:05.4');
    expect(formatShortDate(null)).toBe('');
    expect(formatShortDate('2026-03-08')).toContain('Mar');
    expect(formatDate('2026-03-08')).toContain('2026');
    expect(formatDateTime('2026-03-08T12:00:00Z')).toContain('2026');
  });

  it('resolves compound, team, flag, and session labels/colors', () => {
    expect(getCompoundColor('SOFT')).toBe('#DC0000');
    expect(getTireCompoundColor('MEDIUM')).toBe('#FFD700');
    expect(getCompoundLabel('HARD')).toBe('Hard');
    expect(getTeamColor('McLaren')).toBe('#FF8700');
    expect(getTeamColorClass('Ferrari')).toBe('team-ferrari');
    expect(getFlagColor('SC')).toBe('#FFD700');
    expect(getFlagLabel('VSC')).toBe('VSC');
    expect(getSessionTypeLabel('Qualifying')).toBe('Qualifying');
  });

  it('handles math helpers, ids, debounce, and throttle', () => {
    vi.useFakeTimers();
    expect(clamp(15, 0, 10)).toBe(10);
    expect(lerp(10, 20, 0.5)).toBe(15);
    expect(mapRange(5, 0, 10, 0, 100)).toBe(50);
    expect(generateId().length).toBeGreaterThan(0);

    const debouncedFn = vi.fn();
    const d = debounce(debouncedFn, 50);
    d('a');
    d('b');
    vi.advanceTimersByTime(60);
    expect(debouncedFn).toHaveBeenCalledTimes(1);
    expect(debouncedFn).toHaveBeenCalledWith('b');

    const throttledFn = vi.fn();
    const t = throttle(throttledFn, 100);
    t(1);
    t(2);
    expect(throttledFn).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});
