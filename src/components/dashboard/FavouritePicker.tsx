import { useId, useState } from 'react';
import { Check, ChevronDown, Heart, X } from 'lucide-react';
import { useAppStore } from '@/hooks/useAppStore';
import { TeamLogo } from '@/components/ui/TeamLogo';

export interface FavouriteDriverOption {
  code: string;
  name: string;
  team: string;
}

/**
 * Pick a favourite driver and team. The choice is stored only in this
 * browser's localStorage (via the app store) — no account, nothing sent
 * anywhere. The home page highlights the favourites.
 *
 * Collapsible: the header always shows the current picks; the chip grids
 * open on demand. Starts open when nothing is chosen yet (so the choice is
 * discoverable) and closed once both favourites are set. Renders nothing
 * when there is no standings data to pick from.
 */
export function FavouritePicker({
  drivers,
  teams,
}: {
  drivers: FavouriteDriverOption[];
  teams: string[];
}) {
  const favouriteDriver = useAppStore((s) => s.favouriteDriver);
  const favouriteTeam = useAppStore((s) => s.favouriteTeam);
  const setFavouriteDriver = useAppStore((s) => s.setFavouriteDriver);
  const setFavouriteTeam = useAppStore((s) => s.setFavouriteTeam);
  const [open, setOpen] = useState(() => !(favouriteDriver && favouriteTeam));
  const panelId = useId();
  const headingId = useId();

  if (drivers.length === 0 && teams.length === 0) return null;

  const driverName = favouriteDriver
    ? drivers.find((d) => d.code === favouriteDriver)?.name ?? favouriteDriver
    : null;
  const summary = [driverName, favouriteTeam].filter(Boolean).join(' · ') || 'None chosen yet';

  const chipClass = (selected: boolean) =>
    `flex min-h-[44px] min-w-0 items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red ${
      selected
        ? 'border-rose-300/60 bg-rose-500/[0.16] text-white shadow-[inset_0_0_0_1px_rgba(253,164,175,0.35)]'
        : 'border-white/10 bg-gray-950/60 text-gray-300 hover:border-white/25 hover:text-white'
    }`;

  return (
    <section aria-labelledby={headingId} className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03]">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-[52px] w-full items-center gap-2.5 px-4 py-2.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-f1-red sm:px-5"
      >
        <Heart
          className={`h-4 w-4 shrink-0 text-[#FF5A5A]`}
          fill={favouriteDriver || favouriteTeam ? 'currentColor' : 'none'}
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1">
          <span id={headingId} className="block text-xs font-bold uppercase tracking-[0.2em] text-gray-200">
            Your favourites
          </span>
          <span className="mt-0.5 block truncate text-xs text-gray-400">
            {summary}
            {driverName || favouriteTeam ? '' : ' — tap to pick a driver and team'}
          </span>
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      <div id={panelId} hidden={!open} className="border-t border-white/[0.08] px-4 pb-4 pt-3 sm:px-5 sm:pb-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-gray-400">
            Saved on this device only — the home page will highlight your driver and team. Tap a
            selected chip again to remove it.
          </p>
          {(favouriteDriver || favouriteTeam) && (
            <button
              type="button"
              onClick={() => {
                setFavouriteDriver(null);
                setFavouriteTeam(null);
              }}
              className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1 text-xs font-semibold text-gray-300 transition-colors hover:border-white/25 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" /> Clear favourites
            </button>
          )}
        </div>

        <div role="group" aria-labelledby={`${panelId}-driver-label`} className="mt-3">
          <p id={`${panelId}-driver-label`} className="mb-1.5 text-xs font-medium text-gray-400">
            Favourite driver
          </p>
          {drivers.length > 0 ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,168px),1fr))] gap-2">
              {drivers.map((driver) => {
                const selected = favouriteDriver === driver.code;
                return (
                  <button
                    key={driver.code}
                    type="button"
                    aria-pressed={selected}
                    aria-label={`${driver.name} (${driver.team})${selected ? ' — favourite driver, tap to remove' : ''}`}
                    onClick={() => setFavouriteDriver(selected ? null : driver.code)}
                    className={chipClass(selected)}
                  >
                    <span
                      aria-hidden="true"
                      className={`shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                        selected ? 'border-rose-300/50 bg-rose-400/15 text-rose-100' : 'border-gray-700 bg-surface text-gray-300'
                      }`}
                    >
                      {driver.code}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold leading-tight">{driver.name}</span>
                      <span className="block truncate text-xs leading-tight text-gray-400">{driver.team}</span>
                    </span>
                    {selected && <Check className="h-4 w-4 shrink-0 text-rose-200" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="rounded-xl border border-white/10 bg-gray-950/60 px-3 py-2.5 text-xs text-gray-400">
              Driver list unavailable for this season.
            </p>
          )}
        </div>

        <div role="group" aria-labelledby={`${panelId}-team-label`} className="mt-4">
          <p id={`${panelId}-team-label`} className="mb-1.5 text-xs font-medium text-gray-400">
            Favourite team
          </p>
          {teams.length > 0 ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,168px),1fr))] gap-2">
              {teams.map((team) => {
                const selected = favouriteTeam === team;
                return (
                  <button
                    key={team}
                    type="button"
                    aria-pressed={selected}
                    aria-label={`${team}${selected ? ' — favourite team, tap to remove' : ''}`}
                    onClick={() => setFavouriteTeam(selected ? null : team)}
                    className={chipClass(selected)}
                  >
                    <TeamLogo team={team} size={22} />
                    <span className="min-w-0 flex-1 truncate font-semibold leading-tight">{team}</span>
                    {selected && <Check className="h-4 w-4 shrink-0 text-rose-200" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="rounded-xl border border-white/10 bg-gray-950/60 px-3 py-2.5 text-xs text-gray-400">
              Team list unavailable for this season.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
