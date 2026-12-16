import { useCallback, useEffect, useRef, useState } from 'react';
import { Compass, MapPin, Radio, RotateCw } from 'lucide-react';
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

type MiniCameraMode = 'spinning' | 'locked' | 'free' | 'norace';

interface MiniCameraState {
  yaw: number;
  pitch: number;
  vx: number;
  vy: number;
  dragging: boolean;
  mode: MiniCameraMode;
  spinStartAt: number | null;
  spinStartYaw: number;
  spinStartPitch: number;
  lastTickAt: number;
}

interface DragGesture {
  pointerId: number;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  lastT: number;
  startYaw: number;
  startPitch: number;
  moved: boolean;
}

export function formatGlobeCoordinates(latitude: number, longitude: number): string {
  const latDir = latitude >= 0 ? 'N' : 'S';
  const lonDir = longitude >= 0 ? 'E' : 'W';
  return `${Math.abs(latitude).toFixed(4)}° ${latDir}, ${Math.abs(longitude).toFixed(4)}° ${lonDir}`;
}

/** Compact world-tour mini-globe for the Home dashboard.
 *  - When a next Grand Prix exists: spins two full revolutions, locks onto target coordinates
 *    with a radar sonar pulse, and lets the user drag in 3D or tap/re-spin on demand.
 *  - When no race is upcoming: displays a "No Race" standby state while continuously rotating. */
