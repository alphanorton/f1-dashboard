import React, { useMemo } from 'react';
import { Activity, ArrowDown, RotateCcw } from 'lucide-react';
import { AnimatedNumber } from '@/components/motion/AnimatedNumber';
import type { AlignedTelemetryPoint, DriverTelemetrySummary } from '@/lib/telemetry';

interface TelemetryShowcaseHeroProps {
  meetingName?: string;
  sessionName?: string;
  year: number;
  labelA: string;
  labelB: string;
  colorA: string;
  colorB: string;
  summaryA: DriverTelemetrySummary | null;
  summaryB: DriverTelemetrySummary | null;
  lapGapSec: number | null;
  coverageA: number | null;
  coverageB: number | null;
  alignedData: AlignedTelemetryPoint[];
  hasChartData: boolean;
  isLoading: boolean;
  animate: boolean;
  revealRun: number;
  onReplay: () => void;
  onJumpTo: (sectionId: string) => void;
}

const SEGMENT_COUNT = 14;

/** Smooth cubic Catmull-Rom-like SVG path from speed points for the animated hero curve card. */
function buildSparklinePaths(points: AlignedTelemetryPoint[]): { line: string; area: string; lastX: number; lastY: number } {
  const valid = points.filter((p) => p.speedA != null || p.speedB != null);
  const w = 240;
  const h = 76;
  const padY = 8;

  if (valid.length < 2) {
    // Clean neutral telemetry wave fallback before lap samples load
    const d = `M 0 ${h * 0.62} C 45 ${h * 0.52}, 75 ${h * 0.34}, 120 ${h * 0.44} C 165 ${h * 0.54}, 195 ${h * 0.28}, ${w} ${h * 0.36}`;
    return { line: d, area: `${d} L ${w} ${h} L 0 ${h} Z`, lastX: w, lastY: h * 0.36 };
  }

  const sampled: number[] = [];
  const sampleTarget = 22;
  for (let i = 0; i < sampleTarget; i += 1) {
    const idx = Math.min(valid.length - 1, Math.round((i / (sampleTarget - 1)) * (valid.length - 1)));
    const pt = valid[idx];
    sampled.push((pt.speedA ?? pt.speedB ?? 200) as number);
  }

  const minS = Math.min(...sampled);
  const maxS = Math.max(...sampled);
  const span = Math.max(maxS - minS, 20);

  const coords = sampled.map((s, i) => {
    const x = (i / (sampled.length - 1)) * w;
    const norm = (s - minS) / span;
    const y = h - padY - norm * (h - padY * 2);
    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
  });

  let line = `M ${coords[0].x} ${coords[0].y}`;
  for (let i = 1; i < coords.length; i += 1) {
    const prev = coords[i - 1];
    const curr = coords[i];
    const midX = Number(((prev.x + curr.x) / 2).toFixed(1));
    line += ` C ${midX} ${prev.y}, ${midX} ${curr.y}, ${curr.x} ${curr.y}`;
  }
  const last = coords[coords.length - 1];
  const area = `${line} L ${w} ${h} L 0 ${h} Z`;
  return { line, area, lastX: last.x, lastY: last.y };
}

