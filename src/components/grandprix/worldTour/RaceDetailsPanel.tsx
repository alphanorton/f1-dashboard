import {
  ArrowUpRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Flag,
  Layers,
  MapPin,
  Trophy,
  X,
} from 'lucide-react';
import { getFlagUrl } from '@/lib/flags';
import { getCircuitPhotoForRace } from '@/lib/circuitPhotos';
import { formatRaceDate, statusLabels, type LocatedRace } from './geoMath';

export function RaceDetails({
  item,
  season,
  onClose,
  onExplore,
  onViewTyres,
  onStepRound,
  hasPrev,
  hasNext,
  mobile = false,
}: {
  item: LocatedRace | null;
  season: number;
  onClose?: () => void;
  onExplore: (id: string) => void;
  onViewTyres: (round: number) => void;
  onStepRound: (delta: -1 | 1) => void;
  hasPrev: boolean;
  hasNext: boolean;
  mobile?: boolean;
}) {
  if (!item) {
    return (
      <div className="rounded-2xl border border-white/10 bg-gray-950/70 p-5 text-sm text-gray-400">
        Select a Grand Prix marker to inspect circuit data, winner details, and weekend strategy.
      </div>
    );
  }

  const { race, location, circuit } = item;
  const flagUrl = getFlagUrl(race.country);
  const circuitPhoto = getCircuitPhotoForRace(race);
  const statusAccent =
    race.status === 'completed'
      ? 'text-emerald-300'
      : race.status === 'next'
        ? 'text-red-400'
        : race.status === 'cancelled'
          ? 'text-gray-400'
          : 'text-sky-300';

  return (
    <section
      aria-label={`${race.name} details`}
      className="rounded-2xl border border-white/10 bg-[#0e0f1a]/95 p-4 shadow-2xl backdrop-blur-xl sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          {flagUrl ? (
            <img
              src={flagUrl}
              alt={`${race.country} flag`}
              className="mt-1 h-6 w-9 shrink-0 rounded-sm object-cover shadow ring-1 ring-white/10"
            />
          ) : (
            <span aria-hidden="true" className="text-2xl">🏁</span>
          )}
          <div className="min-w-0">
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-gray-400 tabular-nums">
              R{String(race.round).padStart(2, '0')} · <span className={statusAccent}>{statusLabels[race.status]}</span>
              {race.isSprint ? ' · Sprint' : ''}
            </p>
            <h2 className="mt-0.5 break-words text-lg font-black leading-tight text-white">{race.name}</h2>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => onStepRound(-1)}
            disabled={!hasPrev}
            aria-label="Previous Grand Prix"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-gray-300 transition hover:bg-white/10 disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onStepRound(1)}
            disabled={!hasNext}
            aria-label="Next Grand Prix"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-gray-300 transition hover:bg-white/10 disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          {mobile && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close race details"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-gray-300 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {circuitPhoto && (
        <div className="relative mt-4 overflow-hidden rounded-xl border border-white/[0.08]">
          <img
            src={circuitPhoto.src}
            alt={`${race.circuit} circuit view`}
            className="h-24 w-full object-cover sm:h-28"
            loading="lazy"
            decoding="async"
          />
          <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent" />
          <p className="absolute bottom-2 left-3 right-3 truncate text-[11px] font-semibold text-gray-100">{race.circuit}</p>
        </div>
      )}

      <div className="mt-4 space-y-2.5 text-sm">
        <div className="flex items-start gap-2.5 text-gray-300">
          <Flag className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <div className="min-w-0">
            <p className="break-words font-semibold text-white">{race.circuit}</p>
            <p className="mt-0.5 break-words text-xs text-gray-400">
              {race.locality.split(',')[0].trim()}, {race.country}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2.5 text-xs text-gray-300 tabular-nums">
          <CalendarDays className="h-4 w-4 shrink-0 text-red-400" />
          <span>{formatRaceDate(race)}</span>
        </div>
        {location ? (
          <p className="flex items-center gap-2.5 font-mono text-xs text-gray-400 tabular-nums">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-gray-500" />
            {location.latitude.toFixed(4)}°, {location.longitude.toFixed(4)}°
          </p>
        ) : (
          <p className="text-xs text-amber-200/80">Verified circuit coordinates are not available.</p>
        )}
      </div>

      {race.status === 'completed' && (race.podium?.length || race.winner) && (
        <div className="mt-4 rounded-xl border border-white/[0.08] bg-white/[0.03] p-3">
          <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-amber-300">
            <Trophy className="h-3.5 w-3.5" />
            Official Podium
          </p>
          {race.podium && race.podium.length > 0 ? (
            <ol className="mt-2 space-y-1.5 text-xs">
              {race.podium.slice(0, 3).map((entry, idx) => (
                <li key={entry} className="flex items-center gap-2 text-gray-200">
                  <span
                    className={`font-mono text-[11px] font-bold tabular-nums ${
                      idx === 0 ? 'text-amber-300' : idx === 1 ? 'text-gray-300' : 'text-amber-600'
                    }`}
                  >
                    P{idx + 1}
                  </span>
                  <span className="truncate font-medium">{entry}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-1.5 text-xs font-semibold text-gray-100">{race.winner}</p>
          )}
        </div>
      )}

      {race.status === 'cancelled' && race.notes && (
        <p className="mt-4 rounded-xl border border-white/[0.08] bg-white/[0.025] px-3 py-2.5 text-xs text-gray-400">
          {race.notes}
        </p>
      )}

      <div className="mt-4 grid grid-cols-3 gap-2">
        {[
          { label: 'Track length', value: circuit?.length != null ? `${circuit.length.toFixed(3)} km` : null },
          { label: 'Race laps', value: circuit?.laps != null ? String(circuit.laps) : null },
          { label: 'Turns', value: circuit?.turns != null ? String(circuit.turns) : null },
        ].map((stat) => (
          <div key={stat.label} className="min-w-0 rounded-xl border border-white/[0.07] bg-white/[0.03] px-2 py-2.5 text-center">
            <p className="truncate text-[9px] font-semibold uppercase tracking-wide text-gray-500">{stat.label}</p>
            <p className="mt-1 truncate text-sm font-bold tabular-nums text-gray-100">{stat.value ?? '—'}</p>
          </div>
        ))}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-1">
        {circuit ? (
          <button
            type="button"
            onClick={() => onExplore(circuit.id)}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-bold text-white shadow-lg shadow-red-950/30 transition hover:bg-red-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            Explore Circuit
            <ArrowUpRight className="h-4 w-4" />
          </button>
        ) : (
          <p className="rounded-xl border border-white/[0.07] bg-white/[0.025] px-3 py-2.5 text-xs leading-relaxed text-gray-500">
            Detailed track maps are not included for this circuit in local {season} data.
          </p>
        )}
        <button
          type="button"
          onClick={() => onViewTyres(race.round)}
          className="flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-4 py-2 text-xs font-semibold text-gray-200 transition hover:bg-white/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
        >
          <Layers className="h-3.5 w-3.5 text-red-400" />
          View Tyre Allocation
        </button>
      </div>
    </section>
  );
}
