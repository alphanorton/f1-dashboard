import React, { useState } from 'react';
import clsx from 'clsx';
import { BarChart3, ChevronDown, ChevronUp, CircleDot, Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import type { TyreCompoundKey } from '@/pages/TireStrategy.helpers';
import {
  COMPOUND_META,
  teamColorStyle,
  type DriverRow,
  type StintCompoundKey,
  type StintRow,
} from '@/lib/tyreStrategyApi';
import { COMPOUND_THEMES, PirelliTyreGraphic } from './PirelliTyreGraphic';

export interface CompoundStatItem {
  key: StintCompoundKey;
  meta: (typeof COMPOUND_META)[StintCompoundKey];
  stints: number;
  laps: number;
}

function formatAgeSummary(ageAtStart: number | null): string {
  if (ageAtStart == null) return 'Age n/a';
  return ageAtStart === 0 ? 'Fresh (0L)' : `Scrubbed (+${ageAtStart}L)`;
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
    <section className="rc-crimson-surface rc-rise min-w-0 overflow-hidden rounded-xl border p-4 sm:p-5" style={{ '--rc-step': 2.3 } as React.CSSProperties}>
      <div className="mb-4 flex min-w-0 flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <BarChart3 className="h-4 w-4 shrink-0 text-f1-red" aria-hidden="true" />
          <div className="min-w-0">
            <h2 className="font-f1 text-sm font-bold uppercase tracking-widest text-white">Race compound usage</h2>
            <p className="mt-0.5 text-xs text-gray-400">Click any compound to filter the driver timeline</p>
          </div>
        </div>
        <div className="flex gap-5 text-left sm:text-right">
          <div>
            <p className="font-f1 text-lg font-bold text-white tabular-nums">{verifiedStintCount}</p>
            <p className="text-[11px] uppercase tracking-wider text-gray-400">Stints</p>
          </div>
          <div>
            <p className="font-f1 text-lg font-bold text-white tabular-nums">{totalVerifiedLaps}</p>
            <p className="text-[11px] uppercase tracking-wider text-gray-400">Laps</p>
          </div>
        </div>
      </div>

      {compoundStats.length > 0 ? (
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {compoundStats.map(({ key, meta, stints, laps }) => {
            const share = totalVerifiedLaps > 0 ? Math.round((laps / totalVerifiedLaps) * 100) : 0;
            const activeFilter = compoundFilter === key;
            const theme = COMPOUND_THEMES[key];
            return (
              <button
                key={key}
                type="button"
                onClick={() => onCompoundFilterChange(activeFilter ? 'ALL' : (key as TyreCompoundKey))}
                aria-pressed={activeFilter}
                className={clsx(
                  'group relative min-w-0 overflow-hidden rounded-xl border p-3.5 text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red',
                  activeFilter
                    ? 'border-f1-red bg-f1-red/10 ring-1 ring-f1-red/50'
                    : 'border-rose-300/15 bg-[#120d15]/85 hover:border-rose-300/35',
                )}
              >
                <span className={clsx('absolute inset-x-0 top-0 h-[2px]', theme.topStripe)} aria-hidden="true" />
                <div className="mb-3 flex items-center gap-2.5">
                  <PirelliTyreGraphic compound={key} size="sm" />
                  <div className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-white">{meta.label}</span>
                    <span className="block text-[11px] text-gray-400 tabular-nums">
                      {stints} {stints === 1 ? 'stint' : 'stints'} · {laps}L
                    </span>
                  </div>
                  <span className="font-mono text-sm font-black text-white tabular-nums">{share}%</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-gray-800">
                  <div className={clsx('h-full rounded-full transition-all', meta.solid)} style={{ width: `${share}%` }} />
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
          <CircleDot className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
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
  expandedStintKey,
  onInspectStint,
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
  expandedStintKey?: string | null;
  onInspectStint?: (driverNumber: number, stintKey: string) => void;
}) {
  const [hoveredStint, setHoveredStint] = useState<{ driverName: string; stint: StintRow } | null>(null);
  const [showAllMobile, setShowAllMobile] = useState(false);

  const handleStintPress = (driverNumber: number, stintKey: string) => {
    if (onInspectStint) {
      onInspectStint(driverNumber, stintKey);
    } else {
      onSelectDriver(driverNumber);
    }
  };

  return (
    <section className="rc-crimson-surface rc-rise min-w-0 overflow-hidden rounded-xl border p-4 sm:p-5" style={{ '--rc-step': 2.7 } as React.CSSProperties}>
      <div className="mb-4 flex min-w-0 flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <p className="text-xs uppercase tracking-widest text-gray-400">Stint timeline &amp; tyres per driver</p>
          <p className="break-words font-f1 text-sm font-bold text-white">
            {meetingTitle} · {filteredDriverRows.length} drivers · {timelineMaxLap} laps
          </p>
          <p className="mt-0.5 text-[11px] text-gray-400">
            {filteredDriverRows.some((row) => row.position != null)
              ? 'Ordered by finishing classification (winner first).'
              : 'Classification unavailable for this session; ordered by laps completed.'}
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
                'min-h-10 rounded-lg border px-2.5 text-xs font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red sm:min-h-9',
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
                  'inline-flex min-h-10 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red sm:min-h-9',
                  compoundFilter === key
                    ? meta.chip
                    : 'border-gray-700 bg-surface text-gray-300 hover:border-gray-500 hover:text-white',
                )}
              >
                <PirelliTyreGraphic compound={key} size="xs" />
                {meta.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Live interactive stint telemetry bar */}
      <div
        aria-live="polite"
        className="mb-3 flex min-h-9 flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-800/80 bg-black/25 px-3 py-1.5 text-xs text-gray-300"
      >
        {hoveredStint ? (
          <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
            <PirelliTyreGraphic
              compound={hoveredStint.stint.compoundKey}
              size="xs"
              ageAtStart={hoveredStint.stint.ageAtStart}
            />
            <span className="font-bold text-white">{hoveredStint.driverName}</span>
            <span className="text-gray-400">·</span>
            <span className="font-semibold text-white">
              Stint {hoveredStint.stint.stintNumber} ({COMPOUND_META[hoveredStint.stint.compoundKey].label})
            </span>
            <span className="font-mono text-gray-200 tabular-nums">
              L{hoveredStint.stint.lapStart}–{hoveredStint.stint.lapEnd ?? '?'} ({hoveredStint.stint.lapCount}L)
            </span>
            <span className="text-gray-400 tabular-nums">{formatAgeSummary(hoveredStint.stint.ageAtStart)}</span>
          </div>
        ) : (
          <span className="text-gray-400">
            Hover or tap any stint bar to inspect compound, stint length, pit lap, and tyre age.
          </span>
        )}
        <span className="hidden items-center gap-3 text-[11px] text-gray-400 sm:inline-flex">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-0.5 bg-f1-red" aria-hidden="true" />
            Pit lap marker
          </span>
        </span>
      </div>

      {/* Mobile Driver Stint Cards */}
      <div className="space-y-2.5 md:hidden">
        {filteredDriverRows.map((row, index) => {
          const isSelected = row.driverNumber === selectedDriverNumber;
          if (!showAllMobile && index >= 6 && !isSelected) return null;
          return (
            <article
              key={`mobile-${row.driverNumber}`}
              className={clsx(
                'min-w-0 rounded-xl border p-3 transition-colors',
                isSelected
                  ? 'border-f1-red bg-f1-red/[0.08] ring-1 ring-f1-red/40'
                  : 'border-gray-700/60 bg-surface/85',
              )}
            >
              <button
                type="button"
                onClick={() => onSelectDriver(isSelected ? null : row.driverNumber)}
                aria-pressed={isSelected}
                className="flex min-h-11 w-full min-w-0 items-center justify-between gap-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className="h-8 w-1 shrink-0 rounded-full"
                    style={teamColorStyle(row.teamColour) || { backgroundColor: '#64748b' }}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      {row.position != null && (
                        <span className="rounded bg-white/10 px-1 font-mono text-[11px] font-black text-white tabular-nums">P{row.position}</span>
                      )}
                      <span className="font-mono text-xs font-black text-white">{row.acronym}</span>
                      <span className="truncate text-sm font-bold text-white">{row.name}</span>
                    </div>
                    <p className="truncate text-[11px] text-gray-400">{row.team}</p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="flex items-center -space-x-1" aria-hidden="true">
                    {row.stints.slice(0, 5).map((stint) => (
                      <PirelliTyreGraphic key={`mtrail-${stint.key}`} compound={stint.compoundKey} size="xs" />
                    ))}
                  </span>
                  <span className="font-mono text-[11px] text-gray-300 tabular-nums">
                    {row.maxLap}L
                  </span>
                </div>
              </button>

              <div className="relative mt-2.5 h-8 w-full overflow-hidden rounded-lg bg-black/35">
                {row.stints.map((stint, idx) => {
                  const start = Math.max(stint.lapStart - 1, 0);
                  const endLap = stint.lapEnd ?? row.maxLap;
                  const width = Math.max(endLap - start, 1);
                  const widthPct = timelineMaxLap > 0 ? (width / timelineMaxLap) * 100 : 0;
                  const theme = COMPOUND_THEMES[stint.compoundKey];
                  const meta = COMPOUND_META[stint.compoundKey];
                  const dimmed = compoundFilter !== 'ALL' && stint.compoundKey !== compoundFilter;
                  const stintActive = expandedStintKey === stint.key;
                  return (
                    <button
                      key={`mbar-${stint.key}`}
                      type="button"
                      onClick={() => handleStintPress(row.driverNumber, stint.key)}
                      aria-label={`${row.name} Stint ${stint.stintNumber}: ${meta.label}, laps ${stint.lapStart} to ${stint.lapEnd ?? 'in progress'}`}
                      className={clsx(
                        'absolute inset-y-[2px] flex items-center justify-center gap-1 overflow-hidden rounded-md border px-1 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-white',
                        theme.segmentBg,
                        theme.segmentText,
                        theme.isWetTread &&
                          '[background-image:repeating-linear-gradient(-45deg,rgba(255,255,255,0.06)_0_4px,transparent_4px_9px)]',
                        dimmed && 'opacity-20',
                        stintActive && 'ring-2 ring-white',
                      )}
                      style={{
                        left: `${(start / timelineMaxLap) * 100}%`,
                        width: `max(18px, calc(${widthPct}% - 2px))`,
                      }}
                    >
                      <span className={clsx('absolute inset-x-0 top-0 h-[2px]', theme.topStripe)} aria-hidden="true" />
                      {widthPct >= 14 ? (
                        <span className="flex items-center gap-1 truncate font-mono text-[11px] font-bold tabular-nums">
                          <PirelliTyreGraphic compound={stint.compoundKey} size="xs" />
                          <span>{stint.lapCount > 0 ? `${stint.lapCount}L` : meta.short}</span>
                        </span>
                      ) : widthPct >= 7 ? (
                        <span className="truncate font-mono text-[11px] font-black">{meta.short}</span>
                      ) : null}
                      {idx < row.stints.length - 1 && stint.lapEnd != null && (
                        <span className="absolute inset-y-0 right-0 w-[2px] bg-f1-red/85" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-gray-300 tabular-nums">
                {row.stints.map((stint, idx) => {
                  const meta = COMPOUND_META[stint.compoundKey];
                  const dimmed = compoundFilter !== 'ALL' && stint.compoundKey !== compoundFilter;
                  const pitAfter = idx < row.stints.length - 1 ? stint.lapEnd : null;
                  return (
                    <React.Fragment key={`mseq-${stint.key}`}>
                      <span className={clsx('inline-flex items-center gap-1 font-mono', dimmed && 'opacity-30')}>
                        <span className={clsx('font-bold', meta.text)}>{meta.short}</span>
                        <span>
                          L{stint.lapStart}–{stint.lapEnd ?? '?'}
                        </span>
                      </span>
                      {pitAfter != null && (
                        <span className="font-mono text-[11px] text-gray-400">→ Pit L{pitAfter}</span>
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
            </article>
          );
        })}
        {filteredDriverRows.length > 6 && (
          <button
            type="button"
            aria-expanded={showAllMobile}
            onClick={() => setShowAllMobile((v) => !v)}
            className="min-h-[44px] w-full rounded-xl border border-gray-700/60 text-xs font-semibold text-white focus-visible:ring-2 focus-visible:ring-f1-red"
          >
            {showAllMobile ? 'Show fewer drivers' : `Show all ${filteredDriverRows.length} drivers`}
          </button>
        )}

        {filteredDriverRows.length === 0 && (
          <p className="py-6 text-center text-sm text-gray-400">No drivers match the current filter.</p>
        )}
      </div>

      {/* Desktop Proportional Stint Timeline */}
      <div className="hidden overflow-x-auto md:block">
        <div className="min-w-[700px] space-y-1.5">
          {filteredDriverRows.map((row) => {
            const isSelected = row.driverNumber === selectedDriverNumber;
            return (
              <div
                key={row.driverNumber}
                className={clsx(
                  'grid w-full grid-cols-[204px_1fr] items-center gap-3 rounded-xl border px-3 py-2 transition-colors',
                  isSelected
                    ? 'border-f1-red/70 bg-f1-red/[0.07]'
                    : 'border-transparent hover:border-gray-700/70 hover:bg-white/[0.025]',
                )}
              >
                <button
                  type="button"
                  onClick={() => onSelectDriver(isSelected ? null : row.driverNumber)}
                  aria-pressed={isSelected}
                  className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-lg text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
                >
                  <span
                    className="h-8 w-1 shrink-0 rounded-full"
                    style={teamColorStyle(row.teamColour) || { backgroundColor: '#64748b' }}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      {row.position != null && (
                        <span className="rounded bg-white/10 px-1 font-mono text-[11px] font-black text-white tabular-nums">P{row.position}</span>
                      )}
                      <span className="font-mono text-xs font-extrabold text-white">{row.acronym}</span>
                      <span className="truncate text-xs font-semibold text-gray-200">{row.name}</span>
                    </span>
                    <span className="mt-0.5 flex items-center gap-1.5">
                      <span className="flex items-center -space-x-1" aria-hidden="true">
                        {row.stints.slice(0, 5).map((stint) => (
                          <PirelliTyreGraphic key={`dtrail-${stint.key}`} compound={stint.compoundKey} size="xs" />
                        ))}
                      </span>
                      <span className="ml-auto font-mono text-[11px] text-gray-400 tabular-nums">
                        {row.totalStints}S{row.pitLaps.length > 0 ? ` · ${row.pitLaps.length}P` : ''}
                      </span>
                    </span>
                  </span>
                </button>

                <div className="min-w-0 space-y-1">
                  <div className="relative h-9 rounded-lg bg-black/30">
                    {timelineTicks.slice(0, -1).map((lap) => (
                      <span
                        key={`grid-${lap}`}
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 w-px bg-white/[0.06]"
                        style={{ left: `${(lap / timelineMaxLap) * 100}%` }}
                      />
                    ))}

                    {row.stints.map((stint, idx) => {
                      const start = stint.lapStart != null ? Math.max(stint.lapStart - 1, 0) : null;
                      const width = stint.lapEnd != null && start != null ? Math.max(stint.lapEnd - start, 1) : null;
                      const meta = COMPOUND_META[stint.compoundKey];
                      const theme = COMPOUND_THEMES[stint.compoundKey];
                      if (start == null) return null;
                      const widthPct = width != null ? (width / timelineMaxLap) * 100 : 0;
                      const dimmed = compoundFilter !== 'ALL' && stint.compoundKey !== compoundFilter;
                      const stintActive = expandedStintKey === stint.key;

                      return (
                        <button
                          key={stint.key}
                          type="button"
                          onClick={() => handleStintPress(row.driverNumber, stint.key)}
                          onMouseEnter={() => setHoveredStint({ driverName: row.name, stint })}
                          onMouseLeave={() => setHoveredStint(null)}
                          onFocus={() => setHoveredStint({ driverName: row.name, stint })}
                          onBlur={() => setHoveredStint(null)}
                          aria-label={`${row.name} Stint ${stint.stintNumber}: ${meta.label}${stint.lapEnd != null ? `, laps ${stint.lapStart} to ${stint.lapEnd}` : `, from lap ${stint.lapStart}`}`}
                          title={`Stint ${stint.stintNumber} · ${meta.label}${stint.ageAtStart != null ? ` (${formatAgeSummary(stint.ageAtStart)})` : ''} · L${stint.lapStart}–${stint.lapEnd ?? 'in progress'}`}
                          className={clsx(
                            'group/stint absolute inset-y-[3px] flex items-center justify-center gap-1.5 overflow-hidden rounded-md border px-1.5 text-[11px] font-bold transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-white',
                            theme.segmentBg,
                            theme.segmentText,
                            theme.isWetTread &&
                              '[background-image:repeating-linear-gradient(-45deg,rgba(255,255,255,0.06)_0_5px,transparent_5px_10px)]',
                            stint.lapEnd == null &&
                              'opacity-75 [background-image:repeating-linear-gradient(45deg,rgba(0,0,0,0.32)_0_6px,transparent_6px_12px)]',
                            dimmed && 'opacity-20',
                            stintActive && 'ring-2 ring-white',
                          )}
                          style={{
                            left: `${(start / timelineMaxLap) * 100}%`,
                            width: width != null ? `max(12px, calc(${widthPct}% - 3px))` : '44px',
                          }}
                        >
                          <span className={clsx('absolute inset-x-0 top-0 h-[2.5px]', theme.topStripe)} aria-hidden="true" />
                          {widthPct >= 11 ? (
                            <span className="flex min-w-0 items-center gap-1.5">
                              <PirelliTyreGraphic compound={stint.compoundKey} size="xs" />
                              <span className="truncate font-mono text-[11px] font-bold tabular-nums">
                                {stint.lapCount > 0 ? `${stint.lapCount}L` : meta.short}
                                {widthPct >= 20 && stint.lapEnd != null ? ` · L${stint.lapStart}–${stint.lapEnd}` : ''}
                              </span>
                            </span>
                          ) : widthPct >= 5.5 ? (
                            <PirelliTyreGraphic compound={stint.compoundKey} size="xs" />
                          ) : widthPct >= 3 ? (
                            <span className="font-mono text-[11px] font-black">{meta.short}</span>
                          ) : null}

                          {idx < row.stints.length - 1 && stint.lapEnd != null && (
                            <span
                              aria-hidden="true"
                              className="absolute inset-y-0 right-0 w-[2px] bg-f1-red/90"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {isSelected && (
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-0.5 text-[11px] text-gray-300 tabular-nums">
                      {row.stints.map((stint, idx) => {
                        const meta = COMPOUND_META[stint.compoundKey];
                        const pitAfter = idx < row.stints.length - 1 ? stint.lapEnd : null;
                        return (
                          <React.Fragment key={`sel-seq-${stint.key}`}>
                            <span className="inline-flex items-center gap-1 font-mono">
                              <span className={clsx('font-bold', meta.text)}>{meta.label}</span>
                              <span>
                                L{stint.lapStart}–{stint.lapEnd ?? '?'} ({stint.lapCount}L)
                              </span>
                            </span>
                            {pitAfter != null && (
                              <span className="font-mono text-[11px] text-gray-400">→ Pit L{pitAfter}</span>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {filteredDriverRows.length === 0 && (
            <p className="py-6 text-center text-sm text-gray-400">No drivers match the current filter.</p>
          )}

          <div
            aria-hidden="true"
            className="mt-1 grid grid-cols-[204px_1fr] gap-3 border border-transparent px-3 text-[11px] text-gray-400 tabular-nums"
          >
            <span className="text-right font-mono uppercase tracking-wider text-gray-400">Lap</span>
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
    if (!numbers.length) {
      setPair([null, null]);
      return;
    }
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
    setPair(([a, b]) =>
      side === 0
        ? [next, b === next ? driverRows.find((row) => row.driverNumber !== next)?.driverNumber ?? null : b]
        : [a === next ? driverRows.find((row) => row.driverNumber !== next)?.driverNumber ?? null : a, next],
    );
  };

  const renderDriver = (driver: DriverRow | null, side: 'A' | 'B') => {
    if (!driver) {
      return (
        <article className="min-w-0 rounded-xl border border-gray-700/60 bg-black/20 rc-crimson-surface p-4">
          <p className="text-sm text-gray-400">Choose a second driver to compare strategies.</p>
        </article>
      );
    }
    return (
      <article className="min-w-0 rounded-xl border border-gray-700/60 bg-black/20 rc-crimson-surface p-3.5 sm:p-4">
        <div className="flex min-w-0 items-center justify-between gap-3">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <span
              className="h-9 w-1 shrink-0 rounded-full"
              style={teamColorStyle(driver.teamColour) || { backgroundColor: '#64748b' }}
            />
            <div className="min-w-0 flex-1">
              <p className="break-words text-sm font-bold text-white [overflow-wrap:normal]">
                {driver.position != null ? `P${driver.position} · ` : ''}{driver.name} <span className="whitespace-nowrap font-mono text-gray-400">#{driver.driverNumber}</span>
              </p>
              <p className="break-words text-xs text-gray-400 [overflow-wrap:normal]">{driver.team}</p>
            </div>
          </div>
          <span className="shrink-0 rounded-md border border-gray-700/70 px-2 py-1 font-mono text-[11px] font-bold text-gray-300">
            DRIVER {side}
          </span>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2">
          <div className="rounded-lg border border-gray-700/50 bg-white/[0.025] p-2.5">
            <p className="font-f1 text-lg font-bold text-white tabular-nums">{driver.totalStints}</p>
            <p className="text-[11px] uppercase tracking-wider text-gray-400">Stints</p>
          </div>
          <div className="rounded-lg border border-gray-700/50 bg-white/[0.025] p-2.5">
            <p className="font-f1 text-lg font-bold text-white tabular-nums">{driver.pitLaps.length}</p>
            <p className="text-[11px] uppercase tracking-wider text-gray-400">Pit stops</p>
          </div>
          <div className="rounded-lg border border-gray-700/50 bg-white/[0.025] p-2.5">
            <p className="font-f1 text-lg font-bold text-white tabular-nums">{driver.maxLap}</p>
            <p className="text-[11px] uppercase tracking-wider text-gray-400">Laps</p>
          </div>
        </div>

        <div className="mt-4">
          <div className="mb-2 flex items-center justify-between gap-2 text-[11px] uppercase tracking-wider text-gray-400">
            <span>Race stint sequence</span>
            <span className="font-mono tabular-nums">L1–{maxLap}</span>
          </div>
          <div className="relative h-9 overflow-hidden rounded-lg border border-gray-700/50 bg-black/35">
            {driver.stints.map((stint, idx) => {
              const start = Math.max(stint.lapStart - 1, 0);
              const end = stint.lapEnd ?? driver.maxLap;
              const span = Math.max(end - start, 1);
              const widthPct = (span / maxLap) * 100;
              const meta = COMPOUND_META[stint.compoundKey];
              const theme = COMPOUND_THEMES[stint.compoundKey];
              return (
                <span
                  key={stint.key}
                  title={`Stint ${stint.stintNumber}: ${meta.label}, laps ${stint.lapStart}–${stint.lapEnd ?? 'in progress'}`}
                  className={clsx(
                    'absolute inset-y-1 flex items-center justify-center gap-1 overflow-hidden rounded border px-1 text-[11px] font-bold',
                    theme.segmentBg,
                    theme.segmentText,
                  )}
                  style={{ left: `${(start / maxLap) * 100}%`, width: `max(16px, calc(${widthPct}% - 2px))` }}
                >
                  <span className={clsx('absolute inset-x-0 top-0 h-[2px]', theme.topStripe)} aria-hidden="true" />
                  {widthPct >= 11 ? (
                    <PirelliTyreGraphic compound={stint.compoundKey} size="xs" />
                  ) : (
                    <span className="truncate font-mono">{meta.short}</span>
                  )}
                  {idx < driver.stints.length - 1 && stint.lapEnd != null && (
                    <span className="absolute inset-y-0 right-0 w-[2px] bg-f1-red/90" aria-hidden="true" />
                  )}
                </span>
              );
            })}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
            {driver.stints.map((stint, idx) => {
              const meta = COMPOUND_META[stint.compoundKey];
              const pitAfter = idx < driver.stints.length - 1 ? stint.lapEnd : null;
              return (
                <React.Fragment key={stint.key}>
                  <span className="inline-flex items-center gap-2 font-mono text-xs text-gray-200 tabular-nums">
                    <PirelliTyreGraphic compound={stint.compoundKey} size="sm" />
                    <span>
                      <span className="block font-sans text-[11px] font-bold text-white">{meta.label}</span>
                      <span className="text-[11px] text-gray-400">
                        L{stint.lapStart}–{stint.lapEnd ?? '—'} ({stint.lapCount}L)
                      </span>
                    </span>
                  </span>
                  {pitAfter != null && (
                    <span className="font-mono text-[11px] font-bold text-gray-400 tabular-nums">→ L{pitAfter}</span>
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </div>

        <p className="mt-3 border-t border-gray-700/50 pt-3 text-xs text-gray-400">
          {driver.pitLaps.length ? (
            <>
              Pit stops:{' '}
              <span className="font-mono font-semibold text-gray-200">
                {driver.pitLaps.map((lap) => `L${lap}`).join(' · ')}
              </span>
            </>
          ) : (
            'No pit-stop lap data supplied.'
          )}
        </p>
      </article>
    );
  };

  return (
    <section className="min-w-0 overflow-hidden rounded-xl border border-gray-700/50 bg-muted/40 rc-crimson-surface p-4 sm:p-5">
      <div className="mb-4 flex min-w-0 flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-f1-redText">Strategy intelligence</p>
          <h2 className="mt-1 font-f1 text-sm font-bold uppercase tracking-wider text-white">Driver strategy comparison</h2>
          <p className="mt-1 text-xs text-gray-400">{meetingTitle} · defaults to winner vs runner-up · compare actual stint sequences side by side</p>
        </div>
        <div className="grid w-full grid-cols-1 gap-2 sm:w-auto sm:grid-cols-2">
          <label className="grid gap-1 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
            Driver A
            <select
              aria-label="Select first driver for tyre strategy comparison"
              value={pair[0] == null ? '' : String(pair[0])}
              onChange={(event) => changeDriver(0, event.target.value)}
              className="h-10 min-w-0 rounded-lg border border-white/15 bg-[#120e16] px-3 text-xs font-semibold text-white transition-colors hover:border-white/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red sm:min-w-40"
            >
              {driverRows.map((row) => (
                <option key={row.driverNumber} value={row.driverNumber}>
                  {row.acronym} · {row.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
            Driver B
            <select
              aria-label="Select second driver for tyre strategy comparison"
              value={pair[1] == null ? '' : String(pair[1])}
              onChange={(event) => changeDriver(1, event.target.value)}
              className="h-10 min-w-0 rounded-lg border border-white/15 bg-[#120e16] px-3 text-xs font-semibold text-white transition-colors hover:border-white/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red sm:min-w-40"
            >
              {driverRows.map((row) => (
                <option key={row.driverNumber} value={row.driverNumber}>
                  {row.acronym} · {row.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      <div className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-2">
        {renderDriver(driverA, 'A')}
        {renderDriver(driverB, 'B')}
      </div>
      <p className="mt-3 text-[11px] leading-relaxed text-gray-400">
        Comparison uses recorded stint, compound, lap and pit-stop data only; pace and degradation are in the race-pace section below. It does not infer an optimal strategy.
      </p>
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
    <section
      id="selected-driver-stints"
      className="min-w-0 overflow-hidden rounded-xl border border-gray-700/50 bg-muted/40 rc-crimson-surface p-4 sm:p-5"
    >
      <div className="mb-4 flex min-w-0 flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <span
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-sm font-black text-white"
            style={teamColorStyle(driver.teamColour) || { backgroundColor: '#2a2a40' }}
          >
            {driver.acronym}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs uppercase tracking-widest text-gray-400">Selected driver</p>
            <p className="break-words font-f1 text-base font-bold text-white [overflow-wrap:normal]">
              {driver.name}{' '}
              <span className="whitespace-nowrap text-gray-400 tabular-nums">#{driver.driverNumber}</span>
            </p>
            <p className="break-words text-xs text-gray-400 [overflow-wrap:normal]">{driver.team}</p>
          </div>
        </div>
        <div className="grid w-full grid-cols-3 gap-3 text-left sm:w-auto sm:gap-4 sm:text-right">
          <div className="min-w-0">
            <p className="font-f1 text-lg font-bold text-white tabular-nums">{driver.totalStints}</p>
            <p className="text-xs uppercase tracking-wide text-gray-400">Stints</p>
          </div>
          <div className="min-w-0">
            <p className="font-f1 text-lg font-bold text-white tabular-nums">{driver.pitLaps.length}</p>
            <p className="text-xs uppercase tracking-wide text-gray-400">Pit stops</p>
          </div>
          <div className="min-w-0">
            <p className="font-f1 text-lg font-bold text-white tabular-nums">{driver.maxLap}</p>
            <p className="text-xs uppercase tracking-wide text-gray-400">Laps covered</p>
          </div>
        </div>
      </div>

      {driver.pitLaps.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-gray-700/50 bg-black/20 px-3 py-2 text-xs text-gray-300">
          <span className="font-semibold uppercase tracking-wider text-gray-400">Pit laps</span>
          <span className="font-mono font-bold text-white tabular-nums">
            {driver.pitLaps.map((lap, idx) => `Stop ${idx + 1}: L${lap}`).join(' · ')}
          </span>
        </div>
      )}

      <ul className="space-y-2.5">
        {driver.stints.map((stint) => {
          const expanded = expandedStintKey === stint.key;
          const meta = COMPOUND_META[stint.compoundKey];
          const theme = COMPOUND_THEMES[stint.compoundKey];
          const distanceShare = driver.maxLap > 0 ? Math.min(100, Math.round((stint.lapCount / driver.maxLap) * 100)) : 0;

          return (
            <li key={stint.key} className="min-w-0">
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => onToggleStint(expanded ? null : stint.key)}
                className={clsx(
                  'relative w-full min-w-0 overflow-hidden rounded-xl border bg-surface/85 px-3.5 py-3 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red',
                  expanded
                    ? 'border-f1-red/70 bg-f1-red/[0.05]'
                    : 'border-gray-700/60 hover:border-gray-500',
                )}
              >
                <span className={clsx('absolute inset-x-0 top-0 h-[2px]', theme.topStripe)} aria-hidden="true" />
                <span className="flex min-w-0 flex-wrap items-center gap-x-3.5 gap-y-2">
                  <PirelliTyreGraphic
                    compound={stint.compoundKey}
                    size="md"
                    ageAtStart={stint.ageAtStart}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-gray-400 tabular-nums">
                        Stint {stint.stintNumber}
                      </span>
                      <span className={clsx('text-sm font-extrabold', meta.text)}>{meta.label}</span>
                      <span className="font-mono text-xs font-semibold text-white tabular-nums">
                        {stint.lapEnd != null ? `Laps ${stint.lapStart}–${stint.lapEnd}` : `From lap ${stint.lapStart}`}
                      </span>
                      <span className="font-mono text-xs text-gray-300 tabular-nums">({stint.lapCount}L)</span>
                    </span>
                    <span className="mt-1.5 flex items-center gap-3">
                      <span className="h-1.5 w-24 overflow-hidden rounded-full bg-gray-800 sm:w-32">
                        <span
                          className={clsx('block h-full rounded-full', meta.solid)}
                          style={{ width: `${distanceShare}%` }}
                        />
                      </span>
                      <span className="text-xs text-gray-400 tabular-nums">
                        {stint.ageAtStart != null
                          ? stint.ageAtStart === 0
                            ? 'Fresh set (0 laps used)'
                            : `Scrubbed (+${stint.ageAtStart} laps at start)`
                          : 'Tyre age not supplied'}
                      </span>
                    </span>
                  </span>
                  <span className="ml-auto inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-gray-300">
                    {expanded ? (
                      <>
                        Hide <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                      </>
                    ) : (
                      <>
                        Details <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      </>
                    )}
                  </span>
                </span>
                {expanded && (
                  <span className="mt-3 block border-t border-gray-700/60 pt-3 text-xs text-gray-300">
                    <span className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <span>
                        <span className="block text-[11px] uppercase tracking-wide text-gray-400">Stint number</span>
                        <span className="font-mono font-semibold text-white tabular-nums">{stint.stintNumber || '—'}</span>
                      </span>
                      <span>
                        <span className="block text-[11px] uppercase tracking-wide text-gray-400">Compound code</span>
                        <span className="font-mono font-semibold text-white">{stint.compound || '—'}</span>
                      </span>
                      <span>
                        <span className="block text-[11px] uppercase tracking-wide text-gray-400">Lap start</span>
                        <span className="font-mono font-semibold text-white tabular-nums">{stint.lapStart}</span>
                      </span>
                      <span>
                        <span className="block text-[11px] uppercase tracking-wide text-gray-400">Lap end</span>
                        <span className="font-mono font-semibold text-white tabular-nums">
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
