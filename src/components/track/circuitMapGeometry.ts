import type {
  BrakingDemand,
  CornerSpeedTier,
  MeasuredCornerTelemetry,
} from '../../lib/cornerTelemetry.ts';

export interface CircuitCorner {
  number: number;
  name: string;
  type: string;
  speed: string;
  gear: string | number;
  notes?: string;
}

export interface CircuitSlide {
  id: string;
  name: string;
  country: string;
  city: string;
  length: number;
  laps: number;
  turns: number;
  lapRecord?: string;
  corners: CircuitCorner[];
}

export type OverlayMode = 'corners' | 'speed' | 'gear' | 'clean';
export type CornerDemandFilter = 'all' | 'slow' | 'medium' | 'fast' | 'heavy_brake';

export interface GeometricBend {
  n: number;
  x: number;
  y: number;
  angle: number;
  rad: number;
}

export interface GeometricLayout {
  corners: GeometricBend[];
  chevrons: Array<{ x: number; y: number; a: number }>;
  origin: { x: number; y: number; a: number };
}

export type View = { s: number; tx: number; ty: number };

export interface ViewBox {
  x: number;
  y: number;
  w: number;
  h: number;
  pad?: number;
}

export interface PlacedLabel {
  corner: MeasuredCornerTelemetry;
  anchorLeftPct: number;
  anchorTopPct: number;
  labelLeftPct: number;
  labelTopPct: number;
  labelSvgX: number;
  labelSvgY: number;
  visible: boolean;
}

export const SAMPLES = 1080;
export const MAX_ZOOM = 10;
export const MIN_ZOOM = 1;
export const RAD = 180 / Math.PI;

export const DEMAND_LABEL: Record<BrakingDemand, string> = {
  heavy: 'Heavy braking',
  medium: 'Trail braking',
  light: 'Light brush',
  flat: 'Flat / lift',
};

export const TIER_LABEL: Record<CornerSpeedTier, string> = {
  slow: 'Slow',
  medium: 'Medium',
  fast: 'Fast',
  very_fast: 'Very fast',
};

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export const wrapAngle = (d: number): number => {
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
};

/**
 * Net change of direction between entry and exit headings, in radians
 * (0..π, i.e. 0-180°). Cumulative absolute heading steps across a bend
 * complex can exceed 360° and must never be shown as a bend angle.
 */
export function netBendAngleRad(entryHeading: number, exitHeading: number): number {
  return Math.abs(wrapAngle(exitHeading - entryHeading));
}

export function sharpLabel(rad: number): string {
  if (rad >= 2.62) return 'Hairpin';
  if (rad >= 1.66) return 'Tight';
  if (rad >= 0.96) return 'Medium';
  return 'Fast kink';
}

export function matchesFilter(c: MeasuredCornerTelemetry, filter: CornerDemandFilter): boolean {
  switch (filter) {
    case 'slow':
      return c.speedTier === 'slow';
    case 'medium':
      return c.speedTier === 'medium';
    case 'fast':
      return c.speedTier === 'fast' || c.speedTier === 'very_fast';
    case 'heavy_brake':
      return c.brakingDemand === 'heavy';
    default:
      return true;
  }
}

/**
 * Places corner telemetry chips without overlapping each other in viewport space.
 * Tests radial & cardinal offsets around each apex dot and hides crowded non-selected
 * chips only when zoomed out so labels stay legible.
 */
