import clsx from 'clsx';
import { BarChart3, Layers } from 'lucide-react';
import { TYRE_ALLOCATIONS_2026, type TyreAllocation2026 } from '@/lib/tyreAllocations2026';
import type { StintCompoundKey } from '@/lib/tyreStrategyApi';
import { PirelliTyreGraphic } from './PirelliTyreGraphic';

export type AllocationTierFilter = 'all' | 'hardest' | 'balanced' | 'softest';

export function TyreRingBadge({
  compound = 'SOFT',
  code,
}: {
  colorHex?: string;
  compound?: StintCompoundKey;
  code: string;
}) {
  return <PirelliTyreGraphic compound={compound} size="lg" codeLabel={code} />;
}

function describeAllocationSpec(allocation: TyreAllocation2026) {
  if (allocation.hard === 'C1') {
    return {
      tier: 'Hardest Trio',
      range: `${allocation.hard} – ${allocation.soft ?? 'C3'}`,
      note: 'High lateral energy & sustained thermal load',
    };
  }
  if (allocation.hard === 'C2') {
    return {
      tier: 'Balanced Trio',
      range: `${allocation.hard} – ${allocation.soft ?? 'C4'}`,
      note: 'Versatile stint durability & mid-corner grip',
    };
  }
  return {
    tier: 'Softest Trio',
    range: `${allocation.hard ?? 'C3'} – ${allocation.soft ?? 'C5'}`,
    note: 'Peak mechanical traction & rapid warm-up',
  };
}

