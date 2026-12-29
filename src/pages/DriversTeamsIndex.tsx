import { Link } from 'react-router-dom';
import { ArrowRight, Car, Trophy, User, Users } from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Skeleton } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { EmptyState } from '@/components/ui/EmptyState';
import { DriverAvatar } from '@/components/ui/DriverAvatar';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { DEFAULT_SEASON, useSeasonBundle } from '@/lib/seasonData';
import { buildDriverProfilePath, buildTeamProfilePath } from '@/lib/profiles';

/**
 * Current-season index pages for /drivers and /teams.
 *
 * Both list every current-season entry from the bundled season bundle
 * (public/data/standings.json via useSeasonBundle) and link to the
 * existing profile pages. They are intentionally current-season only:
 * historical profiles stay reachable through their profile URLs and the
 * standings season switcher, and the prerendered shells / sitemap entries
 * for these routes describe the current season.
 */

function IndexLoading({ label }: { label: string }) {
  return (
    <div className="space-y-6" aria-busy="true" aria-label={label}>
      <Skeleton className="h-24 rounded-2xl bg-gray-800/60" aria-hidden="true" />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }).map((_, index) => (
          <Skeleton key={index} className="h-32 rounded-2xl bg-gray-800/40" aria-hidden="true" />
        ))}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <span className="inline-flex items-baseline gap-1.5">
      <span className="font-f1 text-base font-black tabular-nums text-white">{value}</span>
      <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">{label}</span>
    </span>
  );
}

