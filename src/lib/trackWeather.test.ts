import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  assessTyreWeatherImpact,
  configureWeatherClient,
  describeWeatherCode,
  estimateTrackTemperatureC,
  fetchCircuitLiveWeather,
  parseMetNoResponse,
  parseOpenMeteoResponse,
} from './trackWeather.ts';

test('estimateTrackTemperatureC reflects solar heating and wet surface cooling realistically', () => {
  const nightDesert = estimateTrackTemperatureC({
    airTempC: 21.3,
    shortwaveRadiationWm2: 0,
    cloudCoverPct: 5,
    windSpeedKmh: 4,
    precipitationMm: 0,
    isDay: false,
  });
  assert.ok(nightDesert > 21.3 && nightDesert < 24, `expected slight positive night offset, got ${nightDesert}`);

  const hotSunny = estimateTrackTemperatureC({
    airTempC: 29,
    shortwaveRadiationWm2: 850,
    cloudCoverPct: 5,
    windSpeedKmh: 8,
    precipitationMm: 0,
    isDay: true,
  });
  assert.ok(hotSunny >= 43 && hotSunny <= 50, `expected hot sunlit track 43-50°C, got ${hotSunny}`);

  const wetTrack = estimateTrackTemperatureC({
    airTempC: 16,
    shortwaveRadiationWm2: 120,
    cloudCoverPct: 95,
    windSpeedKmh: 18,
    precipitationMm: 1.8,
    isDay: true,
  });
  assert.ok(wetTrack < 18, `expected rain cooling on wet asphalt, got ${wetTrack}`);
});

test('assessTyreWeatherImpact prioritizes rain crossover, hot deg, and cool warmup accurately', () => {
  const wet = assessTyreWeatherImpact({
    rainProbabilityPct: 20,
    peakRainNext6hPct: 75,
    precipitationMm: 0,
    trackTempC: 22,
    humidityPct: 88,
    windSpeedKmh: 14,
  });
  assert.equal(wet.tone, 'wet');

  const hot = assessTyreWeatherImpact({
    rainProbabilityPct: 0,
    peakRainNext6hPct: 5,
    precipitationMm: 0,
    trackTempC: 44.5,
    humidityPct: 35,
    windSpeedKmh: 6,
  });
  assert.equal(hot.tone, 'hot');

  const cool = assessTyreWeatherImpact({
    rainProbabilityPct: 5,
    peakRainNext6hPct: 10,
    precipitationMm: 0,
    trackTempC: 19,
    humidityPct: 68,
    windSpeedKmh: 10,
  });
  assert.equal(cool.tone, 'cool');
});

test('describeWeatherCode classifies WMO weather codes cleanly', () => {
  assert.equal(describeWeatherCode(0).kind, 'clear');
  assert.equal(describeWeatherCode(61).kind, 'rain');
  assert.equal(describeWeatherCode(95).kind, 'storm');
});

test('describeWeatherCode names rain intensity and snow correctly', () => {
  assert.equal(describeWeatherCode(61).label, 'Light rain');
  assert.equal(describeWeatherCode(63).label, 'Moderate rain');
  assert.equal(describeWeatherCode(65).label, 'Heavy rain');
  assert.equal(describeWeatherCode(81).label, 'Rain showers');
  assert.equal(describeWeatherCode(82).label, 'Violent rain showers');
  assert.equal(describeWeatherCode(85).label, 'Snow showers');
  assert.equal(describeWeatherCode(96).kind, 'storm');
  assert.equal(describeWeatherCode(1).label, 'Mainly clear');
  assert.equal(describeWeatherCode(999).label, 'Variable conditions');
});

