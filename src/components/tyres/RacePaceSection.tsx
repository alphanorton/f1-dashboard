import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Gauge, Info } from 'lucide-react';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { EmptyState } from '@/components/ui/EmptyState';
import {
  COMPOUND_META,
  analyseRacePace,
  fetchRacePaceData,
  formatPaceLapTime,
  teamColorStyle,
  type CompoundDegradation,
  type DriverRow,
  type OpenF1Stint,
  type StintCompoundKey,
} from '@/lib/tyreStrategyApi';

const COMPOUND_LINE_COLORS: Record<StintCompoundKey, string> = {
  SOFT: '#ef4444',
  MEDIUM: '#facc15',
  HARD: '#e5e7eb',
  INTERMEDIATE: '#34d399',
  WET: '#60a5fa',
  UNKNOWN: '#64748b',
};

function signed(value: number | null, digits = 3): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return `${value > 0 ? '+' : ''}${value.toFixed(digits)}s`;
}

function DegradationChart({ compounds }: { compounds: CompoundDegradation[] }) {
  const series = compounds.filter((c) => c.ageBuckets.length >= 3);
  if (series.length === 0) return null;
  const width = 640;
  const height = 220;
  const pad = { left: 44, right: 12, top: 12, bottom: 30 };
  const ages = series.flatMap((c) => c.ageBuckets.map((b) => b.age));
  const deltas = series.flatMap((c) => c.ageBuckets.map((b) => b.medianDeltaSec));
  const minAge = Math.min(...ages);
  const maxAge = Math.max(...ages);
  const minDelta = Math.min(0, ...deltas);
  const maxDelta = Math.max(0, ...deltas);
  const spanAge = Math.max(1, maxAge - minAge);
  const spanDelta = Math.max(0.5, maxDelta - minDelta);
  const x = (age: number) => pad.left + ((age - minAge) / spanAge) * (width - pad.left - pad.right);
  const y = (delta: number) => pad.top + (1 - (delta - minDelta) / spanDelta) * (height - pad.top - pad.bottom);

  return (
    <figure className="min-w-0">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full"
        role="img"
        aria-label="Median lap-time delta versus the field, by tyre age, for each compound. Lines rising to the right mean pace falling away as tyres age."
      >
        <line x1={pad.left} x2={width - pad.right} y1={y(0)} y2={y(0)} stroke="rgba(255,255,255,0.25)" strokeDasharray="4 4" />
        <text x={pad.left - 6} y={y(0) + 4} textAnchor="end" fontSize="11" fill="#9ca3af">field</text>
        <text x={pad.left} y={height - 8} fontSize="11" fill="#9ca3af">Tyre age {minAge} laps</text>
        <text x={width - pad.right} y={height - 8} textAnchor="end" fontSize="11" fill="#9ca3af">{maxAge} laps</text>
        <text x={pad.left - 6} y={y(maxDelta) + 4} textAnchor="end" fontSize="11" fill="#9ca3af">{signed(maxDelta, 1)}</text>
        <text x={pad.left - 6} y={y(minDelta) + 4} textAnchor="end" fontSize="11" fill="#9ca3af">{signed(minDelta, 1)}</text>
        {series.map((compound) => (
          <g key={compound.compoundKey}>
            <polyline
              fill="none"
              stroke={COMPOUND_LINE_COLORS[compound.compoundKey]}
              strokeWidth="2.5"
              points={compound.ageBuckets.map((b) => `${x(b.age)},${y(b.medianDeltaSec)}`).join(' ')}
            />
            {compound.ageBuckets.map((b) => (
              <circle key={b.age} cx={x(b.age)} cy={y(b.medianDeltaSec)} r="3" fill={COMPOUND_LINE_COLORS[compound.compoundKey]}>
                <title>{`${COMPOUND_META[compound.compoundKey].label}, tyre age ${b.age}: ${signed(b.medianDeltaSec)} vs field (${b.laps} laps)`}</title>
              </circle>
            ))}
          </g>
        ))}
      </svg>
      <figcaption className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-gray-400">
        {series.map((compound) => (
          <span key={compound.compoundKey} className="inline-flex items-center gap-1.5">
            <span className="h-2 w-4 rounded-full" style={{ backgroundColor: COMPOUND_LINE_COLORS[compound.compoundKey] }} aria-hidden="true" />
            {COMPOUND_META[compound.compoundKey].label}
          </span>
        ))}
        <span>Each point is the median of at least 3 counted laps at that tyre age.</span>
      </figcaption>
    </figure>
  );
}

