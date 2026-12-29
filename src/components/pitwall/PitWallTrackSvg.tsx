import { useEffect, useMemo, useState } from 'react';
import { Flag, MapPinOff } from 'lucide-react';
import { circuitSlug, useTrackPath } from '@/lib/trackPaths';
import {
  lapSegmentDash,
  loadTrackZones,
  sectorIntervals,
  type TrackZonesEntry,
} from '@/lib/trackZones';
import { cn } from '@/lib/utils';

const BASE_SECTOR_STROKES = ['#38BDF8', '#FACC15', '#C084FC'] as const;

export type TrackFlagMode = 'clear' | 'yellow' | 'sc' | 'red' | 'chequered';

export function resolveTrackFlagMode(flagRaw: string | null | undefined): TrackFlagMode {
  const f = (flagRaw ?? '').trim().toUpperCase();
  if (!f) return 'clear';
  if (f.includes('RED') || f === '5') return 'red';
  if (f.includes('SAFETY') || f === '4' || f === '6' || f === '7' || f.includes('VSC')) return 'sc';
  if (f.includes('YELLOW') || f === '2') return 'yellow';
  if (f.includes('CHEQUERED')) return 'chequered';
  return 'clear';
}

export function PitWallTrackSvg({
  circuitName,
  flagRaw,
  sectorFlags,
  disclosure,
  className,
}: {
  circuitName?: string | null;
  flagRaw?: string | null;
  /** Optional marshal sector flags keyed by 1-based sector number (e.g. { 1: 'yellow' }). */
  sectorFlags?: Record<number, TrackFlagMode>;
  disclosure: string;
  className?: string;
}) {
  const track = useTrackPath(circuitName ?? undefined);
  const slug = useMemo(() => (circuitName ? circuitSlug(circuitName) : null), [circuitName]);
  const [zonesMap, setZonesMap] = useState<Record<string, TrackZonesEntry>>({});

  useEffect(() => {
    let cancelled = false;
    loadTrackZones().then((all) => {
      if (!cancelled) setZonesMap(all);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const zones = useMemo(() => {
    if (!slug) return null;
    const entry = zonesMap[slug];
    return entry?.status === 'derived' ? entry : null;
  }, [slug, zonesMap]);

  const flagMode = resolveTrackFlagMode(flagRaw);

  const viewBox = useMemo(() => {
    if (!track) return '0 0 400 260';
    const [x0, y0, x1, y1] = track.bbox;
    const pad = Math.max(track.w, track.h) * 0.08;
    return `${x0 - pad} ${y0 - pad} ${x1 - x0 + pad * 2} ${y1 - y0 + pad * 2}`;
  }, [track]);

  const strokeWidthBase = useMemo(() => {
    if (!track) return 12;
    return Math.max(8, Math.max(track.w, track.h) * 0.022);
  }, [track]);

  const startPoint = useMemo(() => {
    if (!track) return null;
    const m = track.d.match(/^M(-?[\d.]+)[,\s](-?[\d.]+)/);
    if (!m) return null;
    return { x: Number.parseFloat(m[1]), y: Number.parseFloat(m[2]) };
  }, [track]);

  const getSectorStroke = (sectorIndex: number): string => {
    const sf = sectorFlags?.[sectorIndex + 1];
    if (sf === 'red' || flagMode === 'red') return '#EF4444';
    if (sf === 'sc' || sf === 'yellow' || flagMode === 'sc' || flagMode === 'yellow') return '#FACC15';
    return BASE_SECTOR_STROKES[sectorIndex];
  };

  return (
    <div
      className={cn(
        'rounded-xl border border-white/10 bg-[#0b0d14]/90 p-3.5',
        flagMode === 'red' && 'border-red-500/50 bg-red-950/15',
        (flagMode === 'yellow' || flagMode === 'sc') && 'border-yellow-400/40 bg-yellow-950/10',
        className,
      )}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
            Circuit Schematic
          </p>
          <p className="truncate text-sm font-bold text-white">
            {circuitName || 'Circuit unavailable'}
          </p>
        </div>
        {flagRaw && (
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[11px] font-bold uppercase',
              flagMode === 'red'
                ? 'bg-red-600 text-white'
                : flagMode === 'sc' || flagMode === 'yellow'
                  ? 'bg-yellow-400 text-gray-950'
                  : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35',
            )}
          >
            <Flag className="h-3 w-3" aria-hidden="true" />
            {flagRaw}
          </span>
        )}
      </div>

      {track ? (
        <div className="relative overflow-hidden rounded-lg border border-white/5 bg-[#07090f] p-2">
          <svg
            viewBox={viewBox}
            className="h-44 w-full sm:h-52"
            role="img"
            aria-label={`${circuitName ?? 'Circuit'} track outline with sector colouring`}
          >
            {/* Base asphalt outline */}
            <path
              d={track.d}
              fill="none"
              stroke="rgba(255,255,255,0.10)"
              strokeWidth={strokeWidthBase * 1.45}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <path
              d={track.d}
              fill="none"
              stroke="#0E121D"
              strokeWidth={strokeWidthBase * 0.95}
              strokeLinejoin="round"
              strokeLinecap="round"
            />

            {/* Sector overlays when derived zone geometry is bundled */}
            {zones ? (
              zones.segmentPolylines?.sectors?.length === 3 ? (
                zones.segmentPolylines.sectors.map((pts, idx) => (
                  <polyline
                    key={`poly-s-${idx}`}
                    points={pts.map(([x, y]) => `${x},${y}`).join(' ')}
                    fill="none"
                    stroke={getSectorStroke(idx)}
                    strokeWidth={strokeWidthBase * 0.52}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                ))
              ) : (
                sectorIntervals(zones.sectorBoundariesLapFrac).map(([start, end], idx) => {
                  const dash = lapSegmentDash(start, end, zones.pathOffset, zones.pathDirection, 1000);
                  return (
                    <path
                      key={`dash-s-${idx}`}
                      d={track.d}
                      pathLength={1000}
                      fill="none"
                      stroke={getSectorStroke(idx)}
                      strokeWidth={strokeWidthBase * 0.52}
                      strokeDasharray={dash.strokeDasharray}
                      strokeDashoffset={dash.strokeDashoffset}
                      strokeLinejoin="round"
                      strokeLinecap="butt"
                    />
                  );
                })
              )
            ) : (
              <path
                d={track.d}
                fill="none"
                stroke={
                  flagMode === 'red'
                    ? '#EF4444'
                    : flagMode === 'yellow' || flagMode === 'sc'
                      ? '#FACC15'
                      : '#38BDF8'
                }
                strokeWidth={strokeWidthBase * 0.45}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            )}

            {/* Start / Finish marker */}
            {startPoint && (
              <circle
                cx={startPoint.x}
                cy={startPoint.y}
                r={strokeWidthBase * 0.72}
                fill="#FFFFFF"
                stroke="#E10600"
                strokeWidth={strokeWidthBase * 0.28}
              />
            )}
          </svg>

          {/* Sector legend */}
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-white/5 pt-2 text-[11px] text-gray-400">
            <div className="flex flex-wrap items-center gap-3 font-mono">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-sky-400" aria-hidden="true" />
                S1
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-yellow-400" aria-hidden="true" />
                S2
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-purple-400" aria-hidden="true" />
                S3
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full border border-f1-red bg-white" aria-hidden="true" />
                S/F
              </span>
            </div>
            {!zones && (
              <span className="text-[10px] text-gray-500">Single-stroke outline</span>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center rounded-lg border border-white/5 bg-[#07090f] px-4 py-5 text-center">
          <MapPinOff className="h-5 w-5 text-gray-500" aria-hidden="true" />
          <p className="mt-2 text-xs font-semibold text-gray-300">
            Circuit outline unavailable
          </p>
          <p className="mt-0.5 text-[11px] text-gray-500">
            No SVG centre-line is bundled for {circuitName ?? 'this circuit'}.
          </p>
        </div>
      )}

      <p className="mt-2 text-[11px] leading-relaxed text-gray-400">{disclosure}</p>
    </div>
  );
}