test('parseOpenMeteoResponse reports a real probability, parseMetNoResponse flags an estimate', () => {
  const om = parseOpenMeteoResponse({
    latitude: -37.85,
    longitude: 144.97,
    timezone: 'Australia/Melbourne',
    current: {
      time: '2026-12-08T10:00',
      temperature_2m: 20,
      relative_humidity_2m: 50,
      precipitation: 0,
      weather_code: 63,
      cloud_cover: 40,
      wind_speed_10m: 12,
      shortwave_radiation: 500,
      is_day: 1,
    },
    hourly: {
      time: ['2026-12-08T10:00', '2026-12-08T11:00'],
      temperature_2m: [20, 21],
      relative_humidity_2m: [50, 48],
      precipitation_probability: [30, 35],
      shortwave_radiation: [500, 600],
      wind_speed_10m: [12, 13],
      weather_code: [63, 63],
    },
  });
  assert.equal(om.source, 'open-meteo');
  assert.equal(om.rainProbabilityIsEstimate, false);
  assert.equal(om.conditionLabel, 'Moderate rain');
  assert.equal(om.rainProbabilityPct, 30);

  const met = parseMetNoResponse(
    {
      properties: {
        timeseries: [
          {
            time: '2026-12-07T21:00:00Z',
            data: {
              instant: { details: { air_temperature: 15, relative_humidity: 70, cloud_area_fraction: 80, wind_speed: 3 } },
              next_1_hours: { summary: { symbol_code: 'rain_day' }, details: { precipitation_amount: 0.4 } },
            },
          },
        ],
      },
    },
    0,
    0,
  );
  assert.equal(met.source, 'met-no');
  assert.equal(met.rainProbabilityIsEstimate, true);
  assert.equal(met.conditionLabel, 'Rain');
});

test('parseMetNoResponse normalizes fallback provider metrics cleanly', () => {
  const parsed = parseMetNoResponse(
    {
      geometry: { coordinates: [144.968, -37.8497, 2] },
      properties: {
        timeseries: [
          {
            time: '2026-12-07T21:00:00Z',
            data: {
              instant: {
                details: {
                  air_temperature: 14.2,
                  relative_humidity: 72,
                  cloud_area_fraction: 45,
                  wind_speed: 3.0,
                },
              },
              next_1_hours: {
                summary: { symbol_code: 'partlycloudy_day' },
                details: { precipitation_amount: 0 },
              },
            },
          },
          {
            time: '2026-12-07T22:00:00Z',
            data: {
              instant: {
                details: {
                  air_temperature: 15.0,
                  relative_humidity: 68,
                  cloud_area_fraction: 80,
                  wind_speed: 4.0,
                },
              },
              next_1_hours: {
                summary: { symbol_code: 'lightrain_day' },
                details: { precipitation_amount: 0.5 },
              },
            },
          },
        ],
      },
    },
    -37.8497,
    144.968,
  );
  assert.equal(parsed.airTempC, 14.2);
  assert.equal(parsed.humidityPct, 72);
  assert.ok(parsed.trackTempC > parsed.airTempC);
  assert.equal(parsed.hourlyNext6h.length, 1);
  assert.equal(parsed.peakRainNext6hPct, 70);
});

test('fetchCircuitLiveWeather falls back to MET Norway when Open-Meteo fails', async () => {
  configureWeatherClient('unknown');
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('open-meteo.com')) {
      return new Response('Upstream error', { status: 503 });
    }
    return new Response(
      JSON.stringify({
        properties: {
          timeseries: [
            {
              time: '2026-12-07T21:00:00Z',
              data: {
                instant: {
                  details: {
                    air_temperature: 22.0,
                    relative_humidity: 60,
                    cloud_area_fraction: 10,
                    wind_speed: 2.0,
                  },
                },
                next_1_hours: {
                  summary: { symbol_code: 'clearsky_day' },
                  details: { precipitation_amount: 0 },
                },
              },
            },
          ],
        },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  }) as typeof fetch;

  try {
    const result = await fetchCircuitLiveWeather(-37.8497, 144.968);
    assert.equal(result.airTempC, 22.0);
    assert.equal(result.conditionLabel, 'Clear sky');
  } finally {
    globalThis.fetch = origFetch;
    configureWeatherClient('unknown');
  }
});