export function placeCornerLabels(
  corners: MeasuredCornerTelemetry[],
  vb: { x: number; y: number; w: number; h: number },
  view: View,
  stageWidth: number,
  stageHeight: number,
  activeCorner: number | null,
  hoverCorner: number | null,
  filter: CornerDemandFilter,
  compactMode: boolean,
): PlacedLabel[] {
  const wPx = Math.max(360, stageWidth || 960);
  const hPx = Math.max(220, stageHeight || 540);
  const chipW = compactMode ? 52 : wPx < 560 ? 64 : 96;
  const chipH = 22;
  const pad = 5;

  const toScreen = (svgX: number, svgY: number) => {
    const qx = view.tx + svgX * view.s;
    const qy = view.ty + svgY * view.s;
    const fx = (qx - vb.x) / vb.w;
    const fy = (qy - vb.y) / vb.h;
    return {
      fx: fx * 100,
      fy: fy * 100,
      px: fx * wPx,
      py: fy * hPx,
    };
  };

  // Prioritize active/hovered, then matching-filter, then heavier speed-drop / slower corners
  const sorted = [...corners].sort((a, b) => {
    const aSel = a.number === activeCorner || a.number === hoverCorner ? 1 : 0;
    const bSel = b.number === activeCorner || b.number === hoverCorner ? 1 : 0;
    if (aSel !== bSel) return bSel - aSel;
    const aFit = matchesFilter(a, filter) ? 1 : 0;
    const bFit = matchesFilter(b, filter) ? 1 : 0;
    if (aFit !== bFit) return bFit - aFit;
    return a.avgSpeedKmh - b.avgSpeedKmh;
  });

  const placedBoxes: Array<{ x0: number; y0: number; x1: number; y1: number }> = [];
  // Reserve bottom chrome (zoom controls right, telemetry HUD left) so
  // badges never sit under either on narrow/mobile stages.
  placedBoxes.push({ x0: wPx - 76, y0: hPx - 180, x1: wPx, y1: hPx });
  placedBoxes.push({ x0: 0, y0: hPx - 92, x1: Math.min(wPx * 0.72, 430), y1: hPx });

  const results = new Map<number, PlacedLabel>();

  for (const c of sorted) {
    const anchor = toScreen(c.x, c.y);
    const inView = anchor.px >= -10 && anchor.px <= wPx + 10 && anchor.py >= -10 && anchor.py <= hPx + 10;

    if (!inView || !matchesFilter(c, filter)) {
      results.set(c.number, {
        corner: c,
        anchorLeftPct: anchor.fx,
        anchorTopPct: anchor.fy,
        labelLeftPct: anchor.fx,
        labelTopPct: anchor.fy,
        labelSvgX: c.x,
        labelSvgY: c.y,
        visible: false,
      });
      continue;
    }

    const nLen = Math.hypot(c.nx, c.ny) || 1;
    const ux = c.nx / nLen;
    const uy = c.ny / nLen;
    const tx = -uy;
    const ty = ux;

    const candidateOffsets: Array<[number, number]> = [
      [ux * 34, uy * 28],
      [ux * 52, uy * 44],
      [-ux * 36, -uy * 30],
      [ux * 26 + tx * 34, uy * 24 + ty * 28],
      [ux * 26 - tx * 34, uy * 24 - ty * 28],
      [0, -30],
      [0, 30],
      [58, 0],
      [-58, 0],
      [ux * 70, uy * 58],
    ];

    let chosen: { cx: number; cy: number } | null = null;
    for (const [ox, oy] of candidateOffsets) {
      const cx = clamp(anchor.px + ox, chipW / 2 + 8, wPx - chipW / 2 - 8);
      const cy = clamp(anchor.py + oy, chipH / 2 + 8, hPx - chipH / 2 - 8);
      const box = {
        x0: cx - chipW / 2 - pad,
        y0: cy - chipH / 2 - pad,
        x1: cx + chipW / 2 + pad,
        y1: cy + chipH / 2 + pad,
      };
      const collides = placedBoxes.some(
        (b) => !(box.x1 < b.x0 || box.x0 > b.x1 || box.y1 < b.y0 || box.y0 > b.y1),
      );
      if (!collides) {
        placedBoxes.push(box);
        chosen = { cx, cy };
        break;
      }
    }

    const isSelected = c.number === activeCorner || c.number === hoverCorner;
    if (!chosen && isSelected) {
      chosen = {
        cx: clamp(anchor.px + ux * 36, chipW / 2 + 8, wPx - chipW / 2 - 8),
        cy: clamp(anchor.py + uy * 30, chipH / 2 + 8, hPx - chipH / 2 - 8),
      };
    }

    if (!chosen) {
      results.set(c.number, {
        corner: c,
        anchorLeftPct: anchor.fx,
        anchorTopPct: anchor.fy,
        labelLeftPct: anchor.fx,
        labelTopPct: anchor.fy,
        labelSvgX: c.x,
        labelSvgY: c.y,
        visible: false,
      });
      continue;
    }

    // Back-project chosen screen position into SVG coordinate space for the leader line
    const qx = (chosen.cx / wPx) * vb.w + vb.x;
    const qy = (chosen.cy / hPx) * vb.h + vb.y;
    const svgX = (qx - view.tx) / view.s;
    const svgY = (qy - view.ty) / view.s;

    results.set(c.number, {
      corner: c,
      anchorLeftPct: anchor.fx,
      anchorTopPct: anchor.fy,
      labelLeftPct: (chosen.cx / wPx) * 100,
      labelTopPct: (chosen.cy / hPx) * 100,
      labelSvgX: svgX,
      labelSvgY: svgY,
      visible: true,
    });
  }

  return corners.map((c) => results.get(c.number)!);
}

