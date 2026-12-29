import React from 'react';
import { ResponsiveContainer } from 'recharts';
import { DriverAvatar } from '@/components/ui/DriverAvatar';
import { formatLapTime } from '@/lib/motion';
import {
  computeDrsSegments,
  drsStatusLabel,
  type AlignedTelemetryPoint,
  type DriverTelemetrySummary,
  type DrsSegmentState,
  type TelemetryLap,
} from '@/lib/telemetry';
import {
  formatDriverLabel,
  formatSector,
  LABEL_CLASS,
  lapOptionLabel,
  sectorTone,
  SELECT_CLASS,
  signedSeconds,
  type OpenF1Driver,
  type TooltipMode,
} from './telemetryHelpers';

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: ReadonlyArray<{ value: T; label: string; disabled?: boolean; title?: string }>;
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="inline-flex items-center gap-1 rounded-lg border border-gray-700/70 bg-gray-900/80 p-0.5"
    >
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          role="radio"
          disabled={opt.disabled}
          aria-disabled={opt.disabled || undefined}
          title={opt.title}
          aria-checked={value === opt.value}
          onClick={() => {
            if (!opt.disabled) onChange(opt.value);
          }}
          className={
            opt.disabled
              ? 'min-h-[32px] cursor-not-allowed rounded-md px-3 py-1 text-[11px] font-medium uppercase tracking-wider text-gray-500 opacity-55'
              : value === opt.value
                ? 'min-h-[32px] rounded-md bg-f1-red px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70'
                : 'min-h-[32px] rounded-md px-3 py-1 text-[11px] font-medium uppercase tracking-wider text-gray-300 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red/60'
          }
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

export function ChartCard({
  icon,
  title,
  right,
  ariaLabel,
  heightClass,
  step = 5,
  footer,
  children,
}: {
  icon: React.ReactNode;
  title: React.ReactNode;
  right?: React.ReactNode;
  ariaLabel: string;
  heightClass: string;
  step?: number;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section
      className="tel-rise tel-crimson-surface min-w-0 rounded-xl border border-rose-300/15 bg-surface p-4"
      style={{ '--tel-step': step } as React.CSSProperties}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {icon}
          <h3 className="font-f1 text-sm font-bold uppercase tracking-wider text-white">{title}</h3>
        </div>
        {right}
      </div>
      <div role="img" aria-label={ariaLabel} className={`tel-chart-viewport relative ${heightClass} w-full min-w-0 overflow-hidden`}>
        <div className="tel-chart-trace-sweep h-full w-full">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            {children as React.ReactElement}
          </ResponsiveContainer>
        </div>
        <span aria-hidden="true" className="tel-chart-cursor pointer-events-none" />
      </div>
      {footer}
    </section>
  );
}

const DRS_SEGMENT_CLASS: Record<DrsSegmentState, string> = {
  open: 'bg-sky-400',
  eligible: 'bg-amber-400/90',
  closed: 'bg-white/[0.08]',
  missing: 'bg-transparent border-y border-dashed border-gray-600/40',
};