export function TelemetryShowcaseHero({
  meetingName,
  sessionName,
  year,
  labelA,
  labelB,
  colorA,
  colorB,
  summaryA,
  summaryB,
  lapGapSec,
  coverageA,
  coverageB,
  alignedData,
  hasChartData,
  isLoading,
  animate,
  revealRun,
  onReplay,
  onJumpTo,
}: TelemetryShowcaseHeroProps) {
  const speedA = summaryA?.topSpeed ?? 0;
  const speedB = summaryB?.topSpeed ?? 0;
  const fastestDriver = speedA >= speedB ? labelA : labelB;
  const peakSpeed = Math.max(speedA, speedB);
  const speedMargin = Math.abs(speedA - speedB);

  const coverages = [coverageA, coverageB].filter((c): c is number => c != null && c > 0);
  const avgCoveragePct =
    coverages.length > 0
      ? Math.round((coverages.reduce((a, b) => a + b, 0) / coverages.length) * 100)
      : hasChartData
        ? 100
        : 0;

  const avgThrottlePct = Math.round(
    ((summaryA?.fullThrottlePct ?? 0) + (summaryB?.fullThrottlePct ?? 0)) /
      (summaryA && summaryB ? 2 : 1),
  );
  const filledBars = Math.round((Math.max(0, Math.min(100, avgThrottlePct)) / 100) * SEGMENT_COUNT);

  const hasLapGap = lapGapSec != null && Number.isFinite(lapGapSec);
  const gapLeader = hasLapGap ? (lapGapSec <= 0 ? labelA : labelB) : fastestDriver;
  const sparkline = useMemo(() => buildSparklinePaths(alignedData), [alignedData]);

  const jumpLinks = [
    { id: 'tel-speed-section', label: 'Speed trace' },
    { id: 'tel-delta-section', label: 'Time delta' },
    { id: 'tel-inputs-section', label: 'Pedal & gears' },
    { id: 'tel-controls-section', label: 'Selectors' },
  ];

  return (
    <section
      key={animate ? `showcase-${revealRun}` : 'showcase-static'}
      aria-label="Telemetry overview showcase"
      className="tel-showcase-frame relative overflow-hidden rounded-2xl border px-4 py-6 sm:px-8 sm:py-9"
    >
      {/* Top quiet header rail */}
      <div className="tel-rise relative z-10 mx-auto mb-6 flex max-w-5xl flex-wrap items-center justify-between gap-3 text-xs text-gray-400" style={{ '--tel-base': '0ms', '--tel-step': 0.3 } as React.CSSProperties}>
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-rose-300/20 bg-rose-950/35 text-rose-300">
            <Activity className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <span className="truncate font-medium text-gray-300">
            {year} · {meetingName ?? 'Formula 1 Telemetry'}
            {sessionName ? ` · ${sessionName}` : ''}
          </span>
        </div>

        {animate && (
          <button
            type="button"
            onClick={onReplay}
            className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-rose-300/20 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-gray-200 transition-colors hover:border-rose-300/40 hover:bg-rose-950/35 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/60"
          >
            <RotateCcw className="h-3.5 w-3.5 text-rose-300" aria-hidden="true" />
            Replay reveal
          </button>
        )}
      </div>

      {/* Centered Hero Title Stage (video 00:00 -> 00:05 intro-to-centered-headline choreography) */}
      <div className="relative z-10 mx-auto max-w-3xl text-center">
        <div className="relative min-h-[108px] sm:min-h-[124px]">
          {animate && (
            <p
              aria-hidden="true"
              className="tel-hero-prelude pointer-events-none absolute inset-x-0 top-0 mx-auto max-w-xl font-f1 text-lg font-bold leading-snug tracking-tight text-gray-300/90 sm:text-2xl"
            >
              Race Telemetry. Continuous, Comparative and Precision-Driven.
            </p>
          )}

          <div className={animate ? 'tel-hero-main-settle' : ''}>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-rose-300/85">
              Head-to-Head Telemetry Studio
            </p>
            <h1 className="text-balance font-f1 text-2xl font-black tracking-tight text-white sm:text-4xl">
              Lap Telemetry
            </h1>
            <p className="mx-auto mt-2 max-w-xl text-xs leading-relaxed text-gray-300/85 sm:text-sm">
              Compare driver pace, speed traces, pedal inputs, and lap performance side by side.
            </p>
          </div>
        </div>

        {/* Centered Command Capsule (video middle command bar) */}
        <div
          className="tel-rise tel-command-capsule relative mx-auto mt-5 flex max-w-xl flex-wrap items-center justify-between gap-3 overflow-hidden rounded-xl border border-rose-300/15 bg-[#120d11]/85 px-4 py-2.5 text-xs shadow-lg"
          style={{ '--tel-step': 2.2 } as React.CSSProperties}
        >
          <div className="flex min-w-0 items-center gap-2.5 text-left">
            <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: colorA }} />
            <span className="truncate font-semibold text-white">{labelA}</span>
            <span className="text-[10px] font-bold uppercase tracking-widest text-rose-300/75">vs</span>
            <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: colorB }} />
            <span className="truncate font-semibold text-white">{labelB}</span>
          </div>
          <span className="shrink-0 font-mono text-[11px] text-gray-400 tabular-nums">
            {isLoading ? 'Syncing telemetry…' : `${alignedData.length} lap samples`}
          </span>
        </div>
      </div>

      {/* Centered 4-Card Video-Style Showcase Row ("Your System" -> "Telemetry Overview") */}
      <div className="relative z-10 mx-auto mt-7 max-w-5xl">
        <div
          className="tel-rise mb-3 flex items-center justify-between gap-2 text-xs"
          style={{ '--tel-step': 2.8 } as React.CSSProperties}
        >
          <span className="font-semibold text-gray-200">Telemetry Overview</span>
          <span className="text-[11px] text-gray-400">
            {hasChartData ? `${meetingName ?? 'Active session'} snapshot` : isLoading ? 'Loading lap traces' : 'Select a session below'}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
          {/* Card 1: Peak Speed Metric */}
          <div
            className="tel-rise tel-calm-card flex min-w-0 flex-col justify-between rounded-xl border p-4"
            style={{ '--tel-step': 3.2 } as React.CSSProperties}
          >
            <div>
              <p className="text-xs font-semibold text-gray-200">Peak speed trap</p>
              <p className="mt-0.5 text-[11px] text-rose-300/80">
                {peakSpeed > 0 ? `${fastestDriver} leading trap` : 'Waiting for speed trap'}
              </p>
            </div>
            <div className="my-4 flex items-baseline gap-1.5">
              <span className="font-f1 text-3xl font-black tracking-tight text-white tabular-nums">
                <AnimatedNumber value={peakSpeed} durationMs={1150} delayMs={animate ? 2550 : 0} />
              </span>
              <span className="text-xs font-medium text-gray-400">km/h</span>
            </div>
            <p className="text-[11px] text-gray-400 tabular-nums">
              {summaryA && summaryB ? `${labelA} ${speedA} · ${labelB} ${speedB}` : 'OpenF1 car speed feed'}
            </p>
          </div>

          {/* Card 2: Calm Muted Rose-Crimson Focal Pop Card */}
          <div
            className="tel-calm-focal-card flex min-w-0 flex-col justify-between rounded-xl p-4"
            style={{ '--tel-step': 3.7 } as React.CSSProperties}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-rose-100/95">
                {hasLapGap ? 'Lap time gap' : 'Speed margin'}
              </p>
              <span className="font-mono text-[11px] text-rose-200/85">
                {hasChartData ? gapLeader : '—'}
              </span>
            </div>
            <div className="my-4 flex items-baseline gap-1.5">
              <span className="font-f1 text-3xl font-black tracking-tight text-white tabular-nums">
                {hasLapGap ? (
                  <AnimatedNumber value={Number(Math.abs(lapGapSec).toFixed(3))} durationMs={1250} delayMs={animate ? 2600 : 0} />
                ) : (
                  <AnimatedNumber value={speedMargin} durationMs={1250} delayMs={animate ? 2600 : 0} />
                )}
              </span>
              <span className="text-xs font-medium text-rose-100/85">{hasLapGap ? 'sec' : 'km/h'}</span>
            </div>
            <p className="text-[11px] text-rose-100/80 tabular-nums">
              {hasLapGap ? `${gapLeader} ahead across lap` : 'Peak trap difference'}
            </p>
          </div>

          {/* Card 3: Animated Left-to-Right Drawing Speed Curve (Exposure Score inspiration) */}
          <div
            className="tel-rise tel-calm-card flex min-w-0 flex-col justify-between rounded-xl border p-4"
            style={{ '--tel-step': 4.2 } as React.CSSProperties}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-gray-200">Speed curve</p>
              <span className="font-mono text-[11px] text-gray-400">{labelA}</span>
            </div>

            <div className="my-2 overflow-hidden">
              <svg viewBox="0 0 240 76" className="h-[72px] w-full" aria-hidden="true">
                <defs>
                  <linearGradient id="telSparkFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="rgba(217, 107, 118, 0.28)" />
                    <stop offset="100%" stopColor="rgba(217, 107, 118, 0.0)" />
                  </linearGradient>
                </defs>
                <line x1="0" y1="22" x2="240" y2="22" stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" />
                <line x1="0" y1="52" x2="240" y2="52" stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" />
                <path d={sparkline.area} fill="url(#telSparkFill)" className="tel-svg-area" />
                <path
                  d={sparkline.line}
                  fill="none"
                  stroke="#d96b76"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  pathLength={100}
                  className="tel-svg-draw"
                />
                <circle cx={sparkline.lastX} cy={sparkline.lastY} r="3.2" fill="#f2a7ae" className="tel-svg-dot" />
              </svg>
            </div>

            <p className="text-[11px] text-gray-400 tabular-nums">
              {hasChartData ? '0% → 100% lap speed profile' : 'Awaiting lap trace feed'}
            </p>
          </div>

          {/* Card 4: Channel Fidelity & Sequential Segmented Bars (System Status inspiration) */}
          <div
            className="tel-rise tel-calm-card flex min-w-0 flex-col justify-between gap-2.5 rounded-xl border p-4"
            style={{ '--tel-step': 4.7 } as React.CSSProperties}
          >
            <div className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/25 px-3 py-2">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-gray-200">Channel fidelity</p>
                <p className="text-[10px] text-gray-400">{hasChartData ? 'Telemetry synchronized' : 'Standby'}</p>
              </div>
              <span className="shrink-0 font-mono text-xs font-semibold text-rose-200 tabular-nums">
                {avgCoveragePct}%
              </span>
            </div>

            <div className="space-y-1.5 rounded-lg border border-white/5 bg-black/20 px-3 py-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-gray-300">Full throttle</span>
                <span className="font-mono font-semibold text-white tabular-nums">{avgThrottlePct}%</span>
              </div>
              <div
                className="flex h-3.5 items-end gap-1"
                role="img"
                aria-label={`Full throttle commitment ${avgThrottlePct}%`}
              >
                {Array.from({ length: SEGMENT_COUNT }, (_, idx) => (
                  <span
                    key={idx}
                    style={{ '--tick-idx': idx } as React.CSSProperties}
                    className={`tel-meter-tick h-full flex-1 rounded-[2px] ${
                      idx < filledBars
                        ? 'bg-gradient-to-t from-rose-800/90 to-rose-300/90'
                        : 'bg-white/10'
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Centered Bottom Quick-Jump Dock (video floating bottom bar) */}
      <nav
        aria-label="Telemetry chart shortcuts"
        className="tel-rise relative z-10 mx-auto mt-6 flex w-fit max-w-full flex-wrap items-center justify-center gap-1.5 rounded-xl border border-rose-300/15 bg-[#120d11]/90 p-1.5 shadow-lg"
        style={{ '--tel-step': 5.2 } as React.CSSProperties}
      >
        {jumpLinks.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onJumpTo(item.id)}
            className="inline-flex min-h-9 items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium text-gray-300 transition-colors hover:bg-rose-950/45 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/60"
          >
            {item.label}
            <ArrowDown className="h-3 w-3 opacity-60" aria-hidden="true" />
          </button>
        ))}
      </nav>
    </section>
  );
}