export function CurrentTyreAllocationCard({ allocation }: { allocation: TyreAllocation2026 }) {
  const spec = describeAllocationSpec(allocation);
  const compounds = [
    {
      key: 'hard',
      compoundKey: 'HARD',
      name: 'Hard',
      bar: 'bg-slate-100',
      text: 'text-white',
      description: 'High durability · lowest thermal degradation',
      step: 1.4,
    },
    {
      key: 'medium',
      compoundKey: 'MEDIUM',
      name: 'Medium',
      bar: 'bg-yellow-400',
      text: 'text-yellow-300',
      description: 'Balanced pace, warm-up and stint length',
      step: 1.75,
    },
    {
      key: 'soft',
      compoundKey: 'SOFT',
      name: 'Soft',
      bar: 'bg-red-500',
      text: 'text-red-400',
      description: 'Peak traction · highest mechanical grip',
      step: 2.1,
    },
  ] as const;

  const renderCompoundCard = (item: (typeof compounds)[number], extraClass = '') => {
    const compound = allocation[item.key] ?? '—';
    return (
      <div
        key={item.key}
        style={{ '--rc-step': item.step } as React.CSSProperties}
        className={clsx(
          'rc-split-card rc-rise group relative flex min-w-0 flex-col justify-between overflow-hidden rounded-xl bg-white/[0.03] p-4 transition hover:bg-white/[0.055]',
          extraClass,
        )}
      >
        <span className={clsx('absolute inset-x-0 top-0 h-[2px]', item.bar)} aria-hidden="true" />
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="text-[11px] font-bold uppercase tracking-widest text-gray-400">
              {item.name}
            </span>
            <p className={clsx('mt-1 font-f1 text-3xl font-black tracking-tight tabular-nums', item.text)}>
              {compound}
            </p>
          </div>
          <PirelliTyreGraphic compound={item.compoundKey} size="lg" codeLabel={compound} />
        </div>
        <p className="mt-2.5 text-xs leading-relaxed text-gray-300">{item.description}</p>
      </div>
    );
  };

  return (
    <section
      className="rc-crimson-surface rc-rise min-w-0 overflow-hidden rounded-[22px] border p-4 shadow-lg shadow-black/20 sm:p-5"
      style={{ '--rc-step': 1.25 } as React.CSSProperties}
      aria-label="Official race tyre allocation"
    >
      <div className="mb-4 flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-f1-red/15 text-f1-redText">
            <Layers className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-f1-redText">
              2026 Pirelli allocation
            </p>
            <h2 className="mt-1 break-words font-f1 text-base font-bold text-white">{allocation.label}</h2>
            <p className="mt-1 text-xs text-gray-400">Official weekend dry nominations · Hard / Medium / Soft</p>
          </div>
        </div>
        <a
          href={allocation.source}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-10 shrink-0 items-center rounded-lg border border-rose-300/20 bg-black/35 px-3 py-1.5 text-xs font-semibold text-gray-200 transition hover:border-f1-red/60 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
        >
          Pirelli press ↗
        </a>
      </div>

      {allocation.status === 'cancelled' ? (
        <div className="rounded-xl border border-amber-400/25 bg-amber-400/10 p-4 text-sm text-amber-100">
          This Grand Prix was cancelled, so no race tyre usage was recorded.
        </div>
      ) : allocation.status === 'pending' ? (
        <div className="rounded-xl border border-sky-400/25 bg-sky-400/10 p-4 text-sm text-sky-100">
          Pirelli has not published this event’s dry-compound nomination yet.
        </div>
      ) : (
        <div className="rc-split-grid">
          {renderCompoundCard(compounds[0])}
          {renderCompoundCard(compounds[1])}

          {/* Glowing Spec Card expanding between Medium (2nd) and Soft (3rd) */}
          <div className="rc-split-gap-slot">
            <div className="rc-split-focal-card flex h-full min-w-0 flex-col justify-between rounded-xl p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[11px] font-bold uppercase tracking-[0.16em] text-rose-100/95">
                  Weekend Spec
                </span>
                <span className="shrink-0 rounded-md bg-black/35 px-2 py-0.5 font-mono text-[11px] font-bold text-rose-100 tabular-nums">
                  {spec.range}
                </span>
              </div>
              <div className="my-2.5 min-w-0">
                <p className="truncate font-f1 text-lg font-black text-white">{spec.tier}</p>
                <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-rose-100/85">{spec.note}</p>
              </div>
              <p className="truncate text-[11px] font-medium text-rose-100/80">
                Confirmed 2026 nomination
              </p>
            </div>
          </div>

          {renderCompoundCard(compounds[2], 'rc-split-card-third')}
        </div>
      )}

      <p className="mt-4 border-t border-rose-300/15 pt-3 text-[11px] leading-relaxed text-gray-400">
        Pirelli dry-compound nominations range from C1 (hardest) to C5 (softest).
      </p>
    </section>
  );
}