export function DrsIndicatorStrip({
  points,
  zoomStart,
  zoomEnd,
  labelA,
  labelB,
  colorA,
  colorB,
  hasDrsA,
  hasDrsB,
}: {
  points: AlignedTelemetryPoint[];
  zoomStart: number;
  zoomEnd: number;
  labelA: string;
  labelB: string;
  colorA: string;
  colorB: string;
  hasDrsA: boolean;
  hasDrsB: boolean;
}) {
  const span = Math.max(0.01, zoomEnd - zoomStart);
  const segsA = hasDrsA ? computeDrsSegments(points, 'A') : [];
  const segsB = hasDrsB ? computeDrsSegments(points, 'B') : [];

  const renderRow = (label: string, color: string, hasDrs: boolean, segments: ReturnType<typeof computeDrsSegments>) => {
    const visible = segments
      .map((seg) => {
        const clampedStart = Math.max(zoomStart, seg.start);
        const clampedEnd = Math.min(zoomEnd, seg.end);
        return clampedEnd > clampedStart ? { ...seg, start: clampedStart, end: clampedEnd } : null;
      })
      .filter((s): s is NonNullable<typeof s> => s !== null);
    const openCount = visible.filter((s) => s.state === 'open').length;
    const openShare = visible
      .filter((s) => s.state === 'open')
      .reduce((acc, s) => acc + ((s.end - s.start) / span) * 100, 0);

    return (
      <div className="flex items-center gap-2.5">
        <span className="flex w-12 shrink-0 items-center gap-1.5 font-mono text-[11px] font-semibold text-gray-300">
          <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />
          <span className="truncate">{label}</span>
        </span>
        {!hasDrs ? (
          <div className="flex h-2.5 flex-1 items-center rounded border border-dashed border-gray-700/70 bg-black/20 px-2">
            <span className="text-[10px] leading-none text-gray-500">DRS unavailable</span>
          </div>
        ) : (
          <div
            role="img"
            aria-label={
              openCount > 0
                ? `${label} DRS open in ${openCount} segment${openCount === 1 ? '' : 's'} (${Math.round(openShare)}% of visible range)`
                : `${label} DRS closed across visible range`
            }
            className="relative h-2.5 flex-1 overflow-hidden rounded bg-black/40 ring-1 ring-white/5"
          >
            {visible.map((seg, idx) => (
              <span
                key={`${seg.start}-${idx}`}
                style={{
                  left: `${((seg.start - zoomStart) / span) * 100}%`,
                  width: `${Math.max(0.35, ((seg.end - seg.start) / span) * 100)}%`,
                }}
                title={
                  seg.state === 'open'
                    ? `DRS open (${seg.start.toFixed(1)}%–${seg.end.toFixed(1)}%)`
                    : seg.state === 'eligible'
                      ? `DRS eligible (${seg.start.toFixed(1)}%–${seg.end.toFixed(1)}%)`
                      : seg.state === 'closed'
                        ? `DRS off (${seg.start.toFixed(1)}%–${seg.end.toFixed(1)}%)`
                        : `DRS missing (${seg.start.toFixed(1)}%–${seg.end.toFixed(1)}%)`
                }
                className={`absolute inset-y-0 ${DRS_SEGMENT_CLASS[seg.state]}`}
              />
            ))}
          </div>
        )}
        <span className="w-10 shrink-0 text-right font-mono text-[10px] tabular-nums text-gray-400">
          {!hasDrs ? '—' : `${Math.round(openShare)}%`}
        </span>
      </div>
    );
  };

  const anyDrsOpen =
    segsA.some((s) => s.state === 'open' && s.end > zoomStart && s.start < zoomEnd) ||
    segsB.some((s) => s.state === 'open' && s.end > zoomStart && s.start < zoomEnd);

  return (
    <div className="mt-3 space-y-1.5 border-t border-gray-800/80 pt-3" aria-label="DRS activation segments">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="font-semibold uppercase tracking-wider text-gray-300">DRS segments</span>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-gray-400">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2.5 rounded-[2px] bg-sky-400" aria-hidden="true" />
            Open
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2.5 rounded-[2px] bg-amber-400/90" aria-hidden="true" />
            Eligible
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2.5 rounded-[2px] bg-white/[0.12]" aria-hidden="true" />
            Off
          </span>
        </div>
      </div>
      <div className="space-y-1.5 pl-0 sm:pl-9 sm:pr-3">
        {renderRow(labelA, colorA, hasDrsA, segsA)}
        {renderRow(labelB, colorB, hasDrsB, segsB)}
      </div>
      {!hasDrsA && !hasDrsB ? (
        <p className="text-[11px] text-gray-400">
          DRS channel is unavailable in the returned OpenF1 car_data samples for these laps.
        </p>
      ) : !anyDrsOpen ? (
        <p className="text-[11px] text-gray-400">
          No DRS activation (OpenF1 codes 10/12/14) recorded in the visible range.
        </p>
      ) : null}
    </div>
  );
}

export function DriverLegend({ colorA, colorB, labelA, labelB }: { colorA: string; colorB: string; labelA: string; labelB: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
      <span className="flex items-center gap-1.5 text-gray-200">
        <span className="inline-block h-0.5 w-4" style={{ backgroundColor: colorA }} />
        {labelA}
      </span>
      <span className="flex items-center gap-1.5 text-gray-200">
        <span className="inline-block h-0.5 w-4" style={{ backgroundColor: colorB }} />
        {labelB}
      </span>
    </div>
  );
}