export function MiniWorldTourCard({ race, season }: MiniWorldTourCardProps) {
  const rootRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cameraRef = useRef<MiniCameraState>({
    yaw: 0,
    pitch: 0,
    vx: 0,
    vy: 0,
    dragging: false,
    mode: race ? 'spinning' : 'norace',
    spinStartAt: null,
    spinStartYaw: 0,
    spinStartPitch: 0,
    lastTickAt: 0,
  });
  const dragRef = useRef<DragGesture | null>(null);
  const scheduleDrawRef = useRef<() => void>(() => undefined);
  const focusedRef = useRef(false);
  const inViewportRef = useRef(false);

  const [visible, setVisible] = useState(false);
  const [inViewport, setInViewport] = useState(false);
  const [geography, setGeography] = useState<GeographyData | null>(null);
  const [location, setLocation] = useState<WorldLocation | null>(null);
  const [locationLoaded, setLocationLoaded] = useState(false);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => isReducedMotionActive());
  const [focused, setFocused] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [freeExplore, setFreeExplore] = useState(false);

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
          season !== 2026
            ? fetchCachedGlobeJson<LocationData>('/data/world-tour-locations-2026.json')
            : Promise.reject(new Error('Locations unavailable')),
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
    const cam = cameraRef.current;
    cam.spinStartAt = null;
    cam.spinStartYaw = 0;
    cam.spinStartPitch = 0;
    cam.yaw = 0;
    cam.pitch = 0;
    cam.vx = 0;
    cam.vy = 0;
    cam.mode = race ? 'spinning' : 'norace';
    focusedRef.current = false;
    setFocused(false);
    setFreeExplore(false);
  }, [season, race?.round, race?.circuit, race]);

  const triggerRespin = useCallback(() => {
    const cam = cameraRef.current;
    const isNoRace = !race || (locationLoaded && !location);
    if (isNoRace) {
      if (!reducedMotion) {
        cam.mode = 'free';
        cam.vx = cam.vx >= 0 ? Math.max(0.085, cam.vx + 0.06) : cam.vx - 0.06;
        cam.vy = (cam.vy || 0) * 0.5;
        scheduleDrawRef.current();
      }
      return;
    }

    cam.vx = 0;
    cam.vy = 0;
    cam.spinStartYaw = cam.yaw;
    cam.spinStartPitch = cam.pitch;
    cam.spinStartAt = null;
    cam.mode = reducedMotion ? 'locked' : 'spinning';
    focusedRef.current = reducedMotion;
    setFocused(reducedMotion);
    setFreeExplore(false);
    scheduleDrawRef.current();
  }, [race, locationLoaded, location, reducedMotion]);

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const cam = cameraRef.current;
    cam.vx = 0;
    cam.vy = 0;
    cam.dragging = true;
    setIsDragging(true);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      lastT: performance.now(),
      startYaw: cam.yaw,
      startPitch: cam.pitch,
      moved: false,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    scheduleDrawRef.current();
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (Math.hypot(dx, dy) > 4) {
      drag.moved = true;
      cameraRef.current.mode = 'free';
      if (!freeExplore) setFreeExplore(true);
    }
    const cam = cameraRef.current;
    const scale = Math.max(58, Math.min(rect.width || 160, rect.height || 160) * 0.44);
    const now = performance.now();
    const dt = Math.max(8, now - drag.lastT);
    const stepDx = event.clientX - drag.lastX;
    const stepDy = event.clientY - drag.lastY;
    cam.vx = Math.max(-0.09, Math.min(0.09, (stepDx / scale) * (16 / dt)));
    cam.vy = Math.max(-0.06, Math.min(0.06, (stepDy / scale) * (16 / dt)));
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    drag.lastT = now;

    cam.yaw = drag.startYaw + dx / scale;
    cam.pitch = Math.max(-1.2, Math.min(1.2, drag.startPitch + dy / scale));
    scheduleDrawRef.current();
  };

  const finishDrag = (event: React.PointerEvent<HTMLCanvasElement>, allowClick: boolean) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    cameraRef.current.dragging = false;
    setIsDragging(false);

    if (allowClick && !drag.moved) {
      cameraRef.current.vx = 0;
      cameraRef.current.vy = 0;
      triggerRespin();
    } else {
      scheduleDrawRef.current();
    }
  };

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
    let cachedYaw = Number.NaN;
    let cachedPitch = Number.NaN;

    const compact = isCompactGlobeHardware();
    const frameInterval = compact ? 55 : 40;
    const texture = geography ? makeWorldTexture(geography, compact) : null;

    const spinAndLockDuration = 4000;
    const targetYaw = location ? -location.longitude * radians : 0;
    const targetPitch = location ? Math.max(-1.2, Math.min(1.2, location.latitude * radians)) : 0;

    const draw = (now: number) => {
      if (disposed || document.hidden || !inViewportRef.current) {
        frame = 0;
        return;
      }
      if (lastFrameAt && now - lastFrameAt < frameInterval) {
        frame = window.requestAnimationFrame(draw);
        return;
      }
      const frameDeltaMs = lastFrameAt ? Math.min(80, now - lastFrameAt) : 16;
      lastFrameAt = now;

      const cam = cameraRef.current;
      const isNoRaceMode = !race || (locationLoaded && !location);

      if ((locationLoaded || !race) && cam.spinStartAt === null) {
        cam.spinStartAt = now;
      }
      const elapsed = Math.max(0, now - (cam.spinStartAt ?? now));
      let lockProgress = cam.mode === 'locked' || cam.mode === 'free' ? 1 : 0;

      if (!cam.dragging) {
        if (cam.mode === 'free') {
          const stepScale = frameDeltaMs / 16.67;
          cam.yaw += cam.vx * stepScale;
          cam.pitch = Math.max(-1.2, Math.min(1.2, cam.pitch + cam.vy * stepScale));
          cam.vx *= Math.pow(0.92, stepScale);
          cam.vy *= Math.pow(0.92, stepScale);
          if (Math.abs(cam.vx) < 0.00045 && Math.abs(cam.vy) < 0.00045) {
            cam.vx = 0;
            cam.vy = 0;
            if (isNoRaceMode && !reducedMotion) {
              cam.mode = 'norace';
            }
          }
        } else if (isNoRaceMode) {
          cam.mode = 'norace';
          if (reducedMotion) {
            if (!freeExplore) {
              cam.yaw = 0.45;
              cam.pitch = 0.18;
            }
          } else {
            cam.yaw += (frameDeltaMs / 1000) * 0.56;
            cam.pitch = Math.sin(now * 0.0005) * 0.24;
          }
        } else if (reducedMotion) {
          cam.yaw = targetYaw;
          cam.pitch = targetPitch;
          cam.mode = 'locked';
          lockProgress = 1;
        } else if (!locationLoaded) {
          cam.yaw += (frameDeltaMs / 1000) * 1.4;
          cam.pitch = 0.12;
        } else if (cam.mode === 'spinning') {
          const rawProgress = Math.min(1, elapsed / spinAndLockDuration);
          const eased = 1 - Math.pow(1 - rawProgress, 3);
          const deltaYaw = Math.atan2(
            Math.sin(targetYaw - cam.spinStartYaw),
            Math.cos(targetYaw - cam.spinStartYaw),
          );
          const totalYaw = radiansPerTurn * 2 + deltaYaw;
          cam.yaw = cam.spinStartYaw + totalYaw * eased;
          const pitchPhase = Math.max(0, Math.min(1, (rawProgress - 0.35) / 0.65));
          const easedPitch = pitchPhase * pitchPhase * (3 - 2 * pitchPhase);
          cam.pitch = cam.spinStartPitch + (targetPitch - cam.spinStartPitch) * easedPitch;
          lockProgress = rawProgress;
          if (rawProgress >= 1) {
            cam.yaw = targetYaw;
            cam.pitch = targetPitch;
            cam.mode = 'locked';
          }
        }
      }

      const yaw = cam.yaw;
      const pitch = cam.pitch;

      const width = Math.max(1, canvas.clientWidth || 192);
      const height = Math.max(1, canvas.clientHeight || 192);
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
          const sizeChanged = projectedDimension !== dimension;
          if (sizeChanged) {
            projectedDimension = dimension;
            projectedCanvas.width = dimension;
            projectedCanvas.height = dimension;
            projectedImage = projectedContext.createImageData(dimension, dimension);
          }
          const cameraMoved =
            sizeChanged || Math.abs(yaw - cachedYaw) > 0.0002 || Math.abs(pitch - cachedPitch) > 0.0002;
          if (projectedImage && cameraMoved) {
            renderSphereToCanvas(projectedImage, texture, yaw, pitch, dimension);
            projectedContext.putImageData(projectedImage, 0, 0);
            cachedYaw = yaw;
            cachedPitch = pitch;
          }
          context.save();
          context.beginPath();
          context.arc(cx, cy, radius, 0, radiansPerTurn);
          context.clip();
          context.drawImage(projectedCanvas, cx - radius, cy - radius, radius * 2, radius * 2);
          drawGrid(context, camera, cx, cy, radius);
          context.restore();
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

      let markerVisible = false;
      if (race && location) {
        const marker = worldPoint(location.latitude, location.longitude, camera, cx, cy, radius);
        if (marker.depth > 0.025) {
          markerVisible = true;
          const markerAlpha = reducedMotion ? 1 : Math.max(0.25, Math.min(1, (lockProgress - 0.45) / 0.35));
          context.save();
          context.globalAlpha = markerAlpha;

          // Expanding sonar radar pulse rings once locked onto target coordinates.
          if (!reducedMotion && (focusedRef.current || cam.mode === 'locked' || lockProgress >= 0.92)) {
            const periodMs = 2200;
            for (const offset of [0, 0.5]) {
              const phase = ((now / periodMs) + offset) % 1;
              const ringRadius = 4.6 + phase * 18;
              const ringAlpha = (1 - phase) * (1 - phase) * 0.72;
              context.beginPath();
              context.arc(marker.x, marker.y, ringRadius, 0, radiansPerTurn);
              context.strokeStyle = `rgba(255, 75, 85, ${ringAlpha.toFixed(3)})`;
              context.lineWidth = Math.max(0.65, 1.8 - phase * 1.1);
              context.stroke();
            }
          }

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

      if (!isNoRaceMode && locationLoaded && !focusedRef.current && (reducedMotion || cam.mode === 'locked')) {
        focusedRef.current = true;
        setFocused(true);
      }

      const hasMomentum = Math.abs(cam.vx) >= 0.00045 || Math.abs(cam.vy) >= 0.00045;
      const keepAnimating =
        !reducedMotion &&
        (isNoRaceMode ||
          !locationLoaded ||
          cam.mode === 'spinning' ||
          cam.dragging ||
          hasMomentum ||
          (markerVisible && (cam.mode === 'locked' || cam.mode === 'free')));

      if (keepAnimating) frame = window.requestAnimationFrame(draw);
      else frame = 0;
    };

    const scheduleDraw = () => {
      if (!frame && !disposed && !document.hidden && inViewportRef.current) {
        frame = window.requestAnimationFrame(draw);
      }
    };
    scheduleDrawRef.current = scheduleDraw;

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
      scheduleDrawRef.current = () => undefined;
      document.removeEventListener('visibilitychange', onVisibility);
      resizeObserver?.disconnect();
    };
  }, [visible, inViewport, geography, location, locationLoaded, reducedMotion, race, freeExplore]);

  const city = race?.locality?.split(',')[0]?.trim();
  const venueSub = race
    ? `${race.circuit} · ${city ? `${city}, ${race.country}` : race.country}`
    : `${season} calendar complete · World tour standby`;
  const isLocked = Boolean(race && locationLoaded && location && (focused || reducedMotion));
  const coordsLabel = race
    ? locationLoaded && location
      ? isLocked
        ? formatGlobeCoordinates(location.latitude, location.longitude)
        : 'Scanning coordinates…'
      : locationLoaded
        ? 'Coordinates unavailable'
        : 'Scanning coordinates…'
    : 'Standby · Continuous orbit';

  const statusBadgeText = freeExplore && isLocked ? 'Exploring' : isLocked ? 'Locked' : 'Locating';

  return (
    <section
      ref={rootRef}
      aria-label={race ? `Next Grand Prix locator: ${race.name}` : 'World tour mini-globe: No upcoming race'}
      className="mt-4 overflow-hidden rounded-2xl border border-white/10 bg-[radial-gradient(circle_at_14%_50%,rgba(225,6,0,0.11),transparent_48%),linear-gradient(145deg,rgba(14,22,35,0.92),rgba(8,13,22,0.92))] p-3.5 shadow-[0_14px_34px_rgba(0,0,0,0.28)] sm:p-4"
    >
      <div className="flex flex-col items-center gap-3.5 sm:flex-row sm:items-center sm:gap-5">
        <div className="relative h-[164px] w-[164px] shrink-0 overflow-hidden rounded-xl border border-white/10 bg-[#070b12] sm:h-[192px] sm:w-[192px]">
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={(e) => finishDrag(e, true)}
            onPointerCancel={(e) => finishDrag(e, false)}
            className={`h-full w-full touch-none ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
            role="img"
            aria-label={
              race
                ? `Interactive mini globe focused on ${race.circuit}. Drag to rotate or tap to re-spin`
                : 'Interactive mini globe continuously rotating in no-race standby mode'
            }
          />
        </div>

        <div className="w-full min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-f1 text-[10px] font-bold uppercase tracking-[0.18em] text-[#FF5A5A] sm:tracking-[0.2em]">
              <Compass className="h-3 w-3 shrink-0" aria-hidden="true" />
              World Tour Mini-Map
            </span>

            {race ? (
              <span
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em] ${
                  isLocked
                    ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                    : 'border-red-400/30 bg-red-500/10 text-red-200'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    isLocked ? 'bg-emerald-400' : 'bg-[#ff4b55] animate-pulse'
                  }`}
                />
                {statusBadgeText}
              </span>
            ) : (
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.05] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-300">
                <Radio className="h-3 w-3 text-[#ff5a5a]" aria-hidden="true" />
                No Race
              </span>
            )}
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <h3 className="min-w-0 truncate font-f1 text-sm font-black uppercase tracking-tight text-white sm:text-base">
                {race ? race.name : 'No Race'}
              </h3>
              {race && (
                <span className="shrink-0 font-mono text-[11px] font-bold tabular-nums text-slate-400">
                  R{String(race.round).padStart(2, '0')}
                </span>
              )}
            </div>
            <p className="truncate text-xs text-slate-400">{venueSub}</p>
          </div>

          <button
            type="button"
            onClick={triggerRespin}
            aria-label={race ? `Re-spin globe to ${race.circuit} coordinates` : 'Boost standby globe rotation'}
            className="group flex min-h-[44px] w-full items-center gap-2 rounded-lg border border-white/[0.08] bg-black/30 px-2.5 py-1.5 text-left text-xs transition-colors hover:border-white/25 hover:bg-black/45 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
          >
            <MapPin className="h-3.5 w-3.5 shrink-0 text-[#ff5a5a]" aria-hidden="true" />
            <span className="shrink-0 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400 sm:tracking-[0.14em]">
              {race ? 'Coords' : 'Status'}
            </span>
            <span className="ml-auto truncate font-mono text-[11px] font-bold tabular-nums text-slate-100 sm:text-xs">
              {coordsLabel}
            </span>
            <RotateCw
              className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-300 group-hover:rotate-90 group-hover:text-white"
              aria-hidden="true"
            />
          </button>

          <p className="text-center text-[10px] text-slate-500 sm:text-left">
            Drag globe to inspect · Tap globe or coordinates to re-spin
          </p>
        </div>
      </div>
    </section>
  );
}
