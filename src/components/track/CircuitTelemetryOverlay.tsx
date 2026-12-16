import React from 'react';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  GEAR_COLORS,
  gearToColor,
  speedTierColor,
  type MeasuredCornerTelemetry,
  type TrackTelemetrySample,
} from '@/lib/cornerTelemetry';
import {
  DEMAND_LABEL,
  RAD,
  TIER_LABEL,
  sharpLabel,
  type CornerDemandFilter,
  type GeometricBend,
  type OverlayMode,
  type View,
  type ViewBox,
} from './circuitMapGeometry';

export function CircuitMapToolbar({
  overlayMode,
  onOverlayModeChange,
  hasTelemetry,
  cornerFilter,
  onCornerFilterChange,
  toolbarExtra,
}: {
  overlayMode: OverlayMode;
  onOverlayModeChange?: (mode: OverlayMode) => void;
  hasTelemetry: boolean;
  cornerFilter: CornerDemandFilter;
  onCornerFilterChange?: (filter: CornerDemandFilter) => void;
  toolbarExtra?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-800/80 bg-[#0d1015]/95 px-3 py-2.5 sm:px-4">
      <div className="flex flex-wrap items-center gap-2">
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
                  active ? 'bg-f1-red text-white shadow-sm' : 'text-gray-400 hover:text-white',
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {hasTelemetry && overlayMode !== 'clean' && (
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
                    active ? 'bg-white/15 text-white' : 'text-gray-400 hover:text-gray-200',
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
  );
}

export function CircuitTelemetryHud({
  inspectedCorner,
  probeSample,
  overlayMode,
}: {
  inspectedCorner: MeasuredCornerTelemetry | null;
  probeSample: TrackTelemetrySample | null;
  overlayMode: OverlayMode;
}) {

  return (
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
              <span className="text-sm font-bold text-amber-400">G{inspectedCorner.gearLabel}</span>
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
          <span className="text-gray-400">Lap {Math.round(probeSample.pct)}%</span>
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
  );
}

export function FallbackBendTooltip({
  fallbackBend,
  vb,
  view,
}: {
  fallbackBend: GeometricBend;
  vb: ViewBox;
  view: View;
}) {
  const qx = view.tx + fallbackBend.x * view.s;
  const qy = view.ty + fallbackBend.y * view.s;
  const style: React.CSSProperties = {
    left: `${((qx - vb.x) / vb.w) * 100}%`,
    top: `${((qy - vb.y) / vb.h) * 100}%`,
  };
  return (
    <div className="tmx-tip" style={style} aria-hidden="true">
      <p className="tmx-tip-title">{sharpLabel(fallbackBend.rad)} bend</p>
      <p className="tmx-tip-meta">{Math.round(fallbackBend.rad * RAD)}° change of direction (measured)</p>
      <p className="tmx-tip-sub">Telemetry overlay unavailable for this trace</p>
    </div>
  );
}

export function CircuitZoomControls({
  zoom,
  onZoomIn,
  onZoomOut,
  onReset,
}: {
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onReset: () => void;
}) {
  return (
    <div className="absolute bottom-3 right-3 z-20 flex flex-col items-center gap-1.5">
      <span className="tmx-zoomchip" aria-live="polite">
        {Math.round(zoom * 100)}%
      </span>
      <button type="button" className="tmx-ctrlbtn" aria-label="Zoom in" onClick={onZoomIn}>
        <Plus className="h-4 w-4" aria-hidden="true" />
      </button>
      <button type="button" className="tmx-ctrlbtn" aria-label="Zoom out" onClick={onZoomOut}>
        <Minus className="h-4 w-4" aria-hidden="true" />
      </button>
      <button type="button" className="tmx-ctrlbtn" aria-label="Reset map view" onClick={onReset}>
        <RotateCcw className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
