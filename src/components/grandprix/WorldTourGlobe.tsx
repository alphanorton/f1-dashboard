import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Flag,
  Layers,
  MapPin,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Route,
  Trophy,
  X,
} from 'lucide-react';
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
  vx: number;
  vy: number;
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

type GlobeFilter = 'all' | 'completed' | 'next' | 'upcoming' | 'sprint';

const radians = Math.PI / 180;
const radiansPerTurn = Math.PI * 2;

const statusColors: Record<GrandPrixRace['status'], string> = {
  completed: '#34d399',
  next: '#e10600',
  upcoming: '#38bdf8',
  cancelled: '#6b7280',
};

const statusLabels: Record<GrandPrixRace['status'], string> = {
  completed: 'Completed',
  next: 'Next Grand Prix',
  upcoming: 'Upcoming',
  cancelled: 'Cancelled',
};

const STAR_FIELD = Array.from({ length: 72 }, (_, index) => {
  const s1 = Math.sin(index * 12.9898 + 78.233) * 43758.5453;
  const s2 = Math.sin(index * 93.9898 + 19.133) * 28471.1923;
  const s3 = Math.sin(index * 45.164 + 11.711) * 19384.512;
  return {
    nx: s1 - Math.floor(s1),
    ny: s2 - Math.floor(s2),
    size: 0.7 + (s3 - Math.floor(s3)) * 1.3,
    phase: (s3 - Math.floor(s3)) * Math.PI * 2,
  };
});

function polygonGroups(geometry: Geometry): PolygonRings[] {
  return geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
}

function drawMapRing(
  context: CanvasRenderingContext2D,
  ring: GeoPoint[],
  width: number,
  height: number,
  fill: boolean,
  stroke = true,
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
  if (stroke) context.stroke();
}

const globeJsonCache = new Map<string, Promise<unknown>>();
let cachedTextureFull: { geo: GeographyData; image: ImageData } | null = null;
let cachedTextureCompact: { geo: GeographyData; image: ImageData } | null = null;

function fetchCachedGlobeJson<T>(url: string): Promise<T> {
  const existing = globeJsonCache.get(url);
  if (existing) return existing as Promise<T>;
  const pending = fetch(url)
    .then((response) => {
      if (!response.ok) throw new Error(`${url} is unavailable.`);
      return response.json() as Promise<T>;
    })
    .catch((err) => {
      if (globeJsonCache.get(url) === pending) globeJsonCache.delete(url);
      throw err;
    });
  globeJsonCache.set(url, pending);
  return pending;
}

function isCompactGlobeHardware(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { deviceMemory?: number };
  const narrow = window.matchMedia?.('(max-width: 720px)').matches;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches;
  const weak = (nav.hardwareConcurrency && nav.hardwareConcurrency <= 4) || (nav.deviceMemory && nav.deviceMemory <= 4);
  return Boolean(narrow || coarse || weak);
}

function makeWorldTexture(geography: GeographyData, compact = false): ImageData | null {
  const cached = compact ? cachedTextureCompact : cachedTextureFull;
  if (cached && cached.geo === geography) return cached.image;

  const mapCanvas = document.createElement('canvas');
  mapCanvas.width = compact ? 1024 : 2048;
  mapCanvas.height = compact ? 512 : 1024;
  const context = mapCanvas.getContext('2d');
  if (!context) return null;

  context.clearRect(0, 0, mapCanvas.width, mapCanvas.height);

  // Pass 1: fill continents with dashboard carbon-gunmetal so neighboring country fills do not overwrite borders.
  context.fillStyle = '#1c2333';
  geography.features.forEach((feature) => {
    polygonGroups(feature.geometry).forEach((rings) => {
      if (!rings.length) return;
      drawMapRing(context, rings[0], mapCanvas.width, mapCanvas.height, true, false);
    });
  });

  // Pass 2: draw crisp metallic silver-titanium international borders and coastlines.
  context.lineWidth = compact ? 1.2 : 1.9;
  context.lineJoin = 'round';
  context.lineCap = 'round';
  context.strokeStyle = '#e2e8f0';
  geography.features.forEach((feature) => {
    polygonGroups(feature.geometry).forEach((rings) => {
      if (!rings.length) return;
      drawMapRing(context, rings[0], mapCanvas.width, mapCanvas.height, false, true);
      rings.slice(1).forEach((ring) => drawMapRing(context, ring, mapCanvas.width, mapCanvas.height, false, true));
    });
  });

  const image = context.getImageData(0, 0, mapCanvas.width, mapCanvas.height);
  if (compact) cachedTextureCompact = { geo: geography, image };
  else cachedTextureFull = { geo: geography, image };
  return image;
}

function toUnitVector(latitude: number, longitude: number): [number, number, number] {
  const lat = latitude * radians;
  const lon = longitude * radians;
  const cosLat = Math.cos(lat);
  return [cosLat * Math.sin(lon), Math.sin(lat), cosLat * Math.cos(lon)];
}

