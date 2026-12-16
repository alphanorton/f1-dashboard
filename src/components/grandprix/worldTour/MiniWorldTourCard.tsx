import { useEffect, useRef, useState } from 'react';
import { Compass, MapPin, Radio } from 'lucide-react';
import { isReducedMotionActive, subscribeReducedMotion } from '@/lib/motionPrefs';
import {
  STAR_FIELD,
  drawAtmosphereHalo,
  drawGrid,
  drawTelemetryRing,
  fetchCachedGlobeJson,
  isCompactGlobeHardware,
  makeWorldTexture,
  radians,
  radiansPerTurn,
  renderSphereToCanvas,
  worldPoint,
  type GeographyData,
  type LocationData,
  type WorldLocation,
} from './geoMath';

export interface MiniWorldTourRace {
  round: number;
  name: string;
  circuit: string;
  country: string;
  locality?: string;
}

interface MiniWorldTourCardProps {
  race: MiniWorldTourRace | null | undefined;
  season: number;
}

export function formatGlobeCoordinates(latitude: number, longitude: number): string {
  const latDir = latitude >= 0 ? 'N' : 'S';
  const lonDir = longitude >= 0 ? 'E' : 'W';
  return `${Math.abs(latitude).toFixed(4)}° ${latDir}, ${Math.abs(longitude).toFixed(4)}° ${lonDir}`;
}

/** Compact world-tour mini-globe for the Home dashboard.
 *  - When a next Grand Prix exists: spins a couple of turns, then locks onto and reveals its coordinates.
 *  - When no race is upcoming: displays a "No Race" standby state while continuously rotating the globe. */
