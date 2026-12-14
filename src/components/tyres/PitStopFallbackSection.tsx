import React from 'react';
import { Clock, Search, Timer, Wrench } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { getTeamColor2026 } from '@/lib/teamColors';
import type { TyreAllocation2026 } from '@/lib/tyreAllocations2026';
import type { PitStopDriverSummary } from '@/lib/tyreStrategyApi';
import { PirelliTyreGraphic } from './PirelliTyreGraphic';

export function PitStopFallbackSection({
  meetingName,
  year,
  tyreAllocation,
  pitStops,
  totalPitStopsCount,
  fastestPitStop,
  pitSearch,
  onPitSearchChange,
}: {
  meetingName: string | null | undefined;
  year: number;
  tyreAllocation: TyreAllocation2026 | null;
  pitStops: PitStopDriverSummary[];
  totalPitStopsCount: number;
  fastestPitStop: { driver: string; code: string; lap: number; durationSec: number; durationRaw: string } | null;
  pitSearch: string;
  onPitSearchChange: (value: string) => void;
}) {
  return (
    <section className="min-w-0 space-y-4 overflow-hidden rounded-2xl border border-gray-700/60 bg-muted/40 p-4 sm:p-5">
      <div className="flex min-w-0 flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300">
            <Wrench className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h2 className="break-words font-f1 text-base font-bold text-white">
              {meetingName ?? 'Grand Prix'} — Pit Stop &amp; Stint Windows
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-gray-400">
              Reconstructed stint windows and pit-lane stop times from race timing.
            </p>
            {year === 2026 && tyreAllocation?.status === 'confirmed' && (
              <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-gray-300">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                  Nominated dry range:
                </span>
                <span className="inline-flex items-center gap-1.5 font-mono">
                  <PirelliTyreGraphic compound="HARD" size="xs" codeLabel={tyreAllocation.hard ?? 'H'} />
                  {tyreAllocation.hard}
                </span>
                <span className="inline-flex items-center gap-1.5 font-mono">
                  <PirelliTyreGraphic compound="MEDIUM" size="xs" codeLabel={tyreAllocation.medium ?? 'M'} />
                  {tyreAllocation.medium}
                </span>
                <span className="inline-flex items-center gap-1.5 font-mono">
                  <PirelliTyreGraphic compound="SOFT" size="xs" codeLabel={tyreAllocation.soft ?? 'S'} />
                  {tyreAllocation.soft}
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="grid min-w-0 grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-3">
          <div className="min-w-0 rounded-xl border border-gray-700/60 bg-surface px-3.5 py-2">
            <p className="text-[10px] uppercase tracking-wider text-gray-400">Total pit stops</p>
            <p className="font-f1 text-lg font-black text-white tabular-nums">{totalPitStopsCount}</p>
          </div>
          {fastestPitStop && (
            <div className="min-w-0 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2">
              <p className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-emerald-300">
                <Timer className="h-3 w-3 shrink-0" /> Shortest stop
              </p>
              <p className="truncate font-mono text-sm font-black text-white tabular-nums">
                {fastestPitStop.code} · {fastestPitStop.durationRaw}s{' '}
                <span className="text-xs font-normal text-emerald-200">(L{fastestPitStop.lap})</span>
              </p>
            </div>
          )}
        </div>
      </div>

      <div className="relative w-full min-w-0 sm:max-w-xs">
        <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
        <Input
          aria-label="Filter drivers in pit stop table"
          placeholder="Filter driver or team..."
          value={pitSearch}
          onChange={(e) => onPitSearchChange(e.target.value)}
          className="h-11 w-full border-gray-700 bg-surface pr-9 text-sm text-white placeholder:text-gray-400"
        />
      </div>

      <div className="space-y-2.5">
        {pitStops.map((driver) => {
          const teamColor = getTeamColor2026(driver.team);
          const maxDriverLap =
            driver.totalLaps ??
            driver.stints.reduce((acc, s) => Math.max(acc, s.lapEnd ?? s.lapStart), 1);
          return (
            <div
              key={driver.driverId}
              className="min-w-0 space-y-2.5 rounded-xl border border-gray-700/50 bg-surface/85 p-3.5"
            >
              <div className="flex min-w-0 items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className="h-8 w-1 shrink-0 rounded-full"
                    style={{ backgroundColor: teamColor }}
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      {driver.position != null && (
                        <span className="font-mono text-xs font-bold text-gray-400 tabular-nums">
                          P{driver.position}
                        </span>
                      )}
                      <span className="font-mono text-xs font-bold text-gray-200">{driver.code}</span>
                      <span className="truncate text-sm font-bold text-white">{driver.name}</span>
                    </div>
                    <p className="truncate text-xs text-gray-400">{driver.team}</p>
                  </div>
                </div>

                <div className="shrink-0 text-right font-mono text-xs tabular-nums">
                  <span className="block font-bold text-white">
                    {driver.stints.length} {driver.stints.length === 1 ? 'stint' : 'stints'}
                  </span>
                  <span className="text-[11px] text-gray-400">
                    {driver.stops.length} {driver.stops.length === 1 ? 'stop' : 'stops'}
                    {driver.totalLaps ? ` · ${driver.totalLaps}L` : ''}
                  </span>
                </div>
              </div>

              {maxDriverLap > 1 && driver.stints.length > 0 && (
                <div className="flex h-8 w-full min-w-0 gap-1 overflow-hidden rounded-lg bg-black/30 p-0.5">
                  {driver.stints.map((stint) => {
                    const spanLaps = stint.laps ?? Math.max(1, Math.round(maxDriverLap / driver.stints.length));
                    const pct = Math.max(10, (spanLaps / maxDriverLap) * 100);
                    return (
                      <div
                        key={`${driver.driverId}-bar-${stint.stintNumber}`}
                        style={{ width: `${pct}%` }}
                        title={`Stint ${stint.stintNumber}: Laps ${stint.lapStart}${stint.lapEnd != null ? `-${stint.lapEnd}` : '+'}`}
                        className="relative flex min-w-0 items-center justify-center gap-1.5 overflow-hidden rounded-md border border-dashed border-slate-500/50 bg-slate-800/70 px-1.5 font-mono text-[10px] font-bold text-slate-100 tabular-nums"
                      >
                        <PirelliTyreGraphic compound="UNKNOWN" size="xs" codeLabel={`S${stint.stintNumber}`} />
                        <span className="truncate">
                          L{stint.lapStart}–{stint.lapEnd ?? '?'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-300 tabular-nums">
                {driver.stints.map((stint) => (
                  <React.Fragment key={`${driver.driverId}-seq-${stint.stintNumber}`}>
                    <span className="font-mono">
                      <span className="font-bold text-white">S{stint.stintNumber}</span>{' '}
                      <span className="text-gray-300">
                        L{stint.lapStart}–{stint.lapEnd ?? '?'}
                      </span>
                      {stint.laps != null && <span className="text-gray-400"> ({stint.laps}L)</span>}
                    </span>
                    {stint.pitLapAfter != null && (
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] text-gray-300">
                        <Clock className="h-3 w-3 text-f1-red" aria-hidden="true" />
                        <span>Pit L{stint.pitLapAfter}</span>
                        {stint.pitDurationRaw && <span className="font-bold text-white">{stint.pitDurationRaw}s</span>}
                      </span>
                    )}
                  </React.Fragment>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <p className="text-[11px] leading-relaxed text-gray-400">
        Pit-stop timing from race classification; per-stint tyre compounds are unavailable for this session.
      </p>
    </section>
  );
}
