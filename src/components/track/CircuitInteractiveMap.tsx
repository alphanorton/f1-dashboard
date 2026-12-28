import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { getTrackPathForCircuit, type TrackPath } from '@/lib/trackPaths';
import { isReducedMotionActive, subscribeReducedMotion } from '@/lib/motionPrefs';
import {
  gearToColor,
  sampleSvgPathUniform,
  speedTierColor,
  speedToHeatColor,
  type CircuitCornerTelemetryDataset,
  type MeasuredCornerTelemetry,
  type TrackTelemetrySample,
} from '@/lib/cornerTelemetry';
import {
  lapFracToPathFrac,
  lapSegmentDash,
  sectorIntervals,
  type TrackZonesDerived,
} from '@/lib/trackZones';
import { mappedOfficialCorner } from '@/lib/cornerNames';

export const SECTOR_COLORS = ['#38bdf8', '#facc15', '#f472b6'] as const;
export const DRS_COLOR = '#22d3ee';
import {
  brakingSegments,
  clamp,
  clampView,
  computeGeometricLayout,
  documentedCornerName,
  fitViewBox,
  MAP_STAGE_MAX_HEIGHT,
  DEMAND_LABEL,
  matchesFilter,
  MAX_ZOOM,
  MIN_ZOOM,
  placeCornerLabels,
  RAD,
  sharpLabel,
  type CircuitCorner,
  type CircuitSlide,
  type CornerDemandFilter,
  type GeometricLayout,
  type OverlayMode,
  type View,
} from './circuitMapGeometry';
import {
  CircuitMapToolbar,
  CircuitSchematicLegend,
  CircuitTelemetryHud,
  CircuitZoomControls,
  FallbackBendTooltip,
} from './CircuitTelemetryOverlay';

export type { CircuitCorner, CircuitSlide, CornerDemandFilter, OverlayMode };

export interface CircuitInteractiveMapProps {
  circuit: CircuitSlide;
  className?: string;
  badge?: React.ReactNode;
  telemetry?: CircuitCornerTelemetryDataset | null;
  /**
   * Braking-only reference lap from another season with the same layout,
   * used when the selected season has no measured telemetry. Only braking
   * zones are drawn from it — never corner speed/gear figures.
   */
  referenceBraking?: { season: number; profile: TrackTelemetrySample[] } | null;
  /**
   * Derived sector/DRS geometry for this circuit (bundled OpenF1 snapshot).
   * Drawn only when `zonesDrawable` — the caller gates on the displayed
   * season using the same layout as the derivation season. The entry is
   * still passed when not drawable so start/finish can be placed on the
   * displayed (current-layout reference) outline.
   */
  zones?: TrackZonesDerived | null;
  zonesDrawable?: boolean;
  /** Honest reason sector/DRS geometry is not drawn, for the legend. */
  zonesUnavailableReason?: string | null;
  /** Season-correct historical outline, when one is bundled. */
  trackPathOverride?: TrackPath | null;
  overlayMode?: OverlayMode;
  onOverlayModeChange?: (mode: OverlayMode) => void;
  cornerFilter?: CornerDemandFilter;
  onCornerFilterChange?: (filter: CornerDemandFilter) => void;
  toolbarExtra?: React.ReactNode;
  activeCorner?: number | null;
  onActiveCornerChange?: (n: number | null) => void;
  onMeasuredCorners?: (nums: number[]) => void;
  fallback?: React.ReactNode;
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => isReducedMotionActive());
  useEffect(() => {
    setReduced(isReducedMotionActive());
    return subscribeReducedMotion(setReduced);
  }, []);
  return reduced;
}