export function MiniWorldTourCard({ race, season }: MiniWorldTourCardProps) {
  const rootRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animationStartedAt = useRef<number | null>(null);
  const focusedRef = useRef(false);
  const inViewportRef = useRef(false);

  const [visible, setVisible] = useState(false);
  const [inViewport, setInViewport] = useState(false);
  const [geography, setGeography] = useState<GeographyData | null>(null);
  const [location, setLocation] = useState<WorldLocation | null>(null);
  const [locationLoaded, setLocationLoaded] = useState(false);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => isReducedMotionActive());
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    const element = rootRef.current;
    if (!element) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      setInViewport(true);
      inViewportRef.current = true;
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        const intersecting = entry.isIntersecting;
        inViewportRef.current = intersecting;
        setInViewport(intersecting);
        if (intersecting) setVisible(true);
      },
      { rootMargin: '120px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setReducedMotion(isReducedMotionActive());
    return subscribeReducedMotion(setReducedMotion);
  }, []);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    setLocation(null);
    setLocationLoaded(!race);

    const load = async () => {
      const worldPromise = fetchCachedGlobeJson<GeographyData>('/data/world-countries.geojson');
      if (!race) {
        const [worldRes] = await Promise.allSettled([worldPromise]);
        if (cancelled) return;
        if (worldRes.status === 'fulfilled') setGeography(worldRes.value);
        setLocationLoaded(true);
        return;
      }

      const seasonUrl = `/data/world-tour-locations-${season}.json`;
      const [worldRes, locRes] = await Promise.allSettled([
        worldPromise,
        fetchCachedGlobeJson<LocationData>(seasonUrl).catch(() =>
          season !== 2026 ? fetchCachedGlobeJson<LocationData>('/data/world-tour-locations-2026.json') : Promise.reject(new Error('Locations unavailable')),
        ),
      ]);

      if (cancelled) return;
      if (worldRes.status === 'fulfilled') setGeography(worldRes.value);
      if (locRes.status === 'fulfilled') {
        const needle = race.circuit.trim().toLowerCase();
        const found = (locRes.value.locations ?? []).find(
          (item) => item.calendarCircuit.trim().toLowerCase() === needle,
        );
        setLocation(found ?? null);
      }
      setLocationLoaded(true);
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [visible, season, race]);

  useEffect(() => {
    animationStartedAt.current = null;
    focusedRef.current = false;
    setFocused(false);
  }, [season, race?.round, race?.circuit]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!visible || !canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;

    let frame = 0;
    let disposed = false;
    let lastFrameAt = 0;
    let projectedCanvas: HTMLCanvasElement | null = null;
    let projectedContext: CanvasRenderingContext2D | null = null;
    let projectedImage: ImageData | null = null;
    let projectedDimension = 0;

    const compact = isCompactGlobeHardware();
    const frameInterval = compact ? 55 : 40;
    const texture = geography ? makeWorldTexture(geography, compact) : null;

    const spinAndLockDuration = 4000;
    const targetYaw = location ? -location.longitude * radians : 0;
    const targetPitch = location ? Math.max(-1.2, Math.min(1.2, location.latitude * radians)) : 0;
    const deltaYaw = Math.atan2(Math.sin(targetYaw), Math.cos(targetYaw));
    const totalYaw = radiansPerTurn * 2 + deltaYaw;

    const draw = (now: number) => {
      if (disposed || document.hidden || !inViewportRef.current) {
        frame = 0;
        return;
      }
      if (lastFrameAt && now - lastFrameAt < frameInterval) {
        frame = window.requestAnimationFrame(draw);
        return;
      }
      lastFrameAt = now;

      if ((locationLoaded || !race) && animationStartedAt.current === null) {
        animationStartedAt.current = now;
      }

      const elapsed = Math.max(0, now - (animationStartedAt.current ?? now));
      const isNoRaceMode = !race || (locationLoaded && !location);

      let yaw = 0;
      let pitch = 0;
      let lockProgress = 0;

      if (isNoRaceMode) {
        // Continuous orbit when no upcoming race is scheduled (or venue coordinates are absent).
        yaw = reducedMotion ? 0.45 : (elapsed / 1000) * 0.56;
        pitch = reducedMotion ? 0.18 : Math.sin(elapsed * 0.0005) * 0.26;
      } else if (reducedMotion) {
        yaw = targetYaw;
        pitch = targetPitch;
        lockProgress = 1;
      } else if (!locationLoaded) {
        yaw = (elapsed / 1000) * 1.4;
        pitch = 0.12;
      } else {
        const rawProgress = Math.min(1, elapsed / spinAndLockDuration);
        // Smooth cubic ease-out across 2 full revolutions + alignment to target coordinates.
        const eased = 1 - Math.pow(1 - rawProgress, 3);
        yaw = totalYaw * eased;
        const pitchPhase = Math.max(0, Math.min(1, (rawProgress - 0.35) / 0.65));
        const easedPitch = pitchPhase * pitchPhase * (3 - 2 * pitchPhase);
        pitch = targetPitch * easedPitch;
        lockProgress = rawProgress;
      }

      const width = Math.max(1, canvas.clientWidth || 196);
      const height = Math.max(1, canvas.clientHeight || 196);
      const dpr = Math.min(window.devicePixelRatio || 1, compact ? 1.5 : 2);
      const pixelWidth = Math.max(1, Math.round(width * dpr));
      const pixelHeight = Math.max(1, Math.round(height * dpr));
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);

      // Subtle starfield backdrop matching WorldTourGlobe.
      context.save();
      for (let i = 0; i < 24; i += 1) {
        const star = STAR_FIELD[i];
        const twinkle = reducedMotion ? 0.38 : 0.2 + 0.35 * (0.5 + 0.5 * Math.sin(now * 0.0014 + star.phase));
        context.fillStyle = `rgba(210, 232, 255, ${twinkle.toFixed(2)})`;
        context.beginPath();
        context.arc(star.nx * width, star.ny * height, star.size * 0.85, 0, radiansPerTurn);
        context.fill();
      }
      context.restore();

      const cx = width / 2;
      const cy = height / 2;
      const radius = Math.max(42, Math.min(width, height) / 2 - 17);
      const camera = { yaw, pitch };

      drawAtmosphereHalo(context, cx, cy, radius);

      if (texture) {
        const dimension = compact
          ? Math.max(160, Math.min(280, Math.ceil(radius * 2 * dpr)))
          : Math.max(200, Math.min(360, Math.ceil(radius * 2 * dpr)));
        if (!projectedCanvas) {
          projectedCanvas = document.createElement('canvas');
          projectedContext = projectedCanvas.getContext('2d');
        }
        if (projectedCanvas && projectedContext) {
          if (projectedDimension !== dimension) {
            projectedDimension = dimension;
            projectedCanvas.width = dimension;
            projectedCanvas.height = dimension;
            projectedImage = projectedContext.createImageData(dimension, dimension);
          }
          if (projectedImage) {
            renderSphereToCanvas(projectedImage, texture, yaw, pitch, dimension);
            projectedContext.putImageData(projectedImage, 0, 0);
            context.save();
            context.beginPath();
            context.arc(cx, cy, radius, 0, radiansPerTurn);
            context.clip();
            context.drawImage(projectedCanvas, cx - radius, cy - radius, radius * 2, radius * 2);
            drawGrid(context, camera, cx, cy, radius);
            context.restore();
          }
        }
      } else {
        const gradient = context.createRadialGradient(
          cx - radius * 0.32,
          cy - radius * 0.35,
          radius * 0.08,
          cx,
          cy,
          radius,
        );
        gradient.addColorStop(0, '#1e2433');
        gradient.addColorStop(0.72, '#0d1018');
        gradient.addColorStop(1, '#07090d');
        context.fillStyle = gradient;
        context.beginPath();
        context.arc(cx, cy, radius, 0, radiansPerTurn);
        context.fill();
        drawGrid(context, camera, cx, cy, radius);
      }

      drawTelemetryRing(context, cx, cy, radius, yaw);

      if (race && location) {
        const marker = worldPoint(location.latitude, location.longitude, camera, cx, cy, radius);
        if (marker.depth > 0.025) {
          const markerAlpha = reducedMotion ? 1 : Math.max(0.25, Math.min(1, (lockProgress - 0.45) / 0.35));
          context.save();
          context.globalAlpha = markerAlpha;
          context.beginPath();
          context.arc(marker.x, marker.y, 10, 0, radiansPerTurn);
          context.fillStyle = 'rgba(255, 69, 79, 0.24)';
          context.fill();
          context.beginPath();
          context.arc(marker.x, marker.y, 4.2, 0, radiansPerTurn);
          context.fillStyle = '#ff4b55';
          context.fill();
          context.lineWidth = 1.4;
          context.strokeStyle = '#ffffff';
          context.stroke();
          context.restore();
        }
      }

      if (!isNoRaceMode && locationLoaded && !focusedRef.current && (reducedMotion || elapsed >= spinAndLockDuration)) {
        focusedRef.current = true;
        setFocused(true);
      }

      const keepAnimating = !reducedMotion && (isNoRaceMode || !locationLoaded || elapsed < spinAndLockDuration);
      if (keepAnimating) frame = window.requestAnimationFrame(draw);
      else frame = 0;
    };

    const scheduleDraw = () => {
      if (!frame && !disposed && !document.hidden && inViewportRef.current) {
        frame = window.requestAnimationFrame(draw);
      }
    };
    const onVisibility = () => {
      if (!document.hidden) scheduleDraw();
    };
    const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleDraw) : null;
    resizeObserver?.observe(canvas);
    document.addEventListener('visibilitychange', onVisibility);
    scheduleDraw();

    return () => {
      disposed = true;
      if (frame) window.cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', onVisibility);
      resizeObserver?.disconnect();
    };
  }, [visible, inViewport, geography, location, locationLoaded, reducedMotion, race]);

  const city = race?.locality?.split(',')[0]?.trim();
  const venueSub = race
    ? `${race.circuit} · ${city ? `${city}, ${race.country}` : race.country}`
    : `${season} calendar complete · World tour standby`;
  const coordsLabel = race
    ? locationLoaded && location
      ? focused || reducedMotion
        ? formatGlobeCoordinates(location.latitude, location.longitude)
        : 'Scanning coordinates…'
      : locationLoaded
        ? 'Coordinates unavailable'
        : 'Scanning coordinates…'
    : 'Standby · Continuous orbit';

  return (
    <section
      ref={rootRef}
      aria-label={race ? `Next Grand Prix locator: ${race.name}` : 'World tour mini-globe: No upcoming race'}
      className="mt-4 overflow-hidden rounded-2xl border border-white/10 bg-[radial-gradient(circle_at_14%_50%,rgba(225,6,0,0.11),transparent_48%),linear-gradient(145deg,rgba(14,22,35,0.92),rgba(8,13,22,0.92))] p-3.5 shadow-[0_14px_34px_rgba(0,0,0,0.28)] sm:p-4"
    >
      <div className="flex items-center gap-3.5 sm:gap-5">
        <div className="relative h-[146px] w-[146px] shrink-0 overflow-hidden rounded-xl border border-white/10 bg-[#070b12] sm:h-[192px] sm:w-[192px]">
          <canvas
            ref={canvasRef}
            className="h-full w-full"
            role="img"
            aria-label={
              race
                ? `Mini globe spinning to ${race.circuit} coordinates`
                : 'Mini globe continuously rotating in no-race standby mode'
            }
          />
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-f1 text-[10px] font-bold uppercase tracking-[0.2em] text-[#FF5A5A]">
              <Compass className="h-3 w-3 shrink-0" aria-hidden="true" />
              World Tour Mini-Map
            </span>

            {race ? (
              <span
                className={`ml-auto inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em] ${
                  focused || reducedMotion
                    ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                    : 'border-red-400/30 bg-red-500/10 text-red-200'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    focused || reducedMotion ? 'bg-emerald-400' : 'bg-[#ff4b55] animate-pulse'
                  }`}
                />
                {focused || reducedMotion ? 'Locked' : 'Locating'}
              </span>
            ) : (
              <span className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.05] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-300">
                <Radio className="h-3 w-3 text-[#ff5a5a]" aria-hidden="true" />
                No Race
              </span>
            )}
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <h3 className="truncate font-f1 text-sm font-black uppercase tracking-tight text-white sm:text-base">
                {race ? race.name : 'No Race'}
              </h3>
              {race && (
                <span className="font-mono text-[11px] font-bold tabular-nums text-slate-400">
                  R{String(race.round).padStart(2, '0')}
                </span>
              )}
            </div>
            <p className="truncate text-xs text-slate-400">{venueSub}</p>
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-white/[0.08] bg-black/30 px-2.5 py-1.5 text-xs">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-[#ff5a5a]" aria-hidden="true" />
            <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              {race ? 'Coords' : 'Status'}
            </span>
            <span className="ml-auto truncate font-mono text-[11px] font-bold tabular-nums text-slate-100 sm:text-xs">
              {coordsLabel}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