export function DriversIndex() {
  const seasonQuery = useSeasonBundle(DEFAULT_SEASON);
  const drivers = [...(seasonQuery.data?.standings.drivers ?? [])].sort(
    (a, b) => a.position - b.position,
  );

  if (seasonQuery.isLoading && !seasonQuery.data) {
    return <IndexLoading label="Loading drivers" />;
  }

  return (
    <div className="space-y-6 pb-10 lg:pb-16">
      <PageHeader
        title={`${DEFAULT_SEASON} Formula 1 Drivers`}
        subtitle={`All ${drivers.length || ''} drivers in the ${DEFAULT_SEASON} championship, with team, points, wins and podiums. Select a driver for their full profile.`}
        context="Driver index"
        icon={Users}
      />

      {seasonQuery.isError && !seasonQuery.data ? (
        <ErrorState
          title="Could not load drivers"
          message="Season data could not be loaded right now. Please try again."
          onRetry={() => void seasonQuery.refetch()}
        />
      ) : drivers.length === 0 ? (
        <EmptyState
          icon={User}
          title="No drivers available"
          message={`No ${DEFAULT_SEASON} driver standings are available in the bundled season data yet.`}
        />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {drivers.map((driver) => (
            <li key={driver.code}>
              <Link
                to={buildDriverProfilePath(driver.code)}
                aria-label={`${driver.name} driver profile`}
                className="flex h-full flex-col gap-3 rounded-2xl border border-white/10 bg-[#120e14]/90 rc-crimson-surface p-4 shadow-lg transition-colors hover:border-rose-300/40 hover:bg-[#171019] focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
              >
                <span className="flex items-center gap-3">
                  <DriverAvatar code={driver.code} name={driver.name} team={driver.team} size={52} />
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-amber-500/20 px-2 py-0.5 text-xs font-bold tabular-nums text-amber-300">
                        P{driver.position}
                      </span>
                      <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-xs font-bold text-gray-300">
                        {driver.code}
                      </span>
                      {driver.driverNumber != null && (
                        <span className="font-mono text-xs font-bold tabular-nums text-gray-400">
                          #{driver.driverNumber}
                        </span>
                      )}
                    </span>
                    <span className="mt-1 block truncate font-f1 text-lg font-black uppercase tracking-tight text-white">
                      {driver.name}
                    </span>
                    <span className="block truncate text-sm text-gray-300">
                      {driver.team}
                      {driver.nationality ? ` · ${driver.nationality}` : ''}
                    </span>
                  </span>
                </span>
                <span className="mt-auto flex flex-wrap gap-x-5 gap-y-1 border-t border-white/10 pt-3">
                  <Stat label="Points" value={driver.points} />
                  <Stat label="Wins" value={driver.wins ?? 0} />
                  <Stat label="Podiums" value={driver.podiums ?? 0} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <p className="text-sm text-gray-400">
        Looking for the full championship table?{' '}
        <Link
          to="/standings"
          className="inline-flex items-center gap-1 font-semibold text-gray-200 underline decoration-rose-300/50 underline-offset-4 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
        >
          <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
          View {DEFAULT_SEASON} standings
        </Link>{' '}
        or browse the{' '}
        <Link
          to="/teams"
          className="font-semibold text-gray-200 underline decoration-rose-300/50 underline-offset-4 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
        >
          {DEFAULT_SEASON} teams
        </Link>
        .
      </p>
    </div>
  );
}

export function TeamsIndex() {
  const seasonQuery = useSeasonBundle(DEFAULT_SEASON);
  const teams = [...(seasonQuery.data?.standings.constructors ?? [])].sort(
    (a, b) => a.position - b.position,
  );

  if (seasonQuery.isLoading && !seasonQuery.data) {
    return <IndexLoading label="Loading teams" />;
  }

  return (
    <div className="space-y-6 pb-10 lg:pb-16">
      <PageHeader
        title={`${DEFAULT_SEASON} Formula 1 Teams`}
        subtitle={`All ${teams.length || ''} constructors in the ${DEFAULT_SEASON} championship, with line-ups, points, wins and podiums. Select a team for its full profile.`}
        context="Team index"
        icon={Car}
      />

      <Link
        to="/teams/legends"
        className="group flex min-h-[56px] flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/25 bg-[#120e14]/90 rc-crimson-surface px-4 py-3.5 shadow-lg transition-colors hover:border-amber-300/55 hover:bg-[#17111a] focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red sm:px-5"
        style={{
          backgroundImage: 'radial-gradient(420px 140px at 0% 50%, rgba(245, 158, 11, 0.12), transparent 72%)',
        }}
      >
        <span className="flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-400/30 bg-amber-500/15 text-amber-300">
            <Trophy className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="min-w-0">
            <span className="block font-f1 text-sm font-black uppercase tracking-wide text-white sm:text-base">
              Team Legends Archive
            </span>
            <span className="block text-xs text-gray-300 sm:text-sm">
              Explore the defining driver, era lineage, and verified team records for all 11 constructors
            </span>
          </span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-300 transition-transform group-hover:translate-x-0.5">
          View all 11
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </span>
      </Link>

      {seasonQuery.isError && !seasonQuery.data ? (
        <ErrorState
          title="Could not load teams"
          message="Season data could not be loaded right now. Please try again."
          onRetry={() => void seasonQuery.refetch()}
        />
      ) : teams.length === 0 ? (
        <EmptyState
          icon={Car}
          title="No teams available"
          message={`No ${DEFAULT_SEASON} constructor standings are available in the bundled season data yet.`}
        />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {teams.map((team) => (
            <li key={team.shortName}>
              <Link
                to={buildTeamProfilePath(team.shortName)}
                aria-label={`${team.shortName} team profile`}
                className="flex h-full flex-col gap-3 rounded-2xl border border-white/10 bg-[#120e14]/90 rc-crimson-surface p-4 shadow-lg transition-colors hover:border-rose-300/40 hover:bg-[#171019] focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
              >
                <span className="flex items-center gap-3">
                  <TeamLogo team={team.shortName} size={52} />
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-amber-500/20 px-2 py-0.5 text-xs font-bold tabular-nums text-amber-300">
                        P{team.position}
                      </span>
                      {team.carName && (
                        <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-xs font-bold text-gray-300">
                          {team.carName}
                        </span>
                      )}
                    </span>
                    <span className="mt-1 block truncate font-f1 text-lg font-black uppercase tracking-tight text-white">
                      {team.shortName}
                    </span>
                    <span className="block truncate text-sm text-gray-300">{team.name}</span>
                  </span>
                </span>
                {team.drivers.length > 0 && (
                  <span className="text-sm text-gray-300">{team.drivers.join(' · ')}</span>
                )}
                <span className="mt-auto flex flex-wrap gap-x-5 gap-y-1 border-t border-white/10 pt-3">
                  <Stat label="Points" value={team.points} />
                  <Stat label="Wins" value={team.wins ?? 0} />
                  <Stat label="Podiums" value={team.podiums ?? 0} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <p className="text-sm text-gray-400">
        Looking for the full championship table?{' '}
        <Link
          to="/standings?tab=constructors"
          className="inline-flex items-center gap-1 font-semibold text-gray-200 underline decoration-rose-300/50 underline-offset-4 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
        >
          <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
          View {DEFAULT_SEASON} constructors&apos; standings
        </Link>{' '}
        or browse the{' '}
        <Link
          to="/drivers"
          className="font-semibold text-gray-200 underline decoration-rose-300/50 underline-offset-4 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
        >
          {DEFAULT_SEASON} drivers
        </Link>
        .
      </p>
    </div>
  );
}