export function TelemetryChartTooltip({
  active,
  payload,
  label,
  labelA,
  labelB,
  colorA,
  colorB,
  mode,
  axisLabel,
}: {
  active?: boolean;
  payload?: Array<{ payload?: AlignedTelemetryPoint }>;
  label?: number | string;
  labelA: string;
  labelB: string;
  colorA: string;
  colorB: string;
  mode: TooltipMode;
  axisLabel: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  const row = (name: string, color: string, value: string) => (
    <div className="flex items-center justify-between gap-4">
      <span className="font-semibold" style={{ color }}>{name}</span>
      <span className="font-mono text-white">{value}</span>
    </div>
  );

  const numericLabel = Number(label);
  const formattedAxis = Number.isFinite(numericLabel)
    ? (Math.abs(numericLabel - Math.round(numericLabel)) < 0.05 ? numericLabel.toFixed(0) : numericLabel.toFixed(1))
    : String(label ?? '');

  return (
    <div className="rounded-lg border border-gray-700 bg-[#0B0E16]/95 px-3 py-2 text-xs shadow-xl">
      <p className="mb-1.5 font-mono text-[11px] font-semibold text-gray-400">
        {axisLabel} {formattedAxis}%
      </p>
      <div className="space-y-1 tabular-nums">
        {mode === 'speed' && (
          <>
            {pt.speedA != null &&
              row(
                labelA,
                colorA,
                `${pt.speedA} km/h${pt.gearA ? ` · G${pt.gearA}` : ''}${pt.drsA != null ? ` · ${drsStatusLabel(pt.drsA)}` : ''}`,
              )}
            {pt.speedB != null &&
              row(
                labelB,
                colorB,
                `${pt.speedB} km/h${pt.gearB ? ` · G${pt.gearB}` : ''}${pt.drsB != null ? ` · ${drsStatusLabel(pt.drsB)}` : ''}`,
              )}
          </>
        )}
        {mode === 'delta' && pt.speedDelta != null && (
          <div className="flex items-center justify-between gap-4">
            <span className="text-gray-300">Speed diff ({labelA} − {labelB})</span>
            <span className="font-mono font-semibold" style={{ color: pt.speedDelta >= 0 ? colorA : colorB }}>
              {pt.speedDelta > 0 ? `+${pt.speedDelta}` : pt.speedDelta} km/h
            </span>
          </div>
        )}
        {mode === 'time' && pt.deltaTime != null && (
          <div className="flex items-center justify-between gap-4">
            <span className="text-gray-300">
              {Math.abs(pt.deltaTime) < 0.0005 ? 'Level' : `${pt.deltaTime > 0 ? labelB : labelA} ahead by`}
            </span>
            <span className="font-mono font-semibold" style={{ color: pt.deltaTime > 0 ? colorB : colorA }}>
              {Math.abs(pt.deltaTime).toFixed(3)}s
            </span>
          </div>
        )}
        {mode === 'inputs' && (
          <>
            {(pt.throttleA != null || pt.brakeA != null) &&
              row(labelA, colorA, `Thr ${pt.throttleA != null ? `${pt.throttleA}%` : '—'} · Brk ${pt.brakeA != null ? `${pt.brakeA}%` : '—'}`)}
            {(pt.throttleB != null || pt.brakeB != null) &&
              row(labelB, colorB, `Thr ${pt.throttleB != null ? `${pt.throttleB}%` : '—'} · Brk ${pt.brakeB != null ? `${pt.brakeB}%` : '—'}`)}
          </>
        )}
        {mode === 'gear' && (
          <>
            {pt.gearA != null && row(labelA, colorA, `G${pt.gearA}${pt.rpmA ? ` · ${pt.rpmA.toLocaleString()} rpm` : ''}`)}
            {pt.gearB != null && row(labelB, colorB, `G${pt.gearB}${pt.rpmB ? ` · ${pt.rpmB.toLocaleString()} rpm` : ''}`)}
          </>
        )}
        {mode === 'rpm' && (
          <>
            {pt.rpmA != null &&
              row(labelA, colorA, `${pt.rpmA.toLocaleString()} rpm${pt.gearA ? ` · G${pt.gearA}` : ''}${pt.drsA != null ? ` · ${drsStatusLabel(pt.drsA)}` : ''}`)}
            {pt.rpmB != null &&
              row(labelB, colorB, `${pt.rpmB.toLocaleString()} rpm${pt.gearB ? ` · G${pt.gearB}` : ''}${pt.drsB != null ? ` · ${drsStatusLabel(pt.drsB)}` : ''}`)}
          </>
        )}
      </div>
    </div>
  );
}

export function DriverLapPicker({
  idPrefix,
  tag,
  color,
  drivers,
  driverNumber,
  onDriver,
  lapChoice,
  onLap,
  laps,
  bestLap,
  lapsLoading,
}: {
  idPrefix: string;
  tag: string;
  color: string;
  drivers: OpenF1Driver[];
  driverNumber: number | null;
  onDriver: (n: number) => void;
  lapChoice: 'best' | number;
  onLap: (choice: 'best' | number) => void;
  laps: TelemetryLap[];
  bestLap: TelemetryLap | null;
  lapsLoading: boolean;
}) {
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_190px]">
      <div>
        <label htmlFor={`${idPrefix}-driver`} className={LABEL_CLASS}>
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: color }} aria-hidden="true" />
          {tag}
        </label>
        <select
          id={`${idPrefix}-driver`}
          value={driverNumber ?? ''}
          onChange={(e) => onDriver(Number(e.target.value))}
          className={SELECT_CLASS}
        >
          {drivers.map((d) => (
            <option key={d.driver_number} value={d.driver_number}>
              {formatDriverLabel(d)}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={`${idPrefix}-lap`} className={LABEL_CLASS}>Lap</label>
        <select
          id={`${idPrefix}-lap`}
          value={lapChoice === 'best' ? 'best' : String(lapChoice)}
          onChange={(e) => onLap(e.target.value === 'best' ? 'best' : Number(e.target.value))}
          disabled={laps.length === 0}
          aria-busy={lapsLoading}
          className={`${SELECT_CLASS} font-mono`}
        >
          <option value="best">
            {bestLap ? `Best · L${bestLap.lap_number} (${formatLapTime(bestLap.lap_duration)})` : lapsLoading ? 'Loading laps…' : 'No timed laps'}
          </option>
          {laps.map((l) => (
            <option key={l.lap_number} value={l.lap_number}>
              {lapOptionLabel(l, bestLap?.lap_number)}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

export function DriverSummaryCard({
  tag,
  driver,
  lap,
  otherLap,
  summary,
  color,
  gap,
  step = 3,
}: {
  tag: string;
  driver: OpenF1Driver | null;
  lap: TelemetryLap | null;
  otherLap: TelemetryLap | null;
  summary: DriverTelemetrySummary | null;
  color: string;
  gap: number | null;
  step?: number;
}) {
  const name = driver?.full_name || driver?.broadcast_name || (driver ? `Driver #${driver.driver_number}` : tag);
  const metric = (label: string, value: string | null, tone = 'text-white') => (
    <div>
      <p className="text-[11px] uppercase tracking-wider text-gray-400">{label}</p>
      <p className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${tone}`}>{value ?? '—'}</p>
    </div>
  );
  const sectors = [
    ['S1', lap?.duration_sector_1, otherLap?.duration_sector_1],
    ['S2', lap?.duration_sector_2, otherLap?.duration_sector_2],
    ['S3', lap?.duration_sector_3, otherLap?.duration_sector_3],
  ] as const;
  const hasSectors = sectors.some(([, mine]) => typeof mine === 'number');

  return (
    <div
      className="tel-rise tel-crimson-surface relative overflow-hidden rounded-xl border border-rose-300/15 bg-surface p-4"
      style={{ '--tel-step': step } as React.CSSProperties}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[2px]"
        style={{ background: `linear-gradient(90deg, ${color}, rgba(190,72,84,0.35) 48%, transparent 80%)` }}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <DriverAvatar code={driver?.name_acronym ?? ''} name={name} team={driver?.team_name ?? ''} size={44} />
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-gray-400">
              {tag} · Lap {lap?.lap_number ?? '—'}
              {lap?.is_pit_out_lap ? ' · out lap' : ''}
            </p>
            <h2 className="truncate font-f1 text-base font-bold text-white">{name}</h2>
            <p className="truncate text-xs text-gray-400">{driver?.team_name ?? '—'}</p>
          </div>
        </div>
        <div className="text-right tabular-nums">
          <p className="font-f1 text-xl font-black text-white">{formatLapTime(lap?.lap_duration)}</p>
          {gap != null && Math.abs(gap) > 0.0005 && (
            <p className="font-mono text-xs font-semibold" style={{ color: gap < 0 ? '#34D399' : '#F87171' }}>
              {signedSeconds(gap)}
              <span className="sr-only">{gap < 0 ? ' faster' : ' slower'}</span>
            </p>
          )}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-x-2 gap-y-3 border-t border-gray-800/80 pt-3 sm:grid-cols-3">
        {metric('Top speed', summary ? `${summary.topSpeed} km/h` : null)}
        {metric('Avg speed', summary ? `${summary.avgSpeed} km/h` : null)}
        {metric('Max RPM', summary ? (summary.hasRpm === false || summary.maxRpm <= 0 ? 'N/A' : summary.maxRpm.toLocaleString()) : null)}
        {metric('Full throttle', summary ? `${summary.fullThrottlePct}%` : null, 'text-emerald-400')}
        {metric('Braking', summary ? `${summary.brakingPct}%` : null, 'text-red-400')}
        {metric('DRS open', summary ? (summary.hasDrs === false ? 'N/A' : `${summary.drsPct}%`) : null, 'text-sky-300')}
      </div>

      {hasSectors && (
        <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums text-gray-400">
          {sectors.map(([label, mine, other]) => {
            const faster = sectorTone(mine, other) === 'faster';
            return (
              <span key={label}>
                {label}{' '}
                <strong className={`font-mono ${faster ? 'text-emerald-300' : 'text-gray-200'}`}>
                  {formatSector(mine)}
                </strong>
                {faster && <span className="sr-only"> (faster than the other lap)</span>}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
