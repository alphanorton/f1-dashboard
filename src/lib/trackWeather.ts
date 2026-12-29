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

export type WeatherSource = 'open-meteo' | 'met-no';

export interface CircuitLiveWeather {
  /** Which provider produced this forecast. */
  source: WeatherSource;
  /** When this forecast was fetched from the provider (ISO timestamp). */
  fetchedAt?: string;
  /**
   * True when both providers failed and this is the last good forecast from
   * cache. The UI must label it stale with its age; it is never presented
   * as a live reading.
   */
  isStale?: boolean;
  /** Why the live providers failed, when `isStale` is true. */
  staleReason?: string;
  /**
   * True when `rainProbabilityPct` / `peakRainNext6hPct` are derived from forecast precipitation
   * amounts (MET Norway does not publish a probability) rather than a provider-supplied probability.
   */
  rainProbabilityIsEstimate: boolean;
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

const REQUEST_TIMEOUT_MS = 7500;
let weatherProxyState: 'unknown' | 'ok' | 'unavailable' = 'unknown';

export function configureWeatherClient(state: 'unknown' | 'ok' | 'unavailable' = 'unknown'): void {
  weatherProxyState = state;
}

/* ------------------------------------------------------------------ */
/* Last-good forecast cache (stale fallback)                           */
/*                                                                     */
/* Every successful forecast is cached per circuit coordinates (memory */
/* + localStorage). When both Open-Meteo and MET Norway fail, the      */
/* cached forecast is returned marked `isStale` with its fetch time,   */
/* so the widget can show it with an honest stale label instead of an  */
/* error. Forecasts older than 24h are not served at all: a day-old    */
/* "current weather" would be misleading even when labelled.           */
/* ------------------------------------------------------------------ */

export const WEATHER_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const WEATHER_CACHE_PREFIX = 'f1-circuit-weather-v1';
const weatherMemoryCache = new Map<string, CircuitLiveWeather>();

function weatherCacheKey(latitude: number, longitude: number): string {
  return `${WEATHER_CACHE_PREFIX}:${latitude.toFixed(4)},${longitude.toFixed(4)}`;
}

function isUsableCachedWeather(value: unknown): value is CircuitLiveWeather {
  if (!value || typeof value !== 'object') return false;
  const w = value as CircuitLiveWeather;
  return (
    (w.source === 'open-meteo' || w.source === 'met-no') &&
    typeof w.fetchedAt === 'string' &&
    Number.isFinite(Date.parse(w.fetchedAt)) &&
    typeof w.airTempC === 'number' &&
    typeof w.trackTempC === 'number' &&
    typeof w.conditionLabel === 'string' &&
    Array.isArray(w.hourlyNext6h)
  );
}

export function readCachedCircuitWeather(
  latitude: number,
  longitude: number,
  now = Date.now(),
): CircuitLiveWeather | null {
  const key = weatherCacheKey(latitude, longitude);
  const candidates: unknown[] = [weatherMemoryCache.get(key)];
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    if (raw) candidates.push(JSON.parse(raw));
  } catch {
    // Corrupt/blocked storage just means no persistent cache.
  }
  for (const candidate of candidates) {
    if (!isUsableCachedWeather(candidate)) continue;
    const ageMs = now - Date.parse(candidate.fetchedAt as string);
    if (ageMs >= 0 && ageMs <= WEATHER_CACHE_MAX_AGE_MS) return candidate;
  }
  return null;
}

export function writeCachedCircuitWeather(
  weather: CircuitLiveWeather,
  requestedLatitude?: number,
  requestedLongitude?: number,
): void {
  const stamped: CircuitLiveWeather = {
    ...weather,
    fetchedAt: weather.fetchedAt ?? new Date().toISOString(),
    isStale: false,
    staleReason: undefined,
  };
  // Key by the requested coordinates: providers snap to their own grid, so
  // the returned latitude/longitude may differ in the last decimals.
  const key = weatherCacheKey(requestedLatitude ?? stamped.latitude, requestedLongitude ?? stamped.longitude);
  weatherMemoryCache.set(key, stamped);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, JSON.stringify(stamped));
    }
  } catch {
    // Quota/private-mode failures just mean no persistent cache.
  }
}

/** Test hook: forget every cached forecast. */
export function clearCircuitWeatherCache(): void {
  weatherMemoryCache.clear();
  try {
    if (typeof localStorage === 'undefined') return;
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key?.startsWith(WEATHER_CACHE_PREFIX)) keys.push(key);
    }
    keys.forEach((key) => localStorage.removeItem(key));
  } catch {
    // Nothing to clear if storage is unavailable.
  }
}