/**
 * Race pace + tyre degradation for one finished session. Deliberately
 * lazy: lap data for a whole race is only fetched when the user asks, so
 * the stint timeline above never waits on it.
 */
export function RacePaceSection({
  sessionKey,
  meetingTitle,
  driverRows,
  stints,
}: {
  sessionKey: number;
  meetingTitle: string;
  driverRows: DriverRow[];
  stints: OpenF1Stint[];
}) {
  const [requested, setRequested] = useState(false);
  const query = useQuery({
    queryKey: ['tyre', 'race-pace', sessionKey],
    queryFn: () => fetchRacePaceData(sessionKey),
    enabled: requested,
    staleTime: 6 * 60 * 60 * 1000,
    retry: false,
  });

  const analysis = useMemo(
    () => (query.data ? analyseRacePace(query.data.laps, stints, query.data.raceControl) : null),
    [query.data, stints],
  );
  const driverByNumber = useMemo(
    () => new Map(driverRows.map((row) => [row.driverNumber, row])),
    [driverRows],
  );

  const quickest = analysis?.drivers[0] ?? null;
  const quickestName = quickest
    ? driverByNumber.get(quickest.driverNumber)?.name ?? `Driver ${quickest.driverNumber}`
    : null;

  return (
    <section className="min-w-0 overflow-hidden rounded-xl border border-gray-700/50 bg-muted/40 p-4 sm:p-5" aria-label="Race pace and tyre degradation">
      <div className="flex min-w-0 flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-f1-redText">Post-session analysis</p>
          <h2 className="mt-1 flex items-center gap-2 font-f1 text-sm font-bold uppercase tracking-wider text-white">
            <Gauge className="h-4 w-4 text-rose-400" aria-hidden="true" />
            Race pace &amp; tyre degradation
          </h2>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-gray-400">
            {meetingTitle} · who was actually quick over a stint, and how pace fell away as tyres aged.
            Built from historical OpenF1 lap data after the session — this is not live timing.
          </p>
        </div>
        {!requested && (
          <button
            type="button"
            onClick={() => setRequested(true)}
            className="min-h-11 shrink-0 rounded-lg bg-f1-red px-4 text-sm font-bold text-white transition hover:bg-red-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            Show race pace &amp; degradation
          </button>
        )}
      </div>

      {requested && query.isLoading && (
        <div className="py-8">
          <TableSkeleton rows={5} message="Loading historical lap data for race pace..." />
          <p className="mt-2 text-center text-xs text-gray-400">
            Bundled snapshot first; the OpenF1 API is only used for races not bundled yet.
          </p>
        </div>
      )}

      {requested && query.isError && (
        <div className="py-6">
          <ErrorState
            title="Could not load race pace"
            message={query.error instanceof Error ? query.error.message : 'Lap data request failed'}
            onRetry={() => void query.refetch()}
            className="mx-auto max-w-md"
          />
        </div>
      )}

      {requested && query.isSuccess && analysis && analysis.drivers.length === 0 && (
        <EmptyState
          title="No countable race laps for this session"
          message="OpenF1 returned no usable lap times here (for example a sprint-format or shortened session), so no pace figures are shown rather than guessed."
          className="mx-auto max-w-xl py-8"
        />
      )}

      {requested && query.isSuccess && analysis && analysis.drivers.length > 0 && (
        <div className="mt-4 space-y-5">
          {quickest && quickestName && (
            <p className="rounded-lg border border-white/10 bg-black/20 px-3.5 py-3 text-sm leading-relaxed text-gray-200">
              <strong className="text-white">{quickestName}</strong> had the strongest typical pace:{' '}
              {quickest.medianDeltaToFieldSec != null
                ? `a median lap ${Math.abs(quickest.medianDeltaToFieldSec).toFixed(3)}s ${quickest.medianDeltaToFieldSec < 0 ? 'faster' : 'slower'} than the field's middle on the same lap`
                : `a median lap of ${formatPaceLapTime(quickest.medianSec)}`}
              {' '}across {quickest.countedLaps} counted laps. The median (not the average) is used so one
              traffic lap does not distort a driver&apos;s pace; “spread” shows how consistent they were —
              smaller is steadier.
            </p>
          )}

          <div className="overflow-x-auto">
            <table className="responsive-card-table w-full min-w-[640px] text-left text-xs">
              <caption className="sr-only">Race pace by driver, ordered by normalised median pace</caption>
              <thead>
                <tr className="border-b border-gray-700/60 text-[11px] uppercase tracking-wider text-gray-400">
                  <th scope="col" className="py-2 pr-3">Pace rank</th>
                  <th scope="col" className="py-2 pr-3">Driver</th>
                  <th scope="col" className="py-2 pr-3">Median lap</th>
                  <th scope="col" className="py-2 pr-3">vs quickest median</th>
                  <th scope="col" className="py-2 pr-3">vs field / lap</th>
                  <th scope="col" className="py-2 pr-3">Mean</th>
                  <th scope="col" className="py-2 pr-3">Spread (IQR)</th>
                  <th scope="col" className="py-2">Laps counted</th>
                </tr>
              </thead>
              <tbody>
                {analysis.drivers.map((driver, index) => {
                  const row = driverByNumber.get(driver.driverNumber);
                  return (
                    <tr key={driver.driverNumber} className="border-b border-gray-800/70 text-gray-200">
                      <td data-label="Pace rank" className="py-2 pr-3 font-mono tabular-nums">{index + 1}</td>
                      <td data-label="Driver" className="py-2 pr-3">
                        <span className="inline-flex min-w-0 items-center gap-2">
                          <span
                            className="h-6 w-1 shrink-0 rounded-full"
                            style={teamColorStyle(row?.teamColour ?? null) || { backgroundColor: '#64748b' }}
                            aria-hidden="true"
                          />
                          <span className="min-w-0">
                            <span className="block truncate font-semibold text-white">
                              {row?.name ?? `Driver ${driver.driverNumber}`}
                              {row?.position != null ? <span className="ml-1.5 font-mono text-[11px] text-gray-400">finished P{row.position}</span> : null}
                            </span>
                            <span className="block truncate text-[11px] text-gray-400">{row?.team ?? ''}</span>
                          </span>
                        </span>
                      </td>
                      <td data-label="Median lap" className="py-2 pr-3 font-mono tabular-nums">{formatPaceLapTime(driver.medianSec)}</td>
                      <td data-label="Vs quickest median" className="py-2 pr-3 font-mono tabular-nums">{index === 0 ? '—' : signed(driver.gapToQuickestMedianSec)}</td>
                      <td data-label="Vs field / lap" className="py-2 pr-3 font-mono tabular-nums">{signed(driver.medianDeltaToFieldSec)}</td>
                      <td data-label="Mean" className="py-2 pr-3 font-mono tabular-nums">{formatPaceLapTime(driver.meanSec)}</td>
                      <td data-label="Spread (IQR)" className="py-2 pr-3 font-mono tabular-nums">{driver.spreadIqrSec.toFixed(3)}s</td>
                      <td data-label="Laps counted" className="py-2 font-mono tabular-nums">{driver.countedLaps}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {analysis.compounds.length > 0 && (
            <div>
              <h3 className="font-f1 text-xs font-bold uppercase tracking-wider text-white">
                Tyre degradation by compound
              </h3>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-gray-400">
                How much slower laps got as each compound aged, measured against the field on the same lap
                so fuel burn and track improvement do not hide the drop-off. A rising line means the tyre
                was falling away; a flat line means it held on.
              </p>
              <div className="mt-3">
                <DegradationChart compounds={analysis.compounds} />
              </div>
              <div className="mt-3 overflow-x-auto">
                <table className="responsive-card-table w-full min-w-[560px] text-left text-xs">
                  <caption className="sr-only">Tyre degradation summary by compound</caption>
                  <thead>
                    <tr className="border-b border-gray-700/60 text-[11px] uppercase tracking-wider text-gray-400">
                      <th scope="col" className="py-2 pr-3">Compound</th>
                      <th scope="col" className="py-2 pr-3">Counted laps</th>
                      <th scope="col" className="py-2 pr-3">Drop-off per lap of tyre age</th>
                      <th scope="col" className="py-2 pr-3">Fresh (age ≤5) vs field</th>
                      <th scope="col" className="py-2">Worn (age ≥12) vs field</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analysis.compounds.map((compound) => (
                      <tr key={compound.compoundKey} className="border-b border-gray-800/70 text-gray-200">
                        <td data-label="Compound" className="py-2 pr-3 font-semibold text-white">{COMPOUND_META[compound.compoundKey].label}</td>
                        <td data-label="Counted laps" className="py-2 pr-3 font-mono tabular-nums">{compound.countedLaps}</td>
                        <td data-label="Drop-off per lap of tyre age" className="py-2 pr-3 font-mono tabular-nums">
                          {compound.slopeSecPerLapOfAge != null
                            ? `${signed(compound.slopeSecPerLapOfAge)} / lap of age`
                            : 'Not enough laps to estimate'}
                        </td>
                        <td data-label="Fresh vs field" className="py-2 pr-3 font-mono tabular-nums">{signed(compound.earlyMedianDeltaSec)}</td>
                        <td data-label="Worn vs field" className="py-2 font-mono tabular-nums">{signed(compound.lateMedianDeltaSec)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="flex items-start gap-2 rounded-lg border border-white/10 bg-black/20 px-3.5 py-3 text-[11px] leading-relaxed text-gray-400">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-300" aria-hidden="true" />
            <p>
              <strong className="text-gray-200">Methodology &amp; limits.</strong>{' '}
              {analysis.countedLaps} laps counted; excluded {analysis.excluded.firstLap} first laps,{' '}
              {analysis.excluded.pitInOut} pit in/out laps, {analysis.excluded.neutralised} safety-car/VSC/red-flag
              laps{analysis.neutralisedLaps.length > 0 ? ` (laps ${analysis.neutralisedLaps.join(', ')})` : ''},{' '}
              {analysis.excluded.outlier} outliers (slower than a driver&apos;s median + max(4s, 5%), which also
              catches traffic and yellow-flag laps race control does not label per car), and{' '}
              {analysis.excluded.invalid} laps with no usable time.
              {!query.data.raceControlAvailable &&
                ' Race-control data could not be loaded, so neutralised laps were only removed by the outlier filter — treat this race with extra caution.'}{' '}
              Each lap is normalised against the field median on that lap number, removing most fuel-burn and
              track-evolution effects; there is no separate fuel correction, and traffic, DRS trains and
              different strategies still affect the numbers. Degradation is a field-wide association between
              tyre age and pace, not a pure measure of one car&apos;s tyre wear. Source: OpenF1 historical
              (post-session) data
              {query.data.fromBundle
                ? ', served from the bundled snapshot in this site (no live API call)'
                : query.data.fromCache
                  ? ', served from this browser’s cache'
                  : ''}
              ; OpenF1 free access is restricted while a session is running.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
