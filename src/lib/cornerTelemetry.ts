import type { TrackPath } from './trackPaths';

export interface OpenF1LocationSample {
  date: string;
  x: number;
  y: number;
  z?: number;
}

export interface OpenF1CarSample {
  date: string;
  speed: number;
  rpm?: number;
  n_gear: number;
  throttle: number;
  brake: number;
}

export type CornerSpeedTier = 'slow' | 'medium' | 'fast' | 'very_fast';
export type BrakingDemand = 'heavy' | 'medium' | 'light' | 'flat';
export type CornerDirection = 'left' | 'right' | 'chicane';

export interface MeasuredCornerTelemetry {
  /** Sequential corner index along the lap starting from Start/Finish (1-based). */
  number: number;
  /** Progress fraction along the lap duration (0..100). */
  lapPct: number;
  /** SVG coordinates snapped onto the traced centerline (TrackPath pixel space). */
  x: number;
  y: number;
  /** Outward unit normal in SVG pixel space for label placement. */
  nx: number;
  ny: number;
  /** Average speed across the corner zone (km/h). */
  avgSpeedKmh: number;
  /** Minimum apex speed inside the corner (km/h). */
  minSpeedKmh: number;
  /** Entry speed into the braking/turn-in zone (km/h). */
  entrySpeedKmh: number;
  /** Selected gear at the apex (1..8). */
  gear: number;
  /** Gear range across multi-apex zones if multiple gears used, e.g. "3-4". */
  gearLabel: string;
  /** Average throttle % near the apex (0..100). */
  apexThrottlePct: number;
  /** Peak brake application through corner entry (0..100). */
  peakBrakePct: number;
  /** Measured change of heading across the corner in degrees. */
  turnAngleDeg: number;
  direction: CornerDirection;
  speedTier: CornerSpeedTier;
  brakingDemand: BrakingDemand;
  /** Track-profile sample range covering braking entry to exit [startIdx, endIdx]. */
  profileRange: [number, number];
}

export interface TrackTelemetrySample {
  x: number;
  y: number;
  pct: number;
  speedKmh: number;
  gear: number;
  throttle: number;
  brake: number;
}

export interface CircuitCornerTelemetryDataset {
  circuitId: string;
  circuitSlug: string;
  season: number;
  sessionKey: number;
  sessionName: string;
  driverNumber: number;
  driverCode: string;
  driverName: string;
  teamName?: string;
  lapNumber: number;
  lapDurationSec: number;
  alignmentRmsePx: number;
  startFinish: { x: number; y: number; angleRad: number };
  summary: {
    topSpeedKmh: number;
    lowestApexSpeedKmh: number;
    avgCornerSpeedKmh: number;
    dominantCornerGear: number;
    slowCorners: number;
    mediumCorners: number;
    fastCorners: number;
    heavyBrakingZones: number;
  };
  trackProfile: TrackTelemetrySample[];
  corners: MeasuredCornerTelemetry[];
}

export type CornerTelemetrySeasonMap = Record<string, CircuitCornerTelemetryDataset>;

export interface Point2D {
  x: number;
  y: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const wrapAngle = (d: number): number => {
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
};

/**
 * Uniformly samples an SVG cubic-Bezier path (`M ... C ... Z`) into `steps`
 * arc-length-parameterized points without requiring a DOM SVGPathElement.
 */
export function sampleSvgPathUniform(d: string, steps = 480): Point2D[] {
  const nums = (d.match(/-?\d+\.?\d*(?:e[+-]?\d+)?/gi) || []).map(Number);
  if (nums.length < 2) return [];

  let cur: Point2D = { x: nums[0], y: nums[1] };
  const dense: Point2D[] = [cur];
  const SUBS = 10;

  for (let i = 2; i + 5 < nums.length; i += 6) {
    const a = { x: nums[i], y: nums[i + 1] };
    const b = { x: nums[i + 2], y: nums[i + 3] };
    const c = { x: nums[i + 4], y: nums[i + 5] };
    for (let t = 1; t <= SUBS; t++) {
      const u = t / SUBS;
      const v = 1 - u;
      dense.push({
        x: v * v * v * cur.x + 3 * v * v * u * a.x + 3 * v * u * u * b.x + u * u * u * c.x,
        y: v * v * v * cur.y + 3 * v * v * u * a.y + 3 * v * u * u * b.y + u * u * u * c.y,
      });
    }
    cur = c;
  }

  if (dense.length < 2) return dense;
  const cum: number[] = [0];
  for (let i = 1; i < dense.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(dense[i].x - dense[i - 1].x, dense[i].y - dense[i - 1].y));
  }
  const total = cum[cum.length - 1];
  if (total <= 0) return dense;

