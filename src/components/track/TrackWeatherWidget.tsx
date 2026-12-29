import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSun,
  Droplets,
  Moon,
  RefreshCw,
  Sun,
  Thermometer,
  Umbrella,
} from 'lucide-react';
import {
  assessTyreWeatherImpact,
  fetchCircuitLiveWeather,
  formatWeatherAge,
  type WeatherVisualKind,
} from '@/lib/trackWeather';
import { fetchOpenF1 } from '@/lib/openf1Client';
import { cn } from '@/lib/utils';

/** One token, e.g. "47.9°C" — never split across JSX text nodes. */
export function formatTemperatureC(value: number): string {
  return `${value.toFixed(1)}°C`;
}

export interface TrackWeatherWidgetProps {
  circuitId: string;
  circuitName: string;
  city: string;
  country: string;
  latitude: number | null;
  longitude: number | null;
  sessionKey?: number | null;
  /** Clarifies that this is today's forecast at the circuit, not race-day weather. */
  contextNote?: string;
}

interface OpenF1WeatherSample {
  date: string;
  air_temperature: number;
  track_temperature: number;
  humidity: number;
  rainfall: number;
  wind_speed: number;
}

function WeatherConditionIcon({
  kind,
  isDay,
  className,
}: {
  kind: WeatherVisualKind;
  isDay?: boolean;
  className?: string;
}) {
  switch (kind) {
    case 'clear':
      return isDay === false ? (
        <Moon className={cn('text-sky-300', className)} aria-hidden="true" />
      ) : (
        <Sun className={cn('text-amber-400', className)} aria-hidden="true" />
      );
    case 'partly_cloudy':
      return <CloudSun className={cn('text-amber-300', className)} aria-hidden="true" />;
    case 'fog':
      return <CloudFog className={cn('text-gray-400', className)} aria-hidden="true" />;
    case 'rain':
      return <CloudRain className={cn('text-sky-400', className)} aria-hidden="true" />;
    case 'storm':
      return <CloudLightning className={cn('text-amber-400', className)} aria-hidden="true" />;
    default:
      return <Cloud className={cn('text-gray-300', className)} aria-hidden="true" />;
  }
}

const TONE_STYLE: Record<
  'wet' | 'caution' | 'hot' | 'cool' | 'nominal',
  { text: string; bg: string; border: string }
> = {
  wet: {
    text: 'text-sky-300',
    bg: 'bg-sky-500/10',
    border: 'border-sky-500/30',
  },
  caution: {
    text: 'text-amber-300',
    bg: 'bg-amber-500/10',
    border: 'border-amber-500/30',
  },
  hot: {
    text: 'text-orange-300',
    bg: 'bg-orange-500/10',
    border: 'border-orange-500/30',
  },
  cool: {
    text: 'text-cyan-300',
    bg: 'bg-cyan-500/10',
    border: 'border-cyan-500/30',
  },
  nominal: {
    text: 'text-emerald-300',
    bg: 'bg-emerald-500/10',
    border: 'border-emerald-500/30',
  },
};

