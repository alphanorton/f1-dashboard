import { describe, expect, it } from 'vitest';
import { formatTemperatureC } from './TrackWeatherWidget';

describe('formatTemperatureC', () => {
  it('renders one token with no space before the decimal', () => {
    expect(formatTemperatureC(47.94)).toBe('47.9°C');
    expect(formatTemperatureC(47.94)).not.toContain(' ');
    expect(formatTemperatureC(-3)).toBe('-3.0°C');
  });
});
