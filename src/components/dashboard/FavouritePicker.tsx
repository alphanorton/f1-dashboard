import { Heart, X } from 'lucide-react';
import { useAppStore } from '@/hooks/useAppStore';

export interface FavouriteDriverOption {
  code: string;
  name: string;
  team: string;
}

/**
 * Pick a favourite driver and team. The choice is stored only in this
 * browser's localStorage (via the app store) — no account, nothing sent
 * anywhere. The home page highlights the favourites.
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

  const selectClass =
    'min-h-[40px] w-full min-w-0 rounded-lg border border-white/15 bg-gray-950/70 px-3 py-2 text-sm font-medium text-white focus:border-white/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red';

  return (
    <section aria-label="Your favourites" className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-gray-300">
          <Heart className="h-4 w-4 text-[#FF5A5A]" aria-hidden="true" /> Your favourites
        </h2>
        {(favouriteDriver || favouriteTeam) && (
          <button
            type="button"
            onClick={() => {
              setFavouriteDriver(null);
              setFavouriteTeam(null);
            }}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1 text-xs font-semibold text-gray-300 transition-colors hover:border-white/25 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" /> Clear favourites
          </button>
        )}
      </div>
      <p className="mt-1.5 text-xs text-gray-400">
        Saved on this device only — the home page will highlight your driver and team.
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="favourite-driver" className="mb-1 block text-xs font-medium text-gray-400">
            Favourite driver
          </label>
          <select
            id="favourite-driver"
            className={selectClass}
            value={favouriteDriver ?? ''}
            onChange={(e) => setFavouriteDriver(e.target.value || null)}
          >
            <option value="">No favourite driver</option>
            {drivers.map((d) => (
              <option key={d.code} value={d.code}>
                {d.name} ({d.team})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="favourite-team" className="mb-1 block text-xs font-medium text-gray-400">
            Favourite team
          </label>
          <select
            id="favourite-team"
            className={selectClass}
            value={favouriteTeam ?? ''}
            onChange={(e) => setFavouriteTeam(e.target.value || null)}
          >
            <option value="">No favourite team</option>
            {teams.map((team) => (
              <option key={team} value={team}>
                {team}
              </option>
            ))}
          </select>
        </div>
      </div>
    </section>
  );
}
