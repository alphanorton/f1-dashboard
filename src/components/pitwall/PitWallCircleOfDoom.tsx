import { useMemo } from 'react';
import { computeCircleOfDoom } from './replayPitWall';
import type { ReplayTimingRow } from '@/lib/sessionReplay';
import { cn } from '@/lib/utils';

export function PitWallCircleOfDoom({
  rows,
  className,
}: {
  rows: ReplayTimingRow[];
  className?: string;
}) {
  const wheel = useMemo(() => computeCircleOfDoom(rows), [rows]);

  const cx = 140;
  const cy = 140;
  const r = 92;

  return (
    <div className={cn('rounded-xl border border-white/10 bg-[#0b0d14]/90 p-3.5', className)}>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
            Circle of Doom · Gap Wheel
          </p>
          <p className="text-xs text-gray-300">
            Drivers spaced by real gap to leader ({wheel.refLapSec ? `${wheel.refLapSec.toFixed(1)}s lap` : 'awaiting lap'})
          </p>
        </div>
        <span className="font-mono text-[11px] tabular-nums text-gray-400">
          {wheel.drivers.length}/{rows.length} plotted
          {wheel.unplotted.length > 0 ? ` · ${wheel.unplotted.length} unplotted` : ''}
        </span>
      </div>

      {!wheel.ready ? (
        <div className="flex h-44 items-center justify-center rounded-lg border border-white/5 bg-[#07090f] px-4 text-center text-xs text-gray-400">
          Waiting for a timed leader lap and numeric gaps to plot the gap wheel.
        </div>
      ) : (
        <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
          <svg
            viewBox="0 0 280 280"
            className="h-56 w-56 shrink-0"
            role="img"
            aria-label="Circular gap wheel spacing drivers by real time gap to leader"
          >
            {/* Outer reference ring */}
            <circle cx={cx} cy={cy} r={r} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="2" />
            <circle cx={cx} cy={cy} r={r - 18} fill="none" stroke="rgba(255,255,255,0.05)" strokeDasharray="3 4" />

            {/* Quarter-lap time ticks (0, 25%, 50%, 75%) */}
            {[0, 0.25, 0.5, 0.75].map((frac) => {
              const rad = (frac * 360 - 90) * (Math.PI / 180);
              const x1 = cx + Math.cos(rad) * (r - 5);
              const y1 = cy + Math.sin(rad) * (r - 5);
              const x2 = cx + Math.cos(rad) * (r + 5);
              const y2 = cy + Math.sin(rad) * (r + 5);
              const lx = cx + Math.cos(rad) * (r - 28);
              const ly = cy + Math.sin(rad) * (r - 28);
              const secLabel = wheel.refLapSec ? `+${Math.round(frac * wheel.refLapSec)}s` : '';
              return (
                <g key={frac}>
                  <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="rgba(255,255,255,0.28)" strokeWidth="1.5" />
                  <text
                    x={lx}
                    y={ly + 3}
                    textAnchor="middle"
                    className="fill-gray-500 font-mono text-[9px]"
                  >
                    {frac === 0 ? 'P1' : secLabel}
                  </text>
                </g>
              );
            })}

            {/* Center readout */}
            <text x={cx} y={cy - 4} textAnchor="middle" className="fill-gray-400 font-mono text-[10px] uppercase">
              1 Lap Ref
            </text>
            <text x={cx} y={cy + 14} textAnchor="middle" className="fill-white font-mono text-sm font-bold">
              {wheel.refLapSec?.toFixed(2)}s
            </text>

            {/* Driver markers */}
            {wheel.drivers.map((d, idx) => {
              const rad = (d.angleDeg - 90) * (Math.PI / 180);
              const ringOffset = d.lapped ? -14 : idx % 2 === 0 ? 0 : 10;
              const dr = r + ringOffset;
              const dx = cx + Math.cos(rad) * dr;
              const dy = cy + Math.sin(rad) * dr;
              const labelR = r + 24 + (idx % 2 === 0 ? 0 : 8);
              const lx = cx + Math.cos(rad) * labelR;
              const ly = cy + Math.sin(rad) * labelR;
              const isLeader = idx === 0;

              return (
                <g key={d.key}>
                  <title>
                    {d.position ? `P${d.position} ` : ''}
                    {d.code} · {d.gapLabel}
                    {d.lapped ? ' (1+ lap down)' : ''}
                  </title>
                  <circle
                    cx={dx}
                    cy={dy}
                    r={isLeader ? 6 : 4.5}
                    fill={d.teamColor}
                    stroke={isLeader ? '#FFFFFF' : '#090B11'}
                    strokeWidth={isLeader ? 2 : 1.5}
                  />
                  {idx < 10 && (
                    <text
                      x={lx}
                      y={ly + 3}
                      textAnchor="middle"
                      className={cn(
                        'font-mono text-[8.5px] font-bold',
                        isLeader ? 'fill-white' : 'fill-gray-300',
                      )}
                    >
                      {d.code}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>

          {/* Compact numeric gap list beside wheel (all plotted drivers + any unplotted) */}
          <div className="max-h-56 w-full space-y-2 overflow-y-auto overscroll-contain pr-1 text-[11px]">
            <div className="grid grid-cols-2 gap-1 sm:grid-cols-1">
              {wheel.drivers.map((d) => (
                <div
                  key={`list-${d.key}`}
                  className="flex items-center justify-between gap-2 rounded border border-white/5 bg-white/[0.02] px-2 py-1"
                >
                  <span className="inline-flex items-center gap-1.5 font-mono font-bold text-white">
                    <span
                      className="h-2.5 w-1 rounded-full"
                      style={{ backgroundColor: d.teamColor }}
                      aria-hidden="true"
                    />
                    {d.position != null && (
                      <span className="text-[10px] font-normal text-gray-400">P{d.position}</span>
                    )}
                    <span>{d.code}</span>
                  </span>
                  <span className="font-mono tabular-nums text-gray-300">{d.gapLabel}</span>
                </div>
              ))}
            </div>

            {wheel.unplotted.length > 0 && (
              <div className="space-y-1 border-t border-white/10 pt-2" aria-label="Unplotted drivers without numeric gap">
                <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-300/90">
                  Unplotted ({wheel.unplotted.length})
                </p>
                <div className="grid grid-cols-2 gap-1 sm:grid-cols-1">
                  {wheel.unplotted.map((u) => (
                    <div
                      key={`unplotted-${u.key}`}
                      className="flex items-center justify-between gap-2 rounded border border-dashed border-white/15 bg-white/[0.015] px-2 py-1"
                    >
                      <span className="inline-flex items-center gap-1.5 font-mono font-bold text-gray-200">
                        <span
                          className="h-2.5 w-1 rounded-full opacity-75"
                          style={{ backgroundColor: u.teamColor }}
                          aria-hidden="true"
                        />
                        {u.position != null && (
                          <span className="text-[10px] font-normal text-gray-400">P{u.position}</span>
                        )}
                        <span>{u.code}</span>
                      </span>
                      <span className="font-mono text-[10px] text-amber-200/90">{u.reasonLabel}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
