import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { getTrackPath, type TrackPath } from '@/lib/trackPaths';
import { isReducedMotionActive, subscribeReducedMotion } from '@/lib/motionPrefs';
import {
  GEAR_COLORS,
  gearToColor,
  speedTierColor,
  speedToHeatColor,
  type BrakingDemand,
  type CircuitCornerTelemetryDataset,
  type CornerSpeedTier,
  type MeasuredCornerTelemetry,
  type TrackTelemetrySample,
} from '@/lib/cornerTelemetry';

/**
 * Interactive circuit viewer built on the verified traced layouts in
 * /public/data/track-paths.json and aligned 2026 Qualifying corner telemetry.
 */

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
  corners: CircuitCorner[];
}

export type OverlayMode = 'corners' | 'speed' | 'gear' | 'clean';
export type CornerDemandFilter = 'all' | 'slow' | 'medium' | 'fast' | 'heavy_brake';

interface GeometricBend {
  n: number;
  x: number;
  y: number;
  angle: number;
  rad: number;
}

interface GeometricLayout {
  corners: GeometricBend[];
  chevrons: Array<{ x: number; y: number; a: number }>;
  origin: { x: number; y: number; a: number };
}

export interface CircuitInteractiveMapProps {
  circuit: CircuitSlide;
  className?: string;
  badge?: React.ReactNode;
  telemetry?: CircuitCornerTelemetryDataset | null;
  overlayMode?: OverlayMode;
  onOverlayModeChange?: (mode: OverlayMode) => void;
  cornerFilter?: CornerDemandFilter;
  onCornerFilterChange?: (filter: CornerDemandFilter) => void;
  toolbarExtra?: React.ReactNode;
  /** Number of the selected corner marker, or null. */
  activeCorner?: number | null;
  onActiveCornerChange?: (n: number | null) => void;
  /** Reports the numbers of corners shown on the map. */
  onMeasuredCorners?: (nums: number[]) => void;
  /** Rendered when the circuit has no traced layout in local data. */
  fallback?: React.ReactNode;
}

const SAMPLES = 1080;
const MAX_ZOOM = 10;
const MIN_ZOOM = 1;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const wrapAngle = (d: number) => {
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
};

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => isReducedMotionActive());
  useEffect(() => {
    setReduced(isReducedMotionActive());
    return subscribeReducedMotion(setReduced);
  }, []);
  return reduced;
}

type View = { s: number; tx: number; ty: number };

const DEMAND_LABEL: Record<BrakingDemand, string> = {
  heavy: 'Heavy braking',
  medium: 'Trail braking',
  light: 'Light brush',
  flat: 'Flat / lift',
};

const TIER_LABEL: Record<CornerSpeedTier, string> = {
  slow: 'Slow',
  medium: 'Medium',
  fast: 'Fast',
  very_fast: 'Very fast',
};