/** Human age for a stale forecast, e.g. "12 min ago" / "3 h ago". */
export function formatWeatherAge(fetchedAt: string | undefined, now = Date.now()): string {
  if (!fetchedAt) return 'earlier';
  const ageMs = now - Date.parse(fetchedAt);
  if (!Number.isFinite(ageMs) || ageMs < 60_000) return 'just now';
  const minutes = Math.round(ageMs / 60_000);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return `${hours} h ago`;
}

export function describeWeatherCode(code: number): {
  label: string;
  kind: WeatherVisualKind;
} {
  // WMO weather interpretation codes as used by Open-Meteo.
  switch (code) {
    case 0:
      return { label: 'Clear sky', kind: 'clear' };
    case 1:
      return { label: 'Mainly clear', kind: 'partly_cloudy' };
    case 2:
      return { label: 'Partly cloudy', kind: 'partly_cloudy' };
    case 3:
      return { label: 'Overcast', kind: 'cloudy' };
    case 45:
    case 48:
      return { label: 'Fog / mist', kind: 'fog' };
    case 51:
      return { label: 'Light drizzle', kind: 'rain' };
    case 53:
      return { label: 'Drizzle', kind: 'rain' };
    case 55:
      return { label: 'Dense drizzle', kind: 'rain' };
    case 56:
    case 57:
      return { label: 'Freezing drizzle', kind: 'rain' };
    case 61:
      return { label: 'Light rain', kind: 'rain' };
    case 63:
      return { label: 'Moderate rain', kind: 'rain' };
    case 65:
      return { label: 'Heavy rain', kind: 'rain' };
    case 66:
    case 67:
      return { label: 'Freezing rain', kind: 'rain' };
    case 71:
    case 73:
    case 75:
    case 77:
      return { label: 'Snow / wintry', kind: 'cloudy' };
    case 80:
      return { label: 'Light rain showers', kind: 'rain' };
    case 81:
      return { label: 'Rain showers', kind: 'rain' };
    case 82:
      return { label: 'Violent rain showers', kind: 'rain' };
    case 85:
    case 86:
      return { label: 'Snow showers', kind: 'cloudy' };
    case 95:
      return { label: 'Thunderstorm', kind: 'storm' };
    case 96:
    case 99:
      return { label: 'Thunderstorm with hail', kind: 'storm' };
    default:
      return { label: 'Variable conditions', kind: 'partly_cloudy' };
  }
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
  const trackTemp =
    params.airTempC +
    Math.max(params.precipitationMm > 0.1 ? -1.5 : 0.4, baseOffset + solarDelta + wetCooling);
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

interface MetNoTimeseriesEntry {
  time: string;
  data: {
    instant?: {
      details?: {
        air_temperature?: number;
        relative_humidity?: number;
        cloud_area_fraction?: number;
        wind_speed?: number;
      };
    };
    next_1_hours?: {
      summary?: { symbol_code?: string };
      details?: { precipitation_amount?: number };
    };
    next_6_hours?: {
      summary?: { symbol_code?: string };
      details?: { precipitation_amount?: number };
    };
  };
}

interface MetNoResponse {
  geometry?: { coordinates?: [number, number, number?] };
  properties?: { timeseries?: MetNoTimeseriesEntry[] };
}

function formatHourLabel(isoLocal: string): string {
  const m = isoLocal.match(/T(\d{2}:\d{2})/);
  return m ? m[1] : isoLocal.slice(11, 16) || isoLocal;
}

export function parseOpenMeteoResponse(raw: OpenMeteoResponse): CircuitLiveWeather {
  if (!raw.current) {
    throw new Error('Open-Meteo response missing current observations');
  }

  const cur = raw.current;
  const times = raw.hourly?.time ?? [];
  const curHourKey = cur.time.slice(0, 13);
  let startIdx = times.findIndex((t) => t.slice(0, 13) >= curHourKey);
  if (startIdx < 0) startIdx = 0;

  const currentRainProb = clamp(
    Math.round(raw.hourly?.precipitation_probability?.[startIdx] ?? (cur.precipitation > 0 ? 85 : 0)),
    0,
    100,
  );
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

  const peakRainNext6hPct = Math.max(currentRainProb, ...hourlyNext6h.map((h) => h.rainProbabilityPct));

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
    source: 'open-meteo',
    rainProbabilityIsEstimate: false,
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

function metNoSymbolToInfo(symbol: string): {
  code: number;
  label: string;
  kind: WeatherVisualKind;
  rainProbHint: number;
} {
  const s = symbol.toLowerCase();
  if (s.includes('thunder')) {
    return { code: 95, label: 'Thunderstorm', kind: 'storm', rainProbHint: 85 };
  }
  if (s.includes('heavyrain')) {
    return { code: 65, label: 'Heavy rain', kind: 'rain', rainProbHint: 90 };
  }
  if (s.includes('sleet')) {
    return { code: 67, label: 'Sleet', kind: 'rain', rainProbHint: 65 };
  }
  if (s.includes('snow')) {
    return { code: 73, label: 'Snow / wintry', kind: 'cloudy', rainProbHint: 20 };
  }
  if (s.includes('lightrain')) {
    return { code: 61, label: 'Light rain', kind: 'rain', rainProbHint: 55 };
  }
  if (s.includes('rain')) {
    return { code: 63, label: 'Rain', kind: 'rain', rainProbHint: 65 };
  }
  if (s.includes('fog')) {
    return { code: 45, label: 'Fog / mist', kind: 'fog', rainProbHint: 10 };
  }
  if (s.includes('partlycloudy') || s.includes('fair')) {
    return { code: 2, label: 'Partly cloudy', kind: 'partly_cloudy', rainProbHint: 10 };
  }
  if (s.includes('cloudy')) {
    return { code: 3, label: 'Overcast', kind: 'cloudy', rainProbHint: 15 };
  }
  if (s.includes('clearsky')) {
    return { code: 0, label: 'Clear sky', kind: 'clear', rainProbHint: 0 };
  }
  return { code: 1, label: 'Variable conditions', kind: 'partly_cloudy', rainProbHint: 10 };
}

export function parseMetNoResponse(raw: MetNoResponse, latitude: number, longitude: number): CircuitLiveWeather {
  const series = raw.properties?.timeseries;
  if (!Array.isArray(series) || series.length === 0) {
    throw new Error('MET Norway response missing timeseries data');
  }

  const entryToPoint = (e: MetNoTimeseriesEntry) => {
    const det = e.data.instant?.details ?? {};
    const sym = e.data.next_1_hours?.summary?.symbol_code ?? e.data.next_6_hours?.summary?.symbol_code ?? '';
    const precipMm = Number(e.data.next_1_hours?.details?.precipitation_amount ?? 0);
    const info = metNoSymbolToInfo(sym);
    const isDay = !sym.includes('_night');
    const cloud = clamp(Number(det.cloud_area_fraction ?? 50), 0, 100);
    const airTempC = Number(det.air_temperature ?? 20);
    const windSpeedKmh = Number(det.wind_speed ?? 0) * 3.6;
    const humidityPct = clamp(Math.round(Number(det.relative_humidity ?? 55)), 0, 100);
    const estRad = isDay ? Math.round((1 - 0.72 * (cloud / 100)) * 680) : 0;
    const rainProb =
      precipMm >= 1.0
        ? 90
        : precipMm >= 0.2
          ? 70
          : precipMm > 0
            ? 45
            : info.rainProbHint;

    return {
      timeIso: e.time,
      hourLabel: `${formatHourLabel(e.time)} UTC`,
      airTempC: Math.round(airTempC * 10) / 10,
      trackTempC: estimateTrackTemperatureC({
        airTempC,
        shortwaveRadiationWm2: estRad,
        cloudCoverPct: cloud,
        windSpeedKmh,
        precipitationMm: precipMm,
        isDay,
      }),
      rainProbabilityPct: rainProb,
      humidityPct,
      weatherCode: info.code,
      visualKind: info.kind,
      label: info.label,
      precipitationMm: Math.round(precipMm * 10) / 10,
      windSpeedKmh: Math.round(windSpeedKmh * 10) / 10,
      cloudCoverPct: Math.round(cloud),
      shortwaveRadiationWm2: estRad,
      isDay,
    };
  };

  const cur = entryToPoint(series[0]);
  const hourlyNext6h: HourlyForecastPoint[] = series.slice(1, 7).map((item) => {
    const pt = entryToPoint(item);
    return {
      timeIso: pt.timeIso,
      hourLabel: formatHourLabel(pt.timeIso),
      airTempC: pt.airTempC,
      trackTempC: pt.trackTempC,
      rainProbabilityPct: pt.rainProbabilityPct,
      humidityPct: pt.humidityPct,
      weatherCode: pt.weatherCode,
      visualKind: pt.visualKind,
    };
  });

  const peakRainNext6hPct = Math.max(cur.rainProbabilityPct, ...hourlyNext6h.map((h) => h.rainProbabilityPct));

  return {
    source: 'met-no',
    rainProbabilityIsEstimate: true,
    latitude: raw.geometry?.coordinates?.[1] ?? latitude,
    longitude: raw.geometry?.coordinates?.[0] ?? longitude,
    timezone: 'UTC',
    observedTime: cur.timeIso,
    observedHourLabel: `${formatHourLabel(cur.timeIso)} UTC`,
    isDay: cur.isDay,
    weatherCode: cur.weatherCode,
    conditionLabel: cur.label,
    visualKind: cur.visualKind,
    airTempC: cur.airTempC,
    trackTempC: cur.trackTempC,
    humidityPct: cur.humidityPct,
    rainProbabilityPct: cur.rainProbabilityPct,
    peakRainNext6hPct,
    precipitationMm: cur.precipitationMm,
    windSpeedKmh: cur.windSpeedKmh,
    cloudCoverPct: cur.cloudCoverPct,
    shortwaveRadiationWm2: cur.shortwaveRadiationWm2,
    hourlyNext6h,
  };
}

async function fetchJsonWithTimeout<T>(url: string, signal?: AbortSignal): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`Request timed out after ${REQUEST_TIMEOUT_MS}ms`)), REQUEST_TIMEOUT_MS);

  const onCallerAbort = () => controller.abort(signal?.reason ?? new Error('Aborted'));
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timer);
      const err = new Error('Aborted');
      err.name = 'AbortError';
      throw err;
    }
    signal.addEventListener('abort', onCallerAbort, { once: true });
  }

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      throw new Error(`Unexpected response type (${contentType || 'unknown'})`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onCallerAbort);
  }
}

