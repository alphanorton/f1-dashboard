import type { GrandPrixRace } from '@/models/grandPrix';

export type GeoPoint = [number, number];
type PolygonRings = GeoPoint[][];
type Geometry =
  | { type: 'Polygon'; coordinates: PolygonRings }
  | { type: 'MultiPolygon'; coordinates: PolygonRings[] };
type CountryFeature = { type: 'Feature'; geometry: Geometry };
export type GeographyData = { type: 'FeatureCollection'; features: CountryFeature[] };

export interface WorldLocation {
  calendarCircuit: string;
  trackMapId: string | null;
  sourceCircuitId: string;
  latitude: number;
  longitude: number;
  source?: string;
}

export interface LocationData {
  season: number;
  locations: WorldLocation[];
}

export interface CircuitSummary {
  id: string;
  name: string;
  city: string;
  country: string;
  length?: number;
  laps?: number;
  turns?: number;
}

export interface CircuitsData {
  circuits: CircuitSummary[];
}

export interface LocatedRace {
  race: GrandPrixRace;
  location: WorldLocation | null;
  circuit: CircuitSummary | null;
}

export interface CameraState {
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

export interface MarkerPosition {
  race: GrandPrixRace;
  x: number;
  y: number;
  depth: number;
  radius: number;
}

export type GlobeFilter = 'all' | 'completed' | 'next' | 'upcoming' | 'sprint';

export const radians = Math.PI / 180;
export const radiansPerTurn = Math.PI * 2;

export const statusColors: Record<GrandPrixRace['status'], string> = {
  completed: '#34d399',
  next: '#e10600',
  upcoming: '#38bdf8',
  cancelled: '#6b7280',
};

export const statusLabels: Record<GrandPrixRace['status'], string> = {
  completed: 'Completed',
  next: 'Next Grand Prix',
  upcoming: 'Upcoming',
  cancelled: 'Cancelled',
};

export const STAR_FIELD = Array.from({ length: 72 }, (_, index) => {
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

export function fetchCachedGlobeJson<T>(url: string): Promise<T> {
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

export function isCompactGlobeHardware(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { deviceMemory?: number };
  const narrow = window.matchMedia?.('(max-width: 720px)').matches;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches;
  const weak = (nav.hardwareConcurrency && nav.hardwareConcurrency <= 4) || (nav.deviceMemory && nav.deviceMemory <= 4);
  return Boolean(narrow || coarse || weak);
}

export function makeWorldTexture(geography: GeographyData, compact = false): ImageData | null {
  const cached = compact ? cachedTextureCompact : cachedTextureFull;
  if (cached && cached.geo === geography) return cached.image;

  const mapCanvas = document.createElement('canvas');
  mapCanvas.width = compact ? 1024 : 2048;
  mapCanvas.height = compact ? 512 : 1024;
  const context = mapCanvas.getContext('2d');
  if (!context) return null;

  context.clearRect(0, 0, mapCanvas.width, mapCanvas.height);

  context.fillStyle = '#1c2333';
  geography.features.forEach((feature) => {
    polygonGroups(feature.geometry).forEach((rings) => {
      if (!rings.length) return;
      drawMapRing(context, rings[0], mapCanvas.width, mapCanvas.height, true, false);
    });
  });

  context.lineWidth = compact ? 1.25 : 1.9;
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

export function toUnitVector(latitude: number, longitude: number): [number, number, number] {
  const lat = latitude * radians;
  const lon = longitude * radians;
  const cosLat = Math.cos(lat);
  return [cosLat * Math.sin(lon), Math.sin(lat), cosLat * Math.cos(lon)];
}

export function projectVector(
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

export function worldPoint(
  latitude: number,
  longitude: number,
  camera: Pick<CameraState, 'yaw' | 'pitch'>,
  cx: number,
  cy: number,
  radius: number,
) {
  return projectVector(toUnitVector(latitude, longitude), camera, cx, cy, radius);
}

export function drawSphericalPath(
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

export function drawGrid(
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

export function drawAtmosphereHalo(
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

export function drawTelemetryRing(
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

export function renderSphereToCanvas(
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
  const mapWMinus1 = mapWidth - 1;
  const mapHMinus1 = mapHeight - 1;
  const halfPi = Math.PI / 2;
  const invTwoPi = 1 / radiansPerTurn;
  const invPi = 1 / Math.PI;
  const sampleCenter = (dimension - 1) / 2;
  const sampleRadius = dimension / 2;
  const cosYaw = Math.cos(yaw);
  const sinYaw = Math.sin(yaw);
  const cosPitch = Math.cos(pitch);
  const sinPitch = Math.sin(pitch);

  out.fill(0);

  for (let py = 0; py < dimension; py += 1) {
    const screenY = (sampleCenter - py) / sampleRadius;
    const ySq = screenY * screenY;
    if (ySq >= 1) continue;
    const maxScreenX = Math.sqrt(1 - ySq);
    const pxStart = Math.max(0, Math.floor(sampleCenter - maxScreenX * sampleRadius));
    const pxEnd = Math.min(dimension - 1, Math.ceil(sampleCenter + maxScreenX * sampleRadius));
    const rowOffset = py * dimension;

    for (let px = pxStart; px <= pxEnd; px += 1) {
      const screenX = (px - sampleCenter) / sampleRadius;
      const square = screenX * screenX + ySq;
      if (square > 1) continue;
      const outputIndex = (rowOffset + px) * 4;

      const depth = Math.sqrt(1 - square);
      const pitchY = screenY * cosPitch + depth * sinPitch;
      const pitchZ = -screenY * sinPitch + depth * cosPitch;
      const worldX = screenX * cosYaw - pitchZ * sinYaw;
      const worldZ = screenX * sinYaw + pitchZ * cosYaw;
      const clampedY = pitchY > 1 ? 1 : pitchY < -1 ? -1 : pitchY;
      const latitude = Math.asin(clampedY);
      const longitude = Math.atan2(worldX, worldZ);
      const texX = Math.min(mapWMinus1, Math.max(0, ((longitude + Math.PI) * invTwoPi * mapWMinus1 + 0.5) | 0));
      const texY = Math.min(mapHMinus1, Math.max(0, ((halfPi - latitude) * invPi * mapHMinus1 + 0.5) | 0));
      const sourceIndex = (texY * mapWidth + texX) * 4;

      const alpha = input[sourceIndex + 3];
      const texR = input[sourceIndex];
      const texG = input[sourceIndex + 1];
      const texB = input[sourceIndex + 2];

      const nDotL = Math.max(0, screenX * -0.36 + screenY * 0.34 + depth * 0.87);
      const light = 0.42 + 0.62 * nDotL;
      const rim = Math.pow(1 - depth, 2.75);
      const rimGlow = rim * (0.42 + 0.52 * nDotL);

      if (alpha > 16) {
        const landMix = alpha / 255;
        const borderSignal = Math.max(0, Math.min(1, (texR - 45) / 165));
        const landR = 7 + (texR * 0.92) * landMix;
        const landG = 9 + (texG * 0.92) * landMix;
        const landB = 15 + (texB * 0.92) * landMix;
        const litLandR = landR * light + 52 * rimGlow;
        const litLandG = landG * light + 58 * rimGlow;
        const litLandB = landB * light + 74 * rimGlow;

        if (borderSignal > 0.04) {
          const borderLight = 0.72 + 0.32 * nDotL;
          const borderR = texR * borderLight + 18 * rimGlow;
          const borderG = texG * borderLight + 18 * rimGlow;
          const borderB = texB * borderLight + 24 * rimGlow;
          out[outputIndex] = Math.min(255, Math.round(litLandR * (1 - borderSignal) + borderR * borderSignal));
          out[outputIndex + 1] = Math.min(255, Math.round(litLandG * (1 - borderSignal) + borderG * borderSignal));
          out[outputIndex + 2] = Math.min(255, Math.round(litLandB * (1 - borderSignal) + borderB * borderSignal));
        } else {
          out[outputIndex] = Math.min(255, Math.round(litLandR));
          out[outputIndex + 1] = Math.min(255, Math.round(litLandG));
          out[outputIndex + 2] = Math.min(255, Math.round(litLandB));
        }
      } else {
        const spec = Math.pow(Math.max(0, screenX * -0.22 + screenY * 0.26 + depth * 0.94), 16);
        out[outputIndex] = Math.min(255, Math.round((6 + 6 * nDotL) + 56 * rimGlow + 22 * spec));
        out[outputIndex + 1] = Math.min(255, Math.round((8 + 8 * nDotL) + 48 * rimGlow + 24 * spec));
        out[outputIndex + 2] = Math.min(255, Math.round((14 + 13 * nDotL) + 68 * rimGlow + 34 * spec));
      }

      const edgeFade = square > 0.975 ? Math.max(0, (1 - square) / 0.025) : 1;
      out[outputIndex + 3] = Math.round(255 * edgeFade);
    }
  }
}

export function greatCirclePoints(startLoc: WorldLocation, endLoc: WorldLocation): GeoPoint[] {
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

export function drawSeasonRoute(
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

export function chooseLabelOffset(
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

export function formatRaceDate(race: GrandPrixRace) {
  if (!race.date) return 'Date unavailable';
  const parsed = new Date(`${race.date}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return race.weekendDates || 'Date unavailable';
  return new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric' }).format(parsed);
}

// ============================================================================
// Video-Matched Obsidian Globe, Solar-Eclipse Corona & Fiber-Optic Route System
// ============================================================================

export interface TourLeg {
  fromRound: number;
  toRound: number;
  from: LocatedRace & { location: WorldLocation };
  to: LocatedRace & { location: WorldLocation };
  distanceKm: number;
}

const EARTH_RADIUS_KM = 6371;

export function greatCircleDistanceKm(a: WorldLocation, b: WorldLocation): number {
  const lat1 = a.latitude * radians;
  const lat2 = b.latitude * radians;
  const dLat = (b.latitude - a.latitude) * radians;
  const dLon = (b.longitude - a.longitude) * radians;
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
  return Math.round(EARTH_RADIUS_KM * c);
}

export function computeSeasonTourLegs(races: LocatedRace[]): {
  legs: TourLeg[];
  totalDistanceKm: number;
  ordered: Array<LocatedRace & { location: WorldLocation }>;
} {
  const ordered = races
    .filter((item): item is LocatedRace & { location: WorldLocation } => Boolean(item.location && item.race.status !== 'cancelled'))
    .sort((a, b) => a.race.round - b.race.round);
  const legs: TourLeg[] = [];
  let totalDistanceKm = 0;
  for (let i = 0; i < ordered.length - 1; i += 1) {
    const distanceKm = greatCircleDistanceKm(ordered[i].location, ordered[i + 1].location);
    totalDistanceKm += distanceKm;
    legs.push({
      fromRound: ordered[i].race.round,
      toRound: ordered[i + 1].race.round,
      from: ordered[i],
      to: ordered[i + 1],
      distanceKm,
    });
  }
  return { legs, totalDistanceKm, ordered };
}

export function formatDistanceKm(km: number): string {
  if (km >= 1000) return `${km.toLocaleString('en-US')} km`;
  return `${km} km`;
}

export function formatDistanceCompact(km: number): { value: string; unit: string } {
  if (km >= 1000) {
    return { value: (km / 1000).toFixed(1), unit: 'k km' };
  }
  return { value: String(km), unit: 'km' };
}

let cachedObsidianFull: { geo: GeographyData; image: ImageData } | null = null;
let cachedObsidianCompact: { geo: GeographyData; image: ImageData } | null = null;

/** Ultra-dark obsidian landmass texture with crisp warm-ivory hairline coastlines. */
export function makeObsidianWorldTexture(geography: GeographyData, compact = false): ImageData | null {
  const cached = compact ? cachedObsidianCompact : cachedObsidianFull;
  if (cached && cached.geo === geography) return cached.image;

  const mapCanvas = document.createElement('canvas');
  mapCanvas.width = compact ? 1024 : 2048;
  mapCanvas.height = compact ? 512 : 1024;
  const context = mapCanvas.getContext('2d');
  if (!context) return null;

  context.clearRect(0, 0, mapCanvas.width, mapCanvas.height);

  // Subtle dark graphite land mass so oceans stay pure obsidian
  context.fillStyle = '#18131a';
  geography.features.forEach((feature) => {
    polygonGroups(feature.geometry).forEach((rings) => {
      if (!rings.length) return;
      drawMapRing(context, rings[0], mapCanvas.width, mapCanvas.height, true, false);
    });
  });

  // Soft outer coastal glow in muted rose-slate
  context.lineWidth = compact ? 1.8 : 2.8;
  context.lineJoin = 'round';
  context.lineCap = 'round';
  context.strokeStyle = 'rgba(225, 110, 95, 0.22)';
  geography.features.forEach((feature) => {
    polygonGroups(feature.geometry).forEach((rings) => {
      if (!rings.length) return;
      drawMapRing(context, rings[0], mapCanvas.width, mapCanvas.height, false, true);
    });
  });

  // Crisp ivory-coral coastline & border hairlines matching the video
  context.lineWidth = compact ? 0.9 : 1.35;
  context.strokeStyle = 'rgba(242, 226, 222, 0.62)';
  geography.features.forEach((feature) => {
    polygonGroups(feature.geometry).forEach((rings) => {
      if (!rings.length) return;
      drawMapRing(context, rings[0], mapCanvas.width, mapCanvas.height, false, true);
      rings.slice(1).forEach((ring) => drawMapRing(context, ring, mapCanvas.width, mapCanvas.height, false, true));
    });
  });

  const image = context.getImageData(0, 0, mapCanvas.width, mapCanvas.height);
  if (compact) cachedObsidianCompact = { geo: geography, image };
  else cachedObsidianFull = { geo: geography, image };
  return image;
}

/** Per-pixel obsidian spherical shader with warm crimson/amber limb lighting at the upper arc. */
export function renderObsidianSphereToCanvas(
  projectedImage: ImageData,
  texture: ImageData,
  yaw: number,
  pitch: number,
  dimension: number,
  eclipseIntensity = 1,
) {
  const out = projectedImage.data;
  const input = texture.data;
  const mapWidth = texture.width;
  const mapHeight = texture.height;
  const mapWMinus1 = mapWidth - 1;
  const mapHMinus1 = mapHeight - 1;
  const halfPi = Math.PI / 2;
  const invTwoPi = 1 / radiansPerTurn;
  const invPi = 1 / Math.PI;
  const sampleCenter = (dimension - 1) / 2;
  const sampleRadius = dimension / 2;
  const cosYaw = Math.cos(yaw);
  const sinYaw = Math.sin(yaw);
  const cosPitch = Math.cos(pitch);
  const sinPitch = Math.sin(pitch);

  out.fill(0);

  for (let py = 0; py < dimension; py += 1) {
    const screenY = (sampleCenter - py) / sampleRadius;
    const ySq = screenY * screenY;
    if (ySq >= 1) continue;
    const maxScreenX = Math.sqrt(1 - ySq);
    const pxStart = Math.max(0, Math.floor(sampleCenter - maxScreenX * sampleRadius));
    const pxEnd = Math.min(dimension - 1, Math.ceil(sampleCenter + maxScreenX * sampleRadius));
    const rowOffset = py * dimension;

    for (let px = pxStart; px <= pxEnd; px += 1) {
      const screenX = (px - sampleCenter) / sampleRadius;
      const square = screenX * screenX + ySq;
      if (square > 1) continue;
      const outputIndex = (rowOffset + px) * 4;

      const depth = Math.sqrt(1 - square);
      const pitchY = screenY * cosPitch + depth * sinPitch;
      const pitchZ = -screenY * sinPitch + depth * cosPitch;
      const worldX = screenX * cosYaw - pitchZ * sinYaw;
      const worldZ = screenX * sinYaw + pitchZ * cosYaw;
      const clampedY = pitchY > 1 ? 1 : pitchY < -1 ? -1 : pitchY;
      const latitude = Math.asin(clampedY);
      const longitude = Math.atan2(worldX, worldZ);
      const texX = Math.min(mapWMinus1, Math.max(0, ((longitude + Math.PI) * invTwoPi * mapWMinus1 + 0.5) | 0));
      const texY = Math.min(mapHMinus1, Math.max(0, ((halfPi - latitude) * invPi * mapHMinus1 + 0.5) | 0));
      const sourceIndex = (texY * mapWidth + texX) * 4;

      const alpha = input[sourceIndex + 3];
      const texR = input[sourceIndex];
      const texG = input[sourceIndex + 1];
      const texB = input[sourceIndex + 2];

      // Upper-sun eclipse light vector matching the video's dramatic top-rim flare
      const upperBias = Math.max(0, screenY * 0.88 - Math.abs(screenX) * 0.14 + 0.12);
      const rim = Math.pow(1 - depth, 2.35);
      const sharpRim = Math.pow(1 - depth, 6.2);
      const topArcGlow = rim * (0.28 + upperBias * 1.15) * eclipseIntensity;
      const flare = sharpRim * Math.pow(Math.max(0, screenY + 0.05), 1.8) * eclipseIntensity;
      const nDotL = Math.max(0, screenX * -0.18 + screenY * 0.62 + depth * 0.76);

      if (alpha > 10) {
        const landMix = alpha / 255;
        const borderSignal = Math.max(0, Math.min(1, (texR - 36) / 140));
        // Matte obsidian land fading toward deep black near the lower terminator
        const baseLight = 0.42 + 0.52 * nDotL;
        const landR = (10 + texR * 0.34 * landMix) * baseLight + 145 * topArcGlow + 210 * flare;
        const landG = (9 + texG * 0.28 * landMix) * baseLight + 28 * topArcGlow + 95 * flare;
        const landB = (13 + texB * 0.28 * landMix) * baseLight + 26 * topArcGlow + 42 * flare;

        if (borderSignal > 0.05) {
          const borderBright = 0.62 + 0.48 * nDotL + 0.55 * topArcGlow;
          const borderR = texR * borderBright + 120 * topArcGlow + 130 * flare;
          const borderG = texG * borderBright + 45 * topArcGlow + 85 * flare;
          const borderB = texB * borderBright + 35 * topArcGlow + 45 * flare;
          out[outputIndex] = Math.min(255, Math.round(landR * (1 - borderSignal) + borderR * borderSignal));
          out[outputIndex + 1] = Math.min(255, Math.round(landG * (1 - borderSignal) + borderG * borderSignal));
          out[outputIndex + 2] = Math.min(255, Math.round(landB * (1 - borderSignal) + borderB * borderSignal));
        } else {
          out[outputIndex] = Math.min(255, Math.round(landR));
          out[outputIndex + 1] = Math.min(255, Math.round(landG));
          out[outputIndex + 2] = Math.min(255, Math.round(landB));
        }
      } else {
        // Pure deep-space obsidian ocean with dramatic fiery rim reflection
        const oceanLight = 0.25 + 0.45 * nDotL;
        out[outputIndex] = Math.min(255, Math.round(3 * oceanLight + 138 * topArcGlow + 255 * flare));
        out[outputIndex + 1] = Math.min(255, Math.round(3 * oceanLight + 24 * topArcGlow + 132 * flare));
        out[outputIndex + 2] = Math.min(255, Math.round(6 * oceanLight + 22 * topArcGlow + 56 * flare));
      }

      const edgeFade = square > 0.976 ? Math.max(0, (1 - square) / 0.024) : 1;
      out[outputIndex + 3] = Math.round(255 * edgeFade);
    }
  }
}

/** Fiery crimson-to-gold solar-eclipse atmospheric halo crowning the globe just like the video. */
export function drawEclipseAtmosphere(
  context: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  intensity = 1,
  bloomBoost = 0,
) {
  context.save();
  const clamped = Math.max(0.15, Math.min(1.6, intensity));

  // Wide volumetric crimson outer corona biased upward behind the upper horizon
  const outer = context.createRadialGradient(
    cx,
    cy - radius * 0.22,
    radius * 0.72,
    cx,
    cy - radius * 0.06,
    radius * (1.36 + bloomBoost * 0.24),
  );
  outer.addColorStop(0, `rgba(255, 110, 48, ${(0.06 * clamped).toFixed(3)})`);
  outer.addColorStop(0.45, `rgba(225, 22, 16, ${(0.24 * clamped).toFixed(3)})`);
  outer.addColorStop(0.68, `rgba(175, 8, 12, ${(0.15 * clamped).toFixed(3)})`);
  outer.addColorStop(1, 'rgba(6, 5, 8, 0)');
  context.fillStyle = outer;
  context.beginPath();
  context.arc(cx, cy - radius * 0.06, radius * (1.36 + bloomBoost * 0.24), 0, radiansPerTurn);
  context.fill();

  // Tight incandescent solar apex bloom right at the top center of the limb (12 o'clock)
  const apexY = cy - radius * 0.985;
  const apex = context.createRadialGradient(cx + radius * 0.02, apexY, radius * 0.01, cx, apexY + radius * 0.06, radius * (0.48 + bloomBoost * 0.16));
  apex.addColorStop(0, `rgba(255, 232, 168, ${(0.52 * clamped + bloomBoost * 0.22).toFixed(3)})`);
  apex.addColorStop(0.24, `rgba(255, 108, 42, ${(0.42 * clamped + bloomBoost * 0.16).toFixed(3)})`);
  apex.addColorStop(0.55, `rgba(215, 18, 18, ${(0.22 * clamped).toFixed(3)})`);
  apex.addColorStop(1, 'rgba(6, 5, 8, 0)');
  context.fillStyle = apex;
  context.beginPath();
  context.arc(cx, apexY + radius * 0.06, radius * (0.48 + bloomBoost * 0.16), 0, radiansPerTurn);
  context.fill();

  // Inner dark shadow mask on top edge of planet stays crisp after drawing the sphere
  context.restore();
}

/** Draws the razor-sharp incandescent crescent rim over the top arc of the planet sphere. */
export function drawEclipseRimCrescent(
  context: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  intensity = 1,
  bloomBoost = 0,
) {
  context.save();
  const clamped = Math.max(0.15, Math.min(1.6, intensity));

  // Soft outer rim stroke across full planet fading quickly down the sides
  const rimGrad = context.createLinearGradient(cx, cy - radius, cx, cy + radius * 0.65);
  rimGrad.addColorStop(0, `rgba(255, 224, 152, ${(0.95 * clamped).toFixed(3)})`);
  rimGrad.addColorStop(0.16, `rgba(255, 104, 46, ${(0.82 * clamped).toFixed(3)})`);
  rimGrad.addColorStop(0.42, `rgba(225, 14, 14, ${(0.42 * clamped).toFixed(3)})`);
  rimGrad.addColorStop(0.76, `rgba(140, 12, 18, ${(0.12 * clamped).toFixed(3)})`);
  rimGrad.addColorStop(1, 'rgba(60, 10, 16, 0.04)');

  context.beginPath();
  context.arc(cx, cy, radius, 0, radiansPerTurn);
  context.strokeStyle = rimGrad;
  context.lineWidth = 1.6 + bloomBoost * 1.4;
  context.stroke();

  // Bright solar crescent flare spanning upper ~140 degrees
  context.beginPath();
  context.arc(cx, cy, radius + 0.5, -Math.PI * 0.88, -Math.PI * 0.12);
  const arcGrad = context.createLinearGradient(cx - radius * 0.85, cy - radius * 0.4, cx + radius * 0.85, cy - radius * 0.4);
  arcGrad.addColorStop(0, 'rgba(225, 20, 16, 0)');
  arcGrad.addColorStop(0.28, `rgba(255, 86, 40, ${(0.62 * clamped).toFixed(3)})`);
  arcGrad.addColorStop(0.5, `rgba(255, 240, 185, ${(0.96 * clamped).toFixed(3)})`);
  arcGrad.addColorStop(0.72, `rgba(255, 86, 40, ${(0.62 * clamped).toFixed(3)})`);
  arcGrad.addColorStop(1, 'rgba(225, 20, 16, 0)');
  context.strokeStyle = arcGrad;
  context.lineWidth = 2.4 + bloomBoost * 2.2;
  context.shadowColor = 'rgba(255, 92, 38, 0.85)';
  context.shadowBlur = 16 + bloomBoost * 18;
  context.stroke();
  context.restore();
}

/** Projects a spherical point with optional subtle altitude lift above the globe surface. */
function elevatedWorldPoint(
  vector: [number, number, number],
  altitude: number,
  camera: Pick<CameraState, 'yaw' | 'pitch'>,
  cx: number,
  cy: number,
  radius: number,
) {
  return projectVector(vector, camera, cx, cy, radius * (1 + altitude));
}

function greatCircleVectors(startLoc: WorldLocation, endLoc: WorldLocation, steps = 36): Array<[number, number, number]> {
  const start = toUnitVector(startLoc.latitude, startLoc.longitude);
  const end = toUnitVector(endLoc.latitude, endLoc.longitude);
  const dot = Math.max(-1, Math.min(1, start[0] * end[0] + start[1] * end[1] + start[2] * end[2]));
  const angle = Math.acos(dot);
  const sinAngle = Math.sin(angle);
  const vectors: Array<[number, number, number]> = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    let vec: [number, number, number];
    if (angle < 0.0001 || Math.abs(sinAngle) < 0.0001) {
      vec = [start[0] + (end[0] - start[0]) * t, start[1] + (end[1] - start[1]) * t, start[2] + (end[2] - start[2]) * t];
    } else {
      const a = Math.sin((1 - t) * angle) / sinAngle;
      const b = Math.sin(t * angle) / sinAngle;
      vec = [start[0] * a + end[0] * b, start[1] * a + end[1] * b, start[2] * a + end[2] * b];
    }
    const len = Math.hypot(vec[0], vec[1], vec[2]) || 1;
    vectors.push([vec[0] / len, vec[1] / len, vec[2] / len]);
  }
  return vectors;
}

/** Offsets a unit vector gently sideways along the great circle's normal to create parallel fiber-optic lane bundles. */
function offsetVectorAlongNormal(
  vec: [number, number, number],
  normal: [number, number, number],
  amount: number,
): [number, number, number] {
  const ox = vec[0] + normal[0] * amount;
  const oy = vec[1] + normal[1] * amount;
  const oz = vec[2] + normal[2] * amount;
  const len = Math.hypot(ox, oy, oz) || 1;
  return [ox / len, oy / len, oz / len];
}

function cross(a: [number, number, number], b: [number, number, number]): [number, number, number] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/**
 * Renders the video's luminous fiber-optic shipping/flight lane bundles connecting F1 Grand Prix stops,
 * with progressive draw-in during the sunrise entrance, warm amber/crimson highlighting, and moving light packets.
 */
export function drawFiberOpticRoutes(
  context: CanvasRenderingContext2D,
  legs: TourLeg[],
  selectedRound: number | null,
  hoveredRound: number | null,
  camera: Pick<CameraState, 'yaw' | 'pitch'>,
  cx: number,
  cy: number,
  radius: number,
  now: number,
  introProgress: number,
  reducedMotion: boolean,
) {
  if (legs.length === 0 || introProgress <= 0.01) return;

  context.save();
  context.lineCap = 'round';
  context.lineJoin = 'round';

  const focusRound = hoveredRound ?? selectedRound;
  const totalLegs = legs.length;

  for (let i = 0; i < totalLegs; i += 1) {
    const leg = legs[i];
    // Stagger leg draw-in across introProgress (0..1)
    const legStart = (i / Math.max(1, totalLegs)) * 0.62;
    const legWindow = 0.38;
    const localDraw = reducedMotion
      ? 1
      : Math.max(0, Math.min(1, (introProgress - legStart) / legWindow));
    if (localDraw <= 0.01) continue;

    const isFocusedLeg = focusRound !== null && (leg.fromRound === focusRound || leg.toRound === focusRound);
    const isCompletedLeg = leg.from.race.status === 'completed' && leg.to.race.status === 'completed';
    const baseVectors = greatCircleVectors(leg.from.location, leg.to.location, 34);
    const drawCount = Math.max(2, Math.round(localDraw * baseVectors.length));

    const startVec = baseVectors[0];
    const endVec = baseVectors[baseVectors.length - 1];
    const nRaw = cross(startVec, endVec);
    const nLen = Math.hypot(nRaw[0], nRaw[1], nRaw[2]) || 1;
    const normal: [number, number, number] = [nRaw[0] / nLen, nRaw[1] / nLen, nRaw[2] / nLen];

    // Subtle lift proportional to leg length so long-haul intercontinental arcs lift gracefully off the globe
    const liftMax = Math.min(0.11, 0.018 + (leg.distanceKm / 18000) * 0.09);

    // Draw bundle of fine parallel fiber filaments (hero leg gets 3 crisp filaments, others 2 subtle ones)
    const offsets = isFocusedLeg ? [-0.014, 0, 0.014] : [-0.008, 0.008];
    const dimFactor = focusRound !== null && !isFocusedLeg ? 0.55 : 1;

    offsets.forEach((latOffset, fIdx) => {
      const isCore = offsets.length === 3 ? fIdx === 1 : fIdx === 0;
      context.beginPath();
      let active = false;
      for (let s = 0; s < drawCount; s += 1) {
        const t = s / (baseVectors.length - 1);
        const taper = Math.sin(t * Math.PI);
        const vec = offsetVectorAlongNormal(baseVectors[s], normal, latOffset * taper);
        const pt = elevatedWorldPoint(vec, liftMax * taper, camera, cx, cy, radius);
        if (pt.depth > -0.02) {
          if (!active) context.moveTo(pt.x, pt.y);
          else context.lineTo(pt.x, pt.y);
          active = true;
        } else {
          active = false;
        }
      }

      if (isFocusedLeg) {
        context.strokeStyle = isCore
          ? 'rgba(255, 224, 178, 0.92)'
          : 'rgba(255, 96, 62, 0.42)';
        context.lineWidth = isCore ? 1.9 : 1.0;
        context.shadowColor = isCore ? 'rgba(255, 118, 64, 0.9)' : 'transparent';
        context.shadowBlur = isCore ? 10 : 0;
      } else {
        const alpha = (isCompletedLeg ? 0.34 : 0.24) * dimFactor * (isCore ? 1 : 0.55);
        context.strokeStyle = isCompletedLeg
          ? `rgba(255, 150, 108, ${alpha.toFixed(3)})`
          : `rgba(225, 68, 60, ${alpha.toFixed(3)})`;
        context.lineWidth = isCore ? 0.95 : 0.65;
        context.shadowBlur = 0;
      }
      context.stroke();
    });

    // Traveling glowing light packets along the great-circle fiber arc
    if (!reducedMotion && localDraw >= 0.85) {
      const speed = isFocusedLeg ? 2100 : 3800;
      const packetPhase = ((now / speed) + i * 0.19) % 1;
      const idx = Math.min(baseVectors.length - 1, Math.floor(packetPhase * (baseVectors.length - 1)));
      const t = idx / (baseVectors.length - 1);
      const taper = Math.sin(t * Math.PI);
      const pt = elevatedWorldPoint(baseVectors[idx], liftMax * taper, camera, cx, cy, radius);
      if (pt.depth > 0.04) {
        context.save();
        context.shadowBlur = 0;
        const glowR = isFocusedLeg ? 7.5 : 4.2;
        const glow = context.createRadialGradient(pt.x, pt.y, 0.5, pt.x, pt.y, glowR);
        glow.addColorStop(0, isFocusedLeg ? 'rgba(255, 250, 224, 0.98)' : 'rgba(255, 198, 152, 0.72)');
        glow.addColorStop(0.45, isFocusedLeg ? 'rgba(255, 104, 52, 0.65)' : 'rgba(225, 68, 52, 0.28)');
        glow.addColorStop(1, 'rgba(225, 20, 16, 0)');
        context.fillStyle = glow;
        context.beginPath();
        context.arc(pt.x, pt.y, glowR, 0, radiansPerTurn);
        context.fill();
        context.restore();
      }
    }
  }

  context.restore();
}

/** Draws subtle video-style glowing amber/crimson radial node beacons with crisp cores. */
export function drawGlowingHotspot(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  options: {
    active: boolean;
    isNext: boolean;
    isHovered: boolean;
    isSprint: boolean;
    color: string;
    depth: number;
    now: number;
    reducedMotion: boolean;
  },
) {
  const { active, isNext, isHovered, isSprint, color, depth, now, reducedMotion } = options;
  const alpha = Math.min(1, 0.52 + depth * 0.48);

  context.save();
  context.globalAlpha = alpha;

  // Radial ember heat-bloom
  const bloomR = active ? 22 : isHovered ? 16 : isNext ? 15 : 10;
  const bloom = context.createRadialGradient(x, y, 0.6, x, y, bloomR);
  if (active) {
    bloom.addColorStop(0, 'rgba(255, 240, 200, 0.92)');
    bloom.addColorStop(0.32, 'rgba(255, 92, 52, 0.55)');
    bloom.addColorStop(1, 'rgba(225, 6, 0, 0)');
  } else if (isNext || isHovered) {
    bloom.addColorStop(0, 'rgba(255, 180, 130, 0.72)');
    bloom.addColorStop(0.45, 'rgba(225, 36, 26, 0.34)');
    bloom.addColorStop(1, 'rgba(225, 6, 0, 0)');
  } else {
    bloom.addColorStop(0, 'rgba(255, 188, 148, 0.46)');
    bloom.addColorStop(0.55, `${color}30`);
    bloom.addColorStop(1, 'rgba(225, 6, 0, 0)');
  }
  context.fillStyle = bloom;
  context.beginPath();
  context.arc(x, y, bloomR, 0, radiansPerTurn);
  context.fill();

  // Animated sonar ring on selected or next race
  if (!reducedMotion && (active || isNext)) {
    const period = active ? 1850 : 2300;
    const phase = (now % period) / period;
    const ringR = 5 + phase * (active ? 22 : 16);
    context.beginPath();
    context.arc(x, y, ringR, 0, radiansPerTurn);
    context.strokeStyle = active
      ? `rgba(255, 128, 86, ${(1 - phase) * 0.78})`
      : `rgba(255, 86, 78, ${(1 - phase) * 0.5})`;
    context.lineWidth = active ? 1.35 : 1.0;
    context.stroke();
  }

  // Optional delicate sprint diamond halo
  if (isSprint) {
    const d = active ? 9 : 6.5;
    context.beginPath();
    context.moveTo(x, y - d);
    context.lineTo(x + d, y);
    context.lineTo(x, y + d);
    context.lineTo(x - d, y);
    context.closePath();
    context.strokeStyle = 'rgba(251, 191, 36, 0.72)';
    context.lineWidth = 1;
    context.stroke();
  }

  // Crisp glowing beacon core
  context.beginPath();
  context.arc(x, y, active ? 4.4 : isHovered ? 3.8 : isNext ? 3.4 : 2.5, 0, radiansPerTurn);
  context.fillStyle = active ? '#fff6dc' : isHovered ? '#ffd4b8' : color;
  context.fill();

  if (active || isHovered) {
    context.beginPath();
    context.arc(x, y, active ? 7.8 : 6.4, 0, radiansPerTurn);
    context.strokeStyle = active ? 'rgba(255, 224, 178, 0.92)' : 'rgba(255, 160, 120, 0.7)';
    context.lineWidth = 1.25;
    context.stroke();
  }

  context.restore();
}

// ============================================================================
// Ultra-Lightweight Vector Globe & Pre-Baked Sprite Engine (60fps, ~1% CPU)
// ============================================================================

export interface VectorRing {
  /** Packed unit-sphere coords: [x0, y0, z0, x1, y1, z1, ...] */
  coords: Float32Array;
  count: number;
  fill: boolean;
}

export interface VectorGlobeMesh {
  fillRings: VectorRing[];
  strokeRings: VectorRing[];
}

const vectorMeshCache = new WeakMap<GeographyData, VectorGlobeMesh>();

function packRing(ring: GeoPoint[], minAngleSq: number, fill: boolean): VectorRing | null {
  if (ring.length < 4) return null;
  for (let i = 1; i < ring.length; i += 1) {
    if (Math.abs(ring[i][0] - ring[i - 1][0]) > 170) return null;
  }
  const tmp: number[] = [];
  let prevX = 0;
  let prevY = 0;
  let prevZ = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const [lon, lat] = ring[i];
    const [x, y, z] = toUnitVector(lat, lon);
    if (i > 0 && i < ring.length - 1) {
      const dx = x - prevX;
      const dy = y - prevY;
      const dz = z - prevZ;
      if (dx * dx + dy * dy + dz * dz < minAngleSq) continue;
    }
    tmp.push(x, y, z);
    prevX = x;
    prevY = y;
    prevZ = z;
  }
  if (tmp.length < 9) return null;
  return { coords: new Float32Array(tmp), count: tmp.length / 3, fill };
}

/** Converts GeoJSON countries into a decimated 3D unit-sphere Float32Array mesh once per load. */
export function buildVectorGlobeMesh(geography: GeographyData, compact = false): VectorGlobeMesh {
  const existing = vectorMeshCache.get(geography);
  if (existing) return existing;

  // Decimate tiny sub-pixel segments while keeping crisp continent silhouettes
  const minDistSq = compact ? 0.002 : 0.00045;
  const fillRings: VectorRing[] = [];
  const strokeRings: VectorRing[] = [];

  for (let f = 0; f < geography.features.length; f += 1) {
    const groups = polygonGroups(geography.features[f].geometry);
    for (let g = 0; g < groups.length; g += 1) {
      const rings = groups[g];
      if (!rings.length) continue;
      const outer = packRing(rings[0], minDistSq, true);
      if (outer) {
        fillRings.push(outer);
        strokeRings.push(outer);
      }
      for (let r = 1; r < rings.length; r += 1) {
        const inner = packRing(rings[r], minDistSq, false);
        if (inner) strokeRings.push(inner);
      }
    }
  }

  const mesh = { fillRings, strokeRings };
  vectorMeshCache.set(geography, mesh);
  return mesh;
}

/** Draws the obsidian globe continents and razor-sharp borders using direct vector math (no ImageData!). */
export function drawVectorGlobeLand(
  context: CanvasRenderingContext2D,
  mesh: VectorGlobeMesh,
  camera: Pick<CameraState, 'yaw' | 'pitch'>,
  cx: number,
  cy: number,
  radius: number,
  mobileBoost = false,
) {
  const cosY = Math.cos(camera.yaw);
  const sinY = Math.sin(camera.yaw);
  const cosP = Math.cos(camera.pitch);
  const sinP = Math.sin(camera.pitch);

  // Fill subtle obsidian landmass silhouettes (brighter on mobile so continents read clearly outdoors)
  context.beginPath();
  for (let r = 0; r < mesh.fillRings.length; r += 1) {
    const ring = mesh.fillRings[r];
    const c = ring.coords;
    let started = false;
    for (let i = 0; i < ring.count; i += 1) {
      const base = i * 3;
      const x = c[base];
      const y = c[base + 1];
      const z = c[base + 2];
      const yawX = x * cosY + z * sinY;
      const yawZ = z * cosY - x * sinY;
      const pitchY = y * cosP - yawZ * sinP;
      const depth = y * sinP + yawZ * cosP;
      if (depth > -0.04) {
        const sx = cx + yawX * radius;
        const sy = cy - pitchY * radius;
        if (!started) {
          context.moveTo(sx, sy);
          started = true;
        } else {
          context.lineTo(sx, sy);
        }
      } else {
        started = false;
      }
    }
  }
  context.fillStyle = mobileBoost ? '#2c2030' : '#151018';
  context.fill();

  // Stroke razor-sharp warm ivory-rose coastlines in a SINGLE GPU path batch
  context.beginPath();
  for (let r = 0; r < mesh.strokeRings.length; r += 1) {
    const ring = mesh.strokeRings[r];
    const c = ring.coords;
    let started = false;
    for (let i = 0; i < ring.count; i += 1) {
      const base = i * 3;
      const x = c[base];
      const y = c[base + 1];
      const z = c[base + 2];
      const yawX = x * cosY + z * sinY;
      const yawZ = z * cosY - x * sinY;
      const pitchY = y * cosP - yawZ * sinP;
      const depth = y * sinP + yawZ * cosP;
      if (depth > 0.005) {
        const sx = cx + yawX * radius;
        const sy = cy - pitchY * radius;
        if (!started) {
          context.moveTo(sx, sy);
          started = true;
        } else {
          context.lineTo(sx, sy);
        }
      } else {
        started = false;
      }
    }
  }
  context.strokeStyle = mobileBoost ? 'rgba(255, 232, 224, 0.72)' : 'rgba(244, 218, 210, 0.42)';
  context.lineWidth = mobileBoost ? 1.1 : 0.85;
  context.stroke();
}

/** Pre-bakes a reusable radial glow dot sprite once so per-frame stamping uses zero gradients. */
export function createGlowSprite(size: number, innerColor: string, midColor: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) {
    const half = size / 2;
    const grad = ctx.createRadialGradient(half, half, 0.5, half, half, half);
    grad.addColorStop(0, innerColor);
    grad.addColorStop(0.32, midColor);
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  return c;
}

/**
 * Pre-renders a photographic multi-layered solar-eclipse horizon strictly across the UPPER HALF
 * above the equator: sweeping volumetric crimson-amber plume behind a razor-sharp black planet limb,
 * crowned by a thin tapered incandescent gold-white crescent filament — matching the reference video.
 * Baked once offscreen so runtime rendering costs a single drawImage() even on mobile.
 */
export function createEclipseHaloSprite(baseRadius: number, resScale = 1): {
  canvas: HTMLCanvasElement;
  radius: number;
  cx: number;
  cy: number;
  width: number;
  height: number;
} {
  const s = Math.max(0.5, Math.min(1, resScale));
  const r = baseRadius * s;
  const padSide = Math.ceil(r * 0.68);
  const padTop = Math.ceil(r * 0.94);
  const lowerSpan = Math.ceil(r * 0.36);
  const width = Math.ceil(r * 2 + padSide * 2);
  const height = Math.ceil(padTop + r + lowerSpan);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const cx = width / 2;
  const cy = padTop + r;

  if (ctx) {
    // Reuse a SINGLE scratch canvas across all 3 crescent layers (4x fewer allocations!)
    const layer = document.createElement('canvas');
    layer.width = width;
    layer.height = height;
    const lctx = layer.getContext('2d');

    const paintCrescentLayer = (
      shiftX: number,
      shiftY: number,
      outerR: number,
      innerR: number,
      innerFeather: number,
      peakRadius: number,
      stops: Array<[number, string]>,
      blend: GlobalCompositeOperation = 'screen',
    ) => {
      if (!lctx) return;
      lctx.globalCompositeOperation = 'source-over';
      lctx.clearRect(0, 0, width, height);

      const grad = lctx.createRadialGradient(
        cx + shiftX,
        cy - r + shiftY * 0.15,
        0,
        cx + shiftX * 0.5,
        cy - r * 0.86,
        peakRadius,
      );
      stops.forEach(([pos, color]) => grad.addColorStop(pos, color));

      lctx.fillStyle = grad;
      lctx.beginPath();
      lctx.arc(cx + shiftX, cy - shiftY, outerR, 0, radiansPerTurn);
      lctx.fill();

      // Carve out sharp planet disc so light hugs strictly outside the curved horizon limb
      lctx.globalCompositeOperation = 'destination-out';
      const cutGrad = lctx.createRadialGradient(
        cx,
        cy,
        Math.max(0, innerR - innerFeather),
        cx,
        cy,
        innerR + innerFeather,
      );
      cutGrad.addColorStop(0, 'rgba(0, 0, 0, 1)');
      cutGrad.addColorStop(0.75, 'rgba(0, 0, 0, 1)');
      cutGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      lctx.fillStyle = cutGrad;
      lctx.beginPath();
      lctx.arc(cx, cy, innerR + innerFeather, 0, radiansPerTurn);
      lctx.fill();

      // Strictly mask off lower hemisphere so shifted crescents vanish cleanly before the equator
      lctx.globalCompositeOperation = 'destination-in';
      const limbMask = lctx.createLinearGradient(0, cy - r * 0.36, 0, cy + 2);
      limbMask.addColorStop(0, 'rgba(0, 0, 0, 1)');
      limbMask.addColorStop(0.62, 'rgba(0, 0, 0, 0.72)');
      limbMask.addColorStop(0.90, 'rgba(0, 0, 0, 0.12)');
      limbMask.addColorStop(1, 'rgba(0, 0, 0, 0)');
      lctx.fillStyle = limbMask;
      lctx.fillRect(0, 0, width, height);

      ctx.save();
      ctx.globalCompositeOperation = blend;
      ctx.drawImage(layer, 0, 0);
      ctx.restore();
    };

    // 1) Broad velvety deep-crimson atmospheric scatter sweeping high above the upper arc
    ctx.save();
    ctx.translate(cx + r * 0.02, cy - r * 0.52);
    ctx.scale(1.24, 0.96);
    const broadSky = ctx.createRadialGradient(0, -r * 0.14, r * 0.05, 0, 0, r * 1.16);
    broadSky.addColorStop(0, 'rgba(196, 44, 18, 0.34)');
    broadSky.addColorStop(0.24, 'rgba(148, 22, 14, 0.24)');
    broadSky.addColorStop(0.50, 'rgba(88, 10, 12, 0.12)');
    broadSky.addColorStop(0.76, 'rgba(38, 4, 6, 0.045)');
    broadSky.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = broadSky;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.16, 0, radiansPerTurn);
    ctx.fill();
    ctx.restore();

    // 2) Tall vertical solar plume rising softly above the 12:04 o'clock apex (matches 00:11–00:12 flare)
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.translate(cx + r * 0.03, cy - r * 1.04);
    ctx.scale(0.86, 1.08);
    const tallFlare = ctx.createRadialGradient(0, r * 0.08, 1, 0, -r * 0.12, r * 0.72);
    tallFlare.addColorStop(0, 'rgba(255, 226, 152, 0.62)');
    tallFlare.addColorStop(0.16, 'rgba(255, 134, 46, 0.42)');
    tallFlare.addColorStop(0.38, 'rgba(198, 40, 18, 0.20)');
    tallFlare.addColorStop(0.66, 'rgba(92, 10, 12, 0.06)');
    tallFlare.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = tallFlare;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.76, 0, radiansPerTurn);
    ctx.fill();
    ctx.restore();

    // 3) Sweeping elliptical amber horizon haze hugging the upper shoulder curve
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.translate(cx + r * 0.015, cy - r * 0.90);
    ctx.scale(1.42, 0.36);
    const wingHaze = ctx.createRadialGradient(0, 0, r * 0.04, 0, 0, r * 0.84);
    wingHaze.addColorStop(0, 'rgba(255, 204, 128, 0.56)');
    wingHaze.addColorStop(0.28, 'rgba(242, 86, 30, 0.34)');
    wingHaze.addColorStop(0.58, 'rgba(156, 22, 16, 0.14)');
    wingHaze.addColorStop(0.82, 'rgba(72, 8, 10, 0.04)');
    wingHaze.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = wingHaze;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.84, 0, radiansPerTurn);
    ctx.fill();
    ctx.restore();

    // 4) Soft multi-stop cosine vertical fade ABOVE/AT the equator so lower half stays pure zero alpha
    ctx.globalCompositeOperation = 'destination-in';
    const halfMask = ctx.createLinearGradient(0, cy - r * 0.42, 0, cy + r * 0.04);
    halfMask.addColorStop(0, 'rgba(0, 0, 0, 1)');
    halfMask.addColorStop(0.45, 'rgba(0, 0, 0, 0.80)');
    halfMask.addColorStop(0.74, 'rgba(0, 0, 0, 0.32)');
    halfMask.addColorStop(0.92, 'rgba(0, 0, 0, 0.07)');
    halfMask.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = halfMask;
    ctx.fillRect(0, 0, width, height);

    // 5) Carve the planet body cleanly out of the outer sky scatter
    ctx.globalCompositeOperation = 'destination-out';
    const sphereCut = ctx.createRadialGradient(cx, cy, Math.max(0, r - 1.5), cx, cy, r + 1.0);
    sphereCut.addColorStop(0, 'rgba(0, 0, 0, 1)');
    sphereCut.addColorStop(0.88, 'rgba(0, 0, 0, 1)');
    sphereCut.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = sphereCut;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 1.0, 0, radiansPerTurn);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';

    // 6) Three geometrically subtracted offset crescents (smooth optical taper, zero beading!)
    const dyWide = Math.max(5.5, r * 0.042);
    const dyMid = Math.max(2.6, r * 0.017);
    const dyCore = Math.max(1.25, r * 0.0085);

    // Outer crimson-orange atmospheric halo crescent
    paintCrescentLayer(
      r * 0.018,
      dyWide,
      r * 1.008,
      r - 0.3,
      2.2,
      r * 1.12,
      [
        [0, 'rgba(255, 168, 92, 0.72)'],
        [0.24, 'rgba(238, 72, 26, 0.48)'],
        [0.56, 'rgba(164, 22, 16, 0.22)'],
        [0.86, 'rgba(84, 8, 12, 0.06)'],
        [1, 'rgba(0, 0, 0, 0)'],
      ],
    );

    // Mid glowing molten-amber limb crescent
    paintCrescentLayer(
      r * 0.02,
      dyMid,
      r * 1.002,
      r - 0.4,
      1.1,
      r * 1.05,
      [
        [0, 'rgba(255, 228, 168, 0.94)'],
        [0.26, 'rgba(255, 134, 48, 0.80)'],
        [0.58, 'rgba(218, 46, 22, 0.42)'],
        [0.86, 'rgba(128, 16, 14, 0.10)'],
        [1, 'rgba(0, 0, 0, 0)'],
      ],
    );

    // Razor-sharp incandescent white-gold horizon edge
    paintCrescentLayer(
      r * 0.024,
      dyCore,
      r + 0.35,
      r - 0.65,
      0.65,
      r * 0.98,
      [
        [0, 'rgba(255, 253, 240, 1)'],
        [0.28, 'rgba(255, 234, 178, 0.94)'],
        [0.56, 'rgba(255, 146, 62, 0.68)'],
        [0.82, 'rgba(204, 40, 20, 0.24)'],
        [1, 'rgba(0, 0, 0, 0)'],
      ],
      'source-over',
    );

    // 7) Subtle inner warm Rayleigh spill + soft dark-amber atmospheric depth hugging the top inside limb
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r - 0.5, 0, radiansPerTurn);
    ctx.clip();

    const innerSpill = ctx.createRadialGradient(
      cx + r * 0.025,
      cy - r * 0.98,
      0,
      cx + r * 0.02,
      cy - r * 0.78,
      r * 0.62,
    );
    innerSpill.addColorStop(0, 'rgba(255, 162, 74, 0.32)');
    innerSpill.addColorStop(0.24, 'rgba(206, 56, 22, 0.17)');
    innerSpill.addColorStop(0.56, 'rgba(98, 14, 12, 0.065)');
    innerSpill.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = innerSpill;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 0.76);

    // Delicate smoky central shadow notch curving gently downward (matches inner optical contrast at 00:11)
    ctx.translate(cx - r * 0.01, cy - r * 0.66);
    ctx.scale(0.28, 0.85);
    const centerVeil = ctx.createRadialGradient(0, 0, 1, 0, r * 0.06, r * 0.54);
    centerVeil.addColorStop(0, 'rgba(2, 2, 3, 0.42)');
    centerVeil.addColorStop(0.55, 'rgba(2, 2, 3, 0.18)');
    centerVeil.addColorStop(1, 'rgba(2, 2, 3, 0)');
    ctx.fillStyle = centerVeil;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.54, 0, radiansPerTurn);
    ctx.fill();
    ctx.restore();
  }

  return { canvas, radius: r, cx, cy, width, height };
}

/**
 * Pre-renders a rich, realistic deep-space starfield with dense, crisp, tangible tiny white stars
 * spread evenly across the dark background (cached once per resize — zero per-frame loop cost!).
 */
export function createStarfieldSprite(width: number, height: number, compact = false): HTMLCanvasElement {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Rich realistic star density matching the video, lighter cap on mobile
    const areaFactor = (w * h) / 2100;
    const count = compact
      ? Math.min(260, Math.max(170, Math.round(areaFactor * 0.78)))
      : Math.min(540, Math.max(320, Math.round(areaFactor)));

    for (let i = 0; i < count; i += 1) {
      const s1 = Math.sin(i * 127.1 + 311.7) * 43758.5453;
      const s2 = Math.sin(i * 269.5 + 183.3) * 28471.1923;
      const s3 = Math.sin(i * 419.2 + 73.15) * 19384.512;
      const s4 = Math.sin(i * 631.7 + 19.83) * 51293.741;
      const rx = s1 - Math.floor(s1);
      const ry = s2 - Math.floor(s2);
      const rz = s3 - Math.floor(s3);
      const rw = s4 - Math.floor(s4);

      const x = rx * w;
      const y = ry * h;

      // Clear tangible star sizes & brightness tiers (micro dust + medium pinpoints + crisp bright stars)
      if (rz > 0.96) {
        const alpha = 0.72 + rw * 0.28;
        ctx.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(x, y, 1.35, 0, radiansPerTurn);
        ctx.fill();
        // Delicate tiny optical glint
        ctx.fillStyle = `rgba(255, 250, 245, ${(alpha * 0.36).toFixed(2)})`;
        ctx.fillRect(x - 3.6, y - 0.35, 7.2, 0.7);
        ctx.fillRect(x - 0.35, y - 3.6, 0.7, 7.2);
      } else if (rz > 0.80) {
        const alpha = 0.48 + rw * 0.42;
        const warm = i % 6 === 0;
        ctx.fillStyle = warm
          ? `rgba(255, 238, 220, ${alpha.toFixed(2)})`
          : `rgba(244, 248, 255, ${alpha.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(x, y, 0.95, 0, radiansPerTurn);
        ctx.fill();
      } else if (rz > 0.42) {
        const alpha = 0.28 + rw * 0.38;
        ctx.fillStyle = `rgba(240, 244, 252, ${alpha.toFixed(2)})`;
        ctx.fillRect(x, y, 1.25, 1.25);
      } else {
        const alpha = 0.16 + rw * 0.26;
        ctx.fillStyle = `rgba(235, 238, 246, ${alpha.toFixed(2)})`;
        ctx.fillRect(x, y, 0.9, 0.9);
      }
    }
  }
  return canvas;
}

export interface PrecomputedTourLeg extends TourLeg {
  /** Center filament packed unit-sphere vectors [x, y, z, ...] lifted smoothly off sphere surface */
  center: Float32Array;
  sideA: Float32Array;
  sideB: Float32Array;
  steps: number;
}

/** Precomputes all lifted great-circle route filaments once so animation frames do zero trig! */
export function precomputeTourLegs(legs: TourLeg[], steps = 26): PrecomputedTourLeg[] {
  return legs.map((leg) => {
    const baseVectors = greatCircleVectors(leg.from.location, leg.to.location, steps);
    const nRaw = cross(baseVectors[0], baseVectors[baseVectors.length - 1]);
    const nLen = Math.hypot(nRaw[0], nRaw[1], nRaw[2]) || 1;
    const normal: [number, number, number] = [nRaw[0] / nLen, nRaw[1] / nLen, nRaw[2] / nLen];
    const liftMax = Math.min(0.11, 0.018 + (leg.distanceKm / 18000) * 0.09);

    const len = baseVectors.length;
    const center = new Float32Array(len * 3);
    const sideA = new Float32Array(len * 3);
    const sideB = new Float32Array(len * 3);

    for (let s = 0; s < len; s += 1) {
      const t = s / (len - 1);
      const taper = Math.sin(t * Math.PI);
      const alt = 1 + liftMax * taper;
      const v = baseVectors[s];
      const oA = offsetVectorAlongNormal(v, normal, -0.01 * taper);
      const oB = offsetVectorAlongNormal(v, normal, 0.01 * taper);
      const b = s * 3;
      center[b] = v[0] * alt;
      center[b + 1] = v[1] * alt;
      center[b + 2] = v[2] * alt;
      sideA[b] = oA[0] * alt;
      sideA[b + 1] = oA[1] * alt;
      sideA[b + 2] = oA[2] * alt;
      sideB[b] = oB[0] * alt;
      sideB[b + 1] = oB[1] * alt;
      sideB[b + 2] = oB[2] * alt;
    }

    return { ...leg, center, sideA, sideB, steps: len };
  });
}

function tracePackedArc(
  ctx: CanvasRenderingContext2D,
  arr: Float32Array,
  count: number,
  cosY: number,
  sinY: number,
  cosP: number,
  sinP: number,
  cx: number,
  cy: number,
  radius: number,
) {
  let active = false;
  for (let s = 0; s < count; s += 1) {
    const b = s * 3;
    const x = arr[b];
    const y = arr[b + 1];
    const z = arr[b + 2];
    const yawX = x * cosY + z * sinY;
    const yawZ = z * cosY - x * sinY;
    const pitchY = y * cosP - yawZ * sinP;
    const depth = y * sinP + yawZ * cosP;
    if (depth > -0.02) {
      const sx = cx + yawX * radius;
      const sy = cy - pitchY * radius;
      if (!active) {
        ctx.moveTo(sx, sy);
        active = true;
      } else {
        ctx.lineTo(sx, sy);
      }
    } else {
      active = false;
    }
  }
}

/** Ultra-fast batched fiber-optic route drawer (zero shadowBlur, zero per-frame trig allocations!). */
export function drawFastFiberRoutes(
  ctx: CanvasRenderingContext2D,
  legs: PrecomputedTourLeg[],
  selectedRound: number | null,
  hoveredRound: number | null,
  camera: Pick<CameraState, 'yaw' | 'pitch'>,
  cx: number,
  cy: number,
  radius: number,
  now: number,
  introProgress: number,
  reducedMotion: boolean,
  packetSprite: HTMLCanvasElement,
  focusPacketSprite: HTMLCanvasElement,
) {
  if (legs.length === 0 || introProgress <= 0.01) return;

  const cosY = Math.cos(camera.yaw);
  const sinY = Math.sin(camera.yaw);
  const cosP = Math.cos(camera.pitch);
  const sinP = Math.sin(camera.pitch);
  const focusRound = hoveredRound ?? selectedRound;
  const totalLegs = legs.length;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Batch 1: Ambient background filaments (single stroke call!)
  ctx.beginPath();
  for (let i = 0; i < totalLegs; i += 1) {
    const leg = legs[i];
    if (focusRound !== null && (leg.fromRound === focusRound || leg.toRound === focusRound)) continue;
    const legStart = (i / Math.max(1, totalLegs)) * 0.62;
    const localDraw = reducedMotion ? 1 : Math.max(0, Math.min(1, (introProgress - legStart) / 0.38));
    if (localDraw <= 0.02) continue;
    const count = Math.max(2, Math.round(localDraw * leg.steps));
    tracePackedArc(ctx, leg.center, count, cosY, sinY, cosP, sinP, cx, cy, radius);
  }
  ctx.strokeStyle = focusRound !== null ? 'rgba(225, 92, 68, 0.22)' : 'rgba(255, 132, 92, 0.36)';
  ctx.lineWidth = 0.95;
  ctx.stroke();

  // Batch 2: Ambient subtle side filaments (single stroke call!)
  ctx.beginPath();
  for (let i = 0; i < totalLegs; i += 1) {
    const leg = legs[i];
    if (focusRound !== null && (leg.fromRound === focusRound || leg.toRound === focusRound)) continue;
    const legStart = (i / Math.max(1, totalLegs)) * 0.62;
    const localDraw = reducedMotion ? 1 : Math.max(0, Math.min(1, (introProgress - legStart) / 0.38));
    if (localDraw <= 0.02) continue;
    const count = Math.max(2, Math.round(localDraw * leg.steps));
    tracePackedArc(ctx, leg.sideA, count, cosY, sinY, cosP, sinP, cx, cy, radius);
  }
  ctx.strokeStyle = focusRound !== null ? 'rgba(225, 68, 60, 0.1)' : 'rgba(225, 86, 68, 0.16)';
  ctx.lineWidth = 0.65;
  ctx.stroke();

  // Batch 3: Focused/selected legs (bright amber-white core + warm crimson side filaments)
  if (focusRound !== null) {
    ctx.beginPath();
    for (let i = 0; i < totalLegs; i += 1) {
      const leg = legs[i];
      if (leg.fromRound !== focusRound && leg.toRound !== focusRound) continue;
      tracePackedArc(ctx, leg.sideA, leg.steps, cosY, sinY, cosP, sinP, cx, cy, radius);
      tracePackedArc(ctx, leg.sideB, leg.steps, cosY, sinY, cosP, sinP, cx, cy, radius);
    }
    ctx.strokeStyle = 'rgba(255, 92, 54, 0.48)';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    ctx.beginPath();
    for (let i = 0; i < totalLegs; i += 1) {
      const leg = legs[i];
      if (leg.fromRound !== focusRound && leg.toRound !== focusRound) continue;
      tracePackedArc(ctx, leg.center, leg.steps, cosY, sinY, cosP, sinP, cx, cy, radius);
    }
    ctx.strokeStyle = 'rgba(255, 226, 180, 0.94)';
    ctx.lineWidth = 1.9;
    ctx.stroke();
  }

  // Stamp moving light packets using pre-baked sprites (zero gradients!)
  if (!reducedMotion && introProgress >= 0.72) {
    for (let i = 0; i < totalLegs; i += 1) {
      const leg = legs[i];
      const isFocused = focusRound !== null && (leg.fromRound === focusRound || leg.toRound === focusRound);
      if (!isFocused && i % 2 === 1) continue; // keep canvas ultra-clean & light
      const speed = isFocused ? 2000 : 3900;
      const phase = ((now / speed) + i * 0.21) % 1;
      const idx = Math.min(leg.steps - 1, Math.floor(phase * (leg.steps - 1)));
      const b = idx * 3;
      const x = leg.center[b];
      const y = leg.center[b + 1];
      const z = leg.center[b + 2];
      const yawX = x * cosY + z * sinY;
      const yawZ = z * cosY - x * sinY;
      const pitchY = y * cosP - yawZ * sinP;
      const depth = y * sinP + yawZ * cosP;
      if (depth > 0.04) {
        const sx = cx + yawX * radius;
        const sy = cy - pitchY * radius;
        const sprite = isFocused ? focusPacketSprite : packetSprite;
        const half = isFocused ? 9 : 5.5;
        ctx.drawImage(sprite, sx - half, sy - half, half * 2, half * 2);
      }
    }
  }

  ctx.restore();
}


