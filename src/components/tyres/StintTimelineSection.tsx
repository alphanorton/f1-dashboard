import React from 'react';
import clsx from 'clsx';
import { BarChart3, CircleDot, Clock, Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import type { TyreCompoundKey } from '@/pages/TireStrategy.helpers';
import {
  COMPOUND_META,
  teamColorStyle,
  type DriverRow,
  type StintCompoundKey,
} from '@/lib/tyreStrategyApi';

export interface CompoundStatItem {
  key: StintCompoundKey;
  meta: (typeof COMPOUND_META)[StintCompoundKey];
  stints: number;
  laps: number;
}

export function CompoundSummarySection({
  compoundStats,
  totalVerifiedLaps,
  verifiedStintCount,
  omittedStintCount,
  compoundFilter,
  onCompoundFilterChange,
}: {
  compoundStats: CompoundStatItem[];
  totalVerifiedLaps: number;
  verifiedStintCount: number;
  omittedStintCount: number;
  compoundFilter: 'ALL' | TyreCompoundKey;
  onCompoundFilterChange: (next: 'ALL' | TyreCompoundKey) => void;
}) {
  return (
    <section className="min-w-0 overflow-hidden rounded-xl border border-gray-700/50 bg-muted/40 p-4 sm:p-5">
      <div className="mb-4 flex min-w-0 flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <BarChart3 className="h-4 w-4 shrink-0 text-f1-red" />
          <div className="min-w-0">
            <h2 className="font-f1 text-sm font-bold uppercase tracking-widest text-white">Race compound usage</h2>
          </div>
        </div>
        <div className="flex gap-5 text-left sm:text-right">
          <div>
            <p className="font-f1 text-lg font-bold text-white tabular-nums">{verifiedStintCount}</p>
            <p className="text-[10px] uppercase tracking-wider text-gray-400">Stints</p>
          </div>
          <div>
            <p className="font-f1 text-lg font-bold text-white tabular-nums">{totalVerifiedLaps}</p>
            <p className="text-[10px] uppercase tracking-wider text-gray-400">Laps</p>
          </div>
        </div>
      </div>

      {compoundStats.length > 0 ? (
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {compoundStats.map(({ key, meta, stints, laps }) => {
            const share = totalVerifiedLaps > 0 ? Math.round((laps / totalVerifiedLaps) * 100) : 0;
            const activeFilter = compoundFilter === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => onCompoundFilterChange(activeFilter ? 'ALL' : (key as TyreCompoundKey))}
                aria-pressed={activeFilter}
                className={clsx(
                  'min-w-0 rounded-xl border p-3 text-left transition',
                  activeFilter
                    ? 'border-f1-red bg-f1-red/10'
                    : 'border-gray-700/60 bg-surface/80 hover:border-gray-500',
                )}
              >
                <div className="mb-3 flex items-center gap-2">
                  <span className={clsx('h-3 w-3 shrink-0 rounded-full ring-2', meta.solid, meta.ring)} />
                  <span className="truncate text-sm font-bold text-white">{meta.label}</span>
                  <span className="ml-auto font-mono text-xs text-gray-400 tabular-nums">{share}%</span>
                </div>
                <div className="mb-2 h-2 overflow-hidden rounded-full bg-gray-800">
                  <div className={clsx('h-full rounded-full transition-all', meta.solid)} style={{ width: `${share}%` }} />
                </div>
                <div className="flex items-center justify-between text-xs text-gray-400 tabular-nums">
                  <span>{stints} stints</span>
                  <span>{laps} laps</span>
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <p className="rounded-lg border border-gray-700/60 bg-surface p-4 text-sm text-gray-400">
          No tyre compound records available for this session yet.
        </p>
      )}

      {omittedStintCount > 0 && (
        <p className="mt-4 flex items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-xs leading-relaxed text-amber-100/80">
          <CircleDot className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <span>
            {omittedStintCount} stint(s) are missing tyre compound labels from the timing feed.
          </span>
        </p>
      )}
    </section>
  );
}

export function DriverStintTimelineSection({
  meetingTitle,
  filteredDriverRows,
  timelineMaxLap,
  timelineTicks,
  driverSearch,
  onDriverSearchChange,
  compoundFilter,
  onCompoundFilterChange,
  compoundLegend,
  selectedDriverNumber,
  onSelectDriver,
}: {
  meetingTitle: string;
  filteredDriverRows: DriverRow[];
  timelineMaxLap: number;
  timelineTicks: number[];
  driverSearch: string;
  onDriverSearchChange: (value: string) => void;
  compoundFilter: 'ALL' | TyreCompoundKey;
  onCompoundFilterChange: (next: 'ALL' | TyreCompoundKey) => void;
  compoundLegend: Array<{ key: TyreCompoundKey; meta: (typeof COMPOUND_META)[StintCompoundKey] }>;
  selectedDriverNumber: number | null;
  onSelectDriver: (driverNumber: number | null) => void;
}) {
  return (
    <section className="min-w-0 overflow-hidden rounded-xl border border-gray-700/50 bg-muted/40 p-4 sm:p-5">
      <div className="mb-4 flex min-w-0 flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <p className="text-xs uppercase tracking-widest text-gray-400">Stint timeline &amp; tyres per driver</p>
          <p className="break-words font-f1 text-sm font-bold text-white">
            {meetingTitle} · {filteredDriverRows.length} drivers · {timelineMaxLap} laps
          </p>
        </div>

        <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="relative w-full min-w-0 sm:w-56">
            <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <Input
              aria-label="Filter drivers in stint timeline"
              placeholder="Search driver or team..."
              value={driverSearch}
              onChange={(e) => onDriverSearchChange(e.target.value)}
              className="h-10 w-full border-gray-700 bg-surface pr-9 text-xs text-white placeholder:text-gray-400 sm:h-9"
            />
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onCompoundFilterChange('ALL')}
              aria-pressed={compoundFilter === 'ALL'}
              className={clsx(
                'min-h-10 rounded-lg border px-2.5 text-xs font-semibold transition sm:min-h-9',
                compoundFilter === 'ALL'
                  ? 'border-f1-red bg-f1-red text-white'
                  : 'border-gray-700 bg-surface text-gray-300 hover:border-gray-500',
              )}
            >
              All
            </button>
            {compoundLegend.map(({ key, meta }) => (
              <button
                key={key}
                type="button"
                onClick={() => onCompoundFilterChange(compoundFilter === key ? 'ALL' : key)}
                aria-pressed={compoundFilter === key}
                className={clsx(
                  'inline-flex min-h-10 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition sm:min-h-9',
                  compoundFilter === key ? meta.chip : 'border-gray-700 bg-surface text-gray-300 hover:border-gray-500',
                )}
              >
                <span className={clsx('h-2.5 w-2.5 shrink-0 rounded-full', meta.solid)} />
                {meta.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Mobile Driver Stint Cards */}
      <div className="space-y-2.5 md:hidden">
        {filteredDriverRows.map((row) => {
          const isSelected = row.driverNumber === selectedDriverNumber;
          return (
            <button
              key={`mobile-${row.driverNumber}`}
              type="button"
              onClick={() => onSelectDriver(isSelected ? null : row.driverNumber)}
              aria-pressed={isSelected}
              className={clsx(
                'block w-full min-w-0 rounded-xl border p-3 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red',
                isSelected
                  ? 'border-f1-red bg-f1-red/[0.08]'
                  : 'border-gray-700/60 bg-surface/85 hover:border-gray-600',
              )}
            >
              <div className="flex min-w-0 items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-7 w-1.5 shrink-0 rounded-full"
                    style={teamColorStyle(row.teamColour) || { backgroundColor: '#4b5563' }}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-xs font-black text-white">{row.acronym}</span>
                      <span className="truncate text-sm font-bold text-white">{row.name}</span>
                    </div>
                    <p className="truncate text-[11px] text-gray-400">{row.team}</p>
                  </div>
                </div>
                <div className="shrink-0 text-right font-mono text-[11px] text-gray-400 tabular-nums">
                  <span className="block font-bold text-gray-200">{row.totalStints}S · {row.maxLap}L</span>
                  {row.pitLaps.length > 0 && (
                    <span>{row.pitLaps.length} {row.pitLaps.length === 1 ? 'pit' : 'pits'}</span>
                  )}
                </div>
              </div>

              <div className="relative mt-2.5 h-6 w-full overflow-hidden rounded-md bg-black/30">
                {row.stints.map((stint) => {
                  const start = Math.max(stint.lapStart - 1, 0);
                  const endLap = stint.lapEnd ?? row.maxLap;
                  const width = Math.max(endLap - start, 1);
                  const widthPct = timelineMaxLap > 0 ? (width / timelineMaxLap) * 100 : 0;
                  const meta = COMPOUND_META[stint.compoundKey];
                  const dimmed = compoundFilter !== 'ALL' && stint.compoundKey !== compoundFilter;
                  return (
                    <span
                      key={`mbar-${stint.key}`}
                      className={clsx(
                        'absolute inset-y-[2px] flex items-center justify-center overflow-hidden rounded px-1 text-[10px] font-black ring-1 ring-inset ring-black/30',
                        meta.solid,
                        meta.barText,
                        stint.compoundKey === 'UNKNOWN' && 'border border-dashed border-slate-400/50',
                        dimmed && 'opacity-20',
                      )}
                      style={{
                        left: `${(start / timelineMaxLap) * 100}%`,
                        width: `max(10px, calc(${widthPct}% - 2px))`,
                      }}
                    >
                      {widthPct >= 9 && (
                        <span className="truncate font-mono tabular-nums">{meta.short}</span>
                      )}
                    </span>
                  );
                })}
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {row.stints.map((stint, idx) => {
                  const meta = COMPOUND_META[stint.compoundKey];
                  const dimmed = compoundFilter !== 'ALL' && stint.compoundKey !== compoundFilter;
                  const pitAfter = idx < row.stints.length - 1 ? stint.lapEnd : null;
                  return (
                    <React.Fragment key={`mchip-${stint.key}`}>
                      <span
                        className={clsx(
                          'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums',
                          meta.chip,
                          dimmed && 'opacity-30',
                        )}
                      >
                        <span
                          className={clsx(
                            'inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-black',
                            meta.badge,
                          )}
                        >
                          {meta.short}
                        </span>
                        <span>{meta.label}</span>
                        <span className="opacity-90">
                          L{stint.lapStart}–{stint.lapEnd ?? '?'}
                        </span>
                        {stint.lapCount > 0 && (
                          <span className="opacity-75">({stint.lapCount}L)</span>
                        )}
                      </span>
                      {pitAfter != null && (
                        <span className="font-mono text-[10px] font-bold text-gray-400 tabular-nums">
                          → Pit L{pitAfter}
                        </span>
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
            </button>
          );
        })}

        {filteredDriverRows.length === 0 && (
          <p className="py-6 text-center text-sm text-gray-400">No drivers match the current filter.</p>
        )}
      </div>

      {/* Desktop Proportional Stint Timeline */}
      <div className="hidden overflow-x-auto md:block">
        <div className="min-w-[680px] space-y-2">
          {filteredDriverRows.map((row) => {
            const isSelected = row.driverNumber === selectedDriverNumber;
            return (
              <button
                key={row.driverNumber}
                type="button"
                onClick={() => onSelectDriver(isSelected ? null : row.driverNumber)}
                aria-pressed={isSelected}
                className={clsx(
                  'grid w-full grid-cols-[175px_1fr] items-start gap-3 rounded-xl border px-3 py-2 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red',
                  isSelected
                    ? 'border-f1-red/60 bg-f1-red/5'
                    : 'border-transparent hover:border-gray-700/70 hover:bg-white/[0.03]',
                )}
              >
                <span className="min-w-0 pt-0.5">
                  <span className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={teamColorStyle(row.teamColour)}
                    />
                    <span className="truncate font-mono text-xs font-bold text-white">{row.acronym}</span>
                    <span className="ml-auto font-mono text-[10px] text-gray-400 tabular-nums">
                      {row.totalStints}S{row.pitLaps.length > 0 ? ` · ${row.pitLaps.length}P` : ''}
                    </span>
                  </span>
                  <span className="block truncate text-xs text-gray-400">{row.name}</span>
                </span>

                <span className="min-w-0 space-y-1.5">
                  <span className="relative block h-7 rounded bg-black/25">
                    {timelineTicks.slice(0, -1).map((lap) => (
                      <span
                        key={`grid-${lap}`}
                        aria-hidden="true"
                        className="absolute inset-y-0 w-px bg-white/[0.07]"
                        style={{ left: `${(lap / timelineMaxLap) * 100}%` }}
                      />
                    ))}
                    {row.stints.map((stint) => {
                      const start = stint.lapStart != null ? Math.max(stint.lapStart - 1, 0) : null;
                      const width = stint.lapEnd != null && start != null ? Math.max(stint.lapEnd - start, 1) : null;
                      const meta = COMPOUND_META[stint.compoundKey];
                      if (start == null) return null;
                      const widthPct = width != null ? (width / timelineMaxLap) * 100 : 0;
                      const dimmed = compoundFilter !== 'ALL' && stint.compoundKey !== compoundFilter;
                      return (
                        <span
                          key={stint.key}
                          title={`Stint ${stint.stintNumber} - ${meta.label}${stint.ageAtStart != null ? ` - age ${stint.ageAtStart} at start` : ''}${stint.lapEnd != null ? ` - laps ${stint.lapStart}-${stint.lapEnd}` : ` from lap ${stint.lapStart}`}`}
                          className={clsx(
                            'absolute inset-y-[3px] flex items-center justify-center overflow-hidden rounded-md px-1 text-[10px] font-black ring-1 ring-inset ring-black/30 transition-opacity',
                            meta.solid,
                            meta.barText,
                            stint.compoundKey === 'UNKNOWN' && 'border border-dashed border-slate-400/50',
                            stint.lapEnd == null &&
                              'opacity-70 [background-image:repeating-linear-gradient(45deg,rgba(0,0,0,0.3)_0_6px,transparent_6px_12px)]',
                            dimmed && 'opacity-20',
                            isSelected && 'ring-2 ring-white/80',
                          )}
                          style={{
                            left: `${(start / timelineMaxLap) * 100}%`,
                            width: width != null ? `max(8px, calc(${widthPct}% - 2px))` : '40px',
                          }}
                        >
                          {widthPct >= 5.5 && (
                            <span className="truncate font-mono tabular-nums">
                              {meta.short}
                              {widthPct >= 11 && stint.lapCount > 0 ? ` · ${stint.lapCount}L` : ''}
                            </span>
                          )}
                        </span>
                      );
                    })}
                  </span>

                  <span className="flex flex-wrap items-center gap-1.5">
                    {row.stints.map((stint, idx) => {
                      const meta = COMPOUND_META[stint.compoundKey];
                      const dimmed = compoundFilter !== 'ALL' && stint.compoundKey !== compoundFilter;
                      const pitAfter = idx < row.stints.length - 1 ? stint.lapEnd : null;
                      return (
                        <React.Fragment key={`dchip-${stint.key}`}>
                          <span
                            className={clsx(
                              'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums',
                              meta.chip,
                              dimmed && 'opacity-25',
                            )}
                          >
                            <span
                              className={clsx(
                                'inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full text-[8px] font-black',
                                meta.badge,
                              )}
                            >
                              {meta.short}
                            </span>
                            <span>{meta.label}</span>
                            <span className="opacity-90">
                              L{stint.lapStart}–{stint.lapEnd ?? '?'}
                            </span>
                          </span>
                          {pitAfter != null && (
                            <span className="font-mono text-[10px] text-gray-500 tabular-nums">
                              Pit L{pitAfter}
                            </span>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </span>
                </span>
              </button>
            );
          })}

          {filteredDriverRows.length === 0 && (
            <p className="py-6 text-center text-sm text-gray-400">No drivers match the current filter.</p>
          )}

          <div
            aria-hidden="true"
            className="mt-1 grid grid-cols-[175px_1fr] gap-3 border border-transparent px-3 text-[11px] text-gray-400 tabular-nums"
          >
            <span className="text-right font-mono uppercase tracking-wider text-gray-500">Lap</span>
            <span className="relative block h-5">
              {timelineTicks.map((lap, i) => {
                const last = i === timelineTicks.length - 1;
                return (
                  <span
                    key={`tick-${lap}`}
                    className={clsx('absolute top-0 font-mono', last ? 'right-0' : '-translate-x-1/2')}
                    style={last ? undefined : { left: `${(lap / timelineMaxLap) * 100}%` }}
                  >
                    {lap}
                  </span>
                );
              })}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}


/** Side-by-side comparison built only from recorded race stint and pit-stop data. */
export function DriverStrategyComparison({ meetingTitle, driverRows }: { meetingTitle: string; driverRows: DriverRow[] }) {
  const [pair, setPair] = React.useState<[number | null, number | null]>([null, null]);
  React.useEffect(() => {
    const numbers = driverRows.map((row) => row.driverNumber);
    if (!numbers.length) { setPair([null, null]); return; }
    setPair(([a, b]) => {
      const nextA = a != null && numbers.includes(a) ? a : numbers[0];
      const nextB = b != null && numbers.includes(b) && b !== nextA ? b : numbers.find((n) => n !== nextA) ?? null;
      return [nextA, nextB];
    });
  }, [driverRows]);

  const driverA = driverRows.find((row) => row.driverNumber === pair[0]) ?? null;
  const driverB = driverRows.find((row) => row.driverNumber === pair[1]) ?? null;
  const maxLap = Math.max(1, ...driverRows.map((row) => row.maxLap));
  const changeDriver = (side: 0 | 1, value: string) => {
    const next = Number(value);
    if (!Number.isFinite(next)) return;
    setPair(([a, b]) => side === 0
      ? [next, b === next ? driverRows.find((row) => row.driverNumber !== next)?.driverNumber ?? null : b]
      : [a === next ? driverRows.find((row) => row.driverNumber !== next)?.driverNumber ?? null : a, next]);
  };

  const renderDriver = (driver: DriverRow | null, side: 'A' | 'B') => {
    if (!driver) return <article className="min-w-0 rounded-xl border border-gray-700/60 bg-black/20 p-4"><p className="text-sm text-gray-400">Choose a second driver to compare strategies.</p></article>;
    return (
      <article className="min-w-0 rounded-xl border border-gray-700/60 bg-black/20 p-3 sm:p-4">
        <div className="flex min-w-0 items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="h-9 w-1.5 shrink-0 rounded-full" style={teamColorStyle(driver.teamColour) || { backgroundColor: '#64748b' }} />
            <div className="min-w-0"><p className="truncate text-sm font-bold text-white">{driver.name} <span className="font-mono text-gray-400">#{driver.driverNumber}</span></p><p className="truncate text-xs text-gray-400">{driver.team}</p></div>
          </div>
          <span className="shrink-0 rounded-md border border-gray-700/70 px-2 py-1 font-mono text-[10px] font-bold text-gray-300">DRIVER {side}</span>
        </div>
        <div className="mt-4 grid grid-cols-3 gap-2">
          <div className="rounded-lg border border-gray-700/50 bg-white/[0.025] p-2"><p className="font-f1 text-lg font-bold text-white tabular-nums">{driver.totalStints}</p><p className="text-[9px] uppercase tracking-wider text-gray-500">Stints</p></div>
          <div className="rounded-lg border border-gray-700/50 bg-white/[0.025] p-2"><p className="font-f1 text-lg font-bold text-white tabular-nums">{driver.pitLaps.length}</p><p className="text-[9px] uppercase tracking-wider text-gray-500">Pit stops</p></div>
          <div className="rounded-lg border border-gray-700/50 bg-white/[0.025] p-2"><p className="font-f1 text-lg font-bold text-white tabular-nums">{driver.maxLap}</p><p className="text-[9px] uppercase tracking-wider text-gray-500">Laps</p></div>
        </div>
        <div className="mt-4">
          <div className="mb-2 flex items-center justify-between gap-2 text-[10px] uppercase tracking-wider text-gray-500"><span>Race stint sequence</span><span className="font-mono tabular-nums">0–{maxLap}</span></div>
          <div className="relative h-9 overflow-hidden rounded-lg border border-gray-700/50 bg-black/35">
            {driver.stints.map((stint) => {
              const start = Math.max(stint.lapStart - 1, 0);
              const end = stint.lapEnd ?? driver.maxLap;
              const span = Math.max(end - start, 1);
              const meta = COMPOUND_META[stint.compoundKey];
              return <span key={stint.key} title={`Stint ${stint.stintNumber}: ${meta.label}, laps ${stint.lapStart}–${stint.lapEnd ?? 'in progress'}`}
                className={clsx('absolute inset-y-1 flex items-center justify-center overflow-hidden rounded px-1 text-[10px] font-black ring-1 ring-inset ring-black/30', meta.solid, meta.barText, stint.compoundKey === 'UNKNOWN' && 'border border-dashed border-slate-300/60')}
                style={{ left: (start / maxLap) * 100 + '%', width: Math.max((span / maxLap) * 100, 1.2) + '%' }}><span className="truncate font-mono">{meta.short}</span></span>;
            })}
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {driver.stints.map((stint) => {
              const meta = COMPOUND_META[stint.compoundKey];
              return <span key={stint.key} className={clsx('inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[10px] font-semibold tabular-nums', meta.chip)}>
                <span className={clsx('inline-flex h-4 w-4 items-center justify-center rounded-full text-[9px] font-black', meta.badge)}>{meta.short}</span>
                {meta.label} · L{stint.lapStart}–{stint.lapEnd ?? '—'} ({stint.lapCount}L)
              </span>;
            })}
          </div>
        </div>
        <p className="mt-3 border-t border-gray-700/50 pt-3 text-xs text-gray-400">
          {driver.pitLaps.length ? <>Pit stops: <span className="font-mono font-semibold text-gray-200">{driver.pitLaps.map((lap) => `L${lap}`).join(' · ')}</span></> : 'No pit-stop lap data supplied.'}
        </p>
      </article>
    );
  };

  return (
    <section className="min-w-0 overflow-hidden rounded-xl border border-gray-700/50 bg-muted/40 p-4 sm:p-5">
      <div className="mb-4 flex min-w-0 flex-wrap items-end justify-between gap-3">
        <div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-f1-red">Strategy intelligence</p><h2 className="mt-1 font-f1 text-sm font-bold uppercase tracking-wider text-white">Driver strategy comparison</h2><p className="mt-1 text-xs text-gray-400">{meetingTitle} · compare actual stint sequences side by side</p></div>
        <div className="grid w-full grid-cols-1 gap-2 sm:w-auto sm:grid-cols-2">
          <label className="grid gap-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400">Driver A
            <select aria-label="Select first driver for tyre strategy comparison" value={pair[0] == null ? '' : String(pair[0])} onChange={(event) => changeDriver(0, event.target.value)} className="h-10 min-w-0 rounded-lg border border-gray-700 bg-surface px-3 text-xs font-semibold text-white sm:min-w-40">
              {driverRows.map((row) => <option key={row.driverNumber} value={row.driverNumber}>{row.acronym} · {row.name}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400">Driver B
            <select aria-label="Select second driver for tyre strategy comparison" value={pair[1] == null ? '' : String(pair[1])} onChange={(event) => changeDriver(1, event.target.value)} className="h-10 min-w-0 rounded-lg border border-gray-700 bg-surface px-3 text-xs font-semibold text-white sm:min-w-40">
              {driverRows.map((row) => <option key={row.driverNumber} value={row.driverNumber}>{row.acronym} · {row.name}</option>)}
            </select>
          </label>
        </div>
      </div>
      <div className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-2">{renderDriver(driverA, 'A')}{renderDriver(driverB, 'B')}</div>
      <p className="mt-3 text-[10px] leading-relaxed text-gray-500">Comparison uses recorded stint, compound, lap and pit-stop data only. It does not infer pace, tyre degradation or an optimal strategy.</p>
    </section>
  );
}


export function SelectedDriverStintsCard({
  driver,
  expandedStintKey,
  onToggleStint,
}: {
  driver: DriverRow;
  expandedStintKey: string | null;
  onToggleStint: (stintKey: string | null) => void;
}) {
  return (
    <section className="min-w-0 overflow-hidden rounded-xl border border-gray-700/50 bg-muted/40 p-4 sm:p-5">
      <div className="mb-4 flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <span
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-sm font-black text-white"
            style={teamColorStyle(driver.teamColour) || { backgroundColor: '#2a2a40' }}
          >
            {driver.acronym}
          </span>
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-widest text-gray-400">Selected driver</p>
            <p className="truncate font-f1 text-base font-bold text-white">
              {driver.name}{' '}
              <span className="text-gray-400 tabular-nums">#{driver.driverNumber}</span>
            </p>
            <p className="truncate text-xs text-gray-400">{driver.team}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-4 text-left sm:text-right">
          <div>
            <p className="font-f1 text-lg font-bold text-white tabular-nums">{driver.totalStints}</p>
            <p className="text-xs uppercase tracking-wide text-gray-400">Stints</p>
          </div>
          <div>
            <p className="font-f1 text-lg font-bold text-white tabular-nums">{driver.pitLaps.length}</p>
            <p className="text-xs uppercase tracking-wide text-gray-400">Pit stops</p>
          </div>
          <div>
            <p className="font-f1 text-lg font-bold text-white tabular-nums">{driver.maxLap}</p>
            <p className="text-xs uppercase tracking-wide text-gray-400">Laps covered</p>
          </div>
        </div>
      </div>

      {driver.pitLaps.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-1.5 rounded-lg border border-gray-700/50 bg-black/20 px-3 py-2 text-xs text-gray-300">
          <Clock className="h-3.5 w-3.5 shrink-0 text-f1-red" />
          <span className="font-semibold text-gray-400">Pit stop laps:</span>
          {driver.pitLaps.map((lap, idx) => (
            <span
              key={`sel-pit-${lap}-${idx}`}
              className="rounded border border-gray-700 bg-surface px-2 py-0.5 font-mono text-[11px] font-bold text-white tabular-nums"
            >
              Stop {idx + 1}: L{lap}
            </span>
          ))}
        </div>
      )}

      <ul className="space-y-2">
        {driver.stints.map((stint) => {
          const expanded = expandedStintKey === stint.key;
          const meta = COMPOUND_META[stint.compoundKey];
          return (
            <li key={stint.key} className="min-w-0">
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => onToggleStint(expanded ? null : stint.key)}
                className={clsx(
                  'w-full min-w-0 rounded-xl border px-3 py-3 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red',
                  meta.rowAccent,
                  expanded ? 'border-f1-red/50' : 'border-gray-700/60 hover:border-gray-500',
                )}
              >
                <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
                  <span className="font-mono text-xs font-bold text-gray-300 tabular-nums">
                    Stint {stint.stintNumber}
                  </span>
                  <span
                    className={clsx(
                      'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-bold',
                      meta.chip,
                    )}
                  >
                    <span
                      className={clsx(
                        'inline-flex h-4 w-4 items-center justify-center rounded-full font-mono text-[10px] font-black',
                        meta.badge,
                      )}
                    >
                      {meta.short}
                    </span>
                    {meta.label}
                  </span>
                  <span className="text-sm font-semibold text-white tabular-nums">
                    {stint.lapEnd != null ? `Laps ${stint.lapStart} - ${stint.lapEnd}` : `From lap ${stint.lapStart}`}
                  </span>
                  <span className="text-xs text-gray-400 tabular-nums">{stint.lapCount} laps</span>
                  <span className="text-xs text-gray-400 tabular-nums">
                    {stint.ageAtStart != null ? `Tyre age at start: ${stint.ageAtStart}` : 'Tyre age not supplied'}
                    {stint.ageAtStart === 0 ? ' (new)' : stint.ageAtStart != null ? ' (used)' : ''}
                  </span>
                  <span className="ml-auto text-xs uppercase tracking-wide text-gray-400">
                    {expanded ? 'Hide' : 'Details'}
                  </span>
                </span>
                {expanded && (
                  <span className="mt-3 block border-t border-gray-700/60 pt-3 text-xs text-gray-400">
                    <span className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <span>
                        <span className="block text-xs uppercase tracking-wide text-gray-400">Stint number</span>
                        <span className="font-semibold text-white tabular-nums">{stint.stintNumber || '—'}</span>
                      </span>
                      <span>
                        <span className="block text-xs uppercase tracking-wide text-gray-400">Compound code</span>
                        <span className="font-semibold text-white">{stint.compound || '—'}</span>
                      </span>
                      <span>
                        <span className="block text-xs uppercase tracking-wide text-gray-400">Lap start</span>
                        <span className="font-semibold text-white tabular-nums">{stint.lapStart}</span>
                      </span>
                      <span>
                        <span className="block text-xs uppercase tracking-wide text-gray-400">Lap end</span>
                        <span className="font-semibold text-white tabular-nums">
                          {stint.lapEnd ?? 'In progress'}
                        </span>
                      </span>
                    </span>
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