export async function fetchCircuitLiveWeather(
  latitude: number,
  longitude: number,
  signal?: AbortSignal,
): Promise<CircuitLiveWeather> {
  const query =
    `latitude=${encodeURIComponent(latitude)}&longitude=${encodeURIComponent(longitude)}` +
    `&current=temperature_2m,relative_humidity_2m,precipitation,weather_code,cloud_cover,wind_speed_10m,shortwave_radiation,is_day` +
    `&hourly=temperature_2m,relative_humidity_2m,precipitation_probability,shortwave_radiation,wind_speed_10m,cloud_cover,weather_code` +
    `&forecast_days=2&timezone=auto`;

  const canUseSameOriginProxy =
    typeof window !== 'undefined' &&
    typeof window.location?.origin === 'string' &&
    /^https?:/i.test(window.location.origin) &&
    weatherProxyState !== 'unavailable';

  const openMeteoUrls = canUseSameOriginProxy
    ? [`/api/weather/forecast?${query}`, `https://api.open-meteo.com/v1/forecast?${query}`]
    : [`https://api.open-meteo.com/v1/forecast?${query}`];

  const failures: string[] = [];

  for (const url of openMeteoUrls) {
    const isProxy = url.startsWith('/api/');
    try {
      const raw = await fetchJsonWithTimeout<OpenMeteoResponse>(url, signal);
      const parsed = { ...parseOpenMeteoResponse(raw), fetchedAt: new Date().toISOString(), isStale: false };
      if (isProxy) weatherProxyState = 'ok';
      writeCachedCircuitWeather(parsed, latitude, longitude);
      return parsed;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError' && signal?.aborted) {
        throw err;
      }
      if (isProxy && weatherProxyState === 'unknown') {
        weatherProxyState = 'unavailable';
      }
      failures.push(`${isProxy ? 'Open-Meteo proxy' : 'Open-Meteo'}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Backup meteorological provider (MET Norway Locationforecast 2.0)
  const metLat = latitude.toFixed(4);
  const metLon = longitude.toFixed(4);
  const metNoUrls = canUseSameOriginProxy && weatherProxyState === 'ok'
    ? [
        `/api/metno/compact?lat=${metLat}&lon=${metLon}`,
        `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${metLat}&lon=${metLon}`,
      ]
    : [`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${metLat}&lon=${metLon}`];

  for (const url of metNoUrls) {
    const isProxy = url.startsWith('/api/');
    try {
      const raw = await fetchJsonWithTimeout<MetNoResponse>(url, signal);
      const parsed = {
        ...parseMetNoResponse(raw, latitude, longitude),
        fetchedAt: new Date().toISOString(),
        isStale: false,
      };
      writeCachedCircuitWeather(parsed, latitude, longitude);
      return parsed;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError' && signal?.aborted) {
        throw err;
      }
      failures.push(`${isProxy ? 'MET Norway proxy' : 'MET Norway'}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const cached = readCachedCircuitWeather(latitude, longitude);
  if (cached) {
    return {
      ...cached,
      isStale: true,
      staleReason: failures.join(' · ') || 'Unable to fetch weather forecast',
    };
  }
  throw new Error(failures.join(' · ') || 'Unable to fetch weather forecast');
}