  const out: Point2D[] = [];
  let j = 0;
  for (let i = 0; i < steps; i++) {
    const target = (total * i) / steps;
    while (j < cum.length - 2 && cum[j + 1] < target) j++;
    const seg = cum[j + 1] - cum[j] || 1;
    const t = clamp((target - cum[j]) / seg, 0, 1);
    out.push({
      x: dense[j].x + t * (dense[j + 1].x - dense[j].x),
      y: dense[j].y + t * (dense[j + 1].y - dense[j].y),
    });
  }
  return out;
}

export interface AlignmentResult {
  points: Point2D[];
  rmsePx: number;
  deg: number;
  flipY: boolean;
}

/**
 * Finds the best rotation + optional reflection + uniform scale mapping OpenF1
 * `(x, y)` coordinates onto the traced SVG path `trackPts`.
 */
export function alignLocationsToTrack(locPts: Point2D[], trackPts: Point2D[]): AlignmentResult {
  if (locPts.length === 0 || trackPts.length === 0) {
    return { points: [], rmsePx: Infinity, deg: 0, flipY: false };
  }

  let tx0 = Infinity;
  let ty0 = Infinity;
  let tx1 = -Infinity;
  let ty1 = -Infinity;
  for (const p of trackPts) {
    if (p.x < tx0) tx0 = p.x;
    if (p.y < ty0) ty0 = p.y;
    if (p.x > tx1) tx1 = p.x;
    if (p.y > ty1) ty1 = p.y;
  }
  const cxT = (tx0 + tx1) / 2;
  const cyT = (ty0 + ty1) / 2;
  const tSpanX = Math.max(1, tx1 - tx0);
  const tSpanY = Math.max(1, ty1 - ty0);

  let cxL = 0;
  let cyL = 0;
  for (const p of locPts) {
    cxL += p.x;
    cyL += p.y;
  }
  cxL /= locPts.length;
  cyL /= locPts.length;

  // Subsample location points when evaluating candidate rotations for speed.
  const evalStride = Math.max(1, Math.floor(locPts.length / 80));
  const trackStride = Math.max(1, Math.floor(trackPts.length / 220));

  const projectAll = (deg: number, flipY: boolean) => {
    const rad = (deg * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    let rx0 = Infinity;
    let ry0 = Infinity;
    let rx1 = -Infinity;
    let ry1 = -Infinity;
    const rot = new Array<Point2D>(locPts.length);
    for (let i = 0; i < locPts.length; i++) {
      const dx = locPts[i].x - cxL;
      const dy = (flipY ? -1 : 1) * (locPts[i].y - cyL);
      const rx = dx * c - dy * s;
      const ry = dx * s + dy * c;
      rot[i] = { x: rx, y: ry };
      if (rx < rx0) rx0 = rx;
      if (ry < ry0) ry0 = ry;
      if (rx > rx1) rx1 = rx;
      if (ry > ry1) ry1 = ry;
    }
    const sx = tSpanX / Math.max(1, rx1 - rx0);
    const sy = tSpanY / Math.max(1, ry1 - ry0);
    const scale = (sx + sy) / 2;
    const rcx = (rx0 + rx1) / 2;
    const rcy = (ry0 + ry1) / 2;

    return rot.map((p) => ({
      x: cxT + (p.x - rcx) * scale,
      y: cyT + (p.y - rcy) * scale,
    }));
  };

  const scoreCandidate = (deg: number, flipY: boolean): number => {
    const projected = projectAll(deg, flipY);
    let sumSq = 0;
    let count = 0;
    for (let i = 0; i < projected.length; i += evalStride) {
      const p = projected[i];
      let best = Infinity;
      for (let j = 0; j < trackPts.length; j += trackStride) {
        const tp = trackPts[j];
        const d2 = (p.x - tp.x) * (p.x - tp.x) + (p.y - tp.y) * (p.y - tp.y);
        if (d2 < best) best = d2;
      }
      sumSq += best;
      count += 1;
    }
    return Math.sqrt(sumSq / Math.max(1, count));
  };

  let bestErr = Infinity;
  let bestDeg = 0;
  let bestFlip = false;

  for (const flipY of [false, true]) {
    for (let deg = 0; deg < 360; deg += 4) {
      const err = scoreCandidate(deg, flipY);
      if (err < bestErr) {
        bestErr = err;
        bestDeg = deg;
        bestFlip = flipY;
      }
    }
  }

  for (let deg = bestDeg - 4; deg <= bestDeg + 4; deg += 0.25) {
    const err = scoreCandidate(deg, bestFlip);
    if (err < bestErr) {
      bestErr = err;
      bestDeg = ((deg % 360) + 360) % 360;
    }
  }

  const finalPts = projectAll(bestDeg, bestFlip);
  // Compute full-resolution RMSE
  let fullSq = 0;
  for (const p of finalPts) {
    let best = Infinity;
    for (let j = 0; j < trackPts.length; j += 1) {
      const tp = trackPts[j];
      const d2 = (p.x - tp.x) * (p.x - tp.x) + (p.y - tp.y) * (p.y - tp.y);
      if (d2 < best) best = d2;
    }
    fullSq += best;
  }

  return {
    points: finalPts,
    rmsePx: Math.round(Math.sqrt(fullSq / Math.max(1, finalPts.length)) * 100) / 100,
    deg: bestDeg,
    flipY: bestFlip,
  };
}

function closestTrackIndex(p: Point2D, trackPts: Point2D[]): number {
  let bestIdx = 0;
  let bestD = Infinity;
  for (let i = 0; i < trackPts.length; i++) {
    const d2 = (p.x - trackPts[i].x) * (p.x - trackPts[i].x) + (p.y - trackPts[i].y) * (p.y - trackPts[i].y);
    if (d2 < bestD) {
      bestD = d2;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function classifyCornerSpeed(avgSpeedKmh: number): CornerSpeedTier {
  if (avgSpeedKmh < 115) return 'slow';
  if (avgSpeedKmh < 175) return 'medium';
  if (avgSpeedKmh < 235) return 'fast';
  return 'very_fast';
}

export function classifyBraking(speedDropKmh: number, peakBrakePct: number): BrakingDemand {
  if (speedDropKmh >= 120 || (peakBrakePct >= 70 && speedDropKmh >= 70)) return 'heavy';
  if (speedDropKmh >= 50 || peakBrakePct >= 30) return 'medium';
  if (speedDropKmh >= 15) return 'light';
  return 'flat';
}

export function speedTierColor(tier: CornerSpeedTier): string {
  switch (tier) {
    case 'slow':
      return '#38BDF8'; // sky/cyan-400: heavy braking technical hairpins
    case 'medium':
      return '#FACC15'; // yellow-400: medium-speed rotational corners
    case 'fast':
      return '#FB923C'; // orange-400: high-speed aero corners
    case 'very_fast':
      return '#EF4444'; // red-500: flat-out / near-flat sweepers
  }
}

export function speedToHeatColor(speedKmh: number, minKmh = 65, maxKmh = 330): string {
  const span = Math.max(40, maxKmh - minKmh);
  const t = clamp((speedKmh - minKmh) / span, 0, 1);
  // Rich calibrated motorsport heatmap: cobalt blue -> cyan -> amber -> red -> hot crimson-white
  if (t < 0.25) {
    const k = t / 0.25;
    return lerpRgb([56, 189, 248], [34, 211, 238], k);
  }
  if (t < 0.55) {
    const k = (t - 0.25) / 0.3;
    return lerpRgb([34, 211, 238], [250, 204, 21], k);
  }
  if (t < 0.82) {
    const k = (t - 0.55) / 0.27;
    return lerpRgb([250, 204, 21], [249, 115, 22], k);
  }
  const k = (t - 0.82) / 0.18;
  return lerpRgb([249, 115, 22], [239, 68, 68], k);
}

export const GEAR_COLORS: Record<number, string> = {
  1: '#60A5FA',
  2: '#38BDF8',
  3: '#2DD4BF',
  4: '#4ADE80',
  5: '#FACC15',
  6: '#FB923C',
  7: '#F87171',
  8: '#E10600',
};

export function gearToColor(gear: number): string {
  const g = clamp(Math.round(gear), 1, 8);
  return GEAR_COLORS[g] ?? '#9CA3AF';
}

function lerpRgb(a: [number, number, number], b: [number, number, number], t: number): string {
  const r = Math.round(a[0] + (b[0] - a[0]) * t);
  const g = Math.round(a[1] + (b[1] - a[1]) * t);
  const bl = Math.round(a[2] + (b[2] - a[2]) * t);
  return `rgb(${r}, ${g}, ${bl})`;
}

export interface BuildCornerTelemetryInput {
  circuitId: string;
  circuitSlug: string;
  season: number;
  sessionKey: number;
  sessionName: string;
  driverNumber: number;
  driverCode: string;
  driverName: string;
  teamName?: string;
  lapNumber: number;
  lapStartIso: string;
  lapDurationSec: number;
  trackPath: TrackPath;
  locations: OpenF1LocationSample[];
  carSamples: OpenF1CarSample[];
}

/**
 * Builds the complete aligned corner telemetry profile for a circuit from a clean
 * flying lap of OpenF1 `location` + `car_data` projected onto a `TrackPath`.
 */
export function buildCircuitCornerTelemetry(input: BuildCornerTelemetryInput): CircuitCornerTelemetryDataset | null {
  const trackPts = sampleSvgPathUniform(input.trackPath.d, 520);
  if (trackPts.length < 40) return null;

  const t0 = Date.parse(input.lapStartIso);
  const durMs = input.lapDurationSec * 1000;
  const t1 = t0 + durMs;
  if (!Number.isFinite(t0) || !(durMs > 10_000)) return null;

  const locSorted = input.locations
    .map((p) => ({ t: Date.parse(p.date), x: Number(p.x), y: Number(p.y) }))
    .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.x) && Number.isFinite(p.y))
    .sort((a, b) => a.t - b.t);

  const carSorted = input.carSamples
    .map((c) => ({
      t: Date.parse(c.date),
      speed: Number(c.speed),
      gear: Number(c.n_gear),
      throttle: Number(c.throttle),
      brake: Number(c.brake),
    }))
    .filter((c) => Number.isFinite(c.t) && c.t >= t0 - 400 && c.t <= t1 + 400 && Number.isFinite(c.speed) && c.speed >= 0)
    .sort((a, b) => a.t - b.t);

  if (locSorted.length < 20 || carSorted.length < 30) return null;

  // Interpolate OpenF1 (x, y) at each telemetry timestamp
  const interpLocAt = (t: number): Point2D => {
    let lo = 0;
    let hi = locSorted.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (locSorted[mid].t < t) lo = mid + 1;
      else hi = mid;
    }
    if (lo === 0) return { x: locSorted[0].x, y: locSorted[0].y };
    const a = locSorted[lo - 1];
    const b = locSorted[lo];
    const ratio = clamp((t - a.t) / Math.max(1, b.t - a.t), 0, 1);
    return {
      x: a.x + ratio * (b.x - a.x),
      y: a.y + ratio * (b.y - a.y),
    };
  };

  // Focus on in-lap samples [t0, t1]
  const inLapCar = carSorted.filter((c) => c.t >= t0 && c.t <= t1);
  if (inLapCar.length < 25) return null;

  const rawTrackLocs = inLapCar.map((c) => interpLocAt(c.t));
  const aligned = alignLocationsToTrack(rawTrackLocs, trackPts);
  if (aligned.points.length !== inLapCar.length) return null;

  // Snap every sample onto the traced centerline & compute track centroid for outward normals
  const centroid = trackPts.reduce(
    (acc, p) => ({ x: acc.x + p.x / trackPts.length, y: acc.y + p.y / trackPts.length }),
    { x: 0, y: 0 },
  );

  interface EnrichedSample {
    t: number;
    pct: number;
    x: number;
    y: number;
    trackIdx: number;
    speed: number;
    gear: number;
    throttle: number;
    brake: number;
    heading: number;
  }

  const enriched: EnrichedSample[] = inLapCar.map((c, idx) => {
    const pt = aligned.points[idx];
    const trackIdx = closestTrackIndex(pt, trackPts);
    const snapped = trackPts[trackIdx];
    return {
      t: c.t,
      pct: Math.round(((c.t - t0) / durMs) * 1000) / 10,
      x: Math.round(snapped.x * 10) / 10,
      y: Math.round(snapped.y * 10) / 10,
      trackIdx,
      speed: c.speed,
      gear: c.gear > 0 ? c.gear : 1,
      throttle: clamp(c.throttle, 0, 100),
      brake: clamp(c.brake, 0, 100),
      heading: 0,
    };
  });

  // Compute headings along the lap sequence using ±3 samples for stability
  const N = enriched.length;
  for (let i = 0; i < N; i++) {
    const a = enriched[Math.max(0, i - 2)];
    const b = enriched[Math.min(N - 1, i + 2)];
    enriched[i].heading = Math.atan2(b.y - a.y, b.x - a.x);
  }

  // Downsample continuous lap profile (~120 points) for heatmaps & ribbon hover probing
  const profileCount = Math.min(130, N);
  const trackProfile: TrackTelemetrySample[] = [];
  for (let i = 0; i < profileCount; i++) {
    const idx = Math.min(N - 1, Math.round((i / Math.max(1, profileCount - 1)) * (N - 1)));
    const s = enriched[idx];
    trackProfile.push({
      x: s.x,
      y: s.y,
      pct: s.pct,
      speedKmh: Math.round(s.speed),
      gear: s.gear,
      throttle: Math.round(s.throttle),
      brake: Math.round(s.brake),
    });
  }

  // Start/finish marker at t = 0
  const sfSample = enriched[0];
  const sfNext = enriched[Math.min(N - 1, 3)];
  const sfAngleRad = Math.atan2(sfNext.y - sfSample.y, sfNext.x - sfSample.x);

  // Detect corner apexes: combine (A) deceleration speed minima and (B) high-speed trajectory curvature peaks
  interface ApexCandidate {
    idx: number;
    t: number;
    speed: number;
    drop: number;
    turnRad: number;
  }

  const smoothSpeed = enriched.map((_, i) => {
    let sum = 0;
    let cnt = 0;
    for (let j = Math.max(0, i - 1); j <= Math.min(N - 1, i + 1); j++) {
      sum += enriched[j].speed;
      cnt += 1;
    }
    return sum / cnt;
  });

  // Curvature magnitude (rad over ±2 samples window)
  const localCurv = enriched.map((_, i) => {
    let absT = 0;
    for (let j = Math.max(1, i - 2); j <= Math.min(N - 1, i + 2); j++) {
      absT += Math.abs(wrapAngle(enriched[j].heading - enriched[j - 1].heading));
    }
    return absT;
  });

  const candidates: ApexCandidate[] = [];
  for (let i = 3; i < N - 3; i++) {
    const sp = smoothSpeed[i];
    let isSpeedMin = true;
    for (let j = i - 3; j <= i + 3; j++) {
      if (smoothSpeed[j] < sp - 0.5) {
        isSpeedMin = false;
        break;
      }
    }

    const cv = localCurv[i];
    let isCurvPeak = cv >= 0.45; // >= ~26° turn across ~1s even at flat-out throttle
    if (isCurvPeak) {
      for (let j = i - 3; j <= i + 3; j++) {
        if (localCurv[j] > cv + 0.02) {
          isCurvPeak = false;
          break;
        }
      }
    }

    if (!isSpeedMin && !isCurvPeak) continue;

    // Look ±2.8s around apex to measure approach speed crest and cumulative heading change
    let maxBefore = sp;
    let maxAfter = sp;
    for (let j = i - 1; j >= 0 && enriched[i].t - enriched[j].t <= 2800; j--) {
      if (enriched[j].speed > maxBefore) maxBefore = enriched[j].speed;
    }
    for (let j = i + 1; j < N && enriched[j].t - enriched[i].t <= 2800; j++) {
      if (enriched[j].speed > maxAfter) maxAfter = enriched[j].speed;
    }
    const drop = Math.max(maxBefore - sp, maxAfter - sp);

    let signedTurn = 0;
    let absTurn = 0;
    for (let j = Math.max(1, i - 4); j <= Math.min(N - 1, i + 4); j++) {
      const dh = wrapAngle(enriched[j].heading - enriched[j - 1].heading);
      signedTurn += dh;
      absTurn += Math.abs(dh);
    }

    if (drop < 10 && absTurn < 0.45) continue;
    if (sp < 45) continue; // ignore pit-speed artifacts

    candidates.push({
      idx: i,
      t: enriched[i].t,
      speed: enriched[i].speed,
      drop,
      turnRad: signedTurn,
    });
  }

  // Merge candidates closer than 1.2s keeping the sharper/slower apex inside the complex
  const merged: ApexCandidate[] = [];
  for (const cand of candidates) {
    const prev = merged[merged.length - 1];
    if (prev && cand.t - prev.t < 1200) {
      if (cand.speed < prev.speed - 4 || (Math.abs(cand.speed - prev.speed) <= 4 && Math.abs(cand.turnRad) > Math.abs(prev.turnRad))) {
        merged[merged.length - 1] = cand;
      }
    } else {
      merged.push(cand);
    }
  }

  // Build final MeasuredCornerTelemetry records
  const corners: MeasuredCornerTelemetry[] = merged.map((cand, cIdx) => {
    const center = enriched[cand.idx];
    // Window of ±750ms around apex captures deceleration-to-apex-to-throttle-pick-up corner phase
    const winIndices: number[] = [];
    for (let j = 0; j < N; j++) {
      if (Math.abs(enriched[j].t - cand.t) <= 800) winIndices.push(j);
    }
    if (winIndices.length === 0) winIndices.push(cand.idx);

    // Entry speed crest within 3.6s prior to apex (captures full approach before multi-corner braking)
    let entrySpeed = center.speed;
    for (let j = cand.idx; j >= 0 && cand.t - enriched[j].t <= 3600; j--) {
      if (enriched[j].speed > entrySpeed) entrySpeed = enriched[j].speed;
    }

    const winSamples = winIndices.map((j) => enriched[j]);
    const avgSpeedKmh = Math.round(winSamples.reduce((acc, s) => acc + s.speed, 0) / winSamples.length);
    const minSpeedKmh = Math.round(Math.min(...winSamples.map((s) => s.speed)));
    const apexThrottlePct = Math.round(
      winSamples.reduce((acc, s) => acc + s.throttle, 0) / winSamples.length,
    );
    const peakBrakePct = Math.round(
      Math.max(
        ...enriched
          .filter((s) => s.t >= cand.t - 2600 && s.t <= cand.t + 400)
          .map((s) => s.brake),
        0,
      ),
    );

    // Selected gear: take the lowest gear engaged in the core apex window (±450ms)
    const coreSamples = enriched.filter((s) => Math.abs(s.t - cand.t) <= 450);
    const coreGears = (coreSamples.length > 0 ? coreSamples : winSamples)
      .map((s) => s.gear)
      .filter((g) => g >= 1 && g <= 8);
    const minGear = coreGears.length > 0 ? Math.min(...coreGears) : center.gear;
    const maxGear = coreGears.length > 0 ? Math.max(...coreGears) : center.gear;
    const gearLabel = minGear === maxGear ? `${minGear}` : `${minGear}-${maxGear}`;

    // Measure turning angle and direction over ±1.1s around apex
    let signedTurn = 0;
    let absTurn = 0;
    let firstSign = 0;
    let reversed = false;
    for (let j = Math.max(1, cand.idx - 4); j <= Math.min(N - 1, cand.idx + 4); j++) {
      const dh = wrapAngle(enriched[j].heading - enriched[j - 1].heading);
      signedTurn += dh;
      absTurn += Math.abs(dh);
      if (Math.abs(dh) > 0.08) {
        const sgn = dh > 0 ? 1 : -1;
        if (firstSign === 0) firstSign = sgn;
        else if (sgn !== firstSign) reversed = true;
      }
    }

    // In screen SVG coordinates (y-down): positive wrapAngle = clockwise turn on screen = right turn in forward frame!
    const direction: CornerDirection =
      reversed && Math.abs(signedTurn) < absTurn * 0.65
        ? 'chicane'
        : signedTurn >= 0
          ? 'right'
          : 'left';
    // Net heading change only (0-180°): cumulative absolute steps across a
    // complex exceed 360° (bundled data had 432°) and are not a bend angle.
    // The UI no longer displays this value; it is kept sane for future use.
    const turnAngleDeg = Math.round((Math.abs(wrapAngle(signedTurn)) * 180) / Math.PI);

    // Compute unit normal perpendicular to local track tangent, oriented outward from track centroid
    const prevT = trackPts[(center.trackIdx - 2 + trackPts.length) % trackPts.length];
    const nextT = trackPts[(center.trackIdx + 2) % trackPts.length];
    const tx = nextT.x - prevT.x;
    const ty = nextT.y - prevT.y;
    const tLen = Math.hypot(tx, ty) || 1;
    let nx = -ty / tLen;
    let ny = tx / tLen;
    // Pick sign that points away from centroid
    const toCentX = center.x - centroid.x;
    const toCentY = center.y - centroid.y;
    if (nx * toCentX + ny * toCentY < 0) {
      nx = -nx;
      ny = -ny;
    }

    const startP = Math.max(0, Math.round((winIndices[0] / Math.max(1, N - 1)) * (trackProfile.length - 1)));
    const endP = Math.min(
      trackProfile.length - 1,
      Math.round((winIndices[winIndices.length - 1] / Math.max(1, N - 1)) * (trackProfile.length - 1)),
    );

    const speedDrop = Math.max(0, Math.round(entrySpeed - minSpeedKmh));

    return {
      number: cIdx + 1,
      lapPct: center.pct,
      x: center.x,
      y: center.y,
      nx: Math.round(nx * 1000) / 1000,
      ny: Math.round(ny * 1000) / 1000,
      avgSpeedKmh,
      minSpeedKmh,
      entrySpeedKmh: Math.round(entrySpeed),
      gear: minGear,
      gearLabel,
      apexThrottlePct,
      peakBrakePct,
      turnAngleDeg,
      direction,
      speedTier: classifyCornerSpeed(avgSpeedKmh),
      brakingDemand: classifyBraking(speedDrop, peakBrakePct),
      profileRange: [startP, endP],
    };
  });

  if (corners.length === 0) return null;

  const topSpeedKmh = Math.round(Math.max(...enriched.map((s) => s.speed)));
  const lowestApexSpeedKmh = Math.round(Math.min(...corners.map((c) => c.minSpeedKmh)));
  const avgCornerSpeedKmh = Math.round(
    corners.reduce((acc, c) => acc + c.avgSpeedKmh, 0) / corners.length,
  );
  const gearFreq = new Map<number, number>();
  for (const c of corners) {
    gearFreq.set(c.gear, (gearFreq.get(c.gear) ?? 0) + 1);
  }
  const dominantCornerGear =
    [...gearFreq.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 3;

  return {
    circuitId: input.circuitId,
    circuitSlug: input.circuitSlug,
    season: input.season,
    sessionKey: input.sessionKey,
    sessionName: input.sessionName,
    driverNumber: input.driverNumber,
    driverCode: input.driverCode,
    driverName: input.driverName,
    teamName: input.teamName,
    lapNumber: input.lapNumber,
    lapDurationSec: Math.round(input.lapDurationSec * 1000) / 1000,
    alignmentRmsePx: aligned.rmsePx,
    startFinish: {
      x: sfSample.x,
      y: sfSample.y,
      angleRad: Math.round(sfAngleRad * 1000) / 1000,
    },
    summary: {
      topSpeedKmh,
      lowestApexSpeedKmh,
      avgCornerSpeedKmh,
      dominantCornerGear,
      slowCorners: corners.filter((c) => c.speedTier === 'slow').length,
      mediumCorners: corners.filter((c) => c.speedTier === 'medium').length,
      fastCorners: corners.filter((c) => c.speedTier === 'fast' || c.speedTier === 'very_fast').length,
      heavyBrakingZones: corners.filter((c) => c.brakingDemand === 'heavy').length,
    },
    trackProfile,
    corners,
  };
}