export function CircuitInteractiveMap({
  circuit,
  className,
  badge,
  telemetry = null,
  referenceBraking = null,
  zones = null,
  zonesDrawable = false,
  zonesUnavailableReason = null,
  trackPathOverride = null,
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

  const K = useMemo(() => (track ? Math.max(track.w, track.h) / 1920 : 1), [track]);

  const vb = useMemo(() => (track ? fitViewBox(track.bbox, track.w, track.h) : null), [track]);

  const bbDiag = useMemo(
    () => (track ? Math.hypot(track.bbox[2] - track.bbox[0], track.bbox[3] - track.bbox[1]) : 1),
    [track],
  );

  useEffect(() => {
    let cancelled = false;
    setTrack(null);
    setReady(false);
    setLayout(null);
    setHoverCorner(null);
    setProbeSample(null);
    setView({ s: 1, tx: 0, ty: 0 });
    if (trackPathOverride) {
      setTrack(trackPathOverride);
      setReady(true);
      return;
    }
    getTrackPathForCircuit(circuit.id, circuit.name).then((t) => {
      if (cancelled) return;
      setTrack(t);
      setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [circuit.id, circuit.name, trackPathOverride]);

  useEffect(() => {
    onActiveRef.current?.(null);
  }, [circuit.id]);

  useEffect(() => {
    if (telemetry?.corners.length) {
      onMeasuredRef.current?.(telemetry.corners.map((c) => c.number));
      return;
    }
    if (layout) {
      onMeasuredRef.current?.(layout.corners.map((c) => c.n));
    }
  }, [telemetry, layout]);

  useEffect(() => {
    if (!track || !lineRef.current) return;
    const measured = computeGeometricLayout(lineRef.current);
    if (measured) setLayout(measured);
  }, [track]);

  const stopRaf = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const zoomTo = useCallback(
    (target: View, animate = false) => {
      const raw = { s: clamp(target.s, MIN_ZOOM, MAX_ZOOM), tx: target.tx, ty: target.ty };
      const t = vb ? clampView(raw, vb) : raw;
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
    [reduced, stopRaf, vb],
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
        const next = { s, tx: u.x - (u.x - v.tx) * k, ty: u.y - (u.y - v.ty) * k };
        return vb ? clampView(next, vb) : next;
      });
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [track, stopRaf, vb]);

  const panByClient = (dxC: number, dyC: number) => {
    const svg = svgRef.current;
    if (!svg || !vb) return;
    // Units per CSS pixel from the live transform: correct even when the
    // stage height cap letterboxes a tall outline (Jeddah/Bahrain), where
    // vb.w / element width would overstate the scale.
    const ctm = svg.getScreenCTM();
    const unitsPerPx = ctm && ctm.a > 0 ? 1 / ctm.a : vb.w / Math.max(svg.getBoundingClientRect().width, 1);
    setView((v) => clampView({ ...v, tx: v.tx + dxC * unitsPerPx, ty: v.ty + dyC * unitsPerPx }, vb));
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
        const u = toUser((a1.x + b1.x) / 2, (a1.y + b1.y) / 2);
        if (!u) return;
        setView((v) => {
          const s = clamp(v.s * f, MIN_ZOOM, MAX_ZOOM);
          const k = s / v.s;
          const next = { s, tx: u.x - (u.x - v.tx) * k, ty: u.y - (u.y - v.ty) * k };
          return vb ? clampView(next, vb) : next;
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
    const v = viewRef.current;
    const s = clamp(v.s * factor, MIN_ZOOM, MAX_ZOOM);
    const k = s / v.s;
    const cx = vb.x + vb.w / 2;
    const cy = vb.y + vb.h / 2;
    zoomTo({ s, tx: cx - (cx - v.tx) * k, ty: cy - (cy - v.ty) * k }, true);
  };

  const resetView = useCallback(() => zoomTo({ s: 1, tx: 0, ty: 0 }, true), [zoomTo]);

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
    if (e.key === 'Escape') onActiveRef.current?.(null);
    else if (e.key === '+' || e.key === '=') buttonZoom(1.35);
    else if (e.key === '-' || e.key === '_') buttonZoom(1 / 1.35);
    else if (e.key === '0' && !e.metaKey && !e.ctrlKey && !e.altKey) resetView();
  };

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
      overlayMode === 'gear' || stageSize.w < 560,
    );
  }, [telemetry, vb, view, stageSize, activeCorner, hoverCorner, cornerFilter, overlayMode]);

  const inspectedCorner: MeasuredCornerTelemetry | null = useMemo(() => {
    if (!telemetry) return null;
    const targetNum = hoverCorner ?? activeCorner;
    return targetNum === null ? null : telemetry.corners.find((c) => c.number === targetNum) ?? null;
  }, [telemetry, hoverCorner, activeCorner]);

  const brakingProfile = telemetry?.trackProfile ?? referenceBraking?.profile ?? null;
  const braking = useMemo(
    () => (brakingProfile ? brakingSegments(brakingProfile) : []),
    [brakingProfile],
  );
  const inspectedName = inspectedCorner && telemetry
    ? (mappedOfficialCorner(circuit.id, inspectedCorner.number, telemetry.corners.length)?.name ??
      documentedCornerName(circuit.corners, inspectedCorner.number, telemetry.corners.length, circuit.turns))
    : null;

  // --- Sector / DRS geometry (derived, bundled; see src/lib/trackZones.ts) ---
  const outlinePts = useMemo(
    () => (track ? sampleSvgPathUniform(track.d, 720) : []),
    [track],
  );

  /**
   * Point + travel heading + outward normal at a lap-distance fraction.
   * Uses stored segment polylines when the outline path order does not
   * follow the lap; otherwise the fitted path offset/direction.
   */
  const pointAtLapFrac = useCallback(
    (lapFrac: number): { x: number; y: number; angleRad: number; nx: number; ny: number } | null => {
      if (!track || outlinePts.length === 0) return null;
      const centre = {
        x: (track.bbox[0] + track.bbox[2]) / 2,
        y: (track.bbox[1] + track.bbox[3]) / 2,
      };
      const finish = (x: number, y: number, angleRad: number) => {
        // Outward normal: perpendicular to travel, away from bbox centre.
        let nx = -Math.sin(angleRad);
        let ny = Math.cos(angleRad);
        if ((x - centre.x) * nx + (y - centre.y) * ny < 0) {
          nx = -nx;
          ny = -ny;
        }
        return { x, y, angleRad, nx, ny };
      };
      const polylines = zones?.segmentPolylines;
      if (polylines && zones) {
        const [b1, b2] = zones.sectorBoundariesLapFrac;
        const sectorIdx = lapFrac < b1 ? 0 : lapFrac < b2 ? 1 : 2;
        const [s0, s1] = sectorIntervals(zones.sectorBoundariesLapFrac)[sectorIdx];
        const line = polylines.sectors[sectorIdx];
        if (line && line.length >= 2) {
          const r = Math.min(1, Math.max(0, (lapFrac - s0) / Math.max(1e-9, s1 - s0)));
          const pos = r * (line.length - 1);
          const i = Math.min(line.length - 2, Math.floor(pos));
          const f = pos - i;
          const x = line[i][0] + f * (line[i + 1][0] - line[i][0]);
          const y = line[i][1] + f * (line[i + 1][1] - line[i][1]);
          return finish(x, y, Math.atan2(line[i + 1][1] - line[i][1], line[i + 1][0] - line[i][0]));
        }
      }
      if (!zones) return null;
      const pathFrac = lapFracToPathFrac(lapFrac, zones.pathOffset, zones.pathDirection);
      const idx = Math.round(pathFrac * outlinePts.length) % outlinePts.length;
      const p = outlinePts[idx];
      const ahead = outlinePts[(idx + zones.pathDirection * 4 + outlinePts.length) % outlinePts.length];
      const behind = outlinePts[(idx - zones.pathDirection * 4 + outlinePts.length) % outlinePts.length];
      return finish(p.x, p.y, Math.atan2(ahead.y - behind.y, ahead.x - behind.x));
    },
    [track, outlinePts, zones],
  );

  const showZones = Boolean(zones && zonesDrawable && overlayMode !== 'clean');
  const sectorSegs = useMemo(() => {
    if (!zones || !showZones) return [];
    return sectorIntervals(zones.sectorBoundariesLapFrac).map(([a, b], i) => ({
      color: SECTOR_COLORS[i],
      label: `S${i + 1}`,
      midFrac: (a + b) / 2,
      dash: zones.segmentPolylines
        ? null
        : lapSegmentDash(a, b, zones.pathOffset, zones.pathDirection),
      polyline: zones.segmentPolylines?.sectors[i] ?? null,
    }));
  }, [zones, showZones]);
  const drsSegs = useMemo(() => {
    if (!zones || !showZones) return [];
    return zones.drsZonesLapFrac.map(([a, b], i) => ({
      midFrac: ((a + b) / 2) % 1,
      dash: zones.segmentPolylines
        ? null
        : lapSegmentDash(a, b, zones.pathOffset, zones.pathDirection),
      polyline: zones.segmentPolylines?.drs[i] ?? null,
    }));
  }, [zones, showZones]);

  const fallbackBend = useMemo(() => {
    if (telemetry || !layout) return null;
    const targetNum = hoverCorner ?? activeCorner;
    return targetNum === null ? null : layout.corners.find((c) => c.n === targetNum) ?? null;
  }, [telemetry, layout, hoverCorner, activeCorner]);

  if (!track && ready) {
    return <div className={cn('relative', className)}>{fallback}</div>;
  }

  // Start/finish: measured telemetry first, then the derived lap-fraction
  // mapping (lap fraction 0). The outline path's own start point is only
  // start/finish for data-generated outlines (OpenF1/OSM); for traced outlines it
  // is arbitrary, so no marker is shown rather than a wrong one.
  const sfPoint =
    telemetry?.startFinish ??
    (!trackPathOverride ? pointAtLapFrac(0) : null) ??
    ((track?.source === 'openf1-location' || track?.source === 'openstreetmap') &&
    layout?.origin
      ? { x: layout.origin.x, y: layout.origin.y, angleRad: layout.origin.a }
      : null);

  return (
    <div className={cn('relative select-none overflow-hidden', className)} onKeyDown={onKeyDown} tabIndex={-1}>
      {track && (
        <CircuitMapToolbar
          overlayMode={overlayMode}
          onOverlayModeChange={onOverlayModeChange}
          hasTelemetry={Boolean(telemetry)}
          cornerFilter={cornerFilter}
          onCornerFilterChange={onCornerFilterChange}
          toolbarExtra={toolbarExtra}
        />
      )}

      {!track && (
        <div className="flex aspect-[16/10] w-full items-center justify-center bg-[#0d0a11]" role="status" aria-label="Preparing circuit geometry">
          <div className="h-8 w-8 rounded-full border-2 border-f1-red border-t-transparent animate-spin motion-reduce:animate-none" aria-hidden="true" />
          <span className="sr-only">Preparing circuit geometry…</span>
        </div>
      )}

      {track && vb && (
        <div ref={stageWrapRef} className="relative">
          <svg
            ref={svgRef}
            viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
            preserveAspectRatio="xMidYMid meet"
            // Cap stage height so long/thin outlines (Jeddah, Bahrain) fit
            // the viewport whole instead of rendering several screens tall;
            // meet letterboxes the circuit centred, zoom/pan still works.
            style={{ aspectRatio: `${vb.w} / ${vb.h}`, maxHeight: MAP_STAGE_MAX_HEIGHT }}
            className={cn('tmx-svg block w-full', telemetry && overlayMode !== 'clean' && 'cursor-crosshair', dragging && 'tmx-drag')}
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
            onClick={() => {
              if (dragRef.current.moved <= 6) onActiveRef.current?.(null);
            }}
            onDoubleClick={onSvgDoubleClick}
          >
            <path ref={lineRef} d={track.d} fill="none" stroke="none" style={{ visibility: 'hidden' }} aria-hidden="true" />

            <g transform={`translate(${view.tx} ${view.ty}) scale(${view.s})`}>
              <path d={track.d} fill="none" stroke="rgba(0,0,0,.55)" strokeWidth={26 * K + 9} strokeLinejoin="round" strokeLinecap="round" transform={`translate(${3 * K} ${6 * K})`} />

              {/* Sector arcs: coloured halo under the track surface, derived
                  from OpenF1 sector times (see legend for source season). */}
              {sectorSegs.map((seg) =>
                seg.polyline ? (
                  <polyline
                    key={seg.label}
                    points={seg.polyline.map(([x, y]) => `${x},${y}`).join(' ')}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth={24 * K}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    strokeOpacity={0.5}
                  />
                ) : (
                  <path
                    key={seg.label}
                    d={track.d}
                    pathLength={1000}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth={24 * K}
                    strokeLinejoin="round"
                    strokeLinecap="butt"
                    strokeOpacity={0.5}
                    strokeDasharray={seg.dash?.strokeDasharray}
                    strokeDashoffset={seg.dash?.strokeDashoffset}
                  />
                ),
              )}

              <path d={track.d} fill="none" stroke="rgba(235,238,245,.18)" strokeWidth={25 * K} strokeLinejoin="round" strokeLinecap="round" />
              <path d={track.d} fill="none" stroke="#121419" strokeWidth={18 * K} strokeLinejoin="round" strokeLinecap="round" />

              {telemetry &&
                (overlayMode === 'speed' || overlayMode === 'gear') &&
                telemetry.trackProfile.length > 2 &&
                telemetry.trackProfile.map((pt, idx) => {
                  if (idx === 0) return null;
                  const prev = telemetry.trackProfile[idx - 1];
                  if (Math.hypot(pt.x - prev.x, pt.y - prev.y) > bbDiag * 0.25) return null;
                  const stroke =
                    overlayMode === 'speed'
                      ? speedToHeatColor((pt.speedKmh + prev.speedKmh) / 2, telemetry.summary.lowestApexSpeedKmh, telemetry.summary.topSpeedKmh)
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
                      strokeOpacity={0.94}
                    />
                  );
                })}

              {(!telemetry || overlayMode === 'corners' || overlayMode === 'clean') && (
                <path d={track.d} fill="none" stroke="rgba(255,255,255,.06)" strokeWidth={6 * K} strokeLinejoin="round" strokeLinecap="round" />
              )}

              {/* DRS zones: cyan centreline where the flap was open on the
                  reference qualifying laps (see legend for source season). */}
              {drsSegs.map((seg, i) =>
                seg.polyline ? (
                  <polyline
                    key={`drs-${i}`}
                    points={seg.polyline.map(([x, y]) => `${x},${y}`).join(' ')}
                    fill="none"
                    stroke={DRS_COLOR}
                    strokeWidth={5 * K}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    strokeOpacity={0.95}
                  />
                ) : (
                  <path
                    key={`drs-${i}`}
                    d={track.d}
                    pathLength={1000}
                    fill="none"
                    stroke={DRS_COLOR}
                    strokeWidth={5 * K}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    strokeOpacity={0.95}
                    strokeDasharray={seg.dash?.strokeDasharray}
                    strokeDashoffset={seg.dash?.strokeDashoffset}
                  />
                ),
              )}

              {brakingProfile &&
                overlayMode === 'corners' &&
                braking.flatMap((seg) => {
                  const lines = [];
                  for (let i = Math.max(1, seg.start); i <= seg.end; i++) {
                    const prev = brakingProfile[i - 1];
                    const pt = brakingProfile[i];
                    if (Math.hypot(pt.x - prev.x, pt.y - prev.y) > bbDiag * 0.25) continue;
                    lines.push(
                      <line key={`brk-${i}`} x1={prev.x} y1={prev.y} x2={pt.x} y2={pt.y}
                        stroke="#ff2e88" strokeWidth={13 * K} strokeLinecap="round" strokeOpacity={0.85} />,
                    );
                  }
                  if (seg.start === seg.end) {
                    const pt = brakingProfile[seg.start];
                    lines.push(<circle key={`brk-${seg.start}`} cx={pt.x} cy={pt.y} r={6.5 * K} fill="#ff2e88" fillOpacity={0.85} />);
                  }
                  return lines;
                })}

              {inspectedCorner &&
                overlayMode !== 'clean' &&
                telemetry &&
                telemetry.trackProfile.slice(inspectedCorner.profileRange[0], inspectedCorner.profileRange[1] + 1).map((pt, idx, arr) => {
                  if (idx === 0) return null;
                  const prev = arr[idx - 1];
                  return <line key={`hl-${idx}`} x1={prev.x} y1={prev.y} x2={pt.x} y2={pt.y} stroke="#ffffff" strokeWidth={15 * K} strokeLinecap="round" strokeOpacity={0.42} />;
                })}

              {placedLabels
                .filter((pl) => pl.visible)
                .map((pl) => {
                  const isHighlighted = hoverCorner === pl.corner.number || activeCorner === pl.corner.number;
                  return (
                    <line
                      key={`ldr-${pl.corner.number}`}
                      x1={pl.corner.x}
                      y1={pl.corner.y}
                      x2={pl.labelSvgX}
                      y2={pl.labelSvgY}
                      stroke={isHighlighted ? '#ffffff' : 'rgba(226, 232, 240, 0.34)'}
                      strokeWidth={((isHighlighted ? 1.8 : 1.1) * K) / view.s}
                      strokeDasharray={isHighlighted ? undefined : `${(3 * K) / view.s} ${(2.5 * K) / view.s}`}
                    />
                  );
                })}

              {sfPoint && (
                <g transform={`translate(${sfPoint.x} ${sfPoint.y}) rotate(${((sfPoint.angleRad ?? 0) * 180) / Math.PI}) scale(${1 / view.s})`} pointerEvents="none">
                  <line x1={0} y1={-15 * K} x2={0} y2={15 * K} stroke="#E10600" strokeWidth={3.2 * K} strokeLinecap="round" />
                  <line x1={0} y1={-15 * K} x2={0} y2={15 * K} stroke="#ffffff" strokeWidth={1.5 * K} strokeDasharray={`${3 * K} ${3 * K}`} />
                  <text x={6 * K} y={-17 * K} fill="#ffffff" stroke="#090b0f" strokeWidth={3 * K} paintOrder="stroke"
                    fontSize={13 * K} fontWeight={800} fontFamily="ui-monospace, monospace">S/F</text>
                </g>
              )}

              {/* Sector boundary ticks and S1/S2/S3 + DRS labels, offset
                  outward from the track so they never cover the surface. */}
              {showZones &&
                zones &&
                zones.sectorBoundariesLapFrac.map((frac, i) => {
                  const p = pointAtLapFrac(frac);
                  if (!p) return null;
                  return (
                    <g key={`sb-${i}`} transform={`translate(${p.x} ${p.y}) rotate(${(p.angleRad * 180) / Math.PI}) scale(${1 / view.s})`} pointerEvents="none">
                      <line x1={0} y1={-16 * K} x2={0} y2={16 * K} stroke="#ffffff" strokeWidth={2.6 * K} strokeLinecap="round" />
                      <line x1={0} y1={-16 * K} x2={0} y2={16 * K} stroke="#090b0f" strokeWidth={1 * K} strokeDasharray={`${3 * K} ${3 * K}`} />
                    </g>
                  );
                })}
              {sectorSegs.map((seg) => {
                const p = pointAtLapFrac(seg.midFrac);
                if (!p) return null;
                return (
                  <g key={`sl-${seg.label}`} transform={`translate(${p.x + p.nx * 24 * K} ${p.y + p.ny * 24 * K}) scale(${1 / view.s})`} pointerEvents="none">
                    <text textAnchor="middle" dominantBaseline="central" fill={seg.color} stroke="#090b0f" strokeWidth={3.5 * K} paintOrder="stroke"
                      fontSize={13 * K} fontWeight={800} fontFamily="ui-monospace, monospace">{seg.label}</text>
                  </g>
                );
              })}
              {drsSegs.map((seg, i) => {
                const p = pointAtLapFrac(seg.midFrac);
                if (!p) return null;
                return (
                  <g key={`dl-${i}`} transform={`translate(${p.x + p.nx * 20 * K} ${p.y + p.ny * 20 * K}) scale(${1 / view.s})`} pointerEvents="none">
                    <text textAnchor="middle" dominantBaseline="central" fill={DRS_COLOR} stroke="#090b0f" strokeWidth={3.5 * K} paintOrder="stroke"
                      fontSize={10.5 * K} fontWeight={800} fontFamily="ui-monospace, monospace">DRS</text>
                  </g>
                );
              })}

              {layout?.chevrons.map((cv, i) => (
                <g key={i} transform={`translate(${cv.x} ${cv.y}) rotate(${(cv.a * 180) / Math.PI}) scale(${(1 / view.s) * (track ? bbDiag / 1080 : 1)})`}>
                  <path d="M7 0 L-6 6 L-3 0 L-6 -6 Z" className="tmx-chevron" style={{ fill: 'rgba(255,255,255,.85)', stroke: '#090b0f', strokeWidth: 1.2 }} />
                </g>
              ))}

              {probeSample && overlayMode !== 'clean' && (
                <g transform={`translate(${probeSample.x} ${probeSample.y}) scale(${1 / view.s})`} pointerEvents="none">
                  <circle r={9 * K} fill="rgba(255,255,255,0.16)" stroke="#ffffff" strokeWidth={2 * K} />
                  <circle r={3.5 * K} fill="#ffffff" />
                </g>
              )}

              {telemetry &&
                overlayMode !== 'clean' &&
                telemetry.corners.map((c) => {
                  const active = activeCorner === c.number;
                  const hovered = hoverCorner === c.number;
                  const fillColor = overlayMode === 'gear' ? gearToColor(c.gear) : speedTierColor(c.speedTier);
                  const baseRadius = (c.speedTier === 'slow' ? 7.5 : c.speedTier === 'medium' ? 6.8 : 6.2) * K;
                  return (
                    <g
                      key={c.number}
                      className={cn('tmx-corner', active && 'is-active', hovered && 'is-hover')}
                      style={{ opacity: matchesFilter(c, cornerFilter) ? 1 : 0.22 }}
                      transform={`translate(${c.x} ${c.y}) scale(${1 / view.s})`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (dragRef.current.moved <= 6) onActiveRef.current?.(active ? null : c.number);
                      }}
                      onMouseEnter={() => setHoverCorner(c.number)}
                      onMouseLeave={() => setHoverCorner((h) => (h === c.number ? null : h))}
                      tabIndex={0}
                      role="button"
                      aria-label={`Corner ${c.number}${mappedOfficialCorner(circuit.id, c.number, telemetry.corners.length) ? ` ${mappedOfficialCorner(circuit.id, c.number, telemetry.corners.length)?.name}` : ''}: average speed ${c.avgSpeedKmh} km/h, gear ${c.gearLabel}, ${DEMAND_LABEL[c.brakingDemand]}`}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onActiveRef.current?.(active ? null : c.number);
                        }
                      }}
                    >
                      <circle r={14 * K} fill="transparent" />
                      {(active || hovered) && <circle r={baseRadius + 5 * K} fill="none" stroke="#ffffff" strokeOpacity={0.65} strokeWidth={1.6 * K} />}
                      <circle
                        r={active || hovered ? baseRadius + 1.5 * K : baseRadius}
                        fill={active ? '#E10600' : fillColor}
                        stroke={active || hovered ? '#ffffff' : '#090b0f'}
                        strokeWidth={(active || hovered ? 2.4 : 1.6) * K}
                      />
                      <text textAnchor="middle" dominantBaseline="central" pointerEvents="none"
                        fill={active ? '#ffffff' : '#090b0f'} fontSize={9.5 * K} fontWeight={800}
                        fontFamily="ui-monospace, monospace">{c.number}</text>
                    </g>
                  );
                })}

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
                        if (dragRef.current.moved <= 6) onActiveRef.current?.(active ? null : c.n);
                      }}
                      onMouseEnter={() => setHoverCorner(c.n)}
                      onMouseLeave={() => setHoverCorner((h) => (h === c.n ? null : h))}
                      tabIndex={0}
                      role="button"
                      aria-label={
                        mappedOfficialCorner(circuit.id, c.n, layout.corners.length)
                          ? `Turn ${c.n} ${mappedOfficialCorner(circuit.id, c.n, layout.corners.length)?.name}: ${sharpLabel(c.rad).toLowerCase()}, ${Math.round(c.rad * RAD)} degrees net change of direction`
                          : `Detected bend ${c.n}: ${sharpLabel(c.rad).toLowerCase()}, ${Math.round(c.rad * RAD)} degrees net change of direction`
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onActiveRef.current?.(active ? null : c.n);
                        }
                      }}
                    >
                      <circle className="tmx-chipbg" r={Math.max(8 * K, (5 + Math.min(6, (c.rad * RAD) / 30)) * K)} style={{ strokeWidth: (active || hovered ? 2.4 : 1.3) * K }} />
                      <text textAnchor="middle" dominantBaseline="central" pointerEvents="none"
                        fill="#e8ebf2" fontSize={9 * K} fontWeight={700}
                        fontFamily="ui-monospace, monospace">{c.n}</text>
                    </g>
                  );
                })}
            </g>
          </svg>

          {telemetry &&
            overlayMode !== 'clean' &&
            placedLabels
              .filter((pl) => pl.visible)
              .map((pl) => {
                const c = pl.corner;
                const active = activeCorner === c.number;
                const hovered = hoverCorner === c.number;
                const accentColor = overlayMode === 'gear' ? gearToColor(c.gear) : speedTierColor(c.speedTier);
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
                    style={{ left: `${pl.labelLeftPct}%`, top: `${pl.labelTopPct}%` }}
                    className={cn('tmx-cornerbadge', (active || hovered) && 'is-highlighted', active && 'is-active')}
                    aria-label={`Select corner ${c.number}: ${c.avgSpeedKmh} km/h average, gear ${c.gearLabel}`}
                  >
                    <span className="tmx-cb-num" style={{ backgroundColor: active ? '#E10600' : accentColor, color: '#090b0f' }}>
                      {c.number}
                    </span>
                    {overlayMode !== 'gear' && stageSize.w >= 560 && (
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

          {fallbackBend && vb && (
            <FallbackBendTooltip
              fallbackBend={fallbackBend}
              vb={vb}
              view={view}
              officialName={
                layout ? mappedOfficialCorner(circuit.id, fallbackBend.n, layout.corners.length)?.name ?? null : null
              }
            />
          )}

          {badge && <div className="pointer-events-none absolute left-3 top-3 z-10">{badge}</div>}

          {telemetry && overlayMode !== 'clean' && (
            <CircuitTelemetryHud
              inspectedCorner={inspectedCorner}
              probeSample={probeSample}
              overlayMode={overlayMode}
              cornerName={inspectedName}
            />
          )}

          <CircuitZoomControls
            zoom={view.s}
            onZoomIn={() => buttonZoom(1.45)}
            onZoomOut={() => buttonZoom(1 / 1.45)}
            onReset={resetView}
          />
        </div>
      )}
      {track && (
        <CircuitSchematicLegend
          hasTelemetry={Boolean(telemetry)}
          measuredCorners={telemetry?.corners.length ?? layout?.corners.length ?? 0}
          officialTurns={circuit.turns}
          brakingZoneCount={braking.length}
          brakingSourceSeason={!telemetry && referenceBraking ? referenceBraking.season : null}
          lengthKm={circuit.length}
          laps={circuit.laps}
          lapRecord={circuit.lapRecord}
          zones={
            zones && zonesDrawable
              ? {
                  season: zones.season,
                  sessionName: zones.sessionName,
                  drsZoneCount: zones.drsZonesLapFrac.length,
                  drsNote: zones.drsNote,
                }
              : null
          }
          zonesUnavailableReason={zonesDrawable ? null : zonesUnavailableReason}
          outlineSource={
            track.source === 'openf1-location'
              ? `Outline generated from the ${track.sourceSeason} OpenF1 location trace`
              : track.source === 'openstreetmap'
                ? `Outline derived from OpenStreetMap centre-line data (${track.attribution ?? '© OpenStreetMap contributors, ODbL'})`
                : null
          }
        />
      )}
    </div>
  );
}
