import { useEffect, useRef, useState } from 'react';
import { MapPin } from 'lucide-react';
import { isReducedMotionActive, subscribeReducedMotion } from '@/lib/motionPrefs';
import {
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

export interface NextRaceGlobeRace {
  round: number;
  name: string;
  circuit: string;
  country: string;
  locality?: string;
}

/** Small, lazy-loaded globe for the dashboard's next-race card. */
export function NextRaceGlobe({ race, season }: { race: NextRaceGlobeRace; season: number }) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animationStartedAt = useRef<number | null>(null);
  const focusedRef = useRef(false);
  const [visible, setVisible] = useState(false);
  const [inViewport, setInViewport] = useState(false);
  const inViewportRef = useRef(false);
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
    setLocationLoaded(false);
    Promise.allSettled([
      fetchCachedGlobeJson<GeographyData>('/data/world-countries.geojson'),
      fetchCachedGlobeJson<LocationData>(`/data/world-tour-locations-${season}.json`),
    ]).then(([worldResult, locationsResult]) => {
      if (cancelled) return;
      if (worldResult.status === 'fulfilled') setGeography(worldResult.value);
      if (locationsResult.status === 'fulfilled') {
        const circuitLocation = (locationsResult.value.locations ?? []).find(
          (item) => item.calendarCircuit.trim().toLowerCase() === race.circuit.trim().toLowerCase(),
        );
        setLocation(circuitLocation ?? null);
      }
      setLocationLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [visible, season, race.circuit]);

  useEffect(() => {
    animationStartedAt.current = null;
    focusedRef.current = false;
    setFocused(false);
  }, [season, race.round]);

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
    const spinDuration = 3600;
    const focusDuration = 1800;
    const animationDuration = spinDuration + focusDuration;
    const targetYaw = location ? -location.longitude * radians : 0;
    const targetPitch = location ? Math.max(-1.2, Math.min(1.2, location.latitude * radians)) : 0;
    const deltaYaw = Math.atan2(Math.sin(targetYaw), Math.cos(targetYaw));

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
      if (locationLoaded && animationStartedAt.current === null) animationStartedAt.current = now;
      const elapsed = !locationLoaded
        ? 0
        : reducedMotion
          ? animationDuration
          : Math.max(0, now - (animationStartedAt.current ?? now));
      const spinProgress = Math.min(1, elapsed / spinDuration);
      const focusProgress = reducedMotion
        ? 1
        : Math.max(0, Math.min(1, (elapsed - spinDuration) / focusDuration));
      const easedFocus = focusProgress * focusProgress * (3 - 2 * focusProgress);
      const yaw = reducedMotion
        ? targetYaw
        : spinProgress < 1
          ? radiansPerTurn * 2 * spinProgress
          : radiansPerTurn * 2 + deltaYaw * easedFocus;
      const pitch = targetPitch * easedFocus;

      const width = Math.max(1, canvas.clientWidth || 190);
      const height = Math.max(1, canvas.clientHeight || 240);
      const dpr = Math.min(window.devicePixelRatio || 1, compact ? 1.5 : 2);
      const pixelWidth = Math.max(1, Math.round(width * dpr));
      const pixelHeight = Math.max(1, Math.round(height * dpr));
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);
      const cx = width / 2;
      const cy = height / 2;
      const radius = Math.min(width * 0.385, height * 0.34, 100);
      const camera = { yaw, pitch };

      drawAtmosphereHalo(context, cx, cy, radius);

      if (texture) {
        const dimension = compact
          ? Math.max(160, Math.min(280, Math.ceil(radius * 2 * dpr)))
          : Math.max(200, Math.min(340, Math.ceil(radius * 2 * dpr)));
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
      if (location) {
        const marker = worldPoint(location.latitude, location.longitude, camera, cx, cy, radius);
        if (marker.depth > 0.025) {
          const markerOpacity = Math.max(0.2, Math.min(1, (elapsed - spinDuration * 0.55) / 700));
          context.save();
          context.globalAlpha = markerOpacity;
          context.beginPath();
          context.arc(marker.x, marker.y, 11, 0, radiansPerTurn);
          context.fillStyle = 'rgba(255, 69, 79, 0.22)';
          context.fill();
          context.beginPath();
          context.arc(marker.x, marker.y, 4.5, 0, radiansPerTurn);
          context.fillStyle = '#ff4b55';
          context.fill();
          context.lineWidth = 1.5;
          context.strokeStyle = '#ffffff';
          context.stroke();
          context.restore();
        }
      }

      const moving = locationLoaded && !reducedMotion && elapsed < animationDuration;
      if (locationLoaded && !moving && !focusedRef.current) {
        focusedRef.current = true;
        setFocused(true);
      }
      if (moving) frame = window.requestAnimationFrame(draw);
      else frame = 0;
    };

    const scheduleDraw = () => {
      if (!frame && !disposed && !document.hidden && inViewportRef.current) frame = window.requestAnimationFrame(draw);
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
  }, [visible, inViewport, geography, location, locationLoaded, reducedMotion, season, race.round]);

  const city = race.locality?.split(',')[0]?.trim();
  const locationText = city ? `${city}, ${race.country}` : race.country;
  const marqueeText = `${race.name} · ${race.circuit}`;

  return (
    <div
      ref={rootRef}
      className="next-race-globe dx-track relative flex h-full min-h-[250px] min-w-0 flex-col overflow-hidden rounded-xl border border-white/10"
    >
      <div className="flex min-w-0 flex-1 items-center gap-1.5 px-2 pt-1.5 sm:gap-2 sm:px-3">
        <div className="relative h-[205px] min-w-0 flex-[1.05] sm:h-[225px]">
          <canvas
            ref={canvasRef}
            className="h-full w-full"
            aria-label={`Rotating globe locating ${race.circuit}`}
            role="img"
          />
          <span className="absolute bottom-1 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border border-white/10 bg-black/40 px-2 py-0.5 text-[11px] font-bold uppercase tracking-[0.16em] text-slate-400 sm:text-[11px]">
            {locationLoaded && location ? (focused ? 'Venue locked' : 'Locating venue') : 'Race location'}
          </span>
        </div>

        <div className="min-w-0 flex-[0.95] border-l border-white/10 py-2 pl-2 sm:pl-3">
          <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-[#ff626a] sm:text-[11px] sm:tracking-[0.2em]">
            <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" /> Race venue
          </p>
          <h3 className="mt-2 break-words font-f1 text-xs font-black uppercase leading-snug text-white sm:text-sm">
            {race.circuit}
          </h3>
          <p className="mt-1 break-words text-[11px] leading-snug text-slate-300 sm:text-xs">{locationText}</p>
          <p className="mt-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500 sm:text-[11px]">
            Round {race.round} · {season}
          </p>
          {!locationLoaded && <span className="sr-only">Loading venue coordinates</span>}
          {locationLoaded && !location && (
            <p className="mt-2 text-[11px] leading-snug text-amber-300/80">Coordinates unavailable for this venue.</p>
          )}
        </div>
      </div>

      <div className="world-tour-marquee border-t border-white/[0.07] py-2" aria-label={`${race.name}, ${race.circuit}`}>
        <div className="world-tour-marquee-track">
          {[0, 1].map((copy) => (
            <span
              key={copy}
              aria-hidden={copy === 1}
              className="flex items-center gap-3 px-4 text-[11px] font-black uppercase tracking-[0.18em] text-slate-400 sm:text-[11px]"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#ff4b55] shadow-[0_0_8px_rgba(255,75,85,0.8)]" />
              {marqueeText}
              <span className="text-[#ff4b55]">· · ·</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
