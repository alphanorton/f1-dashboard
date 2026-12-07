import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessTyreWeatherImpact,
  describeWeatherCode,
  estimateTrackTemperatureC,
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
