export type WeatherVisualKind = 'clear' | 'partly_cloudy' | 'cloudy' | 'fog' | 'rain' | 'storm';

export interface HourlyForecastPoint {
  timeIso: string;
  hourLabel: string;
  airTempC: number;
  trackTempC: number;
  rainProbabilityPct: number;
  humidityPct: number;
  weatherCode: number;
  visualKind: WeatherVisualKind;
}

export interface CircuitLiveWeather {
  latitude: number;
  longitude: number;
  timezone: string;
  observedTime: string;
  observedHourLabel: string;
  isDay: boolean;
  weatherCode: number;
  conditionLabel: string;
  visualKind: WeatherVisualKind;
  airTempC: number;
  trackTempC: number;
  humidityPct: number;
  rainProbabilityPct: number;
  peakRainNext6hPct: number;
  precipitationMm: number;
  windSpeedKmh: number;
  cloudCoverPct: number;
  shortwaveRadiationWm2: number;
  hourlyNext6h: HourlyForecastPoint[];
}

export interface TyreStrategyGuidance {
  headline: string;
  tone: 'wet' | 'caution' | 'hot' | 'cool' | 'nominal';
  compoundBias: string;
  explanation: string;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function describeWeatherCode(code: number): {
  label: string;
  kind: WeatherVisualKind;
} {
  if (code === 0) return { label: 'Clear sky', kind: 'clear' };
  if (code === 1 || code === 2) return { label: 'Partly cloudy', kind: 'partly_cloudy' };
  if (code === 3) return { label: 'Overcast', kind: 'cloudy' };
  if (code === 45 || code === 48) return { label: 'Fog / mist', kind: 'fog' };
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return { label: code >= 63 || code >= 81 ? 'Heavy rain' : 'Light rain / drizzle', kind: 'rain' };
  }
  if (code >= 71 && code <= 77) return { label: 'Sleet / wintry', kind: 'cloudy' };
  if (code >= 95) return { label: 'Thunderstorm', kind: 'storm' };
  return { label: 'Variable conditions', kind: 'partly_cloudy' };
}

/**
 * Estimates asphalt surface temperature (°C) from ambient air temp, solar irradiance,
 * cloud cover, wind cooling, and wet-surface evaporation.
 */
export function estimateTrackTemperatureC(params: {
  airTempC: number;
  shortwaveRadiationWm2: number;
  cloudCoverPct: number;
  windSpeedKmh: number;
  precipitationMm: number;
  isDay: boolean;
}): number {
  const rad = Math.max(0, params.shortwaveRadiationWm2);
  const cloud = clamp(params.cloudCoverPct, 0, 100);
  const windFactor = clamp(1 - Math.max(0, params.windSpeedKmh) / 95, 0.6, 1);
  const solarDelta = (rad / 900) * 18.5 * (1 - 0.3 * (cloud / 100)) * windFactor;
  const baseOffset = params.isDay ? 2.0 : 1.3;
  const wetCooling = params.precipitationMm > 0.1 ? -4.2 : 0;
  const trackTemp = params.airTempC + Math.max(params.precipitationMm > 0.1 ? -1.5 : 0.4, baseOffset + solarDelta + wetCooling);
  return Math.round(trackTemp * 10) / 10;
}

export function assessTyreWeatherImpact(weather: {
  rainProbabilityPct: number;
  peakRainNext6hPct: number;
  precipitationMm: number;
  trackTempC: number;
  humidityPct: number;
  windSpeedKmh: number;
}): TyreStrategyGuidance {
  const effectiveRainPct = Math.max(weather.rainProbabilityPct, weather.peakRainNext6hPct);
  const hum = Math.round(weather.humidityPct);

  if (weather.precipitationMm >= 0.4 || effectiveRainPct >= 65) {
    return {
      headline: 'Intermediate / Wet Crossover',
      tone: 'wet',
      compoundBias: 'Inter / Wet Ready',
      explanation: `${effectiveRainPct}% rain threat with ${hum}% humidity slows surface evaporation and forces shorter slick stint exposure.`,
    };
  }
  if (effectiveRainPct >= 30) {
    return {
      headline: 'Shower Risk — Keep Options Open',
      tone: 'caution',
      compoundBias: 'Flexible Timing',
      explanation: `${effectiveRainPct}% rain risk ahead; avoid over-extending early stints on Hard tyres before passing showers.`,
    };
  }
  if (weather.trackTempC >= 40) {
    return {
      headline: 'High Thermal Degradation',
      tone: 'hot',
      compoundBias: 'Hard / Medium Bias',
      explanation: `Hot ${weather.trackTempC.toFixed(1)}°C asphalt pushes rear thermal wear and blistering; favor Medium/Hard stints.`,
    };
  }
  if (weather.trackTempC < 23) {
    return {
      headline: 'Low Track Energy — Warmup Focus',
      tone: 'cool',
      compoundBias: 'Soft / Medium Bias',
      explanation: `Cool ${weather.trackTempC.toFixed(1)}°C surface slows tyre switch-on and raises front graining risk on harder compounds.`,
    };
  }
  return {
    headline: 'Optimal Dry Window',
    tone: 'nominal',
    compoundBias: 'Balanced Compound Range',
    explanation: `Dry (${effectiveRainPct}% rain chance), ${weather.trackTempC.toFixed(1)}°C track, and ${hum}% humidity keep degradation predictable.`,
  };
}

