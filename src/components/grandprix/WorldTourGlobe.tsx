import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, CalendarDays, Flag, MapPin, Minus, Plus, RotateCcw, Route, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { GrandPrixRace } from '@/models/grandPrix';
import { getFlagUrl } from '@/lib/flags';
import { getCircuitPhotoForRace } from '@/lib/circuitPhotos';
import './world-tour.css';

type GeoPoint = [number, number];
type PolygonRings = GeoPoint[][];
type Geometry =
  | { type: 'Polygon'; coordinates: PolygonRings }
  | { type: 'MultiPolygon'; coordinates: PolygonRings[] };
type CountryFeature = { type: 'Feature'; geometry: Geometry };
type GeographyData = { type: 'FeatureCollection'; features: CountryFeature[] };

interface WorldLocation {
  calendarCircuit: string;
  trackMapId: string | null;
  sourceCircuitId: string;
  latitude: number;
  longitude: number;
  source?: string;
}

interface LocationData {
  season: number;
  locations: WorldLocation[];
}

interface CircuitSummary {
  id: string;
  name: string;
  city: string;
  country: string;
  length?: number;
  laps?: number;
  turns?: number;
}

interface CircuitsData {
  circuits: CircuitSummary[];
}

interface LocatedRace {
  race: GrandPrixRace;
  location: WorldLocation | null;
  circuit: CircuitSummary | null;
}

interface CameraState {
  yaw: number;
  pitch: number;
  targetYaw: number;
  targetPitch: number;
  zoom: number;
  targetZoom: number;
  focusPending: boolean;
  pauseUntil: number;
  dragging: boolean;
}

interface MarkerPosition {
  race: GrandPrixRace;
  x: number;
  y: number;
  depth: number;
  radius: number;
}

const radians = Math.PI / 180;
const radiansPerTurn = Math.PI * 2;
const statusColors: Record<GrandPrixRace['status'], string> = {
  completed: '#55d6be',
  next: '#ff4b55',
  upcoming: '#8bbcff',
  cancelled: '#8a929e',
};
const statusLabels: Record<GrandPrixRace['status'], string> = {
  completed: 'Completed',
  next: 'Next Grand Prix',
  upcoming: 'Upcoming',
  cancelled: 'Cancelled',
};

function polygonGroups(geometry: Geometry): PolygonRings[] {
  return geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
}

function drawMapRing(
  context: CanvasRenderingContext2D,
  ring: GeoPoint[],
  width: number,
  height: number,
  fill: boolean,
) {
  if (ring.length < 4) return;
  // Avoid drawing a false horizontal seam across the world at the antimeridian.
  for (let index = 1; index < ring.length; index += 1) {
    if (Math.abs(ring[index][0] - ring[index - 1][0]) > 170) return;
  }

  context.beginPath();
  ring.forEach(([longitude, latitude], index) => {
    const x = ((longitude + 180) / 360) * width;
    const y = ((90 - latitude) / 180) * height;
    if (index === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  });
  context.closePath();
  if (fill) context.fill();
  context.stroke();
}

function makeWorldTexture(geography: GeographyData): ImageData | null {
  const mapCanvas = document.createElement('canvas');
  mapCanvas.width = 1024;
  mapCanvas.height = 512;
  const context = mapCanvas.getContext('2d');
  if (!context) return null;

  context.clearRect(0, 0, mapCanvas.width, mapCanvas.height);
  context.fillStyle = '#172d40';
  context.strokeStyle = '#31475a';
  context.lineWidth = 0.75;
  context.lineJoin = 'round';
  geography.features.forEach((feature) => {
    polygonGroups(feature.geometry).forEach((rings) => {
      if (!rings.length) return;
      context.fillStyle = '#172d40';
      context.strokeStyle = '#354c60';
      drawMapRing(context, rings[0], mapCanvas.width, mapCanvas.height, true);
      rings.slice(1).forEach((ring) => drawMapRing(context, ring, mapCanvas.width, mapCanvas.height, false));
    });
  });

  return context.getImageData(0, 0, mapCanvas.width, mapCanvas.height);
}

function toUnitVector(latitude: number, longitude: number): [number, number, number] {
  const lat = latitude * radians;
  const lon = longitude * radians;
  const cosLat = Math.cos(lat);
  return [cosLat * Math.sin(lon), Math.sin(lat), cosLat * Math.cos(lon)];
}

function projectVector(
  vector: [number, number, number],
  camera: CameraState,
  centerX: number,
  centerY: number,
  radius: number,
) {
  const [x, y, z] = vector;
  const cosYaw = Math.cos(camera.yaw);
  const sinYaw = Math.sin(camera.yaw);
  const yawX = x * cosYaw + z * sinYaw;
  const yawZ = z * cosYaw - x * sinYaw;
  const cosPitch = Math.cos(camera.pitch);
  const sinPitch = Math.sin(camera.pitch);
  const pitchY = y * cosPitch - yawZ * sinPitch;
  const depth = y * sinPitch + yawZ * cosPitch;

  return {
    x: centerX + yawX * radius,
    y: centerY - pitchY * radius,
    depth,
  };
}

function worldPoint(latitude: number, longitude: number, camera: CameraState, cx: number, cy: number, radius: number) {
  return projectVector(toUnitVector(latitude, longitude), camera, cx, cy, radius);
}

function drawSphericalPath(
  context: CanvasRenderingContext2D,
  points: GeoPoint[],
  camera: CameraState,
  cx: number,
  cy: number,
  radius: number,
) {
  let active = false;
  context.beginPath();
  points.forEach(([latitude, longitude]) => {
    const point = worldPoint(latitude, longitude, camera, cx, cy, radius);
    if (point.depth > 0.015) {
      if (!active) context.moveTo(point.x, point.y);
      else context.lineTo(point.x, point.y);
      active = true;
    } else {
      active = false;
    }
  });
  context.stroke();
}

function drawGrid(context: CanvasRenderingContext2D, camera: CameraState, cx: number, cy: number, radius: number) {
  context.save();
  context.lineWidth = 0.6;
  context.strokeStyle = 'rgba(132, 166, 191, 0.13)';
  for (let latitude = -60; latitude <= 60; latitude += 30) {
    const points: GeoPoint[] = [];
    for (let longitude = -180; longitude <= 180; longitude += 4) points.push([latitude, longitude]);
    drawSphericalPath(context, points, camera, cx, cy, radius);
  }
  for (let longitude = -150; longitude <= 180; longitude += 30) {
    const points: GeoPoint[] = [];
    for (let latitude = -90; latitude <= 90; latitude += 3) points.push([latitude, longitude]);
    drawSphericalPath(context, points, camera, cx, cy, radius);
  }
  context.restore();
}

function drawTelemetryRing(context: CanvasRenderingContext2D, cx: number, cy: number, radius: number) {
  const ringRadius = radius + 11;
  context.save();
  context.strokeStyle = 'rgba(117, 151, 178, 0.19)';
  context.lineWidth = 0.8;
  context.beginPath();
  context.arc(cx, cy, ringRadius, 0, radiansPerTurn);
  context.stroke();

  for (let degree = 0; degree < 360; degree += 5) {
    const angle = (degree - 90) * radians;
    const major = degree % 30 === 0;
    const cardinal = degree % 90 === 0;
    const inner = ringRadius - (cardinal ? 9 : major ? 6 : 3);
    const outer = ringRadius + (cardinal ? 4 : 0);
    context.beginPath();
    context.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
    context.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer);
    context.strokeStyle = cardinal
      ? 'rgba(255, 77, 87, 0.72)'
      : major ? 'rgba(151, 179, 199, 0.34)' : 'rgba(120, 150, 174, 0.18)';
    context.lineWidth = cardinal ? 1.2 : 0.7;
    context.stroke();
  }

  context.beginPath();
  context.arc(cx, cy, ringRadius + 2, 132 * radians, 228 * radians);
  context.strokeStyle = 'rgba(255, 66, 77, 0.42)';
  context.lineWidth = 1.8;
  context.setLineDash([2, 7]);
  context.stroke();
  context.restore();
}