export function TrackWeatherWidget({
  circuitId,
  circuitName,
  city,
  country,
  latitude,
  longitude,
  sessionKey,
  contextNote,
}: TrackWeatherWidgetProps) {
  const [sensorBySession, setSensorBySession] = useState<Record<number, OpenF1WeatherSample | null>>({});
  const [sensorLoading, setSensorLoading] = useState(false);

  const hasCoords =
    typeof latitude === 'number' &&
    Number.isFinite(latitude) &&
    typeof longitude === 'number' &&
    Number.isFinite(longitude);

  const {
    data: weather,
    isLoading,
    isFetching,
    error,
    refetch,
  } = useQuery({
    queryKey: ['circuit-weather', circuitId, latitude, longitude],
    enabled: hasCoords,
    staleTime: 10 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
    retry: 1,
    queryFn: ({ signal }) => fetchCircuitLiveWeather(latitude as number, longitude as number, signal),
  });

  const sessionSensor = sessionKey != null ? sensorBySession[sessionKey] : undefined;

  const loadSessionSensor = async () => {
    if (sessionKey == null || sensorLoading) return;
    setSensorLoading(true);
    try {
      const list = await fetchOpenF1<OpenF1WeatherSample>(`/weather?session_key=${sessionKey}`);
      const latest = list.length > 0 ? list[list.length - 1] : null;
      setSensorBySession((prev) => ({ ...prev, [sessionKey]: latest }));
    } catch {
      setSensorBySession((prev) => ({ ...prev, [sessionKey]: null }));
    } finally {
      setSensorLoading(false);
    }
  };

  if (!hasCoords) {
    return null;
  }

  if (isLoading) {
    return (
      <div
        className="rounded-xl border border-gray-800 bg-[#0d1015] p-4 sm:p-5"
        aria-label="Loading track weather forecast"
      >
        <div className="flex items-center justify-between">
          <div className="h-4 w-48 animate-pulse rounded bg-gray-800" />
          <div className="h-7 w-24 animate-pulse rounded bg-gray-800" />
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="h-16 animate-pulse rounded bg-gray-800/70" />
          <div className="h-16 animate-pulse rounded bg-gray-800/70" />
          <div className="h-16 animate-pulse rounded bg-gray-800/70" />
        </div>
      </div>
    );
  }

  if (error || !weather) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-800 bg-[#0d1015] px-4 py-3 text-xs text-gray-300">
        <div className="min-w-0">
          <p className="font-medium text-gray-200">
            Real-time weather forecast is temporarily unavailable for {circuitName}.
          </p>
          <p className="mt-0.5 text-[11px] text-gray-400">
            Check your internet connection, then retry.
          </p>
        </div>
        <button
          type="button"
          onClick={() => refetch()}
          className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-gray-700 bg-surface px-3 text-xs font-medium text-white hover:border-gray-500"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Retry forecast
        </button>
      </div>
    );
  }

  const guidance = assessTyreWeatherImpact(weather);
  const toneStyle = TONE_STYLE[guidance.tone];
  const rainDisplayPct = Math.max(weather.rainProbabilityPct, weather.precipitationMm > 0 ? 100 : 0);

  return (
    <section
      aria-label={`Weather forecast and tyre strategy impact for ${circuitName}`}
      className="rc-crimson-surface overflow-hidden rounded-2xl border"
    >
      {/* Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rose-300/15 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <WeatherConditionIcon kind={weather.visualKind} isDay={weather.isDay} className="h-5 w-5 shrink-0" />
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-white">
              {weather.isStale ? 'Last known weather at circuit (stale)' : 'Current weather at circuit'}
            </h3>
            <p className="truncate text-xs text-gray-400">
              {city}, {country} · Now at the circuit ·{' '}
              {weather.source === 'met-no'
                ? weather.observedHourLabel
                : `Local ${weather.observedHourLabel} (${weather.timezone})`}{' '}
              · {weather.conditionLabel}
            </p>
            {contextNote && <p className="text-[11px] font-medium text-amber-200/90">{contextNote}</p>}
            {weather.isStale && (
              <p role="status" className="text-[11px] font-medium text-amber-200/90">
                Stale forecast — live weather providers are unavailable, so this is the last good
                forecast from {formatWeatherAge(weather.fetchedAt)}. Treat it as indicative, not current.
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {sessionKey != null && sessionSensor === undefined && (
            <button
              type="button"
              onClick={loadSessionSensor}
              disabled={sensorLoading}
              className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-rose-300/20 bg-black/35 px-2.5 text-xs font-medium text-gray-200 transition-colors hover:border-rose-300/40 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red disabled:opacity-50"
            >
              {sensorLoading ? 'Loading sensor…' : 'Qualifying sensor'}
            </button>
          )}
          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            aria-label="Refresh weather forecast"
            className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-rose-300/20 bg-black/35 px-2.5 text-xs font-medium text-gray-200 transition-colors hover:border-rose-300/40 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red disabled:opacity-50"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', isFetching && 'animate-spin')} aria-hidden="true" />
            Refresh
          </button>
        </div>
      </div>

      {/* Primary Strategy Metrics (Chance of Rain · Track Temp · Humidity) */}
      <div className="grid grid-cols-1 divide-y divide-rose-300/10 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        {/* Chance of Rain */}
        <div className="px-4 py-3.5">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
            <Umbrella className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
            {weather.rainProbabilityIsEstimate ? 'Rain outlook (est.)' : 'Chance of rain'}
          </p>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              className={cn(
                'font-mono text-2xl font-bold tabular-nums',
                rainDisplayPct >= 50 ? 'text-sky-300' : rainDisplayPct >= 25 ? 'text-amber-300' : 'text-white',
              )}
            >
              {weather.rainProbabilityIsEstimate ? '~' : ''}
              {rainDisplayPct}%
            </span>
            <span className="font-mono text-xs text-gray-400 tabular-nums">
              {weather.precipitationMm > 0
                ? `${weather.precipitationMm.toFixed(1)} mm precip. now`
                : `6h peak ${weather.peakRainNext6hPct}%`}
            </span>
          </div>
        </div>

        {/* Track Temperature */}
        <div className="px-4 py-3.5">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
            <Thermometer className="h-3.5 w-3.5 text-orange-400" aria-hidden="true" />
            Track temperature
          </p>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              className={cn(
                'font-mono text-2xl font-bold tabular-nums whitespace-nowrap tracking-normal',
                weather.trackTempC >= 40
                  ? 'text-orange-300'
                  : weather.trackTempC < 23
                    ? 'text-cyan-300'
                    : 'text-white',
              )}
            >
              {formatTemperatureC(weather.trackTempC)}
            </span>
            <span className="font-mono text-xs text-gray-400 tabular-nums">
              {`Air ${formatTemperatureC(weather.airTempC)} · Est. surface`}
            </span>
          </div>
          {sessionSensor && (
            <p className="mt-1 font-mono text-[11px] text-amber-300 tabular-nums">
              {`Qualifying sensor: ${formatTemperatureC(sessionSensor.track_temperature)} track · ${formatTemperatureC(sessionSensor.air_temperature)} air`}
            </p>
          )}
          {sessionSensor === null && (
            <p className="mt-1 text-[11px] text-gray-500">
              No track sensor data recorded for this session.
            </p>
          )}
        </div>

        {/* Humidity */}
        <div className="px-4 py-3.5">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
            <Droplets className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
            Humidity
          </p>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold text-white tabular-nums">
              {weather.humidityPct}%
            </span>
            <span className="font-mono text-xs text-gray-400 tabular-nums">
              Wind {weather.windSpeedKmh} km/h · Cloud {weather.cloudCoverPct}%
            </span>
          </div>
        </div>
      </div>

      {/* Tyre Strategy Impact + Next 6h Hourly Strip */}
      <div className="grid grid-cols-1 gap-4 border-t border-rose-300/12 bg-black/25 px-4 py-3.5 lg:grid-cols-12 lg:items-center">
        <div className={cn('rounded-xl border px-3 py-2.5 lg:col-span-6', toneStyle.bg, toneStyle.border)}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={cn('text-xs font-bold', toneStyle.text)}>
              Tyre strategy impact · {guidance.headline}
            </span>
            <span className="font-mono text-[11px] font-semibold text-white">
              {guidance.compoundBias}
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-gray-300">{guidance.explanation}</p>
        </div>

        {weather.hourlyNext6h.length > 0 && (
          <div className="lg:col-span-6">
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
              Next 6-hour track progression{weather.source === 'met-no' ? ' (UTC)' : ''}
            </p>
            <div className="grid grid-cols-6 gap-1.5">
              {weather.hourlyNext6h.map((h) => (
                <div
                  key={h.timeIso}
                  className="flex flex-col items-center rounded-lg border border-rose-300/12 bg-[#120d13]/85 px-1.5 py-2 text-center"
                >
                  <span className="font-mono text-[11px] text-gray-400 tabular-nums">{h.hourLabel}</span>
                  <WeatherConditionIcon kind={h.visualKind} isDay={h.trackTempC - h.airTempC > 3} className="my-1 h-4 w-4" />
                  <span className="font-mono text-xs font-bold text-white tabular-nums">
                    {Math.round(h.trackTempC)}°
                  </span>
                  <span
                    className={cn(
                      'font-mono text-[11px] tabular-nums',
                      h.rainProbabilityPct >= 40 ? 'text-sky-300' : 'text-gray-400',
                    )}
                  >
                    {weather.rainProbabilityIsEstimate ? '~' : ''}{h.rainProbabilityPct}% rain
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <p className="border-t border-rose-300/12 px-4 py-2 text-[11px] leading-relaxed text-gray-500">
        {weather.isStale
          ? `Stale: last good forecast fetched ${formatWeatherAge(weather.fetchedAt)}; both live providers failed on the latest refresh. `
          : ''}
        {weather.source === 'met-no'
          ? 'Source: MET Norway (fallback). Rain outlook is estimated from forecast precipitation, not a model probability. '
          : 'Source: Open-Meteo. '}
        Track temperature is a model estimate from air temperature, sunshine, cloud, wind and rain, not a sensor
        reading. This shows conditions at the circuit now, not the race-weekend forecast.
      </p>
    </section>
  );
}