interface OpenMeteoResponse {
  latitude: number;
  longitude: number;
  timezone?: string;
  current?: {
    time: string;
    temperature_2m: number;
    relative_humidity_2m: number;
    precipitation: number;
    weather_code: number;
    cloud_cover: number;
    wind_speed_10m: number;
    shortwave_radiation: number;
    is_day: number;
  };
  hourly?: {
    time: string[];
    temperature_2m: number[];
    relative_humidity_2m: number[];
    precipitation_probability: number[];
    shortwave_radiation: number[];
    wind_speed_10m: number[];
    cloud_cover?: number[];
    weather_code: number[];
  };
}

function formatHourLabel(isoLocal: string): string {
  const m = isoLocal.match(/T(\d{2}:\d{2})/);
  return m ? m[1] : isoLocal.slice(11, 16) || isoLocal;
}

export async function fetchCircuitLiveWeather(
  latitude: number,
  longitude: number,
  signal?: AbortSignal,
): Promise<CircuitLiveWeather> {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(latitude)}&longitude=${encodeURIComponent(longitude)}` +
    `&current=temperature_2m,relative_humidity_2m,precipitation,weather_code,cloud_cover,wind_speed_10m,shortwave_radiation,is_day` +
    `&hourly=temperature_2m,relative_humidity_2m,precipitation_probability,shortwave_radiation,wind_speed_10m,cloud_cover,weather_code` +
    `&forecast_days=2&timezone=auto`;

  const res = await fetch(url, { signal });
  if (!res.ok) {
    throw new Error(`Weather API returned HTTP ${res.status}`);
  }
  const raw = (await res.json()) as OpenMeteoResponse;
  if (!raw.current) {
    throw new Error('Weather API response missing current observations');
  }

  const cur = raw.current;
  const times = raw.hourly?.time ?? [];
  // Find current hour index (>= current hour prefix)
  const curHourKey = cur.time.slice(0, 13);
  let startIdx = times.findIndex((t) => t.slice(0, 13) >= curHourKey);
  if (startIdx < 0) startIdx = 0;

  const currentRainProb = clamp(Math.round(raw.hourly?.precipitation_probability?.[startIdx] ?? (cur.precipitation > 0 ? 85 : 0)), 0, 100);
  const hourlyNext6h: HourlyForecastPoint[] = [];
  for (let offset = 1; offset <= 6; offset++) {
    const idx = startIdx + offset;
    if (idx >= times.length) break;
    const hAir = Number(raw.hourly?.temperature_2m?.[idx] ?? cur.temperature_2m);
    const hHum = clamp(Math.round(Number(raw.hourly?.relative_humidity_2m?.[idx] ?? cur.relative_humidity_2m)), 0, 100);
    const hProb = clamp(Math.round(Number(raw.hourly?.precipitation_probability?.[idx] ?? 0)), 0, 100);
    const hRad = Number(raw.hourly?.shortwave_radiation?.[idx] ?? 0);
    const hWind = Number(raw.hourly?.wind_speed_10m?.[idx] ?? cur.wind_speed_10m);
    const hCloud = Number(raw.hourly?.cloud_cover?.[idx] ?? cur.cloud_cover);
    const hCode = Number(raw.hourly?.weather_code?.[idx] ?? cur.weather_code);
    const desc = describeWeatherCode(hCode);

    hourlyNext6h.push({
      timeIso: times[idx],
      hourLabel: formatHourLabel(times[idx]),
      airTempC: Math.round(hAir * 10) / 10,
      trackTempC: estimateTrackTemperatureC({
        airTempC: hAir,
        shortwaveRadiationWm2: hRad,
        cloudCoverPct: hCloud,
        windSpeedKmh: hWind,
        precipitationMm: hProb >= 60 ? 0.5 : 0,
        isDay: hRad > 15,
      }),
      rainProbabilityPct: hProb,
      humidityPct: hHum,
      weatherCode: hCode,
      visualKind: desc.kind,
    });
  }

  const peakRainNext6hPct = Math.max(
    currentRainProb,
    ...hourlyNext6h.map((h) => h.rainProbabilityPct),
  );

  const trackTempC = estimateTrackTemperatureC({
    airTempC: cur.temperature_2m,
    shortwaveRadiationWm2: cur.shortwave_radiation,
    cloudCoverPct: cur.cloud_cover,
    windSpeedKmh: cur.wind_speed_10m,
    precipitationMm: cur.precipitation,
    isDay: cur.is_day === 1,
  });

  const cond = describeWeatherCode(cur.weather_code);

  return {
    latitude: raw.latitude,
    longitude: raw.longitude,
    timezone: raw.timezone || 'UTC',
    observedTime: cur.time,
    observedHourLabel: formatHourLabel(cur.time),
    isDay: cur.is_day === 1,
    weatherCode: cur.weather_code,
    conditionLabel: cond.label,
    visualKind: cond.kind,
    airTempC: Math.round(cur.temperature_2m * 10) / 10,
    trackTempC,
    humidityPct: clamp(Math.round(cur.relative_humidity_2m), 0, 100),
    rainProbabilityPct: currentRainProb,
    peakRainNext6hPct,
    precipitationMm: Math.round(cur.precipitation * 10) / 10,
    windSpeedKmh: Math.round(cur.wind_speed_10m * 10) / 10,
    cloudCoverPct: clamp(Math.round(cur.cloud_cover), 0, 100),
    shortwaveRadiationWm2: Math.round(cur.shortwave_radiation),
    hourlyNext6h,
  };
}
