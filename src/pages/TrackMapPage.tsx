import React, { lazy, Suspense, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/Skeleton';
import { CircuitImage } from '@/components/track/CircuitImage';
import { CircuitComparison } from '@/components/track/CircuitComparison';
import {
  CircuitInteractiveMap,
  type CornerDemandFilter,
  type OverlayMode,
} from '@/components/track/CircuitInteractiveMap';
import { Map as MapIcon, MapPin, Flag, ChevronLeft, ChevronRight, Crown, Gauge, Loader2, RefreshCw } from 'lucide-react';

const TrackWeatherWidget = lazy(() =>
  import('@/components/track/TrackWeatherWidget').then((m) => ({ default: m.TrackWeatherWidget })),
);
import { useChampion } from '@/hooks/useChampion';
import { useAppStore } from '@/hooks/useAppStore';
import { getGrandPrixCalendar } from '@/services/f1DataService';
import { summarizeCalendarCounts, type GrandPrixCalendar } from '@/models/grandPrix';
import {
  buildSeasonCircuitList,
  computeRaceDistanceKm,
  layoutVintageNote,
  sameLayoutAsSeason,
  type SeasonCircuit,
} from '@/components/track/seasonCircuits';
import { logger } from '@/lib/logger';
import { circuitSlug, getTrackPath } from '@/lib/trackPaths';
import {
  isValidTrackZonesEntry,
  type TrackZonesDerived,
  type TrackZonesFile,
} from '@/lib/trackZones';
import {
  layoutReferenceNote,
  selectLayoutVariant,
  type TrackLayoutVariantsFile,
} from '@/lib/trackLayoutVariants';
import { cornerNamesFor, mappedOfficialCorner } from '@/lib/cornerNames';
import { getCircuitPhoto } from '@/lib/circuitPhotos';
import { getFlagUrl } from '@/lib/flags';
import { FlagImage } from '@/components/ui/FlagImage';
import { PageHeader } from '@/components/ui/PageHeader';
import { PageLoader } from '@/components/ui/PageLoader';
import { ErrorState } from '@/components/ui/ErrorState';
import { useCachedData } from '@/hooks/useCachedData';
import { fetchOpenF1, OpenF1Error } from '@/lib/openf1Client';
import { formatLapTime } from '@/lib/motion';
import {
  buildCircuitCornerTelemetry,
  gearToColor,
  speedTierColor,
  type CircuitCornerTelemetryDataset,
  type CornerTelemetrySeasonMap,
  type OpenF1CarSample,
  type OpenF1LocationSample,
} from '@/lib/cornerTelemetry';

type Circuit = SeasonCircuit;

interface CircuitsData {
  season: number;
  circuits: Circuit[];
}

interface CornerTelemetryFile {
  season: number;
  generatedAt: string;
  circuits: CornerTelemetrySeasonMap;
}

interface WorldTourLocationsFile {
  locations: Array<{
    calendarCircuit: string;
    trackMapId: string | null;
    latitude: number;
    longitude: number;
  }>;
}

interface OpenF1Driver {
  driver_number: number;
  full_name?: string | null;
  broadcast_name?: string | null;
  name_acronym?: string | null;
  team_name?: string | null;
}

interface OpenF1Lap {
  lap_number: number;
  driver_number: number;
  lap_duration: number | null;
  is_pit_out_lap?: boolean;
  date_start: string | null;
}

/** "1:19.813 (Charles Leclerc, Ferrari, 2024)" -> parts, when the record string follows that shape. */
function parseLapRecord(record: string): { time: string | null; rest: string | null } {
  const m = record.match(/^([\d:.]+)\s*\((.+?),\s*(\d{4})\)$/);
  if (!m) return { time: null, rest: record || null };
  return { time: m[1], rest: `${m[2]} · ${m[3]}` };
}

function deriveTrackCharacter(dataset: CircuitCornerTelemetryDataset): {
  title: string;
  detail: string;
} {
  const { summary, corners } = dataset;
  const total = Math.max(1, corners.length);
  const slowRatio = summary.slowCorners / total;
  const fastRatio = summary.fastCorners / total;

  if (summary.heavyBrakingZones >= 5 && slowRatio >= 0.3) {
    return {
      title: 'Heavy braking & traction',
      detail: `${summary.heavyBrakingZones} heavy braking zones · ${summary.slowCorners} slow corners (<115 km/h)`,
    };
  }
  if (fastRatio >= 0.45 && summary.avgCornerSpeedKmh >= 175) {
    return {
      title: 'High-speed aero circuit',
      detail: `${summary.fastCorners} fast corners (175+ km/h) · ${summary.avgCornerSpeedKmh} km/h corner avg`,
    };
  }
  if (summary.slowCorners >= 5 && summary.topSpeedKmh < 305) {
    return {
      title: 'Tight technical layout',
      detail: `Low ${summary.lowestApexSpeedKmh} km/h min apex · G${summary.dominantCornerGear} most used`,
    };
  }
  return {
    title: 'Balanced all-round demands',
    detail: `${summary.slowCorners} slow · ${summary.mediumCorners} medium · ${summary.fastCorners} fast corners`,
  };
}

export function TrackMapPage() {
  const selectedSeason = useAppStore((s) => s.selectedSeason);
  const { data, loading, error: circuitsError, refetch } = useCachedData<CircuitsData>('circuits', '/data/circuits.json');
  const [calendar, setCalendar] = useState<GrandPrixCalendar | null>(null);
  const [calendarLoading, setCalendarLoading] = useState(true);
  const [calendarError, setCalendarError] = useState<string | null>(null);
  const [calendarTick, setCalendarTick] = useState(0);
  const { data: telemetryFile, error: telemetryError } = useCachedData<CornerTelemetryFile>(
    'corner_telemetry_2026',
    '/data/corner_telemetry_2026.json',
  );
  const { data: locationsFile } = useCachedData<WorldTourLocationsFile>(
    'world_tour_locations_2026',
    '/data/world-tour-locations-2026.json',
  );
  const { data: zonesFile } = useCachedData<TrackZonesFile>(
    'track_zones',
    '/data/track-zones.json',
  );
  const { data: variantsFile } = useCachedData<TrackLayoutVariantsFile>(
    'track_layout_variants',
    '/data/track-layout-variants.json',
  );

  const [selectedCircuit, setSelectedCircuit] = useState<Circuit | null>(null);
  const [activeCorner, setActiveCorner] = useState<number | null>(null);
  const [overlayMode, setOverlayMode] = useState<OverlayMode>('corners');
  const [cornerFilter, setCornerFilter] = useState<CornerDemandFilter>('all');
  const [measuredNums, setMeasuredNums] = useState<number[]>([]);

  // Optional live driver comparison via OpenF1
  const [sessionDrivers, setSessionDrivers] = useState<Record<number, OpenF1Driver[]>>({});
  const [selectedDriverNum, setSelectedDriverNum] = useState<string>('default');
  const [customTelemetry, setCustomTelemetry] = useState<Record<string, CircuitCornerTelemetryDataset>>({});
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);

  const [searchParams, setSearchParams] = useSearchParams();
  const mapRef = useRef<HTMLDivElement | null>(null);
  const { champion, wins, winCount, season } = useChampion();
  const winAt = (c: { name: string }) => {
    const slug = circuitSlug(c.name);
    return slug ? wins.get(slug) ?? null : null;
  };
  const surname = champion?.name.split(' ').slice(-1)[0] ?? '';

  const pick = (c: Circuit, scroll = false) => {
    setSelectedCircuit(c);
    setActiveCorner(null);
    setMeasuredNums([]);
    setSelectedDriverNum('default');
    setCornerFilter('all');
    setLiveError(null);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('circuit', c.id);
        return next;
      },
      { replace: true },
    );
    if (scroll) mapRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  useEffect(() => {
    let cancelled = false;
    setCalendarLoading(true);
    setCalendarError(null);
    getGrandPrixCalendar(selectedSeason)
      .then((cal) => {
        if (!cancelled) {
          setCalendar(cal);
          setCalendarLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          logger.error('Failed to load season calendar for track map', { error: String(err) });
          setCalendar(null);
          setCalendarError(
            `The ${selectedSeason} calendar could not be loaded, so the circuit list below is the ${data?.season ?? 2026} archive instead.`,
          );
          setCalendarLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
    // data?.season is only used for the fallback message.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSeason, calendarTick]);

  const seasonList = useMemo(() => {
    if (!data?.circuits.length) return { circuits: [] as Circuit[], unmatched: [] };
    if (!calendar || calendar.season !== selectedSeason) {
      return { circuits: data.circuits as Circuit[], unmatched: [] };
    }
    return buildSeasonCircuitList(data.circuits, calendar.races);
  }, [data, calendar, selectedSeason]);
  const seasonCircuits = seasonList.circuits;

  useEffect(() => {
    if (!seasonCircuits.length) return;
    setSelectedCircuit((current) => {
      if (current && seasonCircuits.some((c) => c.id === current.id)) {
        return seasonCircuits.find((c) => c.id === current.id) ?? current;
      }
      const fromUrl = searchParams.get('circuit');
      return seasonCircuits.find((x) => x.id === fromUrl) ?? seasonCircuits[0];
    });
    // Only re-sync when the season list itself changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seasonCircuits]);

  const handleActiveCorner = useCallback((n: number | null) => setActiveCorner(n), []);
  const handleMeasured = useCallback((nums: number[]) => setMeasuredNums(nums), []);

  const telemetrySeason = telemetryFile?.season ?? null;
  const telemetryApplies = telemetrySeason !== null && telemetrySeason === selectedSeason;
  const baselineTelemetry: CircuitCornerTelemetryDataset | null = useMemo(() => {
    if (!selectedCircuit || !telemetryFile?.circuits || !telemetryApplies) return null;
    return telemetryFile.circuits[selectedCircuit.id] ?? null;
  }, [selectedCircuit, telemetryFile, telemetryApplies]);

  const activeTelemetry: CircuitCornerTelemetryDataset | null = useMemo(() => {
    if (!selectedCircuit) return null;
    if (selectedDriverNum !== 'default') {
      const customKey = `${selectedCircuit.id}:${selectedDriverNum}`;
      if (customTelemetry[customKey]) return customTelemetry[customKey];
    }
    return baselineTelemetry;
  }, [selectedCircuit, selectedDriverNum, customTelemetry, baselineTelemetry]);

  // Braking zones are a circuit feature: when the selected season has no
  // measured telemetry, draw them from the bundled reference lap of another
  // season — but only where the layout is unchanged, and labelled as such
  // in the legend. Corner speed/gear figures are never borrowed this way.
  const referenceBraking = useMemo(() => {
    if (!selectedCircuit || activeTelemetry || telemetrySeason === null) return null;
    if (!sameLayoutAsSeason(selectedCircuit.id, selectedSeason, telemetrySeason)) return null;
    const reference = telemetryFile?.circuits?.[selectedCircuit.id];
    if (!reference?.trackProfile?.length) return null;
    return { season: telemetrySeason, profile: reference.trackProfile };
  }, [selectedCircuit, activeTelemetry, telemetrySeason, telemetryFile, selectedSeason]);

  // Derived sector/DRS geometry: drawn only where the displayed season
  // used the same layout as the derivation season; otherwise the legend
  // states why instead of drawing geometry for a different circuit shape.
  const zonesEntry = useMemo(() => {
    if (!selectedCircuit) return null;
    const entry = zonesFile?.circuits?.[selectedCircuit.id];
    return isValidTrackZonesEntry(entry) ? entry : null;
  }, [selectedCircuit, zonesFile]);
  const derivedZones: TrackZonesDerived | null =
    zonesEntry?.status === 'derived' ? zonesEntry : null;
  const zonesDrawable = Boolean(
    derivedZones &&
      selectedCircuit &&
      sameLayoutAsSeason(selectedCircuit.id, selectedSeason, derivedZones.season),
  );
  const zonesUnavailableReason = useMemo(() => {
    if (zonesDrawable) return null;
    if (zonesEntry?.status === 'unavailable') return zonesEntry.reason;
    if (derivedZones) {
      return `derived from the ${derivedZones.season} layout, which differs from the ${selectedSeason} layout, so they are not drawn on this schematic`;
    }
    return 'not in the free data used here — not drawn, not estimated';
  }, [zonesDrawable, zonesEntry, derivedZones, selectedSeason]);

  // Season-specific historical layout variant, when the selected season
  // predates a layout change. A variant outline is used only when one is
  // actually bundled; otherwise the banner labels the current layout as a
  // reference with the old specs stated.
  const layoutVariant = useMemo(
    () =>
      selectedCircuit
        ? selectLayoutVariant(variantsFile, selectedCircuit.id, selectedSeason)
        : null,
    [variantsFile, selectedCircuit, selectedSeason],
  );
  const layoutNote = selectedCircuit
    ? layoutVariant
      ? layoutReferenceNote(layoutVariant, selectedSeason, {
          lengthKm: selectedCircuit.length,
          turns: selectedCircuit.turns,
        })
      : layoutVintageNote(selectedCircuit.id, selectedSeason)
    : null;

  const activeCoords = useMemo(() => {
    if (!selectedCircuit) return null;
    const fromFile = locationsFile?.locations.find(
      (l) => l.trackMapId === selectedCircuit.id || l.calendarCircuit === selectedCircuit.name,
    );
    if (fromFile) return fromFile;
    if (typeof selectedCircuit.latitude === 'number' && typeof selectedCircuit.longitude === 'number') {
      return {
        calendarCircuit: selectedCircuit.name,
        trackMapId: selectedCircuit.id,
        latitude: selectedCircuit.latitude,
        longitude: selectedCircuit.longitude,
      };
    }
    return null;
  }, [selectedCircuit, locationsFile]);

  // Fetch OpenF1 driver roster when the user opens or triggers live driver selection
  const loadDriversForSession = async (sessionKey: number) => {
    if (sessionDrivers[sessionKey]) return;
    setLiveLoading(true);
    setLiveError(null);
    try {
      const list = await fetchOpenF1<OpenF1Driver>(`/drivers?session_key=${sessionKey}`);
      const unique = new Map<number, OpenF1Driver>();
      for (const d of list) {
        if (!unique.has(d.driver_number)) unique.set(d.driver_number, d);
      }
      setSessionDrivers((prev) => ({
        ...prev,
        [sessionKey]: [...unique.values()].sort((a, b) => a.driver_number - b.driver_number),
      }));
    } catch (err) {
      setLiveError(err instanceof OpenF1Error ? err.message : 'Could not load driver roster from OpenF1');
    } finally {
      setLiveLoading(false);
    }
  };

  const handleSelectDriver = async (driverValue: string) => {
    setSelectedDriverNum(driverValue);
    setLiveError(null);
    if (driverValue === 'default' || !selectedCircuit || !baselineTelemetry) return;

    const customKey = `${selectedCircuit.id}:${driverValue}`;
    if (customTelemetry[customKey]) {
      setActiveCorner(null);
      return;
    }

    const driverNumber = Number(driverValue);
    if (!Number.isFinite(driverNumber)) return;

    setLiveLoading(true);
    try {
      const [trackPath, laps] = await Promise.all([
        getTrackPath(selectedCircuit.name),
        fetchOpenF1<OpenF1Lap>(
          `/laps?session_key=${baselineTelemetry.sessionKey}&driver_number=${driverNumber}`,
        ),
      ]);
      if (!trackPath) throw new Error('Track geometry unavailable');

      const valid = laps.filter(
        (l) => !l.is_pit_out_lap && typeof l.lap_duration === 'number' && l.lap_duration > 40 && l.date_start,
      );
      if (valid.length === 0) {
        throw new Error('No clean timed qualifying lap recorded for this driver in OpenF1');
      }
      const best = valid.reduce((a, b) => ((a.lap_duration as number) < (b.lap_duration as number) ? a : b));
      const t0 = Date.parse(best.date_start as string);
      const t1 = t0 + (best.lap_duration as number) * 1000;
      const sIso = encodeURIComponent(new Date(t0 - 300).toISOString());
      const eIso = encodeURIComponent(new Date(t1 + 300).toISOString());

      const [locations, carSamples] = await Promise.all([
        fetchOpenF1<OpenF1LocationSample>(
          `/location?session_key=${baselineTelemetry.sessionKey}&driver_number=${driverNumber}&date>=${sIso}&date<=${eIso}`,
        ),
        fetchOpenF1<OpenF1CarSample>(
          `/car_data?session_key=${baselineTelemetry.sessionKey}&driver_number=${driverNumber}&date>=${sIso}&date<=${eIso}`,
        ),
      ]);

      const roster = sessionDrivers[baselineTelemetry.sessionKey] ?? [];
      const drv = roster.find((d) => d.driver_number === driverNumber);
      const built = buildCircuitCornerTelemetry({
        circuitId: selectedCircuit.id,
        circuitSlug: baselineTelemetry.circuitSlug,
        season: baselineTelemetry.season,
        sessionKey: baselineTelemetry.sessionKey,
        sessionName: baselineTelemetry.sessionName,
        driverNumber,
        driverCode: drv?.name_acronym || `#${driverNumber}`,
        driverName: drv?.full_name || drv?.broadcast_name || `Driver #${driverNumber}`,
        teamName: drv?.team_name || undefined,
        lapNumber: best.lap_number,
        lapStartIso: best.date_start as string,
        lapDurationSec: best.lap_duration as number,
        trackPath,
        locations,
        carSamples,
      });

      if (!built) {
        throw new Error('Insufficient OpenF1 location/car telemetry on this driver lap');
      }

      setCustomTelemetry((prev) => ({ ...prev, [customKey]: built }));
      setActiveCorner(null);
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : 'Failed to load driver lap telemetry');
      setSelectedDriverNum('default');
    } finally {
      setLiveLoading(false);
    }
  };

  // Gear counts across corners for technical requirements bar
  const gearBreakdown = useMemo(() => {
    const counts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0 };
    if (!activeTelemetry) return counts;
    for (const c of activeTelemetry.corners) {
      if (counts[c.gear] !== undefined) counts[c.gear] += 1;
    }
    return counts;
  }, [activeTelemetry]);

  if (!loading && !data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Circuit maps" icon={MapIcon} />
        <ErrorState
          title="Could not load circuits"
          message={circuitsError ?? 'The circuit data is unavailable right now.'}
          onRetry={refetch}
        />
      </div>
    );
  }

  if (loading || !data || calendarLoading) {
    return <PageLoader message={`Loading ${selectedSeason} circuits...`} />;
  }

  if (seasonCircuits.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader title="Circuit maps" icon={MapIcon} />
        <ErrorState
          title={`No circuits for ${selectedSeason}`}
          message={
            calendarError ??
            `No circuit on the ${selectedSeason} calendar could be matched to circuit data.`
          }
          onRetry={() => setCalendarTick((t) => t + 1)}
        />
      </div>
    );
  }

  const activeRoster = baselineTelemetry ? sessionDrivers[baselineTelemetry.sessionKey] : undefined;

  const officialCornerNames = selectedCircuit ? cornerNamesFor(selectedCircuit.id) : null;
  const activeCircuitIndex = selectedCircuit ? seasonCircuits.findIndex((c) => c.id === selectedCircuit.id) : -1;
  const calendarCounts = calendar && calendar.season === selectedSeason ? summarizeCalendarCounts(calendar.races) : null;
  const formatCoords = (lat: number, lon: number) =>
    `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'} · ${Math.abs(lon).toFixed(2)}°${lon >= 0 ? 'E' : 'W'}`;

  return (
    <div className="track-map-page track-explorer-workspace relative space-y-6 overflow-x-clip">
      <div aria-hidden="true" className="rc-crimson-aura" />

      <PageHeader
        title="Circuit maps"
        subtitle={
          calendarCounts
            ? `${seasonCircuits.length} circuits on the ${selectedSeason} calendar (${calendarCounts.held} held, ${calendarCounts.remaining} remaining${calendarCounts.cancelled > 0 ? `, ${calendarCounts.cancelled} cancelled excluded` : ''})`
            : `${seasonCircuits.length} circuits`
        }
        icon={MapIcon}
      />

      {calendarError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          <span className="min-w-0">{calendarError}</span>
          <button
            type="button"
            onClick={() => setCalendarTick((t) => t + 1)}
            className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg border border-amber-400/40 px-3 font-semibold text-amber-100 hover:bg-amber-500/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Retry calendar
          </button>
        </div>
      )}
      {seasonList.unmatched.length > 0 && (
        <p role="status" className="rounded-xl border border-gray-700 bg-gray-900/60 px-4 py-3 text-xs text-gray-300">
          No circuit data is available yet for{' '}
          {seasonList.unmatched.map((r) => `${r.name} (${r.circuit})`).join(', ')}, so{' '}
          {seasonList.unmatched.length === 1 ? 'it is' : 'they are'} not listed below.
        </p>
      )}
      {telemetryError && !telemetryFile && (
        <p role="status" className="rounded-xl border border-gray-700 bg-gray-900/60 px-4 py-3 text-xs text-gray-300">
          Corner telemetry could not be loaded; circuit layouts and specs are unaffected.
        </p>
      )}
      {telemetrySeason !== null && !telemetryApplies && (
        <p role="status" className="rounded-xl border border-gray-700 bg-gray-900/60 px-4 py-3 text-xs text-gray-300">
          Measured corner speed/gear telemetry is only available for {telemetrySeason} Qualifying. It is
          hidden for {selectedSeason} rather than shown under the wrong season, and the corner guide below
          therefore lists documented corner names only — no speed or gear figures.
        </p>
      )}

      {selectedCircuit && layoutNote && (
        <p role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          {layoutNote}
        </p>
      )}

      <div className="track-overview-layout">
        {selectedCircuit && (
          <section className="track-command" aria-label="Selected circuit overview">
            <div className="track-command-mark"><MapIcon aria-hidden="true" /></div>
            <div className="track-command-name">
              <span className="gp-control-kicker">Circuit intelligence</span>
              <strong>{selectedCircuit.name}</strong>
              <small>
                {selectedCircuit.city}, {selectedCircuit.country}
                {activeCoords ? ` · ${formatCoords(activeCoords.latitude, activeCoords.longitude)}` : ''}
              </small>
            </div>
            <div className="track-command-stats">
              <div><strong>{selectedCircuit.length.toFixed(3)}</strong><span>KM LENGTH</span></div>
              <div><strong>{selectedCircuit.turns}</strong><span>CORNERS</span></div>
              <div><strong>{activeCircuitIndex + 1}/{seasonCircuits.length}</strong><span>IN {selectedSeason} CALENDAR</span></div>
            </div>
          </section>
        )}
      </div>

      {/* Circuit Selector */}
      <Card>
        <CardContent className="p-3.5 sm:p-4">
          <div className="track-circuit-picker flex min-w-0 flex-wrap items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-f1-red/30 bg-f1-red/15 text-[#FF5A5A]">
              <MapPin className="h-4 w-4" aria-hidden="true" />
            </span>
            <label htmlFor="circuit-select" className="sr-only">Select a circuit</label>
            <select
              id="circuit-select"
              value={selectedCircuit?.id || ''}
              onChange={(e) => {
                const circuit = seasonCircuits.find((c) => c.id === e.target.value);
                if (circuit) pick(circuit);
              }}
              className="h-11 w-full min-w-0 flex-1 rounded-xl border border-rose-300/20 bg-[#0d090f] px-3.5 text-sm font-medium text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red sm:min-w-[250px]"
            >
              {seasonCircuits.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.flag || '🏁'} {c.name} ({c.country})
                </option>
              ))}
            </select>
            {selectedCircuit && (
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Jump to previous circuit"
                  onClick={() => pick(seasonCircuits[(activeCircuitIndex - 1 + seasonCircuits.length) % seasonCircuits.length])}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-rose-300/20 bg-black/35 text-gray-300 transition-colors hover:border-rose-300/40 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Jump to next circuit"
                  onClick={() => pick(seasonCircuits[(activeCircuitIndex + 1) % seasonCircuits.length])}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-rose-300/20 bg-black/35 text-gray-300 transition-colors hover:border-rose-300/40 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Live Weather & Tyre Strategy Widget */}
      {selectedCircuit && activeCoords && (
        <Suspense fallback={<Skeleton className="h-36 w-full rounded-2xl" />}>
          <TrackWeatherWidget
            circuitId={selectedCircuit.id}
            circuitName={selectedCircuit.name}
            city={selectedCircuit.city}
            country={selectedCircuit.country}
            latitude={activeCoords.latitude}
            longitude={activeCoords.longitude}
            sessionKey={baselineTelemetry?.sessionKey ?? null}
            contextNote={
              selectedSeason < new Date().getFullYear()
                ? `Current forecast at the circuit today — not ${selectedSeason} race-day weather.`
                : 'Current forecast at the circuit — not a race-day forecast.'
            }
          />
        </Suspense>
      )}

      {/* Track Map Display */}
      {selectedCircuit && (
        <Card className="overflow-hidden scroll-mt-20" ref={mapRef as React.Ref<HTMLDivElement>}>
          <CardHeader className="border-b border-rose-300/15">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                {getFlagUrl(selectedCircuit.country) ? (
                  <FlagImage country={selectedCircuit.country} className="w-9 h-6 object-cover rounded-sm shadow-sm" />
                ) : (
                  <span className="text-3xl">🏁</span>
                )}
                <div>
                  <h2 className="text-2xl font-black tracking-tight text-white">{selectedCircuit.name}</h2>
                  <p className="text-xs text-gray-400 sm:text-sm">
                    {selectedCircuit.city}, {selectedCircuit.country}
                    {activeCoords ? (
                      <span className="ml-2 font-mono text-[11px] text-rose-200/75 tabular-nums">
                        · {formatCoords(activeCoords.latitude, activeCoords.longitude)}
                      </span>
                    ) : null}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {(() => {
                  const i = activeCircuitIndex;
                  const btn =
                    'inline-flex h-10 w-10 items-center justify-center rounded-xl border border-rose-300/20 bg-black/35 text-gray-300 transition-colors hover:border-rose-300/40 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red';
                  return (
                    <>
                      <button
                        type="button"
                        className={btn}
                        aria-label="Previous circuit"
                        onClick={() => pick(seasonCircuits[(i - 1 + seasonCircuits.length) % seasonCircuits.length])}
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        className={btn}
                        aria-label="Next circuit"
                        onClick={() => pick(seasonCircuits[(i + 1) % seasonCircuits.length])}
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </>
                  );
                })()}
                <span className="rounded-lg border border-rose-300/20 bg-black/35 px-3 py-1.5 font-mono text-xs text-gray-200 tabular-nums">
                  {selectedCircuit.length.toFixed(3)} km
                </span>
                <span className="rounded-lg border border-rose-300/20 bg-black/35 px-3 py-1.5 text-xs text-gray-200 tabular-nums">
                  {selectedCircuit.turns} turns
                </span>
              </div>
            </div>
          </CardHeader>

          <CardContent className="p-0">
            {/* Interactive circuit map with speed/gear overlay */}
            <CircuitInteractiveMap
              key={`${selectedCircuit.id}-${selectedSeason}`}
              circuit={
                layoutVariant?.path
                  ? {
                      ...selectedCircuit,
                      length: layoutVariant.lengthKm,
                      laps: layoutVariant.laps,
                      turns: layoutVariant.turns,
                    }
                  : selectedCircuit
              }
              className="tmx-stage bg-[#0b0d10]"
              telemetry={activeTelemetry}
              referenceBraking={referenceBraking}
              zones={derivedZones}
              zonesDrawable={zonesDrawable && !layoutVariant?.path}
              zonesUnavailableReason={zonesUnavailableReason}
              trackPathOverride={layoutVariant?.path ?? null}
              overlayMode={overlayMode}
              onOverlayModeChange={setOverlayMode}
              cornerFilter={cornerFilter}
              onCornerFilterChange={setCornerFilter}
              activeCorner={activeCorner}
              onActiveCornerChange={handleActiveCorner}
              onMeasuredCorners={handleMeasured}
              toolbarExtra={
                baselineTelemetry ? (
                  <div className="flex items-center gap-2">
                    <span className="hidden xl:inline text-[11px] font-mono text-gray-400 tabular-nums">
                      {baselineTelemetry.season} {baselineTelemetry.sessionName} ·{' '}
                      <strong className="text-gray-200">{activeTelemetry?.driverCode}</strong> L
                      {activeTelemetry?.lapNumber} (
                      {activeTelemetry ? formatLapTime(activeTelemetry.lapDurationSec) : '—'})
                    </span>
                    {activeRoster ? (
                      <select
                        aria-label="Select driver qualifying lap overlay"
                        value={selectedDriverNum}
                        disabled={liveLoading}
                        onChange={(e) => handleSelectDriver(e.target.value)}
                        className="h-8 rounded-lg border border-rose-300/20 bg-[#0d090f] px-2.5 text-xs text-gray-200 focus:border-f1-red focus:outline-none"
                      >
                        <option value="default">
                          Fastest ({baselineTelemetry.driverCode} · {formatLapTime(baselineTelemetry.lapDurationSec)})
                        </option>
                        {activeRoster.map((d) => (
                          <option key={d.driver_number} value={String(d.driver_number)}>
                            #{d.driver_number} {d.name_acronym || d.broadcast_name || d.full_name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <button
                        type="button"
                        onClick={() => loadDriversForSession(baselineTelemetry.sessionKey)}
                        disabled={liveLoading}
                        className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-rose-300/20 bg-[#0d090f] px-2.5 text-xs font-medium text-gray-200 transition-colors hover:border-rose-300/40 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red disabled:opacity-50"
                      >
                        {liveLoading ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        Switch driver
                      </button>
                    )}
                  </div>
                ) : null
              }
              fallback={
                <CircuitImage
                  circuitId={selectedCircuit.id}
                  name={selectedCircuit.name}
                  badge={
                    champion && winAt(selectedCircuit) ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-yellow-300/50 bg-black/70 px-3 py-1.5 text-xs font-bold text-yellow-300 backdrop-blur">
                        <Crown className="h-3.5 w-3.5" aria-hidden="true" /> {surname} won here · R
                        {winAt(selectedCircuit)!.round}
                      </span>
                    ) : undefined
                  }
                />
              }
              badge={
                champion && winAt(selectedCircuit) ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-yellow-300/50 bg-black/70 px-3 py-1.5 text-xs font-bold text-yellow-300 backdrop-blur">
                    <Crown className="h-3.5 w-3.5" aria-hidden="true" /> {surname} won here · R
                    {winAt(selectedCircuit)!.round}
                  </span>
                ) : undefined
              }
            />

            {liveError && (
              <div className="border-t border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-200">
                {liveError}
              </div>
            )}

            {activeTelemetry && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-rose-300/15 bg-black/25 px-4 py-2.5 text-xs text-gray-400">
                <span>
                  {activeTelemetry.season} {activeTelemetry.sessionName} ({activeTelemetry.driverName}, Lap {activeTelemetry.lapNumber}, {formatLapTime(activeTelemetry.lapDurationSec)})
                </span>
                <span className="font-mono text-[11px] text-rose-200/80 tabular-nums">
                  {activeTelemetry.corners.length} measured zones
                </span>
              </div>
            )}

            {/* Technical Requirements Summary Strip */}
            {activeTelemetry && (() => {
              const character = deriveTrackCharacter(activeTelemetry);
              const s = activeTelemetry.summary;
              const maxGearCount = Math.max(1, ...Object.values(gearBreakdown));
              return (
                <div className="border-t border-rose-300/15 bg-[#0e0a0f]/95 p-4 sm:p-5">
                  <p className="mb-3 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-gray-300">
                    <Gauge className="h-3.5 w-3.5 text-f1-red" aria-hidden="true" /> Technical corner requirements
                  </p>
                  <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
                    <div className="tmx-tile col-span-2 lg:col-span-2" style={{ borderBottomColor: 'rgba(225,6,0,.55)' }}>
                      <p className="tmx-tile-label">Circuit demand profile</p>
                      <p className="mt-1 text-base font-bold text-white">{character.title}</p>
                      <p className="tmx-tile-sub text-gray-400">{character.detail}</p>
                    </div>
                    <div className="tmx-tile">
                      <p className="tmx-tile-label">Speed envelope</p>
                      <p className="tmx-tile-value tabular-nums">
                        {s.lowestApexSpeedKmh}–{s.topSpeedKmh}
                        <span className="ml-1 text-xs font-normal text-gray-400">km/h</span>
                      </p>
                      <p className="tmx-tile-sub">Apex min to trap peak</p>
                    </div>
                    <div className="tmx-tile">
                      <p className="tmx-tile-label">Avg corner speed</p>
                      <p className="tmx-tile-value tabular-nums">
                        {s.avgCornerSpeedKmh}
                        <span className="ml-1 text-xs font-normal text-gray-400">km/h</span>
                      </p>
                      <p className="tmx-tile-sub">Across {activeTelemetry.corners.length} measured corners</p>
                    </div>
                    <div className="tmx-tile">
                      <p className="tmx-tile-label">Gear utilization</p>
                      <div className="mt-1.5 flex items-end gap-1" aria-label="Corner gear distribution">
                        {[1, 2, 3, 4, 5, 6, 7, 8].map((g) => {
                          const cnt = gearBreakdown[g] ?? 0;
                          const pct = cnt > 0 ? Math.max(25, Math.round((cnt / maxGearCount) * 100)) : 12;
                          return (
                            <div key={g} className="flex flex-1 flex-col items-center gap-0.5" title={`Gear ${g}: ${cnt} corner(s)`}>
                              <div className="flex h-6 w-full items-end">
                                <div
                                  className="w-full rounded-t-sm"
                                  style={{
                                    height: `${pct}%`,
                                    backgroundColor: cnt > 0 ? gearToColor(g) : 'rgba(255,255,255,0.08)',
                                  }}
                                />
                              </div>
                              <span className="font-mono text-[11px] text-gray-400 tabular-nums">{g}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Synchronized Corner Speed & Gear Breakdown */}
            <div className="border-t border-rose-300/15 bg-[#0b080c] p-4 sm:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-gray-300">
                  <Flag className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />{' '}
                  {activeTelemetry
                    ? `Corner-by-corner speeds & gears (${activeTelemetry.corners.length} measured corners)`
                    : `Official corner names (${officialCornerNames?.corners.length ?? 0} of ${selectedCircuit.turns} turns named)`}
                </p>
                {!activeTelemetry && (
                  <p className="text-[11px] text-gray-400">
                    {`${measuredNums.length} bend${measuredNums.length === 1 ? '' : 's'} detected on the map`}
                  </p>
                )}
              </div>

              {activeTelemetry ? (
                <div className="grid max-h-72 grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                  {activeTelemetry.corners.map((c) => {
                    const isActive = activeCorner === c.number;
                    const drop = Math.max(0, c.entrySpeedKmh - c.minSpeedKmh);
                    return (
                      <button
                        key={c.number}
                        type="button"
                        onClick={() => setActiveCorner(isActive ? null : c.number)}
                        aria-pressed={isActive}
                        className={`tmx-cornerrow text-left ${isActive ? 'is-active' : ''}`}
                      >
                        <span
                          className="tmx-cr-num"
                          style={!isActive ? { backgroundColor: `${speedTierColor(c.speedTier)}26`, color: speedTierColor(c.speedTier) } : undefined}
                        >
                          {c.number}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xs font-semibold text-white">
                            {mappedOfficialCorner(selectedCircuit.id, c.number, activeTelemetry.corners.length)
                              ? `Turn ${c.number} · ${mappedOfficialCorner(selectedCircuit.id, c.number, activeTelemetry.corners.length)?.name}`
                              : c.direction === 'chicane'
                                ? 'Chicane'
                                : c.direction === 'left'
                                  ? 'Left turn'
                                  : 'Right turn'}
                          </span>
                          <span className="block truncate font-mono text-[11px] text-gray-400 tabular-nums">
                            {c.entrySpeedKmh} → {c.minSpeedKmh} km/h{drop >= 15 ? ` (Δ -${drop})` : ''}
                          </span>
                        </span>
                        <span className="shrink-0 text-right font-mono tabular-nums">
                          <span className="block text-xs font-bold text-white">{c.avgSpeedKmh} km/h</span>
                          <span className="block text-[11px] text-gray-400">avg speed</span>
                        </span>
                        <span
                          className="w-9 shrink-0 text-right font-mono text-xs font-bold tabular-nums"
                          style={{ color: gearToColor(c.gear) }}
                        >
                          G{c.gearLabel}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : !officialCornerNames || officialCornerNames.corners.length === 0 ? (
                <p className="text-xs leading-relaxed text-gray-400">
                  {officialCornerNames?.note ??
                    `Corner names are not published for ${selectedCircuit.name} in the free sources used here.`}{' '}
                  The circuit has {selectedCircuit.turns} turns over {selectedCircuit.length.toFixed(3)} km;
                  speed and gear figures are not shown without measured telemetry for the selected season.
                </p>
              ) : (
                <>
                <p className="mb-2 text-[11px] text-gray-400">
                  Official corner names ({officialCornerNames.source}).
                  {measuredNums.length === officialCornerNames.turns
                    ? ' Detected bend count matches the official turn count, so names are attached to map markers.'
                    : ' Names are listed by official turn number and are not attached to map markers, because detected bends merge/split official turns.'}{' '}
                  Speed and gear figures are not shown without measured telemetry for the selected season.
                  {officialCornerNames.note ? ` ${officialCornerNames.note}` : ''}
                </p>
                <div className="grid max-h-64 grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                  {officialCornerNames.corners.map((corner) => (
                    <div key={corner.number} className="tmx-cornerrow tmx-cornerrow-static">
                      <span className="tmx-cr-num">{corner.number}</span>
                      <span className="min-w-0 flex-1 text-left">
                        <span className="block truncate text-xs font-semibold text-white">{corner.name}</span>
                      </span>
                      {corner.span && (
                        <span className="shrink-0 text-[11px] font-medium text-gray-400">
                          Turns {corner.span}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
                </>
              )}
            </div>

            {/* Verified circuit photograph (only when one is confidently matched) */}
            {(() => {
              const photo = getCircuitPhoto(selectedCircuit.name);
              if (!photo) return null;
              return (
                <div className="relative h-44 w-full overflow-hidden border-t border-gray-800 sm:h-56">
                  <img
                    src={photo.src}
                    alt={`${selectedCircuit.name} aerial view`}
                    className="h-full w-full object-cover"
                    loading="lazy"
                    decoding="async"
                  />
                  <div
                    aria-hidden="true"
                    className="absolute inset-0"
                    style={{
                      background:
                        'linear-gradient(0deg, rgba(12,14,17,0.96) 0%, rgba(12,14,17,0.35) 55%, rgba(12,14,17,0.12) 100%)',
                    }}
                  />
                  <div className="absolute bottom-3 left-4">
                    <p className="text-sm font-bold text-white">{selectedCircuit.name}</p>
                  </div>
                </div>
              );
            })()}

            {/* Circuit facts tiles */}
            <div className="border-t border-rose-300/15 bg-[#0b080c] p-4 sm:p-5">
              <p className="mb-3 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-gray-400">
                <Gauge className="h-3.5 w-3.5 text-f1-red" aria-hidden="true" /> Circuit facts
              </p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-7">
                {(() => {
                  const rec = parseLapRecord(selectedCircuit.lapRecord);
                  const tiles: Array<{
                    label: string;
                    value: React.ReactNode;
                    sub?: string;
                    accent?: boolean;
                  }> = [
                    { label: 'Track length', value: `${selectedCircuit.length.toFixed(3)}`, sub: 'km · per lap' },
                    {
                      label: 'Laps',
                      value: selectedCircuit.laps,
                      sub: 'Race laps',
                    },
                    {
                      label: 'Race distance',
                      value: (() => {
                        const d = computeRaceDistanceKm(selectedCircuit);
                        return d !== null ? d.toFixed(3) : '—';
                      })(),
                      sub: `${selectedCircuit.length.toFixed(3)} km x ${selectedCircuit.laps} laps`,
                    },
                    { label: 'Official turns', value: selectedCircuit.turns, sub: `${selectedCircuit.sectors} sectors` },
                    { label: 'Spectator capacity', value: selectedCircuit.capacity > 0 ? selectedCircuit.capacity.toLocaleString('en-US') : '—' },
                    {
                      label: selectedCircuit.maxGForceHistorical ? 'Highest documented G' : 'Max G-force',
                      value: selectedCircuit.maxGForce,
                    },
                    rec.time
                      ? { label: 'Lap record', value: rec.time, sub: rec.rest ?? undefined, accent: true }
                      : { label: 'Lap record', value: selectedCircuit.lapRecord || '—' },
                  ];
                  return tiles.map((t, idx) => (
                    <div
                      key={idx}
                      className="tmx-tile"
                      style={t.accent ? { borderBottomColor: 'rgba(225,6,0,.55)' } : undefined}
                    >
                      <p className="tmx-tile-label">{t.label}</p>
                      <p className="tmx-tile-value">{t.value}</p>
                      {t.sub && (
                        <p className="tmx-tile-sub" style={t.accent ? { color: '#ff8f89' } : undefined}>
                          {t.sub}
                        </p>
                      )}
                    </div>
                  ));
                })()}
              </div>

              <p className="mt-4 text-[11px] leading-relaxed text-gray-400">
                {zonesDrawable && derivedZones
                  ? `This circuit is timed in ${selectedCircuit.sectors} sectors. The sector-boundary and DRS-zone positions coloured on the schematic are derived from the ${derivedZones.season} ${derivedZones.sessionName} OpenF1 traces (sector times and DRS flap-open samples on the fastest qualifying laps), not estimated; DRS configuration can change between seasons, so the ${derivedZones.season} configuration is shown as the reference.`
                  : `This circuit is timed in ${selectedCircuit.sectors} sectors, but sector-boundary and DRS-zone positions are ${zonesUnavailableReason ?? 'not present in the free data used here'}, so they are not coloured or marked on the schematic rather than estimated.`}
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {seasonCircuits.length > 1 && (
        <CircuitComparison
          key={selectedCircuit?.id ?? 'circuit-comparison'}
          circuits={seasonCircuits}
          telemetry={telemetryApplies ? telemetryFile?.circuits : undefined}
          selectedCircuitId={selectedCircuit?.id}
        />
      )}

      {/* All Circuits Grid */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Flag className="h-5 w-5 text-green-400" />
            All {selectedSeason} circuits
          </CardTitle>
          {champion && (
            <p className="flex items-center gap-1.5 pt-1 text-xs text-gray-400">
              <Crown className="h-3.5 w-3.5 text-yellow-300" aria-hidden="true" />
              Crown marks circuits where {champion.name} won in {season} ({winCount} {winCount === 1 ? 'win' : 'wins'})
            </p>
          )}
        </CardHeader>
        <CardContent>
          <div className="track-circuit-grid grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {seasonCircuits.map((c) => {
              const ct = telemetryApplies ? telemetryFile?.circuits?.[c.id] : undefined;
              return (
                <button
                  key={c.id}
                  onClick={() => pick(c, true)}
                  aria-pressed={selectedCircuit?.id === c.id}
                  className={`track-circuit-card min-w-0 min-h-[114px] rounded-xl border p-3.5 text-left transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red ${
                    selectedCircuit?.id === c.id
                      ? 'border-f1-red/75 bg-f1-red/[0.14] shadow-[0_0_24px_rgba(225,6,0,0.16)]'
                      : 'border-rose-300/15 bg-[#120d13]/85 hover:border-rose-300/35 hover:bg-[#171018]'
                  }`}
                >
                  <div className="flex items-center gap-2 mb-1">
                    {getFlagUrl(c.country) ? (
                      <FlagImage country={c.country} className="w-7 h-5 object-cover rounded-sm shrink-0" />
                    ) : (
                      <span className="text-xl shrink-0">🏁</span>
                    )}
                    <p className="font-bold text-white text-sm">{c.name}</p>
                    {champion && winAt(c) && (
                      <span
                        className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-full border border-yellow-300/40 bg-yellow-300/10 px-1.5 py-0.5 text-[11px] font-bold text-yellow-300"
                        title={`${champion.name} won the ${winAt(c)!.race}`}
                      >
                        <Crown className="h-3 w-3" aria-hidden="true" />
                        <span className="sr-only">{champion.name} won here</span>R{winAt(c)!.round}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-gray-400 truncate">
                    {c.city}, {c.country}
                  </p>
                  <div className="flex items-center gap-2 mt-2 text-xs text-gray-400 tabular-nums font-mono">
                    <span>{c.length.toFixed(3)} km</span>
                    <span>·</span>
                    <span>{c.turns} turns</span>
                    {ct && (
                      <>
                        <span>·</span>
                        <span className="text-amber-300">{ct.summary.avgCornerSpeedKmh} km/h avg</span>
                      </>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