function projectVector(
  vector: [number, number, number],
  camera: Pick<CameraState, 'yaw' | 'pitch'>,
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

function worldPoint(
  latitude: number,
  longitude: number,
  camera: Pick<CameraState, 'yaw' | 'pitch'>,
  cx: number,
  cy: number,
  radius: number,
) {
  return projectVector(toUnitVector(latitude, longitude), camera, cx, cy, radius);
}

function drawSphericalPath(
  context: CanvasRenderingContext2D,
  points: GeoPoint[],
  camera: Pick<CameraState, 'yaw' | 'pitch'>,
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

function drawGrid(
  context: CanvasRenderingContext2D,
  camera: Pick<CameraState, 'yaw' | 'pitch'>,
  cx: number,
  cy: number,
  radius: number,
) {
  context.save();
  context.lineWidth = 0.6;
  context.strokeStyle = 'rgba(203, 213, 225, 0.08)';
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

function drawAtmosphereHalo(
  context: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
) {
  context.save();
  const outer = context.createRadialGradient(cx, cy, radius * 0.88, cx, cy, radius * 1.18);
  outer.addColorStop(0, 'rgba(225, 6, 0, 0.03)');
  outer.addColorStop(0.55, 'rgba(148, 163, 184, 0.11)');
  outer.addColorStop(0.78, 'rgba(225, 6, 0, 0.06)');
  outer.addColorStop(1, 'rgba(7, 9, 13, 0)');
  context.fillStyle = outer;
  context.beginPath();
  context.arc(cx, cy, radius * 1.18, 0, radiansPerTurn);
  context.fill();
  context.restore();
}

function drawTelemetryRing(
  context: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  yawOffset = 0,
) {
  const ringRadius = radius + 12;
  context.save();
  context.strokeStyle = 'rgba(203, 213, 225, 0.14)';
  context.lineWidth = 0.8;
  context.beginPath();
  context.arc(cx, cy, ringRadius, 0, radiansPerTurn);
  context.stroke();

  for (let degree = 0; degree < 360; degree += 5) {
    const angle = (degree - 90) * radians + yawOffset * 0.12;
    const major = degree % 30 === 0;
    const cardinal = degree % 90 === 0;
    const inner = ringRadius - (cardinal ? 9 : major ? 6 : 3);
    const outer = ringRadius + (cardinal ? 4 : 0);
    context.beginPath();
    context.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
    context.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer);
    context.strokeStyle = cardinal
      ? 'rgba(225, 6, 0, 0.82)'
      : major
        ? 'rgba(203, 213, 225, 0.28)'
        : 'rgba(148, 163, 184, 0.14)';
    context.lineWidth = cardinal ? 1.2 : 0.7;
    context.stroke();
  }

  context.beginPath();
  context.arc(cx, cy, ringRadius + 2.5, 132 * radians, 228 * radians);
  context.strokeStyle = 'rgba(225, 6, 0, 0.45)';
  context.lineWidth = 1.6;
  context.setLineDash([2, 7]);
  context.stroke();
  context.restore();
}

function renderSphereToCanvas(
  projectedImage: ImageData,
  texture: ImageData,
  yaw: number,
  pitch: number,
  dimension: number,
) {
  const out = projectedImage.data;
  const input = texture.data;
  const mapWidth = texture.width;
  const mapHeight = texture.height;
  const maxTexX = mapWidth - 1;
  const maxTexY = mapHeight - 1;
  const sampleCenter = (dimension - 1) / 2;
  const sampleRadius = dimension / 2;
  const invSampleRadius = 1 / sampleRadius;
  const lonScale = maxTexX / radiansPerTurn;
  const latScale = maxTexY / Math.PI;
  const halfPi = Math.PI / 2;
  const cosYaw = Math.cos(yaw);
  const sinYaw = Math.sin(yaw);
  const cosPitch = Math.cos(pitch);
  const sinPitch = Math.sin(pitch);

  for (let py = 0; py < dimension; py += 1) {
    const screenY = (sampleCenter - py) * invSampleRadius;
    const ySq = screenY * screenY;
    if (ySq >= 1) continue;
    const xSpan = Math.sqrt(1 - ySq) * sampleRadius;
    const pxStart = Math.max(0, Math.floor(sampleCenter - xSpan));
    const pxEnd = Math.min(dimension - 1, Math.ceil(sampleCenter + xSpan));
    const rowOffset = py * dimension;

    for (let px = pxStart; px <= pxEnd; px += 1) {
      const screenX = (px - sampleCenter) * invSampleRadius;
      const square = screenX * screenX + ySq;
      const outputIndex = (rowOffset + px) * 4;
      if (square > 1) {
        out[outputIndex + 3] = 0;
        continue;
      }

      const depth = Math.sqrt(1 - square);
      const pitchY = screenY * cosPitch + depth * sinPitch;
      const pitchZ = -screenY * sinPitch + depth * cosPitch;
      const worldX = screenX * cosYaw - pitchZ * sinYaw;
      const worldZ = screenX * sinYaw + pitchZ * cosYaw;
      const clampedPitchY = pitchY > 1 ? 1 : pitchY < -1 ? -1 : pitchY;
      const latitude = Math.asin(clampedPitchY);
      const longitude = Math.atan2(worldX, worldZ);
      let texX = ((longitude + Math.PI) * lonScale + 0.5) | 0;
      let texY = ((halfPi - latitude) * latScale + 0.5) | 0;
      if (texX > maxTexX) texX = maxTexX;
      else if (texX < 0) texX = 0;
      if (texY > maxTexY) texY = maxTexY;
      else if (texY < 0) texY = 0;
      const sourceIndex = (texY * mapWidth + texX) * 4;

      const alpha = input[sourceIndex + 3];
      const texR = input[sourceIndex];
      const texG = input[sourceIndex + 1];
      const texB = input[sourceIndex + 2];

      // Key light from top-left-front + subtle limb atmospheric Fresnel glow
      const nDotLRaw = screenX * -0.36 + screenY * 0.34 + depth * 0.87;
      const nDotL = nDotLRaw > 0 ? nDotLRaw : 0;
      const light = 0.42 + 0.62 * nDotL;
      const oneMinusDepth = 1 - depth;
      const rim = oneMinusDepth * oneMinusDepth * Math.sqrt(oneMinusDepth * oneMinusDepth * Math.sqrt(oneMinusDepth));
      const rimGlow = rim * (0.42 + 0.52 * nDotL);

      if (alpha > 16) {
        const landMix = alpha * (1 / 255);
        // High-Red channel marks silver-titanium borders (#e2e8f0) vs carbon-gunmetal landmass (#1c2333).
        const borderRaw = (texR - 45) * (1 / 165);
        const borderSignal = borderRaw > 1 ? 1 : borderRaw < 0 ? 0 : borderRaw;
        const landR = 7 + texR * 0.92 * landMix;
        const landG = 9 + texG * 0.92 * landMix;
        const landB = 15 + texB * 0.92 * landMix;
        const litLandR = landR * light + 52 * rimGlow;
        const litLandG = landG * light + 58 * rimGlow;
        const litLandB = landB * light + 74 * rimGlow;

        if (borderSignal > 0.04) {
          const borderLight = 0.72 + 0.32 * nDotL;
          const borderR = texR * borderLight + 18 * rimGlow;
          const borderG = texG * borderLight + 18 * rimGlow;
          const borderB = texB * borderLight + 24 * rimGlow;
          const invBorder = 1 - borderSignal;
          const r = (litLandR * invBorder + borderR * borderSignal + 0.5) | 0;
          const g = (litLandG * invBorder + borderG * borderSignal + 0.5) | 0;
          const b = (litLandB * invBorder + borderB * borderSignal + 0.5) | 0;
          out[outputIndex] = r > 255 ? 255 : r;
          out[outputIndex + 1] = g > 255 ? 255 : g;
          out[outputIndex + 2] = b > 255 ? 255 : b;
        } else {
          const r = (litLandR + 0.5) | 0;
          const g = (litLandG + 0.5) | 0;
          const b = (litLandB + 0.5) | 0;
          out[outputIndex] = r > 255 ? 255 : r;
          out[outputIndex + 1] = g > 255 ? 255 : g;
          out[outputIndex + 2] = b > 255 ? 255 : b;
        }
      } else {
        // Obsidian carbon ocean gradient + soft metallic specular + faint crimson-slate rim
        const specBase = screenX * -0.22 + screenY * 0.26 + depth * 0.94;
        let spec = 0;
        if (specBase > 0) {
          const s2 = specBase * specBase;
          const s4 = s2 * s2;
          const s8 = s4 * s4;
          spec = s8 * s8;
        }
        const r = ((6 + 6 * nDotL) + 56 * rimGlow + 22 * spec + 0.5) | 0;
        const g = ((8 + 8 * nDotL) + 48 * rimGlow + 24 * spec + 0.5) | 0;
        const b = ((14 + 13 * nDotL) + 68 * rimGlow + 34 * spec + 0.5) | 0;
        out[outputIndex] = r > 255 ? 255 : r;
        out[outputIndex + 1] = g > 255 ? 255 : g;
        out[outputIndex + 2] = b > 255 ? 255 : b;
      }

      // Soft anti-aliased silhouette edge at r ~ 1.0
      out[outputIndex + 3] = square > 0.975 ? (((1 - square) * 10200 + 0.5) | 0) : 255;
    }
  }
}

interface NextRaceGlobeRace {
  round: number;
  name: string;
  circuit: string;
  country: string;
  locality?: string;
}

/** Small, lazy-loaded globe for the dashboard's next-race card. */
export const NextRaceGlobe = React.memo(function NextRaceGlobe({ race, season }: { race: NextRaceGlobeRace; season: number }) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animationStartedAt = useRef<number | null>(null);
  const focusedRef = useRef(false);
  const inViewportRef = useRef(true);
  const scrollingRef = useRef(false);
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
      inViewportRef.current = true;
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      inViewportRef.current = entry.isIntersecting;
      if (entry.isIntersecting) setVisible(true);
    }, { rootMargin: '140px' });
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
    Promise.allSettled([
      fetchCachedGlobeJson<GeographyData>('/data/world-countries.geojson'),
      fetchCachedGlobeJson<LocationData>(`/data/world-tour-locations-${season}.json`),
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
    let hasPaintedOnce = false;
    let scrollTimer = 0;
    let projectedCanvas: HTMLCanvasElement | null = null;
    let projectedContext: CanvasRenderingContext2D | null = null;
    let projectedImage: ImageData | null = null;
    let projectedDimension = 0;
    const compact = isCompactGlobeHardware();
    const frameInterval = compact ? 66 : 45;
    // Small dashboard globe (<=200px CSS) always uses the lighter 1024x512 texture.
    const texture = geography ? makeWorldTexture(geography, true) : null;
    const spinDuration = 3600;
    const focusDuration = 1800;
    const animationDuration = spinDuration + focusDuration;
    const targetYaw = location ? -location.longitude * radians : 0;
    const targetPitch = location ? Math.max(-1.2, Math.min(1.2, location.latitude * radians)) : 0;
    const deltaYaw = Math.atan2(Math.sin(targetYaw), Math.cos(targetYaw));

    const draw = (now: number) => {
      frame = 0;
      if (disposed || document.hidden) return;
      // Pause continuous raycasting while scrolled off-screen or during active scroll gestures.
      if (hasPaintedOnce && (!inViewportRef.current || scrollingRef.current)) return;

      if (lastFrameAt && now - lastFrameAt < frameInterval) {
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
          ? Math.max(160, Math.min(240, Math.ceil(radius * 2 * dpr)))
          : Math.max(180, Math.min(300, Math.ceil(radius * 2 * dpr)));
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
        const gradient = context.createRadialGradient(cx - radius * 0.32, cy - radius * 0.35, radius * 0.08, cx, cy, radius);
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

      hasPaintedOnce = true;
      const moving = locationLoaded && !reducedMotion && elapsed < animationDuration;
      if (locationLoaded && !moving && !focusedRef.current) {
        focusedRef.current = true;
        setFocused(true);
      }
      if (moving && inViewportRef.current && !scrollingRef.current) {
        frame = window.requestAnimationFrame(draw);
      }
    };

    const scheduleDraw = () => {
      if (!frame && !disposed && !document.hidden) frame = window.requestAnimationFrame(draw);
    };
    const onVisibility = () => {
      if (!document.hidden) scheduleDraw();
    };
    const onScroll = () => {
      scrollingRef.current = true;
      window.clearTimeout(scrollTimer);
      scrollTimer = window.setTimeout(() => {
        scrollingRef.current = false;
        if (!focusedRef.current && inViewportRef.current) scheduleDraw();
      }, 150);
    };
    const viewportObserver = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(([entry]) => {
          inViewportRef.current = entry.isIntersecting;
          if (entry.isIntersecting && !focusedRef.current && !scrollingRef.current) {
            scheduleDraw();
          }
        }, { threshold: 0 })
      : null;
    viewportObserver?.observe(canvas);
    const resizeObserver = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(scheduleDraw)
      : null;
    resizeObserver?.observe(canvas);
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    document.addEventListener('visibilitychange', onVisibility);
    scheduleDraw();
    return () => {
      disposed = true;
      if (frame) window.cancelAnimationFrame(frame);
      window.clearTimeout(scrollTimer);
      window.removeEventListener('scroll', onScroll, { capture: true } as EventListenerOptions);
      document.removeEventListener('visibilitychange', onVisibility);
      viewportObserver?.disconnect();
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
});

function greatCirclePoints(startLoc: WorldLocation, endLoc: WorldLocation): GeoPoint[] {
  const start = toUnitVector(startLoc.latitude, startLoc.longitude);
  const end = toUnitVector(endLoc.latitude, endLoc.longitude);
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
  return points;
}

function drawSeasonRoute(
  context: CanvasRenderingContext2D,
  races: LocatedRace[],
  selectedRound: number | null,
  camera: Pick<CameraState, 'yaw' | 'pitch'>,
  cx: number,
  cy: number,
  radius: number,
  now: number,
  reducedMotion: boolean,
) {
  const ordered = races
    .filter((item): item is LocatedRace & { location: WorldLocation } => Boolean(item.location && item.race.status !== 'cancelled'))
    .sort((a, b) => a.race.round - b.race.round);
  if (ordered.length < 2) return;

  context.save();
  context.setLineDash([3, 5]);
  for (let index = 0; index < ordered.length - 1; index += 1) {
    const current = ordered[index];
    const next = ordered[index + 1];
    const isHighlightedLeg =
      current.race.round === selectedRound || next.race.round === selectedRound;
    const points = greatCirclePoints(current.location, next.location);
    context.strokeStyle = isHighlightedLeg ? 'rgba(255, 90, 99, 0.88)' : 'rgba(255, 75, 85, 0.34)';
    context.lineWidth = isHighlightedLeg ? 1.85 : 1.15;
    drawSphericalPath(context, points, camera, cx, cy, radius);

    if (!reducedMotion && isHighlightedLeg) {
      const phase = ((now / 1900) + index * 0.23) % 1;
      const sampleIndex = Math.min(points.length - 1, Math.floor(phase * (points.length - 1)));
      const [lat, lon] = points[sampleIndex];
      const pulsePt = worldPoint(lat, lon, camera, cx, cy, radius);
      if (pulsePt.depth > 0.04) {
        context.save();
        context.setLineDash([]);
        context.beginPath();
        context.arc(pulsePt.x, pulsePt.y, 3.2, 0, radiansPerTurn);
        context.fillStyle = '#ffffff';
        context.fill();
        context.beginPath();
        context.arc(pulsePt.x, pulsePt.y, 6, 0, radiansPerTurn);
        context.fillStyle = 'rgba(255, 90, 99, 0.35)';
        context.fill();
        context.restore();
      }
    }
  }
  context.restore();
}

function chooseLabelOffset(
  x: number,
  y: number,
  width: number,
  height: number,
  placed: Array<{ left: number; top: number; right: number; bottom: number }>,
  forceShow: boolean,
): [number, number] | null {
  const directions: Array<[number, number]> = [
    [16, -14], [-16, -14], [16, 14], [-16, 14], [0, -21], [0, 21], [26, 0], [-26, 0],
    [0, -31], [0, 31], [38, -21], [-38, -21], [38, 21], [-38, 21],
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
  if (!forceShow && bestScore > 0) return null;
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

function RaceDetails({
  item,
  season,
  onClose,
  onExplore,
  onViewTyres,
  onStepRound,
  hasPrev,
  hasNext,
  mobile = false,
}: {
  item: LocatedRace | null;
  season: number;
  onClose?: () => void;
  onExplore: (id: string) => void;
  onViewTyres: (round: number) => void;
  onStepRound: (delta: -1 | 1) => void;
  hasPrev: boolean;
  hasNext: boolean;
  mobile?: boolean;
}) {
  if (!item) {
    return (
      <div className="rounded-2xl border border-white/10 bg-gray-950/70 p-5 text-sm text-gray-400">
        Select a Grand Prix marker to inspect circuit data, winner details, and weekend strategy.
      </div>
    );
  }

  const { race, location, circuit } = item;
  const flagUrl = getFlagUrl(race.country);
  const circuitPhoto = getCircuitPhotoForRace(race);
  const statusAccent =
    race.status === 'completed'
      ? 'text-emerald-300'
      : race.status === 'next'
        ? 'text-red-400'
        : race.status === 'cancelled'
          ? 'text-gray-400'
          : 'text-sky-300';

  return (
    <section
      aria-label={`${race.name} details`}
      className="rounded-2xl border border-white/10 bg-[#0e0f1a]/95 p-4 shadow-2xl backdrop-blur-xl sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          {flagUrl ? (
            <img src={flagUrl} alt={`${race.country} flag`} className="mt-1 h-6 w-9 shrink-0 rounded-sm object-cover shadow ring-1 ring-white/10" />
          ) : (
            <span aria-hidden="true" className="text-2xl">🏁</span>
          )}
          <div className="min-w-0">
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-gray-400 tabular-nums">
              R{String(race.round).padStart(2, '0')} · <span className={statusAccent}>{statusLabels[race.status]}</span>
              {race.isSprint ? ' · Sprint' : ''}
            </p>
            <h2 className="mt-0.5 break-words text-lg font-black leading-tight text-white">{race.name}</h2>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => onStepRound(-1)}
            disabled={!hasPrev}
            aria-label="Previous Grand Prix"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-gray-300 transition hover:bg-white/10 disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onStepRound(1)}
            disabled={!hasNext}
            aria-label="Next Grand Prix"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-gray-300 transition hover:bg-white/10 disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          {mobile && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close race details"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-gray-300 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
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
          <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent" />
          <p className="absolute bottom-2 left-3 right-3 truncate text-[11px] font-semibold text-gray-100">{race.circuit}</p>
        </div>
      )}

      <div className="mt-4 space-y-2.5 text-sm">
        <div className="flex items-start gap-2.5 text-gray-300">
          <Flag className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <div className="min-w-0">
            <p className="break-words font-semibold text-white">{race.circuit}</p>
            <p className="mt-0.5 break-words text-xs text-gray-400">{race.locality.split(',')[0].trim()}, {race.country}</p>
          </div>
        </div>
        <div className="flex items-center gap-2.5 text-xs text-gray-300 tabular-nums">
          <CalendarDays className="h-4 w-4 shrink-0 text-red-400" />
          <span>{formatRaceDate(race)}</span>
        </div>
        {location ? (
          <p className="flex items-center gap-2.5 font-mono text-xs text-gray-400 tabular-nums">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-gray-500" />
            {location.latitude.toFixed(4)}°, {location.longitude.toFixed(4)}°
          </p>
        ) : (
          <p className="text-xs text-amber-200/80">Verified circuit coordinates are not available.</p>
        )}
      </div>

      {race.status === 'completed' && (race.podium?.length || race.winner) && (
        <div className="mt-4 rounded-xl border border-white/[0.08] bg-white/[0.03] p-3">
          <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-amber-300">
            <Trophy className="h-3.5 w-3.5" />
            Official Podium
          </p>
          {race.podium && race.podium.length > 0 ? (
            <ol className="mt-2 space-y-1.5 text-xs">
              {race.podium.slice(0, 3).map((entry, idx) => (
                <li key={entry} className="flex items-center gap-2 text-gray-200">
                  <span className={`font-mono text-[11px] font-bold tabular-nums ${idx === 0 ? 'text-amber-300' : idx === 1 ? 'text-gray-300' : 'text-amber-600'}`}>
                    P{idx + 1}
                  </span>
                  <span className="truncate font-medium">{entry}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-1.5 text-xs font-semibold text-gray-100">{race.winner}</p>
          )}
        </div>
      )}

      {race.status === 'cancelled' && race.notes && (
        <p className="mt-4 rounded-xl border border-white/[0.08] bg-white/[0.025] px-3 py-2.5 text-xs text-gray-400">
          {race.notes}
        </p>
      )}

      <div className="mt-4 grid grid-cols-3 gap-2">
        {[
          { label: 'Track length', value: circuit?.length != null ? `${circuit.length.toFixed(3)} km` : null },
          { label: 'Race laps', value: circuit?.laps != null ? String(circuit.laps) : null },
          { label: 'Turns', value: circuit?.turns != null ? String(circuit.turns) : null },
        ].map((stat) => (
          <div key={stat.label} className="min-w-0 rounded-xl border border-white/[0.07] bg-white/[0.03] px-2 py-2.5 text-center">
            <p className="truncate text-[9px] font-semibold uppercase tracking-wide text-gray-500">{stat.label}</p>
            <p className="mt-1 truncate text-sm font-bold tabular-nums text-gray-100">{stat.value ?? '—'}</p>
          </div>
        ))}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-1">
        {circuit ? (
          <button
            type="button"
            onClick={() => onExplore(circuit.id)}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-bold text-white shadow-lg shadow-red-950/30 transition hover:bg-red-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            Explore Circuit
            <ArrowUpRight className="h-4 w-4" />
          </button>
        ) : (
          <p className="rounded-xl border border-white/[0.07] bg-white/[0.025] px-3 py-2.5 text-xs leading-relaxed text-gray-500">
            Detailed track maps are not included for this circuit in local {season} data.
          </p>
        )}
        <button
          type="button"
          onClick={() => onViewTyres(race.round)}
          className="flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-4 py-2 text-xs font-semibold text-gray-200 transition hover:bg-white/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
        >
          <Layers className="h-3.5 w-3.5 text-red-400" />
          View Tyre Allocation
        </button>
      </div>
    </section>
  );
}

export function WorldTourGlobe({ races, season }: { races: GrandPrixRace[]; season: number }) {
  const navigate = useNavigate();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const cameraRef = useRef<CameraState>({
    yaw: 0,
    pitch: 0,
    targetYaw: 0,
    targetPitch: 0,
    vx: 0,
    vy: 0,
    zoom: 1,
    targetZoom: 1,
    focusPending: false,
    pauseUntil: 0,
    dragging: false,
  });
  const markerPositionsRef = useRef<MarkerPosition[]>([]);
  const draggingPointerRef = useRef<{
    pointerId: number;
    x: number;
    y: number;
    lastX: number;
    lastY: number;
    lastT: number;
    yaw: number;
    pitch: number;
    moved: boolean;
  } | null>(null);
  const invalidateRef = useRef<() => void>(() => undefined);
  const resumeTimerRef = useRef<number | null>(null);

  const [geography, setGeography] = useState<GeographyData | null>(null);
  const [locations, setLocations] = useState<LocationData | null>(null);
  const [circuitSummaries, setCircuitSummaries] = useState<CircuitSummary[]>([]);
  const [resourceError, setResourceError] = useState<string | null>(null);
  const [selectedRound, setSelectedRound] = useState<number | null>(() =>
    races.find((race) => race.status === 'next')?.round ?? races[0]?.round ?? null,
  );
  const [statusFilter, setStatusFilter] = useState<GlobeFilter>('all');
  const [showRoute, setShowRoute] = useState(true);
  const [autoRotate, setAutoRotate] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);
  const [hovered, setHovered] = useState<{ race: GrandPrixRace; x: number; y: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.allSettled([
      fetchCachedGlobeJson<GeographyData>('/data/world-countries.geojson'),
      fetchCachedGlobeJson<LocationData>(`/data/world-tour-locations-${season}.json`),
      fetchCachedGlobeJson<CircuitsData>('/data/circuits.json'),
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

  const filteredRaces = useMemo(() => {
    if (statusFilter === 'all') return locatedRaces;
    if (statusFilter === 'sprint') return locatedRaces.filter((item) => item.race.isSprint);
    return locatedRaces.filter((item) => item.race.status === statusFilter);
  }, [locatedRaces, statusFilter]);

  const selectedItem = useMemo(
    () => locatedRaces.find((item) => item.race.round === selectedRound) ?? null,
    [locatedRaces, selectedRound],
  );

  const selectedFilteredIndex = useMemo(
    () => filteredRaces.findIndex((item) => item.race.round === selectedRound),
    [filteredRaces, selectedRound],
  );

  const locatedCount = locatedRaces.filter((item) => item.location).length;
  const filterCounts = useMemo(() => ({
    all: races.length,
    completed: races.filter((r) => r.status === 'completed').length,
    next: races.filter((r) => r.status === 'next').length,
    upcoming: races.filter((r) => r.status === 'upcoming').length,
    sprint: races.filter((r) => r.isSprint).length,
  }), [races]);

  const scheduleResume = useCallback(() => {
    if (resumeTimerRef.current !== null) window.clearTimeout(resumeTimerRef.current);
    if (reducedMotion || !autoRotate) return;
    resumeTimerRef.current = window.setTimeout(() => invalidateRef.current(), 5200);
  }, [reducedMotion, autoRotate]);

  const selectRace = useCallback((race: GrandPrixRace, openMobilePanel = true) => {
    const coordinate = locationLookup.get(race.circuit);
    setSelectedRound(race.round);
    if (openMobilePanel) setMobilePanelOpen(true);
    setHovered(null);
    const camera = cameraRef.current;
    camera.vx = 0;
    camera.vy = 0;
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

  const stepRound = useCallback((delta: -1 | 1) => {
    const pool = filteredRaces.length > 0 ? filteredRaces : locatedRaces;
    if (pool.length === 0) return;
    const currentIndex = pool.findIndex((item) => item.race.round === selectedRound);
    const nextIndex = currentIndex === -1
      ? 0
      : Math.max(0, Math.min(pool.length - 1, currentIndex + delta));
    selectRace(pool[nextIndex].race, false);
  }, [filteredRaces, locatedRaces, selectedRound, selectRace]);

  // Keep selected chip scrolled into view smoothly in the horizontal strip
  useEffect(() => {
    if (!stripRef.current || selectedRound === null) return;
    const target = stripRef.current.querySelector<HTMLElement>(`[data-round="${selectedRound}"]`);
    target?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'nearest', inline: 'center' });
  }, [selectedRound, reducedMotion]);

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
    const compact = isCompactGlobeHardware();
    const frameInterval = compact ? 38 : 28;
    const texture = geography ? makeWorldTexture(geography, compact) : null;
    const context = canvas.getContext('2d');
    if (!context) {
      setResourceError('Canvas drawing is unavailable in this browser.');
      return;
    }

    const draw = (now: number) => {
      if (disposed || document.hidden) {
        frame = 0;
        return;
      }
      if (lastTime && now - lastTime < frameInterval) {
        frame = window.requestAnimationFrame(draw);
        return;
      }
      const camera = cameraRef.current;
      const width = canvas.clientWidth || 360;
      const height = canvas.clientHeight || 420;
      const dpr = Math.min(window.devicePixelRatio || 1, compact ? 1.85 : 2);
      const pixelWidth = Math.max(1, Math.round(width * dpr));
      const pixelHeight = Math.max(1, Math.round(height * dpr));
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);

      // Subtle background starfield
      context.save();
      for (const star of STAR_FIELD) {
        const twinkle = reducedMotion ? 0.48 : 0.28 + 0.42 * (0.5 + 0.5 * Math.sin(now * 0.0014 + star.phase));
        context.fillStyle = `rgba(210, 232, 255, ${twinkle.toFixed(2)})`;
        context.beginPath();
        context.arc(star.nx * width, star.ny * height, star.size, 0, radiansPerTurn);
        context.fill();
      }
      context.restore();

      const cx = width / 2;
      const cy = height / 2;
      const baseRadius = Math.max(118, Math.min(width * 0.39, height * 0.43));
      const radius = baseRadius * camera.zoom;

      if (camera.focusPending) {
        let yawDelta = camera.targetYaw - camera.yaw;
        yawDelta = Math.atan2(Math.sin(yawDelta), Math.cos(yawDelta));
        camera.yaw += yawDelta * 0.1;
        camera.pitch += (camera.targetPitch - camera.pitch) * 0.1;
        if (Math.abs(yawDelta) < 0.002 && Math.abs(camera.targetPitch - camera.pitch) < 0.002) {
          camera.yaw = camera.targetYaw;
          camera.pitch = camera.targetPitch;
          camera.focusPending = false;
        }
      } else if (!camera.dragging && (Math.abs(camera.vx) > 0.0002 || Math.abs(camera.vy) > 0.0002)) {
        camera.yaw += camera.vx;
        camera.pitch = Math.max(-1.2, Math.min(1.2, camera.pitch + camera.vy));
        camera.targetYaw = camera.yaw;
        camera.targetPitch = camera.pitch;
        camera.vx *= 0.92;
        camera.vy *= 0.9;
        if (Math.abs(camera.vx) <= 0.0002) camera.vx = 0;
        if (Math.abs(camera.vy) <= 0.0002) camera.vy = 0;
      }

      camera.zoom += (camera.targetZoom - camera.zoom) * 0.18;
      if (Math.abs(camera.targetZoom - camera.zoom) < 0.001) camera.zoom = camera.targetZoom;

      const shouldAutoSpin =
        !reducedMotion && autoRotate && !camera.focusPending && !camera.dragging && Math.abs(camera.vx) < 0.0004 && now >= camera.pauseUntil;
      if (shouldAutoSpin && lastTime) {
        camera.yaw += Math.min(0.08, (now - lastTime) / 1000) * 0.075;
      }
      lastTime = now;

      drawAtmosphereHalo(context, cx, cy, radius);

      if (texture) {
        const maxDim = compact ? 560 : 720;
        const dimension = Math.min(maxDim, Math.max(240, Math.ceil(radius * 2 * dpr)));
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
            renderSphereToCanvas(projectedImage, texture, camera.yaw, camera.pitch, dimension);
            projectedContext.putImageData(projectedImage, 0, 0);
            context.save();
            context.beginPath();
            context.arc(cx, cy, radius, 0, radiansPerTurn);
            context.clip();
            context.drawImage(projectedCanvas, cx - radius, cy - radius, radius * 2, radius * 2);
            drawGrid(context, camera, cx, cy, radius);
            if (showRoute) {
              drawSeasonRoute(context, filteredRaces, selectedRound, camera, cx, cy, radius, now, reducedMotion);
            }
            context.restore();
          }
        }
      } else {
        const gradient = context.createRadialGradient(cx - radius * 0.32, cy - radius * 0.35, radius * 0.08, cx, cy, radius);
        gradient.addColorStop(0, '#1c2230');
        gradient.addColorStop(0.68, '#0c0f17');
        gradient.addColorStop(1, '#07090d');
        context.fillStyle = gradient;
        context.beginPath();
        context.arc(cx, cy, radius, 0, radiansPerTurn);
        context.fill();
        drawGrid(context, camera, cx, cy, radius);
        if (showRoute) {
          drawSeasonRoute(context, filteredRaces, selectedRound, camera, cx, cy, radius, now, reducedMotion);
        }
      }

      drawTelemetryRing(context, cx, cy, radius, camera.yaw);

      const markerPositions: MarkerPosition[] = [];
      filteredRaces.forEach(({ race, location }) => {
        if (!location) return;
        const point = worldPoint(location.latitude, location.longitude, camera, cx, cy, radius);
        if (point.depth <= 0.025) return;
        markerPositions.push({
          race,
          x: point.x,
          y: point.y,
          depth: point.depth,
          radius: race.round === selectedRound ? 8.5 : 6,
        });
      });

      // Draw back-to-front so active & nearest pins sit cleanly on top
      markerPositions.sort((a, b) => {
        if (a.race.round === selectedRound) return 1;
        if (b.race.round === selectedRound) return -1;
        return a.depth - b.depth;
      });
      markerPositionsRef.current = markerPositions;

      const labels: Array<{ left: number; top: number; right: number; bottom: number }> = [];
      const pulsePhase = (now % 1800) / 1800;

      markerPositions.forEach((marker) => {
        const active = marker.race.round === selectedRound;
        const isNext = marker.race.status === 'next';
        const isHovered = hovered?.race.round === marker.race.round;
        const color = statusColors[marker.race.status];

        context.save();
        context.globalAlpha = Math.min(1, 0.56 + marker.depth * 0.44);

        // Animated radar ring on selected or next Grand Prix
        if (!reducedMotion && (active || isNext)) {
          const ringR = 7 + pulsePhase * (active ? 16 : 12);
          context.beginPath();
          context.arc(marker.x, marker.y, ringR, 0, radiansPerTurn);
          context.strokeStyle = active ? `rgba(255, 75, 85, ${(1 - pulsePhase) * 0.72})` : `rgba(255, 110, 110, ${(1 - pulsePhase) * 0.45})`;
          context.lineWidth = 1.4;
          context.stroke();
        }

        context.beginPath();
        context.arc(marker.x, marker.y, active ? 11.5 : isHovered ? 9.5 : 7.5, 0, radiansPerTurn);
        context.fillStyle = active ? 'rgba(255, 67, 78, 0.25)' : 'rgba(4, 10, 17, 0.78)';
        context.fill();

        context.beginPath();
        context.arc(marker.x, marker.y, active ? 5.2 : 3.9, 0, radiansPerTurn);
        context.fillStyle = color;
        context.fill();

        context.lineWidth = active ? 1.8 : 1.25;
        context.strokeStyle = marker.race.isSprint ? '#fbbf24' : '#e2edf7';
        context.beginPath();
        context.arc(marker.x, marker.y, active ? 8 : 6.2, 0, radiansPerTurn);
        context.stroke();

        const forceLabel = active || isHovered || isNext;
        if (forceLabel || marker.depth > 0.22) {
          const text = active
            ? `R${String(marker.race.round).padStart(2, '0')} · ${marker.race.country}`
            : `R${String(marker.race.round).padStart(2, '0')}`;
          context.font = active
            ? '700 10px ui-monospace, SFMono-Regular, Menlo, monospace'
            : '700 9px ui-monospace, SFMono-Regular, Menlo, monospace';
          const labelWidth = context.measureText(text).width + 12;
          const labelHeight = active ? 20 : 17;
          const offset = chooseLabelOffset(marker.x, marker.y, labelWidth, labelHeight, labels, forceLabel);
          if (offset) {
            const labelX = marker.x + offset[0];
            const labelY = marker.y + offset[1];
            context.beginPath();
            context.moveTo(marker.x, marker.y);
            context.lineTo(labelX, labelY);
            context.strokeStyle = active ? 'rgba(255, 89, 97, 0.9)' : 'rgba(196, 210, 223, 0.5)';
            context.lineWidth = 0.85;
            context.stroke();

            context.beginPath();
            context.roundRect(labelX - labelWidth / 2, labelY - labelHeight / 2, labelWidth, labelHeight, 5);
            context.fillStyle = active ? 'rgba(94, 17, 25, 0.95)' : 'rgba(7, 14, 22, 0.88)';
            context.fill();
            context.strokeStyle = active ? 'rgba(255, 95, 104, 0.9)' : `${color}88`;
            context.lineWidth = 0.9;
            context.stroke();

            context.fillStyle = '#f8fafc';
            context.textAlign = 'center';
            context.textBaseline = 'middle';
            context.fillText(text, labelX, labelY + 0.5);
          }
        }
        context.restore();
      });

      const edge = context.createRadialGradient(cx, cy, radius * 0.72, cx, cy, radius * 1.02);
      edge.addColorStop(0, 'rgba(5, 12, 21, 0)');
      edge.addColorStop(0.88, 'rgba(6, 12, 20, 0.04)');
      edge.addColorStop(1, 'rgba(2, 6, 12, 0.5)');
      context.fillStyle = edge;
      context.beginPath();
      context.arc(cx, cy, radius, 0, radiansPerTurn);
      context.fill();

      context.beginPath();
      context.arc(cx, cy, radius, 0, radiansPerTurn);
      context.strokeStyle = 'rgba(226, 232, 240, 0.24)';
      context.lineWidth = 1.2;
      context.stroke();

      const hasInertia = Math.abs(camera.vx) > 0.0002 || Math.abs(camera.vy) > 0.0002;
      const hasAmbientAnimation = !reducedMotion && (autoRotate || showRoute || markerPositions.some((m) => m.race.round === selectedRound || m.race.status === 'next'));
      const moving =
        camera.focusPending ||
        hasInertia ||
        Math.abs(camera.targetZoom - camera.zoom) > 0.001 ||
        hasAmbientAnimation;
      if (moving) frame = window.requestAnimationFrame(draw);
      else frame = 0;
    };

    const invalidate = () => {
      if (!disposed && !frame && !document.hidden) frame = window.requestAnimationFrame(draw);
    };
    const onVisibility = () => {
      if (!document.hidden) invalidate();
    };
    invalidateRef.current = invalidate;
    document.addEventListener('visibilitychange', onVisibility);
    invalidate();
    return () => {
      disposed = true;
      window.cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', onVisibility);
      if (invalidateRef.current === invalidate) invalidateRef.current = () => undefined;
    };
  }, [geography, filteredRaces, reducedMotion, selectedRound, showRoute, autoRotate, hovered]);

  useEffect(() => () => {
    if (resumeTimerRef.current !== null) window.clearTimeout(resumeTimerRef.current);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const camera = cameraRef.current;
      camera.targetZoom = Math.max(0.78, Math.min(1.75, camera.targetZoom + (event.deltaY < 0 ? 0.1 : -0.1)));
      camera.pauseUntil = performance.now() + 5000;
      invalidateRef.current();
      scheduleResume();
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [scheduleResume]);

  const resetCamera = useCallback(() => {
    const camera = cameraRef.current;
    const selectedLoc = selectedItem?.location;
    camera.vx = 0;
    camera.vy = 0;
    camera.targetYaw = selectedLoc ? -selectedLoc.longitude * radians : 0;
    camera.targetPitch = selectedLoc ? Math.max(-1.15, Math.min(1.15, selectedLoc.latitude * radians)) : 0;
    camera.targetZoom = 1;
    camera.focusPending = !reducedMotion;
    if (reducedMotion) {
      camera.yaw = camera.targetYaw;
      camera.pitch = camera.targetPitch;
      camera.zoom = 1;
    }
    camera.pauseUntil = performance.now() + 5000;
    invalidateRef.current();
    scheduleResume();
  }, [reducedMotion, scheduleResume, selectedItem]);

  const changeZoom = useCallback((amount: number) => {
    const camera = cameraRef.current;
    camera.targetZoom = Math.max(0.78, Math.min(1.75, camera.targetZoom + amount));
    camera.pauseUntil = performance.now() + 5000;
    invalidateRef.current();
    scheduleResume();
  }, [scheduleResume]);

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const camera = cameraRef.current;
    camera.vx = 0;
    camera.vy = 0;
    draggingPointerRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      lastT: performance.now(),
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
      const now = performance.now();
      const dt = Math.max(8, now - drag.lastT);
      const stepDx = event.clientX - drag.lastX;
      const stepDy = event.clientY - drag.lastY;
      camera.vx = Math.max(-0.08, Math.min(0.08, (stepDx / scale) * (16 / dt)));
      camera.vy = Math.max(-0.06, Math.min(0.06, (stepDy / scale) * (16 / dt)));
      drag.lastX = event.clientX;
      drag.lastY = event.clientY;
      drag.lastT = now;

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
      .filter(({ point, distance }) => distance <= Math.max(16, point.radius + 8))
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
      cameraRef.current.vx = 0;
      cameraRef.current.vy = 0;
      const canvas = event.currentTarget;
      const rect = canvas.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      const marker = markerPositionsRef.current
        .map((point) => ({ point, distance: Math.hypot(point.x - x, point.y - y) }))
        .filter(({ point, distance }) => distance <= Math.max(18, point.radius + 9))
        .sort((a, b) => a.distance - b.distance)[0]?.point;
      if (marker) selectRace(marker.race);
    }
    invalidateRef.current();
  };

  const handlePointerCancel = () => {
    draggingPointerRef.current = null;
    cameraRef.current.dragging = false;
    cameraRef.current.vx = 0;
    cameraRef.current.vy = 0;
    invalidateRef.current();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.target instanceof HTMLSelectElement || event.target instanceof HTMLInputElement) return;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      stepRound(-1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      stepRound(1);
    }
  };

  const onExplore = (id: string) => navigate(`/track-map?circuit=${encodeURIComponent(id)}`);
  const onViewTyres = (round: number) => navigate(`/tyres?round=${round}`);
  const hoveredCity = hovered?.race.locality.split(',')[0].trim();
  const hoverLabel = hovered ? `R${String(hovered.race.round).padStart(2, '0')} · ${hoveredCity}, ${hovered.race.country}` : null;
  const selectedVenueLabel = selectedItem
    ? `${selectedItem.race.locality.split(',')[0].trim()}, ${selectedItem.race.country}`
    : null;

  const filterPool = filteredRaces.length > 0 ? filteredRaces : locatedRaces;
  const hasPrev = selectedFilteredIndex > 0;
  const hasNext = selectedFilteredIndex !== -1 && selectedFilteredIndex < filterPool.length - 1;

  return (
    <section
      aria-label={`${season} F1 World Tour`}
      onKeyDown={handleKeyDown}
      className="overflow-hidden rounded-2xl border border-white/10 bg-[#0b0d14]/95 shadow-[0_22px_80px_rgba(0,0,0,0.42)]"
    >
      <div className="flex flex-col gap-4 border-b border-white/[0.07] px-4 py-4 sm:px-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-red-400">
              {season} Championship Map
            </p>
            <h2 className="mt-1 text-xl font-black tracking-tight text-white sm:text-2xl">F1 World Tour</h2>
            <p className="mt-0.5 text-xs text-gray-400">
              Spin the globe, filter race states, or step chronologically through every Grand Prix stop.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.035] px-3 sm:min-w-[250px] sm:flex-initial">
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
              className={`flex h-11 items-center justify-center gap-2 rounded-xl border px-3.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 ${showRoute ? 'border-red-400/40 bg-red-500/15 text-red-100' : 'border-white/10 bg-white/[0.035] text-gray-300 hover:bg-white/[0.07]'}`}
            >
              <Route className="h-4 w-4" />
              Season route
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div role="tablist" aria-label="Filter globe markers" className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'All stops', count: filterCounts.all },
                { id: 'completed', label: 'Completed', count: filterCounts.completed },
                { id: 'next', label: 'Next', count: filterCounts.next },
                { id: 'upcoming', label: 'Upcoming', count: filterCounts.upcoming },
                { id: 'sprint', label: 'Sprint', count: filterCounts.sprint },
              ] as Array<{ id: GlobeFilter; label: string; count: number }>
            ).map((chip) => {
              const active = statusFilter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setStatusFilter(chip.id)}
                  className={`min-h-9 rounded-lg border px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 ${
                    active
                      ? 'border-red-500/60 bg-red-500/15 text-white'
                      : 'border-white/10 bg-white/[0.025] text-gray-400 hover:bg-white/[0.06] hover:text-gray-200'
                  }`}
                >
                  {chip.label} <span className="ml-1 font-mono text-[11px] tabular-nums opacity-75">{chip.count}</span>
                </button>
              );
            })}
          </div>
          <p className="font-mono text-[11px] text-gray-400 tabular-nums">
            {locatedCount}/{races.length} mapped · Showing {filteredRaces.filter((r) => r.location).length}
          </p>
        </div>
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-4 p-3 sm:p-4 xl:grid-cols-[minmax(0,1fr)_330px] xl:gap-5 xl:p-5">
        <div className="min-w-0 space-y-3">
          <div className="world-tour-globe relative h-[430px] overflow-hidden rounded-2xl border border-white/[0.08] bg-[radial-gradient(ellipse_at_50%_40%,rgba(225,6,0,0.11),rgba(7,9,13,0.98)_72%)] sm:h-[500px] xl:h-[560px]">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-30"
              style={{
                backgroundImage:
                  'linear-gradient(rgba(255,255,255,.04) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.04) 1px, transparent 1px)',
                backgroundSize: '32px 32px',
              }}
            />
            <canvas
              ref={canvasRef}
              aria-label={`Interactive ${season} race globe. Drag to rotate, scroll or use controls to zoom, and click any visible round marker.`}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerCancel}
              onPointerLeave={() => setHovered(null)}
              className="absolute inset-0 h-full w-full cursor-grab touch-none"
            />

            <div className="absolute right-3 top-3 z-10 flex flex-col gap-1.5 sm:right-4 sm:top-4">
              <button
                type="button"
                onClick={() => changeZoom(0.14)}
                aria-label="Zoom in"
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-gray-950/80 text-gray-200 shadow-lg backdrop-blur hover:bg-gray-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
              >
                <Plus className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => changeZoom(-0.14)}
                aria-label="Zoom out"
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-gray-950/80 text-gray-200 shadow-lg backdrop-blur hover:bg-gray-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
              >
                <Minus className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setAutoRotate((current) => !current)}
                aria-pressed={autoRotate}
                aria-label={autoRotate ? 'Pause auto-rotation' : 'Resume auto-rotation'}
                title={autoRotate ? 'Pause auto-rotation' : 'Resume auto-rotation'}
                className={`flex h-10 w-10 items-center justify-center rounded-xl border shadow-lg backdrop-blur focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 ${
                  autoRotate
                    ? 'border-white/10 bg-gray-950/80 text-gray-200 hover:bg-gray-800'
                    : 'border-red-400/40 bg-red-950/80 text-red-200 hover:bg-red-900/80'
                }`}
              >
                {autoRotate ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={resetCamera}
                aria-label="Reset globe view"
                title="Focus selected race & reset zoom"
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-gray-950/80 text-gray-200 shadow-lg backdrop-blur hover:bg-gray-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            </div>

            {selectedVenueLabel && (
              <div className="pointer-events-none absolute left-3 top-3 z-10 flex max-w-[calc(100%-72px)] items-center gap-2.5 rounded-xl border border-white/10 bg-gray-950/80 px-3 py-2 shadow-lg backdrop-blur sm:left-4 sm:top-4">
                <div className="min-w-0">
                  <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-red-400 tabular-nums">
                    R{String(selectedItem?.race.round).padStart(2, '0')} · Selected stop
                  </p>
                  <p className="truncate text-xs font-bold text-white sm:text-sm">{selectedVenueLabel}</p>
                </div>
              </div>
            )}

            <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-white/[0.08] bg-gray-950/75 px-2.5 py-2 text-[10px] font-medium text-gray-300 backdrop-blur sm:bottom-4 sm:left-4 sm:gap-x-4">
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

            {hoverLabel && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute z-20 max-w-[240px] -translate-x-1/2 -translate-y-[calc(100%+12px)] truncate rounded-lg border border-white/15 bg-gray-950/95 px-3 py-1.5 text-xs font-semibold text-white shadow-xl"
                style={{ left: hovered?.x, top: hovered?.y }}
              >
                {hoverLabel}
              </div>
            )}

            {resourceError && (
              <div role="status" className="absolute bottom-16 left-3 right-3 z-10 rounded-lg border border-amber-500/20 bg-gray-950/90 px-3 py-2 text-xs text-amber-200 sm:left-4 sm:right-4">
                {resourceError}
              </div>
            )}

            {mobilePanelOpen && selectedItem && (
              <div className="absolute inset-x-2 bottom-2 z-20 max-h-[68%] overflow-y-auto rounded-2xl shadow-2xl xl:hidden">
                <RaceDetails
                  item={selectedItem}
                  season={season}
                  mobile
                  onClose={() => setMobilePanelOpen(false)}
                  onExplore={onExplore}
                  onViewTyres={onViewTyres}
                  onStepRound={stepRound}
                  hasPrev={hasPrev}
                  hasNext={hasNext}
                />
              </div>
            )}
          </div>

          {/* Chronological quick-step round strip */}
          <div className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.02] p-2">
            <button
              type="button"
              onClick={() => stepRound(-1)}
              disabled={!hasPrev}
              aria-label="Previous round"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-gray-950/60 text-gray-200 transition hover:bg-white/10 disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <div
              ref={stripRef}
              className="world-tour-strip flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-0.5"
              role="listbox"
              aria-label="Chronological Grand Prix stops"
            >
              {filterPool.map(({ race }) => {
                const active = race.round === selectedRound;
                const flagUrl = getFlagUrl(race.country);
                return (
                  <button
                    key={race.round}
                    type="button"
                    data-round={race.round}
                    role="option"
                    aria-selected={active}
                    onClick={() => selectRace(race, false)}
                    className={`flex h-10 shrink-0 items-center gap-2 rounded-lg border px-2.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 ${
                      active
                        ? 'border-red-500/70 bg-red-500/15 text-white shadow-sm'
                        : 'border-white/[0.07] bg-gray-950/40 text-gray-300 hover:border-white/20 hover:bg-white/[0.05]'
                    }`}
                  >
                    {flagUrl ? (
                      <img src={flagUrl} alt="" className="h-3.5 w-5 rounded-[2px] object-cover" />
                    ) : (
                      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: statusColors[race.status] }} />
                    )}
                    <span className="font-mono text-[11px] font-bold tabular-nums">
                      R{String(race.round).padStart(2, '0')}
                    </span>
                    <span className="max-w-[92px] truncate text-xs font-medium">{race.country}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => stepRound(1)}
              disabled={!hasNext}
              aria-label="Next round"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-gray-950/60 text-gray-200 transition hover:bg-white/10 disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-1 text-[11px] text-gray-500">
            <p>Drag to spin with inertia · Scroll or zoom buttons · Left/Right arrows switch rounds</p>
            <p>{reducedMotion ? 'Reduced motion active' : autoRotate ? 'Auto-rotation resumes after interaction' : 'Auto-rotation paused'}</p>
          </div>
        </div>

        <aside className="hidden min-w-0 xl:block">
          <RaceDetails
            item={selectedItem}
            season={season}
            onExplore={onExplore}
            onViewTyres={onViewTyres}
            onStepRound={stepRound}
            hasPrev={hasPrev}
            hasNext={hasNext}
          />
        </aside>

        <div className="xl:hidden">
          {!mobilePanelOpen && selectedItem && (
            <button
              type="button"
              onClick={() => setMobilePanelOpen(true)}
              className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.035] px-3.5 text-left text-xs font-semibold text-gray-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
            >
              <span className="min-w-0 truncate">
                R{String(selectedItem.race.round).padStart(2, '0')} · {selectedItem.race.name}
              </span>
              <span className="shrink-0 text-red-400">Open details</span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