/** Measures geometric fallback bends & direction chevrons from an SVG path element. */
export function computeGeometricLayout(el: SVGPathElement): GeometricLayout | null {
  const len = el.getTotalLength();
  if (!Number.isFinite(len) || len <= 0) return null;

  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i <= SAMPLES; i++) {
    const p = el.getPointAtLength(Math.min(len, (len * i) / SAMPLES));
    pts.push({ x: p.x, y: p.y });
  }

  const heads: number[] = [];
  for (let i = 0; i < SAMPLES; i++) {
    heads.push(Math.atan2(pts[i + 1].y - pts[i].y, pts[i + 1].x - pts[i].x));
  }

  const segLen = (i: number) => Math.max(1e-6, Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y));
  const turn = new Array<number>(SAMPLES).fill(0);
  for (let i = 0; i < SAMPLES - 1; i++) {
    turn[i] = Math.abs(wrapAngle(heads[i + 1] - heads[i])) / segLen(i);
  }

  const W = 8;
  const sm = new Array<number>(SAMPLES).fill(0);
  for (let i = 0; i < SAMPLES; i++) {
    const win: number[] = [];
    for (let j = Math.max(0, i - W); j <= Math.min(SAMPLES - 1, i + W); j++) win.push(turn[j]);
    win.sort((a, b) => a - b);
    sm[i] = win[win.length >> 1];
  }

  const meanTurn = (2 * Math.PI) / len;
  const TH = Math.max(1.6 * meanTurn, 1e-6);

  interface Cluster {
    s: number;
    e: number;
    peak: number;
    angle: number;
  }
  const clusters: Cluster[] = [];
  let i = 0;
  while (i < SAMPLES) {
    if (sm[i] > TH) {
      let e = i;
      while (e + 1 < SAMPLES && sm[e + 1] > TH) e++;
      let angle = 0;
      for (let k = i; k <= Math.min(e, SAMPLES - 2); k++) angle += Math.abs(wrapAngle(heads[k + 1] - heads[k]));
      if (angle >= 0.04) clusters.push({ s: i, e, peak: i, angle });
      i = e + 1;
    } else {
      i++;
    }
  }

  const merged: Cluster[] = [];
  for (const c of clusters) {
    const last = merged[merged.length - 1];
    if (last && (c.s - last.e) * (len / SAMPLES) < 0.008 * len) {
      last.e = c.e;
      last.angle += c.angle;
    } else {
      merged.push({ ...c });
    }
  }
  for (const c of merged) {
    let best = sm[c.s];
    c.peak = c.s;
    for (let k = c.s; k <= Math.min(c.e, SAMPLES - 1); k++) {
      if (sm[k] > best) {
        best = sm[k];
        c.peak = k;
      }
    }
  }

  const corners: GeometricBend[] = merged.map((c, idx) => {
    // Net change of direction between entry and exit headings (0..π).
    // Summing absolute heading steps across a merged complex (esses,
    // chicanes) produced impossible labels such as "377°"; the net
    // heading change is the true bend angle a driver experiences.
    const entryHead = heads[clamp(c.s, 0, heads.length - 1)] ?? 0;
    const exitHead = heads[clamp(c.e, 0, heads.length - 1)] ?? entryHead;
    return {
      n: idx + 1,
      x: pts[Math.min(c.peak, pts.length - 1)].x,
      y: pts[Math.min(c.peak, pts.length - 1)].y,
      angle: heads[Math.min(c.peak, heads.length - 1)] ?? 0,
      rad: netBendAngleRad(entryHead, exitHead),
    };
  });

  const chevrons = [0.14, 0.4, 0.66, 0.9].map((f) => {
    const idx = clamp(Math.round(f * SAMPLES), 0, SAMPLES - 1);
    return { x: pts[idx].x, y: pts[idx].y, a: heads[idx] };
  });

  return {
    corners,
    chevrons,
    origin: { x: pts[0].x, y: pts[0].y, a: heads[0] ?? 0 },
  };
}

/** A contiguous run of profile samples where the brake was applied. */
export interface BrakingSegment {
  start: number;
  end: number;
  peakBrakePct: number;
}

/**
 * Braking zones derived from the OpenF1 brake trace stored in the repo —
 * never estimated from corner shape. Samples with brake applied at full
 * throttle are discarded: they are a known corruption pattern in the
 * bundled profile (e.g. Suzuka's frozen 189 km/h tail), not trail braking.
 */
