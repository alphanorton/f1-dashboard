import { useState } from 'react';
import { computeRaceDistanceKm } from '@/components/track/seasonCircuits';
import { ArrowLeftRight, GitCompareArrows } from 'lucide-react';

interface CircuitComparisonItem {
  id: string;
  name: string;
  city: string;
  country: string;
  length: number;
  laps: number;
  turns: number;
  sectors: number;
  raceDistance?: number;
  capacity: number;
}

interface CircuitTelemetrySummary {
  summary?: {
    avgCornerSpeedKmh?: number;
    topSpeedKmh?: number;
    heavyBrakingZones?: number;
  };
}

interface CircuitComparisonProps {
  circuits: CircuitComparisonItem[];
  telemetry?: Record<string, CircuitTelemetrySummary | undefined>;
  selectedCircuitId?: string;
}

interface MetricRow {
  label: string;
  left: number | undefined;
  right: number | undefined;
  unit: string;
  precision?: number;
}

function display(value: number | undefined, precision = 0) {
  return value === undefined || !Number.isFinite(value)
    ? '—'
    : value.toLocaleString('en-US', { minimumFractionDigits: precision, maximumFractionDigits: precision });
}

function delta(left: number | undefined, right: number | undefined, precision = 1) {
  if (left === undefined || right === undefined || !Number.isFinite(left) || !Number.isFinite(right)) return null;
  const difference = left - right;
  if (Math.abs(difference) < 0.0001) return 'Equal';
  const sign = difference > 0 ? '+' : '−';
  return `${sign}${Math.abs(difference).toFixed(precision)}`;
}

