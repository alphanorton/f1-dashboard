import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Layers,
  Trophy,
  X,
} from 'lucide-react';
import { getFlagUrl } from '@/lib/flags';
import { getCircuitPhotoForRace } from '@/lib/circuitPhotos';
import { useTrackPath } from '@/lib/trackPaths';
import {
  formatDistanceKm,
  formatRaceDate,
  statusLabels,
  type LocatedRace,
} from './geoMath';

interface LegContext {
  prevRound?: number;
  prevCountry?: string;
  prevDistanceKm?: number;
  nextRound?: number;
  nextCountry?: string;
  nextDistanceKm?: number;
}

export function RaceDetails({
  item,
  season,
  legContext,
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
  legContext?: LegContext;
  onClose?: () => void;
  onExplore: (id: string) => void;
  onViewTyres: (round: number) => void;
  onStepRound: (delta: -1 | 1) => void;
  hasPrev: boolean;
  hasNext: boolean;
  mobile?: boolean;
}) {
  const track = useTrackPath(item?.race.circuit);

  if (!item) return null;

  const { race, location, circuit } = item;
  const flagUrl = getFlagUrl(race.country);
  const circuitPhoto = getCircuitPhotoForRace(race, season);
  const statusAccent =
    race.status === 'completed'
      ? 'text-emerald-300'
      : race.status === 'next'
        ? 'text-[#ff7056]'
        : race.status === 'cancelled'
          ? 'text-zinc-400'
          : 'text-amber-200/90';

  const viewBox = track
    ? (() => {
        const [minX, minY, maxX, maxY] = track.bbox;
        const padX = Math.max(18, (maxX - minX) * 0.16);
        const padY = Math.max(18, (maxY - minY) * 0.18);
        return `${minX - padX} ${minY - padY} ${maxX - minX + padX * 2} ${maxY - minY + padY * 2}`;
      })()
    : null;

  const city = race.locality.split(',')[0].trim();

  if (mobile) {
    return (
      <section
        aria-label={`${race.name} details`}
        className="wt-glass-card relative flex w-full flex-col gap-2.5 overflow-hidden rounded-2xl px-3.5 py-3 text-white"
      >
        <div className="flex items-center gap-2.5">
          {/* Compact inline glowing track preview */}
          <div className="relative flex h-12 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/[0.08] bg-[radial-gradient(ellipse_at_50%_0%,rgba(235,54,38,0.28),rgba(12,9,13,0.92)_85%)] p-1.5">
            {track && viewBox ? (
              <svg viewBox={viewBox} aria-hidden="true" className="h-full w-full" preserveAspectRatio="xMidYMid meet">
                <path d={track.d} fill="none" stroke="rgba(255, 84, 54, 0.42)" strokeWidth="14" strokeLinecap="round" strokeLinejoin="round" />
                <path d={track.d} fill="none" stroke="rgba(255, 240, 224, 0.96)" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            ) : flagUrl ? (
              <img src={flagUrl} alt="" width={28} height={20} loading="lazy" decoding="async" className="h-5 w-7 rounded-[2px] object-cover ring-1 ring-white/15" />
            ) : null}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-300">
              <span className="font-mono font-bold tabular-nums text-white">R{String(race.round).padStart(2, '0')}</span>
              <span className="text-zinc-600" aria-hidden="true">·</span>
              <span className={statusAccent}>{statusLabels[race.status]}</span>
              <span className="text-zinc-600" aria-hidden="true">·</span>
              <span className="truncate font-mono text-zinc-400 tabular-nums">{formatRaceDate(race)}</span>
            </div>
            <div className="mt-0.5 flex items-center gap-1.5">
              {flagUrl && (
                <img src={flagUrl} alt={`${race.country} flag`} width={20} height={14} loading="lazy" decoding="async" className="h-3.5 w-5 shrink-0 rounded-[1px] object-cover ring-1 ring-white/15" />
              )}
              <h2 className="truncate text-[14px] font-bold leading-tight text-white">{race.name}</h2>
            </div>
            <p className="truncate text-[11px] text-zinc-400">
              {city}, {race.country}
            </p>
          </div>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close race details"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/15 bg-black/65 text-zinc-200 transition hover:bg-black/85 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Tight 3-column metrics strip */}
        <div className="flex items-center justify-between gap-2 border-y border-white/[0.08] py-2 text-[11px]">
          <div className="min-w-0">
            <span className="font-mono text-[13px] font-semibold text-white tabular-nums">
              {circuit?.length != null ? `${circuit.length.toFixed(2)}` : '—'}
            </span>
            {circuit?.length != null && <span className="ml-0.5 text-[11px] text-zinc-400">km</span>}
            <span className="ml-1.5 text-[11px] text-zinc-500">Len</span>
          </div>
          <div className="min-w-0">
            <span className="font-mono text-[13px] font-semibold text-white tabular-nums">
              {circuit?.laps != null ? circuit.laps : '—'}
            </span>
            <span className="ml-1 text-[11px] text-zinc-500">Laps</span>
          </div>
          <div className="min-w-0">
            <span className="font-mono text-[13px] font-semibold text-white tabular-nums">
              {circuit?.turns != null ? circuit.turns : '—'}
            </span>
            <span className="ml-1 text-[11px] text-zinc-500">Turns</span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => onStepRound(-1)}
              disabled={!hasPrev}
              aria-label="Previous Grand Prix"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-zinc-300 transition hover:border-white/25 hover:bg-white/10 hover:text-white disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onStepRound(1)}
              disabled={!hasNext}
              aria-label="Next Grand Prix"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-zinc-300 transition hover:border-white/25 hover:bg-white/10 hover:text-white disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {circuit ? (
            <button
              type="button"
              onClick={() => onExplore(circuit.id)}
              className="flex min-h-9 flex-1 items-center justify-center gap-1 rounded-xl bg-gradient-to-b from-[#e62418] to-[#b50908] px-3 text-[11px] font-semibold text-white shadow-[0_4px_14px_rgba(225,6,0,0.3)]"
            >
              Explore Circuit
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : (
            <span className="flex min-h-9 flex-1 items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] px-2.5 text-[11px] text-zinc-400">
              No local map for {season}
            </span>
          )}
          <button
            type="button"
            onClick={() => onViewTyres(race.round)}
            className="flex min-h-9 items-center justify-center gap-1 rounded-xl border border-white/15 bg-white/[0.06] px-3 text-[11px] font-medium text-zinc-100"
          >
            <Layers className="h-3.5 w-3.5 text-amber-200/90" aria-hidden="true" />
            Tyres
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label={`${race.name} details`}
      className="wt-glass-card relative flex w-full flex-col overflow-hidden rounded-[22px] text-white"
    >
      {/* Top Vector Silhouette Stage matching the video's luminous strait/route card header */}
      <div className="wt-card-stage relative h-[132px] w-full shrink-0 overflow-hidden sm:h-[148px]">
        {circuitPhoto && (
          <img
            src={circuitPhoto.src}
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-[0.18] mix-blend-luminosity"
            loading="lazy"
            decoding="async"
          />
        )}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_0%,rgba(235,54,38,0.34),rgba(14,10,14,0.68)_62%,rgba(10,8,12,0.92)_100%)]"
        />

        {/* Subtle glowing circuit vector outline */}
        {track && viewBox ? (
          <svg
            viewBox={viewBox}
            aria-hidden="true"
            className="wt-card-track-svg relative z-10 h-full w-full p-5"
            preserveAspectRatio="xMidYMid meet"
          >
            <path
              d={track.d}
              fill="none"
              stroke="rgba(255, 84, 54, 0.42)"
              strokeWidth="12"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d={track.d}
              fill="none"
              stroke="rgba(255, 240, 224, 0.96)"
              strokeWidth="4.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d={track.d}
              fill="none"
              stroke="#ff6c4a"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="wt-card-track-flow"
            />
          </svg>
        ) : (
          <div className="relative z-10 flex h-full w-full items-center justify-center">
            <span className="font-mono text-[11px] uppercase tracking-[0.22em] text-zinc-400">
              {city} · {race.country}
            </span>
          </div>
        )}

        {/* Top-left subtle round & status line */}
        <div className="pointer-events-none absolute left-4 right-14 top-3 z-20 flex items-center gap-2 text-[11px] font-medium tracking-[0.06em] text-zinc-200">
          <span className="font-mono font-bold tabular-nums text-white">
            R{String(race.round).padStart(2, '0')}
          </span>
          <span className="text-zinc-500" aria-hidden="true">·</span>
          <span className={statusAccent}>{statusLabels[race.status]}</span>
          {race.isSprint && (
            <>
              <span className="text-zinc-500" aria-hidden="true">·</span>
              <span className="text-amber-300">Sprint</span>
            </>
          )}
        </div>

        {/* Top-right close button */}
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close race details"
            className="absolute right-3 top-2.5 z-20 flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/65 text-zinc-200 transition hover:border-white/35 hover:bg-black/85 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}

        {/* Bottom-edge hairline gradient label */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-end justify-between bg-gradient-to-t from-[#0d0a0f] via-[#0d0a0f]/75 to-transparent px-4 pb-2.5 pt-6">
          <span className="truncate text-[11px] text-zinc-300/90">{race.circuit}</span>
          <span className="shrink-0 font-mono text-[11px] tabular-nums text-zinc-400">
            {formatRaceDate(race)}
          </span>
        </div>
      </div>

      {/* Main Content Body */}
      <div className="flex flex-1 flex-col gap-3.5 px-4 pb-4 pt-3">
        {/* Identity */}
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            {flagUrl && (
              <img
                src={flagUrl}
                alt={`${race.country} flag`}
                width={28}
                height={20}
                loading="lazy"
                decoding="async"
                className="h-5 w-7 shrink-0 rounded-[2px] object-cover ring-1 ring-white/15"
              />
            )}
            <div className="min-w-0">
              <h2 className="truncate text-[17px] font-bold leading-tight tracking-tight text-white">
                {race.name}
              </h2>
              <p className="mt-0.5 truncate text-xs text-zinc-400">
                {city}, {race.country}
                {location ? (
                  <>
                    <span className="mx-1.5 text-zinc-600" aria-hidden="true">·</span>
                    <span className="font-mono text-[11px] tabular-nums text-zinc-500">
                      {location.latitude.toFixed(2)}°, {location.longitude.toFixed(2)}°
                    </span>
                  </>
                ) : null}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => onStepRound(-1)}
              disabled={!hasPrev}
              aria-label="Previous Grand Prix"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-zinc-300 transition hover:border-white/25 hover:bg-white/10 hover:text-white disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onStepRound(1)}
              disabled={!hasNext}
              aria-label="Next Grand Prix"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-zinc-300 transition hover:border-white/25 hover:bg-white/10 hover:text-white disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Monumental 3-Column Metrics matching the video's clean unboxed typographic row */}
        <div className="grid grid-cols-3 gap-2 border-y border-white/[0.08] py-3">
          <div className="min-w-0">
            <p className="font-mono text-[19px] font-semibold leading-none tracking-tight text-white tabular-nums sm:text-[21px]">
              {circuit?.length != null ? circuit.length.toFixed(3) : '—'}
              {circuit?.length != null && (
                <span className="ml-0.5 text-[11px] font-normal text-zinc-400">km</span>
              )}
            </p>
            <p className="mt-1.5 text-[11px] text-zinc-400">Length</p>
          </div>
          <div className="min-w-0">
            <p className="font-mono text-[19px] font-semibold leading-none tracking-tight text-white tabular-nums sm:text-[21px]">
              {circuit?.laps != null ? circuit.laps : '—'}
            </p>
            <p className="mt-1.5 text-[11px] text-zinc-400">Race laps</p>
          </div>
          <div className="min-w-0">
            <p className="font-mono text-[19px] font-semibold leading-none tracking-tight text-white tabular-nums sm:text-[21px]">
              {circuit?.turns != null ? circuit.turns : '—'}
            </p>
            <p className="mt-1.5 text-[11px] text-zinc-400">Turns</p>
          </div>
        </div>

        {/* Route Leg Telemetry Bar (just like corridor/strait summary in the video) */}
        {(legContext?.prevDistanceKm != null || legContext?.nextDistanceKm != null) && (
          <div className="space-y-2 text-[11px]">
            <div className="flex items-center justify-between gap-2 text-zinc-400">
              <span>World tour leg</span>
              <span className="font-mono tabular-nums text-zinc-200">
                {legContext.prevDistanceKm != null
                  ? `${formatDistanceKm(legContext.prevDistanceKm)} inbound`
                  : legContext.nextDistanceKm != null
                    ? `${formatDistanceKm(legContext.nextDistanceKm)} outbound`
                    : ''}
              </span>
            </div>
            <div className="relative h-[2px] w-full overflow-hidden rounded-full bg-white/10" aria-hidden="true">
              <div className="h-full w-full bg-gradient-to-r from-red-500/35 via-amber-200/90 to-red-500/35" />
            </div>
            <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
              <span className="truncate">
                {legContext.prevRound != null
                  ? `From R${String(legContext.prevRound).padStart(2, '0')} · ${legContext.prevCountry}`
                  : 'Season opener'}
              </span>
              <span className="truncate text-right">
                {legContext.nextRound != null
                  ? `To R${String(legContext.nextRound).padStart(2, '0')} · ${legContext.nextCountry}`
                  : 'Season finale'}
              </span>
            </div>
          </div>
        )}

        {/* Podium Results for Completed Rounds */}
        {race.status === 'completed' && (race.podium?.length || race.winner) && (
          <div className="border-t border-white/[0.08] pt-3">
            <p className="flex items-center gap-1.5 text-[11px] font-medium text-amber-200/90">
              <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
              Official podium
            </p>
            {race.podium && race.podium.length > 0 ? (
              <ol className="mt-2 grid grid-cols-1 gap-1 text-xs">
                {race.podium.slice(0, 3).map((entry, idx) => (
                  <li key={entry} className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2 text-zinc-100">
                      <span
                        className={`font-mono text-[11px] font-semibold tabular-nums ${
                          idx === 0 ? 'text-amber-300' : idx === 1 ? 'text-zinc-300' : 'text-amber-600'
                        }`}
                      >
                        P{idx + 1}
                      </span>
                      <span className="truncate">{entry}</span>
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-1 text-xs font-medium text-zinc-100">{race.winner}</p>
            )}
          </div>
        )}

        {race.status === 'cancelled' && race.notes && (
          <p className="border-t border-white/[0.08] pt-2.5 text-xs leading-relaxed text-zinc-400">
            {race.notes}
          </p>
        )}

        {/* Clean Action Buttons matching the video's bottom frosted/crimson button pair */}
        <div className="mt-auto flex items-center gap-2 pt-1">
          {circuit ? (
            <button
              type="button"
              onClick={() => onExplore(circuit.id)}
              className="flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-b from-[#e62418] to-[#b50908] px-3.5 text-xs font-semibold text-white shadow-[0_6px_22px_rgba(225,6,0,0.34)] transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              Explore Circuit
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : (
            <span className="flex min-h-10 flex-1 items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] px-3 text-[11px] text-zinc-400">
              No local map for {season}
            </span>
          )}
          <button
            type="button"
            onClick={() => onViewTyres(race.round)}
            className="flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3.5 text-xs font-medium text-zinc-100 transition hover:border-white/30 hover:bg-white/[0.11] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
          >
            <Layers className="h-3.5 w-3.5 text-amber-200/90" aria-hidden="true" />
            Tyres
          </button>
        </div>
      </div>
    </section>
  );
}
