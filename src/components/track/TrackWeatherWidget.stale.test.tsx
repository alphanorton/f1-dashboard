// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TrackWeatherWidget } from './TrackWeatherWidget';
import {
  clearCircuitWeatherCache,
  configureWeatherClient,
  parseOpenMeteoResponse,
  writeCachedCircuitWeather,
} from '@/lib/trackWeather';

describe('TrackWeatherWidget stale fallback', () => {
  beforeEach(() => {
    configureWeatherClient('unavailable');
    clearCircuitWeatherCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    configureWeatherClient('unknown');
    clearCircuitWeatherCache();
  });

  it('shows the last good forecast with an honest stale label when providers fail', async () => {
    const cached = parseOpenMeteoResponse({
      latitude: -37.85,
      longitude: 144.97,
      timezone: 'Australia/Melbourne',
      current: {
        time: '2026-12-08T10:00',
        temperature_2m: 24,
        relative_humidity_2m: 45,
        precipitation: 0,
        weather_code: 1,
        cloud_cover: 20,
        wind_speed_10m: 10,
        shortwave_radiation: 600,
        is_day: 1,
      },
      hourly: {
        time: ['2026-12-08T10:00'],
        temperature_2m: [24],
        relative_humidity_2m: [45],
        precipitation_probability: [5],
        shortwave_radiation: [600],
        wind_speed_10m: [10],
        cloud_cover: [20],
        weather_code: [1],
      },
    });
    writeCachedCircuitWeather(
      { ...cached, fetchedAt: new Date(Date.now() - 42 * 60_000).toISOString() },
      -37.8497,
      144.968,
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('Upstream error', { status: 503 })),
    );

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <TrackWeatherWidget
          circuitId="albert-park"
          circuitName="Albert Park"
          city="Melbourne"
          country="Australia"
          latitude={-37.8497}
          longitude={144.968}
        />
      </QueryClientProvider>,
    );

    expect(await screen.findByText(/last known weather at circuit \(stale\)/i)).toBeInTheDocument();
    expect(screen.getByText(/stale forecast — live weather providers are unavailable/i)).toBeInTheDocument();
    expect(screen.getAllByText(/42 min ago/i).length).toBeGreaterThan(0);
  });
});