export function CircuitComparison({
  circuits,
  telemetry = {},
  selectedCircuitId,
}: CircuitComparisonProps) {
  const initialLeft = selectedCircuitId && circuits.some((circuit) => circuit.id === selectedCircuitId)
    ? selectedCircuitId
    : circuits[0]?.id ?? '';
  const [leftId, setLeftId] = useState(initialLeft);
  const [rightId, setRightId] = useState(
    () => circuits.find((circuit) => circuit.id !== initialLeft)?.id ?? '',
  );

  const left = circuits.find((circuit) => circuit.id === leftId);
  const right = circuits.find((circuit) => circuit.id === rightId);
  if (!left || !right) return null;

  const leftTelemetry = telemetry[left.id]?.summary;
  const rightTelemetry = telemetry[right.id]?.summary;

  const rows: MetricRow[] = [
    { label: 'Lap length', left: left.length, right: right.length, unit: 'km', precision: 3 },
    { label: 'Race distance', left: computeRaceDistanceKm(left) ?? undefined, right: computeRaceDistanceKm(right) ?? undefined, unit: 'km', precision: 3 },
    { label: 'Race laps', left: left.laps, right: right.laps, unit: 'laps' },
    { label: 'Turns', left: left.turns, right: right.turns, unit: 'turns' },
    { label: 'Sectors', left: left.sectors, right: right.sectors, unit: 'sectors' },
    { label: 'Spectator capacity', left: left.capacity > 0 ? left.capacity : undefined, right: right.capacity > 0 ? right.capacity : undefined, unit: 'people' },
    { label: 'Average corner speed', left: leftTelemetry?.avgCornerSpeedKmh, right: rightTelemetry?.avgCornerSpeedKmh, unit: 'km/h' },
    { label: 'Top speed', left: leftTelemetry?.topSpeedKmh, right: rightTelemetry?.topSpeedKmh, unit: 'km/h' },
    { label: 'Heavy braking zones', left: leftTelemetry?.heavyBrakingZones, right: rightTelemetry?.heavyBrakingZones, unit: 'zones' },
  ];

  const handleLeftChange = (id: string) => {
    setLeftId(id);
    if (id === rightId) setRightId(circuits.find((circuit) => circuit.id !== id)?.id ?? '');
  };

  const handleRightChange = (id: string) => {
    setRightId(id);
    if (id === leftId) setLeftId(circuits.find((circuit) => circuit.id !== id)?.id ?? '');
  };

  return (
    <section className="rc-crimson-surface overflow-hidden rounded-2xl border" aria-labelledby="circuit-comparison-title">
      <div className="flex flex-wrap items-center gap-3 border-b border-rose-300/15 px-4 py-4 sm:px-5">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-f1-red/30 bg-f1-red/15 text-[#FF5A5A]">
          <GitCompareArrows className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#FF5A5A]">Circuit analytics</p>
          <h2 id="circuit-comparison-title" className="text-base font-extrabold tracking-tight text-white sm:text-lg">Circuit face-off</h2>
          <p className="text-xs text-gray-400">Compare verified circuit specifications and available telemetry</p>
        </div>
      </div>

      <div className="grid gap-3 p-4 sm:grid-cols-[1fr_auto_1fr] sm:items-end sm:p-5">
        <label className="block min-w-0">
          <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-[0.15em] text-gray-400">Circuit A</span>
          <select aria-label="First circuit" value={leftId} onChange={(event) => handleLeftChange(event.target.value)} className="min-h-11 w-full min-w-0 rounded-lg border border-rose-300/20 bg-[#100b12] px-3 text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-f1-red">
            {circuits.map((circuit) => <option key={circuit.id} value={circuit.id} disabled={circuit.id === rightId}>{circuit.name}</option>)}
          </select>
        </label>
        <span className="hidden h-10 w-10 items-center justify-center rounded-full border border-rose-300/15 bg-white/[0.04] text-gray-400 sm:flex">
          <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
        </span>
        <label className="block min-w-0">
          <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-[0.15em] text-gray-400">Circuit B</span>
          <select aria-label="Second circuit" value={rightId} onChange={(event) => handleRightChange(event.target.value)} className="min-h-11 w-full min-w-0 rounded-lg border border-rose-300/20 bg-[#100b12] px-3 text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-f1-red">
            {circuits.map((circuit) => <option key={circuit.id} value={circuit.id} disabled={circuit.id === leftId}>{circuit.name}</option>)}
          </select>
        </label>
      </div>

      <div className="overflow-x-auto border-t border-rose-300/15">
        <table className="responsive-card-table w-full min-w-[540px] border-collapse text-left">
          <thead>
            <tr className="bg-[#140f15]">
              <th scope="col" className="w-[34%] px-4 py-3 text-[11px] font-bold uppercase tracking-[0.14em] text-gray-400 sm:px-5">Metric</th>
              <th scope="col" className="px-3 py-3 text-xs font-bold text-white">{left.name}</th>
              <th scope="col" className="px-3 py-3 text-xs font-bold text-white">{right.name}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const difference = delta(row.left, row.right, row.precision ?? 1);
              return (
                <tr key={row.label} className="border-t border-white/[0.06] transition-colors hover:bg-white/[0.025]">
                  <th scope="row" className="px-4 py-3 text-xs font-medium text-gray-300 sm:px-5">
                    {row.label}
                    <span className="mt-0.5 block text-[11px] uppercase tracking-wide text-gray-500">{row.unit}</span>
                    {difference && (
                      <span className="mt-1 block text-[11px] font-semibold text-rose-300">
                        {difference === 'Equal' ? 'Equal' : `A − B: ${difference} ${row.unit}`}
                      </span>
                    )}
                  </th>
                  <td data-label={left.name} className="px-3 py-3 font-mono text-sm font-bold tabular-nums text-white">{display(row.left, row.precision)}{row.left !== undefined && row.unit === 'km' ? ' km' : ''}</td>
                  <td data-label={right.name} className="px-3 py-3 font-mono text-sm font-bold tabular-nums text-white">{display(row.right, row.precision)}{row.right !== undefined && row.unit === 'km' ? ' km' : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="border-t border-white/[0.06] px-4 py-3 text-[11px] leading-relaxed text-gray-500 sm:px-5">
        A dash means the source dataset does not provide that metric for the selected circuit. Telemetry values are shown only when available in the bundled circuit dataset.
      </p>
    </section>
  );
}