export function SeasonAllocationsDrawer({
  activeAllocationId,
  tierFilter,
  onTierFilterChange,
  allocations,
  onSelectAllocation,
}: {
  activeAllocationId: string | undefined;
  tierFilter: AllocationTierFilter;
  onTierFilterChange: (tier: AllocationTierFilter) => void;
  allocations: TyreAllocation2026[];
  onSelectAllocation: (label: string, aliases: string[]) => void;
}) {
  return (
    <details className="rc-crimson-surface rc-rise group min-w-0 overflow-hidden rounded-xl border" style={{ '--rc-step': 1.85 } as React.CSSProperties}>
      <summary className="flex min-w-0 cursor-pointer list-none flex-wrap items-center justify-between gap-3 px-4 py-4 transition hover:bg-white/[0.025] focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red sm:px-5">
        <span className="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-f1-red/15 text-f1-red">
            <BarChart3 className="h-4 w-4" />
          </span>
          <span className="min-w-0">
            <span className="block break-words font-f1 text-sm font-bold text-white">
              2026 season tyre allocations ({TYRE_ALLOCATIONS_2026.filter((a) => a.status === 'confirmed').length}/23 active confirmed)
            </span>
            <span className="mt-0.5 block text-xs text-gray-400">
              Select a Grand Prix to inspect its dry-compound nomination
            </span>
          </span>
        </span>
        <span className="inline-flex min-h-9 shrink-0 items-center rounded-lg border border-gray-700 px-3 py-1.5 text-xs font-semibold text-gray-300 group-open:text-white">
          Browse rounds <span className="ml-1 inline-block transition-transform group-open:rotate-180">⌄</span>
        </span>
      </summary>

      <div className="min-w-0 border-t border-gray-700/60 p-3 sm:p-4">
        <div className="mb-3 flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'All rounds' },
              { id: 'hardest', label: 'Hardest (C1–C3)' },
              { id: 'balanced', label: 'Balanced (C2–C4)' },
              { id: 'softest', label: 'Softest (C3–C5)' },
            ] as const
          ).map((tier) => (
            <button
              key={tier.id}
              type="button"
              onClick={() => onTierFilterChange(tier.id)}
              aria-pressed={tierFilter === tier.id}
              className={clsx(
                'min-h-10 rounded-lg border px-3 py-1.5 text-xs font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red',
                tierFilter === tier.id
                  ? 'border-f1-red bg-f1-red/15 text-white'
                  : 'border-gray-700/60 bg-surface text-gray-300 hover:border-gray-500 hover:text-white',
              )}
            >
              {tier.label}
            </button>
          ))}
        </div>

        <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {allocations.map((allocation) => {
            const slotNum = TYRE_ALLOCATIONS_2026.findIndex((a) => a.id === allocation.id) + 1;
            const isSelected = activeAllocationId === allocation.id;
            return (
              <button
                key={allocation.id}
                type="button"
                onClick={() => onSelectAllocation(allocation.label, allocation.aliases)}
                aria-pressed={isSelected}
                className={clsx(
                  'min-w-0 rounded-xl border p-3.5 text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red',
                  isSelected
                    ? 'border-f1-red bg-f1-red/[0.08] ring-1 ring-f1-red/40'
                    : 'border-gray-700/60 bg-surface/80 hover:border-gray-500 hover:bg-surface',
                )}
              >
                <div className="mb-3 flex min-w-0 items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white/[0.06] font-mono text-[11px] font-bold text-gray-300 tabular-nums">
                      {String(slotNum).padStart(2, '0')}
                    </span>
                    <h3 className="truncate text-xs font-bold leading-5 text-white">{allocation.label}</h3>
                  </div>
                  <span
                    className={clsx(
                      'shrink-0 font-mono text-[11px] font-bold uppercase',
                      allocation.status === 'confirmed'
                        ? 'text-emerald-400'
                        : allocation.status === 'cancelled'
                          ? 'text-amber-300'
                          : 'text-sky-300',
                    )}
                  >
                    {allocation.status === 'confirmed'
                      ? 'Confirmed'
                      : allocation.status === 'cancelled'
                        ? 'Cancelled'
                        : 'Pending'}
                  </span>
                </div>
                {allocation.status === 'confirmed' ? (
                  <div className="grid grid-cols-3 gap-2 rounded-lg bg-black/25 px-2.5 py-2">
                    {(
                      [
                        { name: 'HARD', value: allocation.hard, compound: 'HARD' },
                        { name: 'MED', value: allocation.medium, compound: 'MEDIUM' },
                        { name: 'SOFT', value: allocation.soft, compound: 'SOFT' },
                      ] as const
                    ).map((compound) => (
                      <div key={compound.name} className="flex items-center justify-center gap-1.5">
                        <PirelliTyreGraphic
                          compound={compound.compound}
                          size="xs"
                          codeLabel={compound.value ?? '—'}
                        />
                        <span className="text-[11px] font-bold tracking-wider text-gray-300">
                          {compound.name}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="rounded-lg bg-black/20 px-3 py-2 text-xs leading-5 text-gray-400">
                    {allocation.status === 'cancelled'
                      ? 'Event cancelled — no tyre allocation.'
                      : 'Pirelli nomination not published yet.'}
                  </p>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </details>
  );
}