interface NextRaceGlobeRace {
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
  const [geography, setGeography] = useState<GeographyData | null>(null);
  const [location, setLocation] = useState<WorldLocation | null>(null);
  const [locationLoaded, setLocationLoaded] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    const element = rootRef.current;
    if (!element) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: '120px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(media.matches);
    update();
    media.addEventListener?.('change', update);
    return () => media.removeEventListener?.('change', update);
  }, []);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    setLocation(null);
    setLocationLoaded(false);
    const loadJson = <T,>(url: string) => fetch(url).then((response) => {
      if (!response.ok) throw new Error(`${url} is unavailable.`);
      return response.json() as Promise<T>;
    });
    Promise.allSettled([
      loadJson<GeographyData>('/data/world-countries.geojson'),
      loadJson<LocationData>(`/data/world-tour-locations-${season}.json`),
    ]).then(([worldResult, locationsResult]) => {
      if (cancelled) return;
      if (worldResult.status === 'fulfilled') setGeography(worldResult.value);
      if (locationsResult.status === 'fulfilled') {
        const circuitLocation = (locationsResult.value.locations ?? []).find((item) =>
          item.calendarCircuit.trim().toLowerCase() === race.circuit.trim().toLowerCase(),
        );
        setLocation(circuitLocation ?? null);
      }
      setLocationLoaded(true);
    });
    return () => { cancelled = true; };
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
    const texture = geography ? makeWorldTexture(geography) : null;
    const spinDuration = 3600;
    const focusDuration = 1800;
    const animationDuration = spinDuration + focusDuration;
    const targetYaw = location ? -location.longitude * radians : 0;
    const targetPitch = location ? Math.max(-1.2, Math.min(1.2, location.latitude * radians)) : 0;
    const deltaYaw = Math.atan2(Math.sin(targetYaw), Math.cos(targetYaw));

    const draw = (now: number) => {
      if (disposed) return;
      if (lastFrameAt && now - lastFrameAt < 40) {
        frame = window.requestAnimationFrame(draw);
        return;
      }
      lastFrameAt = now;
      if (locationLoaded && animationStartedAt.current === null) animationStartedAt.current = now;
      const elapsed = !locationLoaded ? 0 : reducedMotion ? animationDuration : Math.max(0, now - (animationStartedAt.current ?? now));
      const spinProgress = Math.min(1, elapsed / spinDuration);
      const focusProgress = reducedMotion ? 1 : Math.max(0, Math.min(1, (elapsed - spinDuration) / focusDuration));
      const easedFocus = focusProgress * focusProgress * (3 - 2 * focusProgress);
      const yaw = reducedMotion
        ? targetYaw
        : spinProgress < 1 ? radiansPerTurn * 2 * spinProgress : radiansPerTurn * 2 + deltaYaw * easedFocus;
      const pitch = targetPitch * easedFocus;

      const width = Math.max(1, canvas.clientWidth || 190);
      const height = Math.max(1, canvas.clientHeight || 240);
      const dpr = Math.min(window.devicePixelRatio || 1, 1.2);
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
      const camera: CameraState = {
        yaw, pitch, targetYaw, targetPitch, zoom: 1, targetZoom: 1,
        focusPending: false, pauseUntil: 0, dragging: false,
      };

      if (texture) {
        const dimension = Math.max(160, Math.min(260, Math.ceil(radius * 2 * dpr)));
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
            const output = projectedImage.data;
            const input = texture.data;
            const mapWidth = texture.width;
            const mapHeight = texture.height;
            const center = (dimension - 1) / 2;
            const sampleRadius = dimension / 2;
            const cosYaw = Math.cos(yaw);
            const sinYaw = Math.sin(yaw);
            const cosPitch = Math.cos(pitch);
            const sinPitch = Math.sin(pitch);
            for (let py = 0; py < dimension; py += 1) {
              const screenY = (center - py) / sampleRadius;
              for (let px = 0; px < dimension; px += 1) {
                const screenX = (px - center) / sampleRadius;
                const square = screenX * screenX + screenY * screenY;
                const outputIndex = (py * dimension + px) * 4;
                if (square > 1) {
                  output[outputIndex + 3] = 0;
                  continue;
                }
                const depth = Math.sqrt(Math.max(0, 1 - square));
                const pitchY = screenY * cosPitch + depth * sinPitch;
                const pitchZ = -screenY * sinPitch + depth * cosPitch;
                const worldX = screenX * cosYaw - pitchZ * sinYaw;
                const worldZ = screenX * sinYaw + pitchZ * cosYaw;
                const latitude = Math.asin(Math.max(-1, Math.min(1, pitchY)));
                const longitude = Math.atan2(worldX, worldZ);
                const texX = Math.min(mapWidth - 1, Math.max(0, Math.floor(((longitude + Math.PI) / radiansPerTurn) * mapWidth)));
                const texY = Math.min(mapHeight - 1, Math.max(0, Math.floor(((Math.PI / 2 - latitude) / Math.PI) * mapHeight)));
                const sourceIndex = (texY * mapWidth + texX) * 4;
                const land = input[sourceIndex + 3] > 0;
                const light = 0.48 + 0.52 * Math.max(0, screenX * -0.32 + screenY * 0.32 + depth * 0.9);
                output[outputIndex] = Math.round((land ? 22 : 5) * light);
                output[outputIndex + 1] = Math.round((land ? 58 : 16) * light);
                output[outputIndex + 2] = Math.round((land ? 78 : 29) * light);
                output[outputIndex + 3] = 255;
              }
            }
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
        const gradient = context.createRadialGradient(cx - radius * 0.32, cy - radius * 0.35, radius * 0.08, cx, cy, radius);
        gradient.addColorStop(0, '#183d53');
        gradient.addColorStop(0.72, '#0a1b2a');
        gradient.addColorStop(1, '#050b12');
        context.fillStyle = gradient;
        context.beginPath();
        context.arc(cx, cy, radius, 0, radiansPerTurn);
        context.fill();
        drawGrid(context, camera, cx, cy, radius);
      }

      drawTelemetryRing(context, cx, cy, radius);
      if (location) {
        const marker = worldPoint(location.latitude, location.longitude, camera, cx, cy, radius);
        if (marker.depth > 0.025) {
          const markerOpacity = Math.max(0.2, Math.min(1, (elapsed - spinDuration * 0.55) / 700));
          context.save();
          context.globalAlpha = markerOpacity;
          context.beginPath();
          context.arc(marker.x, marker.y, 10, 0, radiansPerTurn);
          context.fillStyle = 'rgba(255, 69, 79, 0.2)';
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
      if (!frame && !disposed) frame = window.requestAnimationFrame(draw);
    };
    const resizeObserver = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(scheduleDraw)
      : null;
    resizeObserver?.observe(canvas);
    scheduleDraw();
    return () => {
      disposed = true;
      if (frame) window.cancelAnimationFrame(frame);
      resizeObserver?.disconnect();
    };
  }, [visible, geography, location, locationLoaded, reducedMotion, season, race.round]);

  const city = race.locality?.split(',')[0]?.trim();
  const locationText = city ? `${city}, ${race.country}` : race.country;
  const marqueeText = `${race.name} · ${race.circuit}`;

  return (
    <div ref={rootRef} className="next-race-globe dx-track relative flex h-full min-h-[250px] min-w-0 flex-col overflow-hidden rounded-xl border border-white/10">
      <div className="flex min-w-0 flex-1 items-center gap-1.5 px-2 pt-1.5 sm:gap-2 sm:px-3">
        <div className="relative h-[205px] min-w-0 flex-[1.05] sm:h-[225px]">
          <canvas ref={canvasRef} className="h-full w-full" aria-label={`Rotating globe locating ${race.circuit}`} role="img" />
          <span className="absolute bottom-1 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border border-white/10 bg-black/40 px-2 py-0.5 text-[8px] font-bold uppercase tracking-[0.16em] text-slate-400 sm:text-[9px]">
            {locationLoaded && location ? (focused ? 'Venue locked' : 'Locating venue') : 'Race location'}
          </span>
        </div>

        <div className="min-w-0 flex-[0.95] border-l border-white/10 py-2 pl-2 sm:pl-3">
          <p className="flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-[0.16em] text-[#ff626a] sm:text-[10px] sm:tracking-[0.2em]">
            <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" /> Race venue
          </p>
          <h3 className="mt-2 break-words font-f1 text-xs font-black uppercase leading-snug text-white sm:text-sm">{race.circuit}</h3>
          <p className="mt-1 break-words text-[11px] leading-snug text-slate-300 sm:text-xs">{locationText}</p>
          <p className="mt-3 text-[9px] font-semibold uppercase tracking-[0.16em] text-slate-500 sm:text-[10px]">Round {race.round} · {season}</p>
          {!locationLoaded && <span className="sr-only">Loading verified venue coordinates</span>}
          {locationLoaded && !location && <p className="mt-2 text-[10px] leading-snug text-amber-300/80">Verified coordinates are unavailable for this venue.</p>}
        </div>
      </div>

      <div className="world-tour-marquee border-t border-white/[0.07] py-2" aria-label={`${race.name}, ${race.circuit}`}>
        <div className="world-tour-marquee-track">
          {[0, 1].map((copy) => (
            <span key={copy} aria-hidden={copy === 1} className="flex items-center gap-3 px-4 text-[9px] font-black uppercase tracking-[0.18em] text-slate-400 sm:text-[10px]">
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

function drawSeasonRoute(
  context: CanvasRenderingContext2D,
  races: LocatedRace[],
  camera: CameraState,
  cx: number,
  cy: number,
  radius: number,
) {
  const ordered = races
    .filter((item): item is LocatedRace & { location: WorldLocation } => Boolean(item.location))
    .sort((a, b) => a.race.round - b.race.round);
  context.save();
  context.strokeStyle = 'rgba(255, 65, 76, 0.44)';
  context.lineWidth = 1.25;
  context.setLineDash([3, 5]);

  for (let index = 0; index < ordered.length - 1; index += 1) {
    const start = toUnitVector(ordered[index].location.latitude, ordered[index].location.longitude);
    const end = toUnitVector(ordered[index + 1].location.latitude, ordered[index + 1].location.longitude);
    const dot = Math.max(-1, Math.min(1, start[0] * end[0] + start[1] * end[1] + start[2] * end[2]));
    const angle = Math.acos(dot);
    const sinAngle = Math.sin(angle);
    const points: GeoPoint[] = [];

    for (let step = 0; step <= 28; step += 1) {
      const t = step / 28;
      let vector: [number, number, number];
      if (angle < 0.0001 || Math.abs(sinAngle) < 0.0001) {
        vector = [
          start[0] + (end[0] - start[0]) * t,
          start[1] + (end[1] - start[1]) * t,
          start[2] + (end[2] - start[2]) * t,
        ];
      } else {
        const a = Math.sin((1 - t) * angle) / sinAngle;
        const b = Math.sin(t * angle) / sinAngle;
        vector = [start[0] * a + end[0] * b, start[1] * a + end[1] * b, start[2] * a + end[2] * b];
      }
      const length = Math.hypot(vector[0], vector[1], vector[2]) || 1;
      vector = [vector[0] / length, vector[1] / length, vector[2] / length];
      const latitude = Math.asin(Math.max(-1, Math.min(1, vector[1]))) / radians;
      const longitude = Math.atan2(vector[0], vector[2]) / radians;
      points.push([latitude, longitude]);
    }
    drawSphericalPath(context, points, camera, cx, cy, radius);
  }
  context.restore();
}

function chooseLabelOffset(
  x: number,
  y: number,
  width: number,
  height: number,
  placed: Array<{ left: number; top: number; right: number; bottom: number }>,
) {
  const directions: Array<[number, number]> = [
    [15, -13], [-15, -13], [15, 13], [-15, 13], [0, -20], [0, 20], [25, 0], [-25, 0],
    [0, -30], [0, 30], [36, -20], [-36, -20], [36, 20], [-36, 20],
  ];
  let best = directions[0];
  let bestScore = Number.POSITIVE_INFINITY;
  for (const direction of directions) {
    const left = x + direction[0] - width / 2;
    const top = y + direction[1] - height / 2;
    let score = 0;
    for (const box of placed) {
      const overlapX = Math.max(0, Math.min(left + width, box.right) - Math.max(left, box.left));
      const overlapY = Math.max(0, Math.min(top + height, box.bottom) - Math.max(top, box.top));
      score += overlapX * overlapY;
    }
    if (score < bestScore) {
      best = direction;
      bestScore = score;
      if (score === 0) break;
    }
  }
  placed.push({
    left: x + best[0] - width / 2,
    top: y + best[1] - height / 2,
    right: x + best[0] + width / 2,
    bottom: y + best[1] + height / 2,
  });
  return best;
}

function formatRaceDate(race: GrandPrixRace) {
  if (!race.date) return 'Date unavailable';
  const parsed = new Date(`${race.date}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return race.weekendDates || 'Date unavailable';
  return new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric' }).format(parsed);
}

function statusBadgeClass(status: GrandPrixRace['status']) {
  if (status === 'completed') return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300';
  if (status === 'next') return 'border-red-500/40 bg-red-500/15 text-red-200';
  if (status === 'cancelled') return 'border-gray-600 bg-gray-800/80 text-gray-300';
  return 'border-sky-500/30 bg-sky-500/10 text-sky-200';
}

function RaceDetails({
  item,
  season,
  onClose,
  onExplore,
  mobile = false,
}: {
  item: LocatedRace | null;
  season: number;
  onClose?: () => void;
  onExplore: (id: string) => void;
  mobile?: boolean;
}) {
  if (!item) {
    return (
      <div className="rounded-2xl border border-white/10 bg-gray-950/70 p-5 text-sm text-gray-400">
        Select a Grand Prix marker to see its details.
      </div>
    );
  }

  const { race, location, circuit } = item;
  const flagUrl = getFlagUrl(race.country);
  const circuitPhoto = getCircuitPhotoForRace(race);

  return (
    <section aria-label={`${race.name} details`} className="rounded-2xl border border-white/10 bg-[#0b121b]/95 p-4 shadow-2xl backdrop-blur-xl sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          {flagUrl ? (
            <img src={flagUrl} alt={`${race.country} flag`} className="mt-0.5 h-6 w-9 shrink-0 rounded-sm object-cover shadow ring-1 ring-white/10" />
          ) : (
            <span aria-hidden="true" className="text-2xl">🏁</span>
          )}
          <div className="min-w-0">
            <div className="mb-1 flex flex-wrap items-center gap-2">
              <span className="rounded-md border border-white/10 bg-black/40 px-2 py-0.5 font-mono text-[10px] font-bold text-gray-200">
                R{String(race.round).padStart(2, '0')}
              </span>
              <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass(race.status)}`}>
                {statusLabels[race.status]}
              </span>
            </div>
            <h2 className="break-words text-lg font-black leading-tight text-white">{race.name}</h2>
          </div>
        </div>
        {mobile && onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close race details"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-gray-300 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {circuitPhoto && (
        <div className="relative mt-4 overflow-hidden rounded-xl border border-white/[0.08]">
          <img
            src={circuitPhoto.src}
            alt={`${race.circuit} circuit view`}
            className="h-24 w-full object-cover sm:h-28"
            loading="lazy"
            decoding="async"
          />
          <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
          <p className="absolute bottom-2 left-3 right-3 truncate text-[10px] font-semibold text-gray-100">{race.circuit}</p>
        </div>
      )}

      <div className="mt-4 space-y-3 text-sm">
        <div className="flex items-start gap-2.5 text-gray-300">
          <Flag className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <div className="min-w-0">
            <p className="break-words font-semibold text-white">{race.circuit}</p>
            <p className="mt-0.5 break-words text-xs text-gray-400">{race.locality.split(',')[0].trim()}, {race.country}</p>
          </div>
        </div>
        <div className="flex items-center gap-2.5 text-gray-300">
          <CalendarDays className="h-4 w-4 shrink-0 text-red-400" />
          <span>{formatRaceDate(race)}</span>
        </div>
        {race.isSprint && (
          <div className="inline-flex rounded-md border border-amber-400/25 bg-amber-400/10 px-2.5 py-1 text-xs font-semibold text-amber-200">
            Sprint weekend
          </div>
        )}
        {race.status === 'completed' && race.winner && (
          <p className="rounded-lg border border-amber-300/15 bg-amber-300/[0.06] px-3 py-2 text-xs text-amber-100">
            Race winner: <span className="font-semibold">{race.winner}</span>
          </p>
        )}
        {location ? (
          <p className="flex items-center gap-2 text-xs text-gray-500">
            <MapPin className="h-3.5 w-3.5 text-gray-500" />
            {location.latitude.toFixed(4)}°, {location.longitude.toFixed(4)}°
          </p>
        ) : (
          <p className="text-xs text-amber-200/80">Verified circuit coordinates are not available.</p>
        )}
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2">
        {[
          { label: 'Track length', value: circuit?.length != null ? `${circuit.length.toFixed(3)} km` : null },
          { label: 'Race laps', value: circuit?.laps != null ? String(circuit.laps) : null },
          { label: 'Turns', value: circuit?.turns != null ? String(circuit.turns) : null },
        ].map((stat) => (
          <div key={stat.label} className="min-w-0 rounded-xl border border-white/[0.07] bg-white/[0.035] px-2 py-2.5 text-center">
            <p className="truncate text-[9px] font-semibold uppercase tracking-wide text-gray-500">{stat.label}</p>
            <p className="mt-1 truncate text-sm font-bold tabular-nums text-gray-100">{stat.value ?? 'Unavailable'}</p>
          </div>
        ))}
      </div>

      {circuit ? (
        <button
          type="button"
          onClick={() => onExplore(circuit.id)}
          className="mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-bold text-white shadow-lg shadow-red-950/30 transition hover:bg-red-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          Explore Circuit
          <ArrowUpRight className="h-4 w-4" />
        </button>
      ) : (
        <p className="mt-4 rounded-xl border border-white/[0.07] bg-white/[0.025] px-3 py-2.5 text-xs leading-relaxed text-gray-500">
          Detailed track maps are not included for this circuit in the local {season} circuit data.
        </p>
      )}
    </section>
  );
}

export function WorldTourGlobe({ races, season }: { races: GrandPrixRace[]; season: number }) {
  const navigate = useNavigate();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cameraRef = useRef<CameraState>({
    yaw: 0,
    pitch: 0,
    targetYaw: 0,
    targetPitch: 0,
    zoom: 1,
    targetZoom: 1,
    focusPending: false,
    pauseUntil: 0,
    dragging: false,
  });
  const markerPositionsRef = useRef<MarkerPosition[]>([]);
  const draggingPointerRef = useRef<{ pointerId: number; x: number; y: number; yaw: number; pitch: number; moved: boolean } | null>(null);
  const invalidateRef = useRef<() => void>(() => undefined);
  const resumeTimerRef = useRef<number | null>(null);
  const [geography, setGeography] = useState<GeographyData | null>(null);
  const [locations, setLocations] = useState<LocationData | null>(null);
  const [circuitSummaries, setCircuitSummaries] = useState<CircuitSummary[]>([]);
  const [resourceError, setResourceError] = useState<string | null>(null);
  const [selectedRound, setSelectedRound] = useState<number | null>(() =>
    races.find((race) => race.status === 'next')?.round ?? races[0]?.round ?? null,
  );
  const [showRoute, setShowRoute] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);
  const [hovered, setHovered] = useState<{ race: GrandPrixRace; x: number; y: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const loadJson = <T,>(url: string) => fetch(url).then((response) => {
      if (!response.ok) throw new Error(`${url} is unavailable.`);
      return response.json() as Promise<T>;
    });

    Promise.allSettled([
      loadJson<GeographyData>('/data/world-countries.geojson'),
      loadJson<LocationData>(`/data/world-tour-locations-${season}.json`),
      loadJson<CircuitsData>('/data/circuits.json'),
    ])
      .then(([worldResult, locationResult, circuitResult]) => {
        if (cancelled) return;
        const messages: string[] = [];
        if (worldResult.status === 'fulfilled') setGeography(worldResult.value);
        else messages.push('World outlines are unavailable; showing race markers on a plain globe.');

        if (locationResult.status === 'fulfilled') setLocations(locationResult.value);
        else messages.push('Verified circuit locations could not be loaded.');

        if (circuitResult.status === 'fulfilled') setCircuitSummaries(circuitResult.value.circuits ?? []);
        else messages.push('Some local circuit details are unavailable.');

        setResourceError(messages.join(' '));
      });

    return () => {
      cancelled = true;
    };
  }, [season]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(media.matches);
    update();
    media.addEventListener?.('change', update);
    return () => media.removeEventListener?.('change', update);
  }, []);

  const locationLookup = useMemo(() => new Map((locations?.locations ?? []).map((item) => [item.calendarCircuit, item])), [locations]);
  const circuitLookup = useMemo(() => new Map(circuitSummaries.map((circuit) => [circuit.id, circuit])), [circuitSummaries]);
  const locatedRaces = useMemo<LocatedRace[]>(
    () => races.map((race) => {
      const location = locationLookup.get(race.circuit) ?? null;
      return {
        race,
        location,
        circuit: location?.trackMapId ? circuitLookup.get(location.trackMapId) ?? null : null,
      };
    }),
    [races, locationLookup, circuitLookup],
  );
  const selectedItem = useMemo(
    () => locatedRaces.find((item) => item.race.round === selectedRound) ?? null,
    [locatedRaces, selectedRound],
  );
  const locatedCount = locatedRaces.filter((item) => item.location).length;

  const scheduleResume = useCallback(() => {
    if (resumeTimerRef.current !== null) window.clearTimeout(resumeTimerRef.current);
    if (reducedMotion) return;
    resumeTimerRef.current = window.setTimeout(() => invalidateRef.current(), 5200);
  }, [reducedMotion]);

  const selectRace = useCallback((race: GrandPrixRace, openMobilePanel = true) => {
    const coordinate = locationLookup.get(race.circuit);
    setSelectedRound(race.round);
    if (openMobilePanel) setMobilePanelOpen(true);
    setHovered(null);
    const camera = cameraRef.current;
    camera.pauseUntil = performance.now() + 5000;
    if (coordinate) {
      camera.targetYaw = -coordinate.longitude * radians;
      camera.targetPitch = Math.max(-1.15, Math.min(1.15, coordinate.latitude * radians));
      camera.focusPending = !reducedMotion;
      if (reducedMotion) {
        camera.yaw = camera.targetYaw;
        camera.pitch = camera.targetPitch;
      }
    }
    invalidateRef.current();
    scheduleResume();
  }, [locationLookup, reducedMotion, scheduleResume]);

  useEffect(() => {
    if (!locations || selectedRound === null) return;
    const race = races.find((item) => item.round === selectedRound);
    const location = race ? locationLookup.get(race.circuit) : undefined;
    if (!location) return;
    const camera = cameraRef.current;
    camera.targetYaw = -location.longitude * radians;
    camera.targetPitch = Math.max(-1.15, Math.min(1.15, location.latitude * radians));
    camera.focusPending = !reducedMotion;
    if (reducedMotion) {
      camera.yaw = camera.targetYaw;
      camera.pitch = camera.targetPitch;
    }
    camera.pauseUntil = performance.now() + 5000;
    invalidateRef.current();
    scheduleResume();
  // Focus the initial selection once the local coordinates have loaded.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locations]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let frame = 0;
    let lastTime = 0;
    let disposed = false;
    let projectedCanvas: HTMLCanvasElement | null = null;
    let projectedContext: CanvasRenderingContext2D | null = null;
    let projectedImage: ImageData | null = null;
    const texture = geography ? makeWorldTexture(geography) : null;
    const context = canvas.getContext('2d');
    if (!context) {
      setResourceError('Canvas drawing is unavailable in this browser.');
      return;
    }

    const draw = (now: number) => {
      if (disposed) return;
      if (lastTime && now - lastTime < 32) {
        frame = window.requestAnimationFrame(draw);
        return;
      }
      const camera = cameraRef.current;
      const width = canvas.clientWidth || 360;
      const height = canvas.clientHeight || 420;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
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
      const baseRadius = Math.max(118, Math.min(width * 0.39, height * 0.43));
      const radius = baseRadius * camera.zoom;

      if (camera.focusPending) {
        let yawDelta = camera.targetYaw - camera.yaw;
        yawDelta = Math.atan2(Math.sin(yawDelta), Math.cos(yawDelta));
        camera.yaw += yawDelta * 0.085;
        camera.pitch += (camera.targetPitch - camera.pitch) * 0.085;
        if (Math.abs(yawDelta) < 0.002 && Math.abs(camera.targetPitch - camera.pitch) < 0.002) {
          camera.yaw = camera.targetYaw;
          camera.pitch = camera.targetPitch;
          camera.focusPending = false;
        }
      }
      camera.zoom += (camera.targetZoom - camera.zoom) * 0.18;
      if (Math.abs(camera.targetZoom - camera.zoom) < 0.001) camera.zoom = camera.targetZoom;
      if (!reducedMotion && !camera.focusPending && !camera.dragging && now >= camera.pauseUntil) {
        if (lastTime) camera.yaw += Math.min(0.08, (now - lastTime) / 1000) * 0.075;
      }
      lastTime = now;

      // Reproject the local world texture to a sphere. This keeps the view 3D
      // while avoiding WebGL or an additional runtime dependency.
      if (texture) {
        const dimension = Math.min(640, Math.max(200, Math.ceil(radius * 2 * dpr)));
        if (!projectedCanvas) {
          projectedCanvas = document.createElement('canvas');
          projectedContext = projectedCanvas.getContext('2d');
        }
        if (projectedCanvas && projectedContext) {
          if (projectedCanvas.width !== dimension || projectedCanvas.height !== dimension) {
            projectedCanvas.width = dimension;
            projectedCanvas.height = dimension;
            projectedImage = projectedContext.createImageData(dimension, dimension);
          }
          if (projectedImage) {
            const out = projectedImage.data;
            const input = texture.data;
            const mapWidth = texture.width;
            const mapHeight = texture.height;
            const sampleCenter = (dimension - 1) / 2;
            const sampleRadius = dimension / 2;
            const cosYaw = Math.cos(camera.yaw);
            const sinYaw = Math.sin(camera.yaw);
            const cosPitch = Math.cos(camera.pitch);
            const sinPitch = Math.sin(camera.pitch);
            for (let py = 0; py < dimension; py += 1) {
                const screenY = (sampleCenter - py) / sampleRadius;
              for (let px = 0; px < dimension; px += 1) {
                const screenX = (px - sampleCenter) / sampleRadius;
                const square = screenX * screenX + screenY * screenY;
                const outputIndex = (py * dimension + px) * 4;
                if (square > 1) {
                  out[outputIndex + 3] = 0;
                  continue;
                }
                const depth = Math.sqrt(Math.max(0, 1 - square));
                const pitchY = screenY * cosPitch + depth * sinPitch;
                const pitchZ = -screenY * sinPitch + depth * cosPitch;
                const worldX = screenX * cosYaw - pitchZ * sinYaw;
                const worldZ = screenX * sinYaw + pitchZ * cosYaw;
                const latitude = Math.asin(Math.max(-1, Math.min(1, pitchY)));
                const longitude = Math.atan2(worldX, worldZ);
                const texX = Math.min(mapWidth - 1, Math.max(0, Math.floor(((longitude + Math.PI) / radiansPerTurn) * mapWidth)));
                const texY = Math.min(mapHeight - 1, Math.max(0, Math.floor(((Math.PI / 2 - latitude) / Math.PI) * mapHeight)));
                const sourceIndex = (texY * mapWidth + texX) * 4;
                const land = input[sourceIndex + 3] > 0;
                const light = 0.45 + 0.55 * Math.max(0, screenX * -0.34 + screenY * 0.34 + depth * 0.88);
                if (land) {
                  out[outputIndex] = Math.round(16 * light);
                  out[outputIndex + 1] = Math.round(38 * light);
                  out[outputIndex + 2] = Math.round(54 * light);
                } else {
                  out[outputIndex] = Math.round(5 + 4 * light);
                  out[outputIndex + 1] = Math.round(15 + 8 * light);
                  out[outputIndex + 2] = Math.round(26 + 12 * light);
                }
                out[outputIndex + 3] = 255;
              }
            }
            projectedContext.putImageData(projectedImage, 0, 0);
            context.save();
            context.beginPath();
            context.arc(cx, cy, radius, 0, radiansPerTurn);
            context.clip();
            context.drawImage(projectedCanvas, cx - radius, cy - radius, radius * 2, radius * 2);
            drawGrid(context, camera, cx, cy, radius);
            if (showRoute) drawSeasonRoute(context, locatedRaces, camera, cx, cy, radius);
            context.restore();
          }
        }
      } else {
        const gradient = context.createRadialGradient(cx - radius * 0.32, cy - radius * 0.35, radius * 0.08, cx, cy, radius);
        gradient.addColorStop(0, '#142d40');
        gradient.addColorStop(0.68, '#0a1a2a');
        gradient.addColorStop(1, '#060c14');
        context.fillStyle = gradient;
        context.beginPath();
        context.arc(cx, cy, radius, 0, radiansPerTurn);
        context.fill();
        drawGrid(context, camera, cx, cy, radius);
      }

      drawTelemetryRing(context, cx, cy, radius);

      const markerPositions: MarkerPosition[] = [];
      locatedRaces.forEach(({ race, location }) => {
        if (!location) return;
        const point = worldPoint(location.latitude, location.longitude, camera, cx, cy, radius);
        if (point.depth <= 0.025) return;
        markerPositions.push({ race, x: point.x, y: point.y, depth: point.depth, radius: race.round === selectedRound ? 8 : 6 });
      });
      markerPositionsRef.current = markerPositions;

      if (showRoute && !texture) drawSeasonRoute(context, locatedRaces, camera, cx, cy, radius);
      const labels: Array<{ left: number; top: number; right: number; bottom: number }> = [];
      markerPositions.forEach((marker) => {
        const active = marker.race.round === selectedRound;
        const color = statusColors[marker.race.status];
        context.save();
        context.globalAlpha = Math.min(1, 0.54 + marker.depth * 0.46);
        context.beginPath();
        context.arc(marker.x, marker.y, active ? 11 : 8, 0, radiansPerTurn);
        context.fillStyle = active ? 'rgba(255, 67, 78, 0.23)' : 'rgba(4, 10, 17, 0.8)';
        context.fill();
        context.beginPath();
        context.arc(marker.x, marker.y, active ? 5.2 : 4, 0, radiansPerTurn);
        context.fillStyle = color;
        context.fill();
        context.lineWidth = active ? 1.8 : 1.25;
        context.strokeStyle = marker.race.isSprint ? '#f6bf63' : '#d9e6f1';
        context.beginPath();
        context.arc(marker.x, marker.y, active ? 8 : 6.2, 0, radiansPerTurn);
        context.stroke();

        const text = `R${String(marker.race.round).padStart(2, '0')}`;
        context.font = '700 9px ui-monospace, SFMono-Regular, Menlo, monospace';
        const labelWidth = context.measureText(text).width + 10;
        const labelHeight = 18;
        const [offsetX, offsetY] = chooseLabelOffset(marker.x, marker.y, labelWidth, labelHeight, labels);
        const labelX = marker.x + offsetX;
        const labelY = marker.y + offsetY;
        context.beginPath();
        context.moveTo(marker.x, marker.y);
        context.lineTo(labelX, labelY);
        context.strokeStyle = active ? 'rgba(255, 89, 97, 0.88)' : 'rgba(196, 210, 223, 0.55)';
        context.lineWidth = 0.8;
        context.stroke();
        context.beginPath();
        context.roundRect(labelX - labelWidth / 2, labelY - labelHeight / 2, labelWidth, labelHeight, 5);
        context.fillStyle = active ? 'rgba(94, 17, 25, 0.94)' : 'rgba(7, 14, 22, 0.9)';
        context.fill();
        context.strokeStyle = `${color}99`;
        context.lineWidth = 0.85;
        context.stroke();
        context.fillStyle = '#f4f7fa';
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.fillText(text, labelX, labelY + 0.5);
        context.restore();
      });

      const edge = context.createRadialGradient(cx, cy, radius * 0.74, cx, cy, radius * 1.02);
      edge.addColorStop(0, 'rgba(5, 12, 21, 0)');
      edge.addColorStop(0.9, 'rgba(6, 12, 20, 0.03)');
      edge.addColorStop(1, 'rgba(2, 5, 10, 0.46)');
      context.fillStyle = edge;
      context.beginPath();
      context.arc(cx, cy, radius, 0, radiansPerTurn);
      context.fill();
      context.beginPath();
      context.arc(cx, cy, radius, 0, radiansPerTurn);
      context.strokeStyle = 'rgba(255, 68, 78, 0.32)';
      context.lineWidth = 1.2;
      context.stroke();

      const moving = camera.focusPending || Math.abs(camera.targetZoom - camera.zoom) > 0.001 ||
        (!reducedMotion && !camera.dragging && now >= camera.pauseUntil);
      if (moving) frame = window.requestAnimationFrame(draw);
      else frame = 0;
    };

    const invalidate = () => {
      if (!disposed && !frame) frame = window.requestAnimationFrame(draw);
    };
    invalidateRef.current = invalidate;
    invalidate();
    return () => {
      disposed = true;
      window.cancelAnimationFrame(frame);
      if (invalidateRef.current === invalidate) invalidateRef.current = () => undefined;
    };
  }, [geography, locatedRaces, reducedMotion, selectedRound, showRoute]);

  useEffect(() => () => {
    if (resumeTimerRef.current !== null) window.clearTimeout(resumeTimerRef.current);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const camera = cameraRef.current;
      camera.targetZoom = Math.max(0.78, Math.min(1.7, camera.targetZoom + (event.deltaY < 0 ? 0.1 : -0.1)));
      camera.pauseUntil = performance.now() + 5000;
      invalidateRef.current();
      scheduleResume();
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [scheduleResume]);

  const resetCamera = useCallback(() => {
    const camera = cameraRef.current;
    camera.targetYaw = 0;
    camera.targetPitch = 0;
    camera.targetZoom = 1;
    camera.focusPending = !reducedMotion;
    if (reducedMotion) {
      camera.yaw = 0;
      camera.pitch = 0;
      camera.zoom = 1;
    }
    camera.pauseUntil = performance.now() + 5000;
    invalidateRef.current();
    scheduleResume();
  }, [reducedMotion, scheduleResume]);

  const changeZoom = useCallback((amount: number) => {
    const camera = cameraRef.current;
    camera.targetZoom = Math.max(0.78, Math.min(1.7, camera.targetZoom + amount));
    camera.pauseUntil = performance.now() + 5000;
    invalidateRef.current();
    scheduleResume();
  }, [scheduleResume]);

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const camera = cameraRef.current;
    draggingPointerRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      yaw: camera.yaw,
      pitch: camera.pitch,
      moved: false,
    };
    camera.dragging = true;
    camera.pauseUntil = performance.now() + 5000;
    event.currentTarget.setPointerCapture(event.pointerId);
    invalidateRef.current();
    scheduleResume();
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const drag = draggingPointerRef.current;
    if (drag && drag.pointerId === event.pointerId) {
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
      const camera = cameraRef.current;
      const scale = Math.max(150, Math.min(rect.width, rect.height) * 0.42) * camera.zoom;
      camera.yaw = drag.yaw + dx / scale;
      camera.targetYaw = camera.yaw;
      camera.pitch = Math.max(-1.2, Math.min(1.2, drag.pitch + dy / scale));
      camera.targetPitch = camera.pitch;
      camera.focusPending = false;
      setHovered(null);
      invalidateRef.current();
      return;
    }

    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const marker = markerPositionsRef.current
      .map((point) => ({ point, distance: Math.hypot(point.x - x, point.y - y) }))
      .filter(({ point, distance }) => distance <= Math.max(16, point.radius + 7))
      .sort((a, b) => a.distance - b.distance)[0]?.point;
    canvas.style.cursor = marker ? 'pointer' : 'grab';
    setHovered(marker ? { race: marker.race, x, y } : null);
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = draggingPointerRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    cameraRef.current.dragging = false;
    draggingPointerRef.current = null;
    if (!drag.moved) {
      const canvas = event.currentTarget;
      const rect = canvas.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      const marker = markerPositionsRef.current
        .map((point) => ({ point, distance: Math.hypot(point.x - x, point.y - y) }))
        .filter(({ point, distance }) => distance <= Math.max(17, point.radius + 8))
        .sort((a, b) => a.distance - b.distance)[0]?.point;
      if (marker) selectRace(marker.race);
    }
    invalidateRef.current();
  };

  const handlePointerCancel = () => {
    draggingPointerRef.current = null;
    cameraRef.current.dragging = false;
    invalidateRef.current();
  };

  const onExplore = (id: string) => navigate(`/track-map?circuit=${encodeURIComponent(id)}`);
  const hoveredCity = hovered?.race.locality.split(',')[0].trim();
  const hoverLabel = hovered ? `${hoveredCity}, ${hovered.race.country}` : null;
  const selectedVenueLabel = selectedItem
    ? `${selectedItem.race.locality.split(',')[0].trim()}, ${selectedItem.race.country}`
    : null;

  return (
    <section aria-label={`${season} F1 World Tour`} className="overflow-hidden rounded-2xl border border-white/10 bg-[#080e16]/95 shadow-[0_22px_80px_rgba(0,0,0,0.38)]">
      <div className="flex flex-col gap-4 border-b border-white/[0.07] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.22em] text-red-300/80">
            <span className="h-1.5 w-1.5 rounded-full bg-red-500 shadow-[0_0_10px_rgba(239,68,68,0.8)]" />
            {season} Championship Map
          </div>
          <h2 className="mt-1 text-xl font-black tracking-tight text-white sm:text-2xl">F1 World Tour</h2>
          <p className="mt-1 text-xs text-gray-400">Explore every calendar stop on an interactive globe.</p>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:flex sm:items-center">
          <label className="flex h-11 min-w-0 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.035] px-3 sm:min-w-[270px]">
            <Flag className="h-4 w-4 shrink-0 text-red-400" />
            <span className="sr-only">Select a Grand Prix</span>
            <select
              value={selectedRound ?? ''}
              onChange={(event) => {
                const round = Number(event.target.value);
                const race = races.find((item) => item.round === round);
                if (race) selectRace(race);
              }}
              className="h-full min-w-0 flex-1 appearance-none bg-transparent text-xs font-semibold text-white outline-none [&>option]:bg-gray-900"
            >
              {races.map((race) => (
                <option key={race.round} value={race.round}>
                  R{String(race.round).padStart(2, '0')} · {race.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            aria-pressed={showRoute}
            onClick={() => setShowRoute((current) => !current)}
            className={`flex h-11 items-center justify-center gap-2 rounded-xl border px-3 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 ${showRoute ? 'border-red-400/40 bg-red-500/10 text-red-100' : 'border-white/10 bg-white/[0.035] text-gray-300 hover:bg-white/[0.07]'}`}
          >
            <Route className="h-4 w-4" />
            Season route
          </button>
        </div>
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-4 p-3 sm:p-4 xl:grid-cols-[minmax(0,1fr)_320px] xl:gap-5 xl:p-5">
        <div className="min-w-0">
          <div className="world-tour-globe relative h-[440px] overflow-hidden rounded-2xl border border-white/[0.08] bg-[radial-gradient(ellipse_at_50%_40%,rgba(29,54,75,0.38),rgba(5,10,16,0.96)_72%)] sm:h-[520px] xl:h-[590px]">
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-30" style={{ backgroundImage: 'linear-gradient(rgba(115,147,172,.035) 1px, transparent 1px), linear-gradient(90deg, rgba(115,147,172,.035) 1px, transparent 1px)', backgroundSize: '36px 36px' }} />
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-[8%] top-8 h-px bg-gradient-to-r from-transparent via-red-500/30 to-transparent" />
            <canvas
              ref={canvasRef}
              aria-label={`Interactive ${season} race globe. Drag to rotate, use the mouse wheel or zoom buttons to zoom, and select any visible round marker.`}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerCancel}
              onPointerLeave={() => setHovered(null)}
              className="absolute inset-0 h-full w-full cursor-grab touch-none"
            />

            <div className="absolute right-3 top-3 z-10 flex flex-col gap-1.5 sm:right-4 sm:top-4">
              <button type="button" onClick={() => changeZoom(0.14)} aria-label="Zoom in" className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-gray-950/75 text-gray-200 shadow-lg backdrop-blur hover:bg-gray-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500">
                <Plus className="h-4 w-4" />
              </button>
              <button type="button" onClick={() => changeZoom(-0.14)} aria-label="Zoom out" className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-gray-950/75 text-gray-200 shadow-lg backdrop-blur hover:bg-gray-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500">
                <Minus className="h-4 w-4" />
              </button>
              <button type="button" onClick={resetCamera} aria-label="Reset globe view" className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-gray-950/75 text-gray-200 shadow-lg backdrop-blur hover:bg-gray-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500">
                <RotateCcw className="h-4 w-4" />
              </button>
            </div>

            <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-white/[0.08] bg-gray-950/75 px-2.5 py-2 text-[9px] font-medium text-gray-300 backdrop-blur sm:bottom-4 sm:left-4 sm:gap-x-4 sm:text-[10px]">
              {(['completed', 'next', 'upcoming', 'cancelled'] as const).map((status) => (
                <span key={status} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: statusColors[status] }} />
                  {statusLabels[status]}
                </span>
              ))}
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="h-2 w-2 rounded-full border border-amber-300" />
                Sprint
              </span>
            </div>

            <div className="pointer-events-none absolute left-3 top-3 z-10 rounded-lg border border-white/[0.08] bg-gray-950/65 px-2.5 py-2 text-[9px] font-semibold uppercase tracking-[0.15em] text-gray-400 backdrop-blur sm:left-4 sm:top-4 sm:text-[10px]">
              {locatedCount} / {races.length} verified locations
            </div>

            {selectedVenueLabel && (
              <div className="pointer-events-none absolute left-3 top-[50px] z-10 flex max-w-[calc(100%-72px)] items-center gap-2 rounded-lg border border-red-400/20 bg-gray-950/80 px-2.5 py-2 shadow-lg backdrop-blur sm:left-4 sm:top-[54px]">
                <span aria-hidden="true" className="h-5 w-1 shrink-0 skew-x-[-18deg] bg-red-500" />
                <div className="min-w-0">
                  <p className="text-[8px] font-bold uppercase tracking-[0.18em] text-red-300/80">Selected venue</p>
                  <p className="truncate text-[11px] font-bold text-white sm:text-xs">{selectedVenueLabel}</p>
                </div>
                <span className="ml-1 shrink-0 font-mono text-[9px] text-gray-400">R{String(selectedItem?.race.round).padStart(2, '0')}</span>
              </div>
            )}

            {hoverLabel && (
              <div aria-hidden="true" className="pointer-events-none absolute z-20 max-w-[220px] -translate-x-1/2 -translate-y-[calc(100%+12px)] truncate rounded-lg border border-white/10 bg-black/90 px-3 py-2 text-xs font-semibold text-white shadow-xl" style={{ left: hovered?.x, top: hovered?.y }}>
                {hoverLabel}
              </div>
            )}

            {resourceError && (
              <div role="status" className="absolute bottom-16 left-3 right-3 z-10 rounded-lg border border-amber-500/20 bg-gray-950/90 px-3 py-2 text-xs text-amber-200 sm:left-4 sm:right-4">
                {resourceError}
              </div>
            )}

            {mobilePanelOpen && selectedItem && (
              <div className="absolute inset-x-2 bottom-2 z-20 max-h-[66%] overflow-y-auto rounded-2xl shadow-2xl xl:hidden">
                <RaceDetails
                  item={selectedItem}
                  season={season}
                  mobile
                  onClose={() => setMobilePanelOpen(false)}
                  onExplore={onExplore}
                />
              </div>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-1 text-[10px] text-gray-500 sm:text-xs">
            <p>Drag to rotate · Scroll or use controls to zoom · Select a round marker for details</p>
            <p>{reducedMotion ? 'Reduced motion is enabled' : 'Globe rotation pauses while you interact'}</p>
          </div>
        </div>

        <aside className="hidden min-w-0 xl:block">
          <RaceDetails item={selectedItem} season={season} onExplore={onExplore} />
        </aside>

        <div className="xl:hidden">
          {!mobilePanelOpen && selectedItem && (
            <button
              type="button"
              onClick={() => setMobilePanelOpen(true)}
              className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.035] px-3 text-left text-xs font-semibold text-gray-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
            >
              <span className="min-w-0 truncate">Selected: {selectedItem.race.name}</span>
              <span className="shrink-0 text-red-300">View details</span>
            </button>
          )}
          {locatedCount < races.length && (
            <p className="mt-2 px-1 text-[10px] leading-relaxed text-gray-500">
              {races.length - locatedCount} calendar {races.length - locatedCount === 1 ? 'location is' : 'locations are'} not mapped because verified coordinates are unavailable.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