export function brakingSegments(
  profile: Array<{ brake: number; throttle: number }>,
): BrakingSegment[] {
  const braking = (i: number) => profile[i].brake > 0 && profile[i].throttle <= 20;
  const segments: BrakingSegment[] = [];
  let i = 0;
  while (i < profile.length) {
    if (!braking(i)) {
      i += 1;
      continue;
    }
    let end = i;
    let peak = profile[i].brake;
    // Allow a single non-braking sample inside a zone (trace dropout).
    while (end + 1 < profile.length && (braking(end + 1) || (end + 2 < profile.length && braking(end + 2)))) {
      end += 1;
      if (braking(end)) peak = Math.max(peak, profile[end].brake);
    }
    segments.push({ start: i, end, peakBrakePct: peak });
    i = end + 1;
  }
  return segments;
}

/**
 * Keeps pan/zoom from losing the circuit off-stage: zoom is clamped and the
 * viewBox centre must stay within the (expanded) stage. Pure for testing.
 */
export function clampView(view: View, vb: ViewBox): View {
  const s = clamp(view.s, MIN_ZOOM, MAX_ZOOM);
  const cx = vb.x + vb.w / 2;
  const cy = vb.y + vb.h / 2;
  // Where the stage centre currently sits in track coordinates.
  const centreX = (cx - view.tx) / s;
  const centreY = (cy - view.ty) / s;
  const clampedX = clamp(centreX, vb.x - vb.w * 0.35, vb.x + vb.w * 1.35);
  const clampedY = clamp(centreY, vb.y - vb.h * 0.35, vb.y + vb.h * 1.35);
  return { s, tx: cx - clampedX * s, ty: cy - clampedY * s };
}

/**
 * Initial viewBox for an outline: its bounding box plus uniform padding, so
 * the whole circuit is inside the stage at zoom 1 for every outline.
 * Long/thin circuits (Jeddah's bbox is ~129x610 units) would otherwise make
 * the stage several times taller than the viewport and only the top slice
 * would be visible; the component caps the rendered stage height and lets
 * the SVG letterbox (preserveAspectRatio="xMidYMid meet"), so the full
 * circuit stays visible and zoom/pan reveals detail. Pure for testing.
 */
export function fitViewBox(
  bbox: [number, number, number, number],
  w: number,
  h: number,
): ViewBox & { pad: number } {
  const [x0, y0, x1, y1] = bbox;
  const pad = 0.085 * Math.max(w, h);
  return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2, pad };
}

/** CSS cap for the rendered map stage height (see fitViewBox). */
export const MAP_STAGE_MAX_HEIGHT = 'min(82vh, 780px)';

/**
 * Documented corner name for a measured telemetry zone. Only attached when
 * the measured-zone count equals the official turn count; otherwise the
 * sequential measured numbering does not correspond to official turn
 * numbers and attaching a name would mislabel the corner.
 */
export function documentedCornerName(
  documented: CircuitCorner[],
  measuredNumber: number,
  measuredCount: number,
  officialTurns: number,
): string | null {
  if (measuredCount !== officialTurns) return null;
  const match = documented.find((c) => c.number === measuredNumber);
  if (!match || /^turn \d+$/i.test(match.name.trim())) return null;
  return match.name;
}

export type SchematicLayerState = 'yes' | 'derived' | 'unavailable';

export interface SchematicCoverage {
  outline: SchematicLayerState;
  corners: SchematicLayerState;
  sectors: SchematicLayerState;
  drs: SchematicLayerState;
  braking: SchematicLayerState;
}

/**
 * What the schematic can honestly draw from repo data. Sector boundaries
 * and DRS zones are derived from OpenF1 traces where a usable session
 * exists (see src/lib/trackZones.ts); where it does not, they are reported
 * unavailable rather than approximated as lap thirds / guessed straights.
 */
export function schematicCoverage(input: {
  hasOutline: boolean;
  measuredCorners: number;
  brakingZoneCount: number;
  hasSectors?: boolean;
  drsZoneCount?: number;
}): SchematicCoverage {
  return {
    outline: input.hasOutline ? 'yes' : 'unavailable',
    corners: input.measuredCorners > 0 ? 'derived' : input.hasOutline ? 'derived' : 'unavailable',
    sectors: input.hasSectors ? 'derived' : 'unavailable',
    drs: (input.drsZoneCount ?? 0) > 0 ? 'derived' : 'unavailable',
    braking: input.brakingZoneCount > 0 ? 'derived' : 'unavailable',
  };
}