function matchesFilter(c: MeasuredCornerTelemetry, filter: CornerDemandFilter): boolean {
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

interface PlacedLabel {
  corner: MeasuredCornerTelemetry;
  anchorLeftPct: number;
  anchorTopPct: number;
  labelLeftPct: number;
  labelTopPct: number;
  labelSvgX: number;
  labelSvgY: number;
  visible: boolean;
}

/**
 * Places corner telemetry chips without overlapping each other in viewport space.
 * Tests radial & cardinal offsets around each apex dot and hides crowded non-selected
 * chips only when zoomed out so labels stay legible.
 */
function placeCornerLabels(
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
  const chipW = compactMode ? 52 : 96;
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
  // Reserve top-left and bottom-right chrome rectangles so badges avoid controls
  placedBoxes.push({ x0: wPx - 76, y0: hPx - 180, x1: wPx, y1: hPx });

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

export function CircuitInteractiveMap({
  circuit,
  className,
  badge,
  telemetry = null,
  overlayMode = 'corners',
  onOverlayModeChange,
  cornerFilter = 'all',
  onCornerFilterChange,
  toolbarExtra,
  activeCorner = null,
  onActiveCornerChange,
  onMeasuredCorners,
  fallback,
}: CircuitInteractiveMapProps) {
  const [track, setTrack] = useState<TrackPath | null>(null);
  const [ready, setReady] = useState(false);
  const [layout, setLayout] = useState<GeometricLayout | null>(null);
  const [view, setView] = useState<View>({ s: 1, tx: 0, ty: 0 });
  const [hoverCorner, setHoverCorner] = useState<number | null>(null);
  const [probeSample, setProbeSample] = useState<TrackTelemetrySample | null>(null);
  const [dragging, setDragging] = useState(false);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 960, h: 540 });

  const stageWrapRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const lineRef = useRef<SVGPathElement | null>(null);
  const viewRef = useRef(view);
  const rafRef = useRef<number | null>(null);
  const dragRef = useRef({ id: -1, moved: 0, captured: false });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const reduced = usePrefersReducedMotion();

  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  // Keep stage dimensions updated for collision-free badge projection
  useEffect(() => {
    const el = stageWrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r && r.width > 0 && r.height > 0) {
        setStageSize({ w: r.width, h: r.height });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [track]);

  const onMeasuredRef = useRef(onMeasuredCorners);
  onMeasuredRef.current = onMeasuredCorners;
  const onActiveRef = useRef(onActiveCornerChange);
  onActiveRef.current = onActiveCornerChange;

  /* Geometry scale unit (tracks come from ~1920px-wide source maps). */
  const K = useMemo(() => {
    if (!track) return 1;
    return Math.max(track.w, track.h) / 1920;
  }, [track]);

  const vb = useMemo(() => {
    if (!track) return null;
    const [x0, y0, x1, y1] = track.bbox;
    const maxDim = Math.max(track.w, track.h);
    const pad = 0.085 * maxDim;
    return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2, pad };
  }, [track]);

  const bbDiag = useMemo(
    () => (track ? Math.hypot(track.bbox[2] - track.bbox[0], track.bbox[3] - track.bbox[1]) : 1),
    [track],
  );

  /* Resolve the traced layout for this circuit */
  useEffect(() => {
    let cancelled = false;
    setTrack(null);
    setReady(false);
    setLayout(null);
    setHoverCorner(null);
    setProbeSample(null);
    setView({ s: 1, tx: 0, ty: 0 });
    getTrackPath(circuit.name).then((t) => {
      if (cancelled) return;
      setTrack(t);
      setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [circuit.name]);

  /* Clear corner selection when the circuit changes. */
  useEffect(() => {
    onActiveRef.current?.(null);
  }, [circuit.id]);

  /* Report corner numbers (preferring verified telemetry corners when available). */
  useEffect(() => {
    if (telemetry?.corners.length) {
      onMeasuredRef.current?.(telemetry.corners.map((c) => c.number));
      return;
    }
    if (layout) {
      onMeasuredRef.current?.(layout.corners.map((c) => c.n));
    }
  }, [telemetry, layout]);

  /* Geometric fallback measurement (chevrons + curvature bends when telemetry is absent) */
  useEffect(() => {
    if (!track) return;
    const el = lineRef.current;
    if (!el) return;

    const len = el.getTotalLength();
    if (!Number.isFinite(len) || len <= 0) return;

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

    interface Cluster { s: number; e: number; peak: number; angle: number }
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

    const corners: GeometricBend[] = merged.map((c, idx) => ({
      n: idx + 1,
      x: pts[Math.min(c.peak, pts.length - 1)].x,
      y: pts[Math.min(c.peak, pts.length - 1)].y,
      angle: heads[Math.min(c.peak, heads.length - 1)] ?? 0,
      rad: c.angle,
    }));

    const chevrons = [0.14, 0.4, 0.66, 0.9].map((f) => {
      const idx = clamp(Math.round(f * SAMPLES), 0, SAMPLES - 1);
      return { x: pts[idx].x, y: pts[idx].y, a: heads[idx] };
    });

    setLayout({
      corners,
      chevrons,
      origin: { x: pts[0].x, y: pts[0].y, a: heads[0] ?? 0 },
    });
  }, [track]);

  /* Zoom / pan */
  const stopRaf = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const zoomTo = useCallback(
    (target: View, animate = false) => {
      const t = { s: clamp(target.s, MIN_ZOOM, MAX_ZOOM), tx: target.tx, ty: target.ty };
      stopRaf();
      if (!animate || reduced) {
        setView(t);
        return;
      }
      const from = viewRef.current;
      const start = performance.now();
      const dur = 170;
      const step = (now: number) => {
        const k = clamp((now - start) / dur, 0, 1);
        const e = 1 - Math.pow(1 - k, 3);
        setView({
          s: from.s + (t.s - from.s) * e,
          tx: from.tx + (t.tx - from.tx) * e,
          ty: from.ty + (t.ty - from.ty) * e,
        });
        if (k < 1) rafRef.current = requestAnimationFrame(step);
        else rafRef.current = null;
      };
      rafRef.current = requestAnimationFrame(step);
    },
    [reduced, stopRaf],
  );

  const toUser = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const svg = svgRef.current;
    const m = svg?.getScreenCTM();
    if (!svg || !m) return null;
    const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  };

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || !track) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      stopRaf();
      const u = toUser(e.clientX, e.clientY);
      if (!u) return;
      const multiplier = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 300 : 1;
      const factor = Math.exp(-e.deltaY * multiplier * 0.0013);
      setView((v) => {
        const s = clamp(v.s * factor, MIN_ZOOM, MAX_ZOOM);
        const k = s / v.s;
        return { s, tx: u.x - (u.x - v.tx) * k, ty: u.y - (u.y - v.ty) * k };
      });
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [track, stopRaf]);

  const panByClient = (dxC: number, dyC: number) => {
    const svg = svgRef.current;
    const rect = svg?.getBoundingClientRect();
    if (!svg || !rect || !vb) return;
    const ux = vb.w / rect.width;
    const uy = vb.h / rect.height;
    setView((v) => ({ ...v, tx: v.tx + dxC * ux, ty: v.ty + dyC * uy }));
  };

  const updateTrackProbe = useCallback(
    (clientX: number, clientY: number) => {
      if (!telemetry || overlayMode === 'clean' || dragRef.current.captured) {
        setProbeSample(null);
        return;
      }
      const u = toUser(clientX, clientY);
      if (!u) return;
      const v = viewRef.current;
      const trackX = (u.x - v.tx) / v.s;
      const trackY = (u.y - v.ty) / v.s;
      const hitThreshold = (38 * K) / v.s;
      let best: TrackTelemetrySample | null = null;
      let bestDist = hitThreshold;
      for (const pt of telemetry.trackProfile) {
        const d = Math.hypot(pt.x - trackX, pt.y - trackY);
        if (d < bestDist) {
          bestDist = d;
          best = pt;
        }
      }
      setProbeSample(best);
    },
    [telemetry, overlayMode, K],
  );

  const onPointerDown = (e: React.PointerEvent) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    stopRaf();
    if (pointers.current.size === 1) {
      dragRef.current = { id: e.pointerId, moved: 0, captured: false };
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const pm = pointers.current;
    if (!pm.has(e.pointerId)) {
      updateTrackProbe(e.clientX, e.clientY);
      return;
    }
    const prev = new Map(pm);
    pm.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pm.size === 1) {
      const from = prev.get(e.pointerId);
      if (!from || dragRef.current.id !== e.pointerId) return;
      const dx = e.clientX - from.x;
      const dy = e.clientY - from.y;
      dragRef.current.moved += Math.hypot(dx, dy);
      if (!dragRef.current.captured && dragRef.current.moved > 5) {
        svgRef.current?.setPointerCapture?.(e.pointerId);
        dragRef.current.captured = true;
        setDragging(true);
      }
      if (dragRef.current.captured) {
        panByClient(dx, dy);
        setHoverCorner(null);
        setProbeSample(null);
      }
    } else if (pm.size === 2) {
      const ids = [...pm.keys()];
      const a0 = prev.get(ids[0]);
      const b0 = prev.get(ids[1]);
      const a1 = pm.get(ids[0])!;
      const b1 = pm.get(ids[1])!;
      if (!a0 || !b0) return;
      const d0 = Math.hypot(b0.x - a0.x, b0.y - a0.y);
      const d1 = Math.hypot(b1.x - a1.x, b1.y - a1.y);
      if (d0 > 24 && d1 > 24) {
        const f = d1 / d0;
        const mid = { x: (a1.x + b1.x) / 2, y: (a1.y + b1.y) / 2 };
        const u = toUser(mid.x, mid.y);
        if (!u) return;
        setView((v) => {
          const s = clamp(v.s * f, MIN_ZOOM, MAX_ZOOM);
          const k = s / v.s;
          return { s, tx: u.x - (u.x - v.tx) * k, ty: u.y - (u.y - v.ty) * k };
        });
        setHoverCorner(null);
      }
    }
  };

  const endPointer = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) setDragging(false);
  };

  const buttonZoom = (factor: number) => {
    if (!vb) return;
    zoomTo(
      (() => {
        const v = viewRef.current;
        const s = clamp(v.s * factor, MIN_ZOOM, MAX_ZOOM);
        const k = s / v.s;
        const cx = vb.x + vb.w / 2;
        const cy = vb.y + vb.h / 2;
        return { s, tx: cx - (cx - v.tx) * k, ty: cy - (cy - v.ty) * k };
      })(),
      true,
    );
  };

  const resetView = useCallback(() => zoomTo({ s: 1, tx: 0, ty: 0 }, true), [zoomTo]);

  const onSvgClick = () => {
    if (dragRef.current.moved > 6) return;
    onActiveRef.current?.(null);
  };

  const onSvgDoubleClick = (e: React.MouseEvent) => {
    if (dragRef.current.moved > 6) return;
    const u = toUser(e.clientX, e.clientY);
    if (!u) return;
    const v = viewRef.current;
    const s = clamp(v.s * 1.7, MIN_ZOOM, MAX_ZOOM);
    const k = s / v.s;
    zoomTo({ s, tx: u.x - (u.x - v.tx) * k, ty: u.y - (u.y - v.ty) * k });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      onActiveRef.current?.(null);
    } else if (e.key === '+' || e.key === '=') {
      buttonZoom(1.35);
    } else if (e.key === '-' || e.key === '_') {
      buttonZoom(1 / 1.35);
    } else if (e.key === '0' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      resetView();
    }
  };

  // Compute collision-free labels whenever telemetry, zoom, or viewport size updates
  const placedLabels = useMemo(() => {
    if (!telemetry || !vb || overlayMode === 'clean') return [];
    return placeCornerLabels(
      telemetry.corners,
      vb,
      view,
      stageSize.w,
      stageSize.h,
      activeCorner,
      hoverCorner,
      cornerFilter,
      overlayMode === 'gear',
    );
  }, [telemetry, vb, view, stageSize, activeCorner, hoverCorner, cornerFilter, overlayMode]);

  const inspectedCorner: MeasuredCornerTelemetry | null = useMemo(() => {
    if (!telemetry) return null;
    const targetNum = hoverCorner ?? activeCorner;
    if (targetNum === null) return null;
    return telemetry.corners.find((c) => c.number === targetNum) ?? null;
  }, [telemetry, hoverCorner, activeCorner]);

  const fallbackBend = useMemo(() => {
    if (telemetry || !layout) return null;
    const targetNum = hoverCorner ?? activeCorner;
    if (targetNum === null) return null;
    return layout.corners.find((c) => c.n === targetNum) ?? null;
  }, [telemetry, layout, hoverCorner, activeCorner]);

  if (!track && ready) {
    return <div className={cn('relative', className)}>{fallback}</div>;
  }

  const RAD = 180 / Math.PI;
  const sharpLabel = (rad: number): string => {
    if (rad >= 2.62) return 'Hairpin';
    if (rad >= 1.66) return 'Tight';
    if (rad >= 0.96) return 'Medium';
    return 'Fast kink';
  };

  const markerPct = (x: number, y: number): { left: string; top: string } | null => {
    if (!vb) return null;
    const qx = view.tx + x * view.s;
    const qy = view.ty + y * view.s;
    return {
      left: `${((qx - vb.x) / vb.w) * 100}%`,
      top: `${((qy - vb.y) / vb.h) * 100}%`,
    };
  };

  const sfPoint = telemetry?.startFinish
    ? telemetry.startFinish
    : layout?.origin
      ? { x: layout.origin.x, y: layout.origin.y, angleRad: layout.origin.a }
      : null;

  return (
    <div
      className={cn('relative select-none overflow-hidden', className)}
      onKeyDown={onKeyDown}
      tabIndex={-1}
    >
      {/* Interactive Overlay Controls Bar */}
      {track && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-800/80 bg-[#0d1015]/95 px-3 py-2.5 sm:px-4">
          <div className="flex flex-wrap items-center gap-2">
            {/* Overlay Mode Selector */}
            <div
              role="radiogroup"
              aria-label="Circuit map telemetry overlay mode"
              className="inline-flex items-center gap-0.5 rounded-lg border border-gray-800 bg-[#07090c] p-0.5"
            >
              {(
                [
                  { id: 'corners', label: 'Corners · Speed & Gear' },
                  { id: 'speed', label: 'Speed Heatmap' },
                  { id: 'gear', label: 'Gear Map' },
                  { id: 'clean', label: 'Clean Layout' },
                ] as const
              ).map((opt) => {
                const active = overlayMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => onOverlayModeChange?.(opt.id)}
                    className={cn(
                      'whitespace-nowrap shrink-0 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red',
                      active
                        ? 'bg-f1-red text-white shadow-sm'
                        : 'text-gray-400 hover:text-white',
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* Demand Filter Chips */}
            {telemetry && overlayMode !== 'clean' && (
              <div
                role="radiogroup"
                aria-label="Filter corners by technical demand"
                className="inline-flex items-center gap-0.5 rounded-lg border border-gray-800 bg-[#07090c] p-0.5"
              >
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'slow', label: 'Slow (<115)' },
                    { id: 'medium', label: 'Medium' },
                    { id: 'fast', label: 'Fast (175+)' },
                    { id: 'heavy_brake', label: 'Heavy Brake' },
                  ] as const
                ).map((flt) => {
                  const active = cornerFilter === flt.id;
                  return (
                    <button
                      key={flt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => onCornerFilterChange?.(flt.id)}
                      className={cn(
                        'whitespace-nowrap shrink-0 rounded-md px-2 py-1.5 text-[11px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red',
                        active
                          ? 'bg-white/15 text-white'
                          : 'text-gray-400 hover:text-gray-200',
                      )}
                    >
                      {flt.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {toolbarExtra && <div className="flex items-center gap-2 shrink-0">{toolbarExtra}</div>}
        </div>
      )}

      {!track && (
        <div className="flex aspect-[16/10] w-full items-center justify-center bg-[#0b0d10]">
          <div className="w-8 h-8 rounded-full border-2 border-f1-red border-t-transparent animate-spin" aria-hidden="true" />
          <span className="sr-only">Preparing circuit geometry…</span>
        </div>
      )}

      {track && vb && (
        <div ref={stageWrapRef} className="relative">
          <svg
            ref={svgRef}
            viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
            style={{ aspectRatio: `${vb.w} / ${vb.h}` }}
            className={cn(
              'tmx-svg block w-full',
              telemetry && overlayMode !== 'clean' && 'cursor-crosshair',
              dragging && 'tmx-drag',
            )}
            role="img"
            tabIndex={0}
            aria-label={`Interactive circuit telemetry map of ${circuit.name}, ${circuit.country}`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endPointer}
            onPointerCancel={endPointer}
            onPointerLeave={(e) => {
              endPointer(e);
              setHoverCorner(null);
              setProbeSample(null);
            }}
            onClick={onSvgClick}
            onDoubleClick={onSvgDoubleClick}
          >
            {/* hidden measuring path */}
            <path ref={lineRef} d={track.d} fill="none" stroke="none" style={{ visibility: 'hidden' }} aria-hidden="true" />

            <g transform={`translate(${view.tx} ${view.ty}) scale(${view.s})`}>
              {/* drop shadow */}
              <path
                d={track.d}
                fill="none"
                stroke="rgba(0,0,0,.55)"
                strokeWidth={26 * K + 9}
                strokeLinejoin="round"
                strokeLinecap="round"
                transform={`translate(${3 * K} ${6 * K})`}
              />
              {/* outer edge / curbs */}
              <path
                d={track.d}
                fill="none"
                stroke="rgba(235,238,245,.18)"
                strokeWidth={25 * K}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {/* asphalt base */}
              <path
                d={track.d}
                fill="none"
                stroke="#121419"
                strokeWidth={18 * K}
                strokeLinejoin="round"
                strokeLinecap="round"
              />

              {/* Continuous telemetry heatmap or gear ribbon */}
              {telemetry &&
                (overlayMode === 'speed' || overlayMode === 'gear') &&
                telemetry.trackProfile.length > 2 &&
                telemetry.trackProfile.map((pt, idx) => {
                  if (idx === 0) return null;
                  const prev = telemetry.trackProfile[idx - 1];
                  // Skip wrap jump if gap is very large
                  if (Math.hypot(pt.x - prev.x, pt.y - prev.y) > bbDiag * 0.25) return null;
                  const stroke =
                    overlayMode === 'speed'
                      ? speedToHeatColor(
                          (pt.speedKmh + prev.speedKmh) / 2,
                          telemetry.summary.lowestApexSpeedKmh,
                          telemetry.summary.topSpeedKmh,
                        )
                      : gearToColor(pt.gear);
                  return (
                    <line
                      key={idx}
                      x1={prev.x}
                      y1={prev.y}
                      x2={pt.x}
                      y2={pt.y}
                      stroke={stroke}
                      strokeWidth={10.5 * K}
                      strokeLinecap="round"
                      strokeOpacity={0.92}
                    />
                  );
                })}

              {/* Centre sheen in Corners or Clean mode */}
              {(!telemetry || overlayMode === 'corners' || overlayMode === 'clean') && (
                <path
                  d={track.d}
                  fill="none"
                  stroke="rgba(255,255,255,.06)"
                  strokeWidth={6 * K}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              )}

              {/* Active/Hovered corner braking-to-exit highlight band */}
              {inspectedCorner &&
                overlayMode !== 'clean' &&
                telemetry &&
                telemetry.trackProfile
                  .slice(inspectedCorner.profileRange[0], inspectedCorner.profileRange[1] + 1)
                  .map((pt, idx, arr) => {
                    if (idx === 0) return null;
                    const prev = arr[idx - 1];
                    return (
                      <line
                        key={`hl-${idx}`}
                        x1={prev.x}
                        y1={prev.y}
                        x2={pt.x}
                        y2={pt.y}
                        stroke="#ffffff"
                        strokeWidth={15 * K}
                        strokeLinecap="round"
                        strokeOpacity={0.42}
                      />
                    );
                  })}

              {/* Leader lines connecting collision-free chips back to corner apex dots */}
              {placedLabels
                .filter((pl) => pl.visible)
                .map((pl) => (
                  <line
                    key={`ldr-${pl.corner.number}`}
                    x1={pl.corner.x}
                    y1={pl.corner.y}
                    x2={pl.labelSvgX}
                    y2={pl.labelSvgY}
                    stroke={
                      hoverCorner === pl.corner.number || activeCorner === pl.corner.number
                        ? '#ffffff'
                        : 'rgba(226, 232, 240, 0.34)'
                    }
                    strokeWidth={(hoverCorner === pl.corner.number || activeCorner === pl.corner.number ? 1.8 : 1.1) * K / view.s}
                    strokeDasharray={
                      hoverCorner === pl.corner.number || activeCorner === pl.corner.number
                        ? undefined
                        : `${3 * K / view.s} ${2.5 * K / view.s}`
                    }
                  />
                ))}

              {/* Start / Finish bar */}
              {sfPoint && (
                <g
                  transform={`translate(${sfPoint.x} ${sfPoint.y}) rotate(${((sfPoint.angleRad ?? 0) * 180) / Math.PI}) scale(${1 / view.s})`}
                  pointerEvents="none"
                >
                  <line
                    x1={0}
                    y1={-15 * K}
                    x2={0}
                    y2={15 * K}
                    stroke="#E10600"
                    strokeWidth={3.2 * K}
                    strokeLinecap="round"
                  />
                  <line
                    x1={0}
                    y1={-15 * K}
                    x2={0}
                    y2={15 * K}
                    stroke="#ffffff"
                    strokeWidth={1.5 * K}
                    strokeDasharray={`${3 * K} ${3 * K}`}
                  />
                </g>
              )}

              {/* Direction chevrons */}
              {layout?.chevrons.map((cv, i) => (
                <g
                  key={i}
                  transform={`translate(${cv.x} ${cv.y}) rotate(${(cv.a * 180) / Math.PI}) scale(${(1 / view.s) * (track ? bbDiag / 1080 : 1)})`}
                >
                  <path d="M7 0 L-6 6 L-3 0 L-6 -6 Z" className="tmx-chevron" />
                </g>
              ))}

              {/* Hover track telemetry probe marker */}
              {probeSample && overlayMode !== 'clean' && (
                <g transform={`translate(${probeSample.x} ${probeSample.y}) scale(${1 / view.s})`} pointerEvents="none">
                  <circle r={9 * K} fill="rgba(255,255,255,0.16)" stroke="#ffffff" strokeWidth={2 * K} />
                  <circle r={3.5 * K} fill="#ffffff" />
                </g>
              )}

              {/* Telemetry Corner Nodes (when telemetry loaded and mode != clean) */}
              {telemetry &&
                overlayMode !== 'clean' &&
                telemetry.corners.map((c) => {
                  const active = activeCorner === c.number;
                  const hovered = hoverCorner === c.number;
                  const matching = matchesFilter(c, cornerFilter);
                  const fillColor =
                    overlayMode === 'gear' ? gearToColor(c.gear) : speedTierColor(c.speedTier);
                  const baseRadius = (c.speedTier === 'slow' ? 7.5 : c.speedTier === 'medium' ? 6.8 : 6.2) * K;
                  return (
                    <g
                      key={c.number}
                      className={cn('tmx-corner', active && 'is-active', hovered && 'is-hover')}
                      style={{ opacity: matching ? 1 : 0.22 }}
                      transform={`translate(${c.x} ${c.y}) scale(${1 / view.s})`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (dragRef.current.moved > 6) return;
                        onActiveRef.current?.(active ? null : c.number);
                      }}
                      onMouseEnter={() => setHoverCorner(c.number)}
                      onMouseLeave={() => setHoverCorner((h) => (h === c.number ? null : h))}
                      tabIndex={0}
                      role="button"
                      aria-label={`Corner ${c.number}: average speed ${c.avgSpeedKmh} km/h, gear ${c.gearLabel}, ${DEMAND_LABEL[c.brakingDemand]}`}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onActiveRef.current?.(active ? null : c.number);
                        }
                      }}
                    >
                      {/* larger transparent hit target */}
                      <circle r={14 * K} fill="transparent" />
                      {(active || hovered) && (
                        <circle
                          r={baseRadius + 5 * K}
                          fill="none"
                          stroke="#ffffff"
                          strokeOpacity={0.65}
                          strokeWidth={1.6 * K}
                        />
                      )}
                      <circle
                        r={active || hovered ? baseRadius + 1.5 * K : baseRadius}
                        fill={active ? '#E10600' : fillColor}
                        stroke={active || hovered ? '#ffffff' : '#090b0f'}
                        strokeWidth={(active || hovered ? 2.4 : 1.6) * K}
                      />
                    </g>
                  );
                })}

              {/* Fallback geometric bend markers (only when telemetry is absent and overlayMode !== clean) */}
              {!telemetry &&
                overlayMode !== 'clean' &&
                layout?.corners.map((c) => {
                  const active = activeCorner === c.n;
                  const hovered = hoverCorner === c.n;
                  return (
                    <g
                      key={c.n}
                      className={cn('tmx-corner', active && 'is-active', hovered && 'is-hover')}
                      transform={`translate(${c.x} ${c.y}) scale(${1 / view.s})`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (dragRef.current.moved > 6) return;
                        onActiveRef.current?.(active ? null : c.n);
                      }}
                      onMouseEnter={() => setHoverCorner(c.n)}
                      onMouseLeave={() => setHoverCorner((h) => (h === c.n ? null : h))}
                      tabIndex={0}
                      role="button"
                      aria-label={`${sharpLabel(c.rad)} bend, ${Math.round(c.rad * RAD)} degrees change of direction`}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onActiveRef.current?.(active ? null : c.n);
                        }
                      }}
                    >
                      <circle
                        className="tmx-chipbg"
                        r={(5 + Math.min(6, (c.rad * RAD) / 30)) * K}
                        style={{ strokeWidth: (active || hovered ? 2.4 : 1.3) * K }}
                      />
                    </g>
                  );
                })}
            </g>
          </svg>

          {/* Interactive Collision-Free Corner Speed & Gear Overlay Chips */}
          {telemetry &&
            overlayMode !== 'clean' &&
            placedLabels
              .filter((pl) => pl.visible)
              .map((pl) => {
                const c = pl.corner;
                const active = activeCorner === c.number;
                const hovered = hoverCorner === c.number;
                const accentColor =
                  overlayMode === 'gear' ? gearToColor(c.gear) : speedTierColor(c.speedTier);

                return (
                  <button
                    key={`chip-${c.number}`}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onActiveRef.current?.(active ? null : c.number);
                    }}
                    onMouseEnter={() => setHoverCorner(c.number)}
                    onMouseLeave={() => setHoverCorner((h) => (h === c.number ? null : h))}
                    style={{
                      left: `${pl.labelLeftPct}%`,
                      top: `${pl.labelTopPct}%`,
                    }}
                    className={cn(
                      'tmx-cornerbadge',
                      (active || hovered) && 'is-highlighted',
                      active && 'is-active',
                    )}
                    aria-label={`Select corner ${c.number}: ${c.avgSpeedKmh} km/h average, gear ${c.gearLabel}`}
                  >
                    <span
                      className="tmx-cb-num"
                      style={{
                        backgroundColor: active ? '#E10600' : accentColor,
                        color: '#090b0f',
                      }}
                    >
                      {c.number}
                    </span>
                    {overlayMode !== 'gear' && (
                      <span className="tmx-cb-spd">
                        {c.avgSpeedKmh}
                        <span className="tmx-cb-unit">km/h</span>
                      </span>
                    )}
                    <span className="tmx-cb-gear" style={{ color: overlayMode === 'gear' ? gearToColor(c.gear) : undefined }}>
                      G{c.gearLabel}
                    </span>
                  </button>
                );
              })}

          {/* Fallback tooltip when no telemetry is loaded */}
          {fallbackBend && markerPct(fallbackBend.x, fallbackBend.y) && (
            <div className="tmx-tip" style={markerPct(fallbackBend.x, fallbackBend.y) as React.CSSProperties} aria-hidden="true">
              <p className="tmx-tip-title">{sharpLabel(fallbackBend.rad)} bend</p>
              <p className="tmx-tip-meta">{Math.round(fallbackBend.rad * RAD)}° change of direction (measured)</p>
              <p className="tmx-tip-sub">Telemetry overlay unavailable for this trace</p>
            </div>
          )}

          {/* Badge (champion winner etc.) */}
          {badge && <div className="pointer-events-none absolute left-3 top-3 z-10">{badge}</div>}

          {/* Docked Corner Technical Telemetry HUD (bottom-left) */}
          {telemetry && overlayMode !== 'clean' && (
            <div className="pointer-events-none absolute bottom-3 left-3 z-20 max-w-[calc(100%-5rem)]">
              {inspectedCorner ? (
                <div className="pointer-events-auto rounded-xl border border-white/15 bg-[#090c11]/95 px-3.5 py-2.5 shadow-2xl backdrop-blur-md">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="inline-flex items-center gap-1.5 font-f1 text-xs font-bold text-white">
                      <span
                        className="inline-flex h-5 min-w-[22px] items-center justify-center rounded px-1 text-[11px] font-bold text-[#090b0f]"
                        style={{ backgroundColor: speedTierColor(inspectedCorner.speedTier) }}
                      >
                        C{inspectedCorner.number}
                      </span>
                      <span>
                        {inspectedCorner.direction === 'chicane'
                          ? 'Chicane'
                          : inspectedCorner.direction === 'left'
                            ? 'Left-hander'
                            : 'Right-hander'}
                      </span>
                      <span className="text-gray-500">·</span>
                      <span className="font-mono text-[11px] font-normal text-gray-300 tabular-nums">
                        {inspectedCorner.turnAngleDeg}°
                      </span>
                    </span>

                    <div className="flex items-baseline gap-3 font-mono tabular-nums">
                      <span className="text-sm font-bold text-white">
                        {inspectedCorner.avgSpeedKmh}{' '}
                        <span className="text-[10px] font-normal text-gray-400">km/h avg</span>
                      </span>
                      <span className="text-sm font-bold text-amber-400">
                        G{inspectedCorner.gearLabel}
                      </span>
                    </div>
                  </div>

                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-gray-300 font-mono tabular-nums">
                    <span>
                      Entry <strong className="text-white">{inspectedCorner.entrySpeedKmh}</strong> → Apex{' '}
                      <strong className="text-sky-300">{inspectedCorner.minSpeedKmh} km/h</strong>
                    </span>
                    <span className="text-gray-600">·</span>
                    <span>{DEMAND_LABEL[inspectedCorner.brakingDemand]}</span>
                    <span className="text-gray-600">·</span>
                    <span>Apex thr {inspectedCorner.apexThrottlePct}%</span>
                  </div>

                  {/* Visual 8-gear selector bar */}
                  <div className="mt-2 flex items-center gap-1" aria-hidden="true">
                    {[1, 2, 3, 4, 5, 6, 7, 8].map((g) => {
                      const engaged = g === inspectedCorner.gear;
                      return (
                        <span
                          key={g}
                          className={cn(
                            'inline-flex h-4 w-5 items-center justify-center rounded text-[9px] font-mono font-bold tabular-nums transition-colors',
                            engaged ? 'text-[#090b0f]' : 'bg-white/5 text-gray-500',
                          )}
                          style={engaged ? { backgroundColor: gearToColor(g) } : undefined}
                        >
                          {g}
                        </span>
                      );
                    })}
                    <span className="ml-2 text-[10px] font-sans text-gray-400">
                      {TIER_LABEL[inspectedCorner.speedTier]} corner · {inspectedCorner.lapPct}% lap
                    </span>
                  </div>
                </div>
              ) : probeSample ? (
                <div className="rounded-lg border border-white/15 bg-[#090c11]/90 px-3 py-1.5 font-mono text-xs text-gray-200 tabular-nums backdrop-blur-md">
                  <span className="text-gray-400">Lap {probeSample.pct}%</span>
                  <span className="mx-2 text-gray-600">·</span>
                  <span className="font-bold text-white">{probeSample.speedKmh} km/h</span>
                  <span className="mx-2 text-gray-600">·</span>
                  <span className="font-bold" style={{ color: gearToColor(probeSample.gear) }}>
                    G{probeSample.gear}
                  </span>
                  <span className="mx-2 text-gray-600">·</span>
                  <span className="text-emerald-400">Thr {probeSample.throttle}%</span>
                  {probeSample.brake > 0 && (
                    <>
                      <span className="mx-2 text-gray-600">·</span>
                      <span className="text-red-400">Brk {probeSample.brake}%</span>
                    </>
                  )}
                </div>
              ) : (
                <div className="rounded-lg border border-white/10 bg-[#090c11]/85 px-2.5 py-1.5 text-[10.5px] text-gray-400 backdrop-blur-sm">
                  {overlayMode === 'gear' ? (
                    <span className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                      <span className="font-sans text-gray-300">Gear scale:</span>
                      {[1, 2, 3, 4, 5, 6, 7, 8].map((g) => (
                        <span key={g} className="inline-flex items-center gap-1">
                          <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: GEAR_COLORS[g] }} />
                          <span className="text-gray-300">G{g}</span>
                        </span>
                      ))}
                    </span>
                  ) : (
                    <span>
                      Click or hover a corner badge for entry/apex speed &amp; gear · Scrub track for instantaneous speed
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* zoom controls */}
          <div className="absolute bottom-3 right-3 z-20 flex flex-col items-center gap-1.5">
            <span className="tmx-zoomchip" aria-live="polite">{Math.round(view.s * 100)}%</span>
            <button type="button" className="tmx-ctrlbtn" aria-label="Zoom in" onClick={() => buttonZoom(1.45)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
            <button type="button" className="tmx-ctrlbtn" aria-label="Zoom out" onClick={() => buttonZoom(1 / 1.45)}>
              <Minus className="h-4 w-4" aria-hidden="true" />
            </button>
            <button type="button" className="tmx-ctrlbtn" aria-label="Reset map view" onClick={resetView}>
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
