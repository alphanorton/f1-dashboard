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
