import { Link } from 'react-router-dom';
import { ArrowRight, Calendar, History, Sparkles } from 'lucide-react';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { getTeamColor, getTeamTextColor } from '@/lib/teamColors';
import { buildTeamProfilePath } from '@/lib/profiles';
import type { TeamLegendEntry } from '@/lib/teamLegends';
import { cn } from '@/lib/utils';

interface TeamLegendCardProps {
  entry: TeamLegendEntry;
  /** When true (archive grid), shows a link to the team's profile page. */
  showProfileLink?: boolean;
  /** Compact stacked layout for archive cards vs wide split layout on team profile pages. */
  variant?: 'archive' | 'profile';
  className?: string;
}

export function TeamLegendCard({
  entry,
  showProfileLink = false,
  variant = 'archive',
  className,
}: TeamLegendCardProps) {
  const teamColor = getTeamColor(entry.team);
  const teamTextColor = getTeamTextColor(entry.team);
  const isProfile = variant === 'profile';

  const headingId = `team-legend-${entry.teamId}`;

  return (
    <article
      aria-labelledby={headingId}
      className={cn(
        'flex h-full flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#120e14]/90 rc-crimson-surface shadow-lg transition-colors hover:border-white/25',
        className,
      )}
      style={{
        borderTop: `3px solid ${teamColor}`,
      }}
    >
      <div className={cn('flex flex-1 flex-col', isProfile && 'lg:grid lg:grid-cols-12')}>
        {/* Photograph + caption */}
        <figure className={cn('flex flex-col bg-gray-950/80', isProfile && 'lg:col-span-5')}>
          <div
            className={cn(
              'relative aspect-[16/9] w-full overflow-hidden bg-gray-950',
              isProfile && 'lg:h-full lg:min-h-[240px]',
            )}
          >
            <img
              src={entry.imagePath}
              alt={entry.imageAlt}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover transition-transform duration-500 ease-out hover:scale-[1.03]"
              style={
                entry.imageObjectPosition
                  ? { objectPosition: entry.imageObjectPosition }
                  : undefined
              }
            />
            <div
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#120e14]/70 via-transparent to-transparent"
              aria-hidden="true"
            />
            {entry.isFirstSeason && (
              <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-md border border-white/20 bg-gray-950/85 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-white backdrop-blur-sm">
                <Sparkles className="h-3 w-3 text-amber-300" aria-hidden="true" />
                First season
              </span>
            )}
          </div>
          <figcaption className="border-t border-white/5 bg-gray-950/90 px-3.5 py-2 text-[11px] leading-snug text-gray-400">
            Photo:{' '}
            <span className="font-medium text-gray-300">{entry.imageAuthor}</span>,{' '}
            <a
              href={entry.imageLicenseUrl}
              target="_blank"
              rel="noreferrer noopener"
              className="underline decoration-gray-600 underline-offset-2 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
            >
              {entry.imageLicense}
            </a>
            , via{' '}
            <a
              href={entry.imageSourceUrl}
              target="_blank"
              rel="noreferrer noopener"
              className="underline decoration-gray-600 underline-offset-2 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
            >
              Wikimedia Commons
            </a>
          </figcaption>
        </figure>

        {/* Details */}
        <div
          className={cn(
            'flex flex-1 flex-col gap-3.5 p-4 sm:p-5',
            isProfile && 'lg:col-span-7 lg:justify-between',
          )}
        >
          <div className="space-y-3">
            {/* Header row */}
            <div className="flex items-start gap-3">
              <TeamLogo team={entry.team} size={isProfile ? 44 : 38} className="shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span
                    className="text-xs font-bold uppercase tracking-wider"
                    style={{ color: teamTextColor }}
                  >
                    {entry.team}
                  </span>
                  {entry.eraLabel && (
                    <span className="inline-flex items-center gap-1 rounded-md border border-amber-400/25 bg-amber-500/10 px-2 py-0.5 text-[11px] font-bold text-amber-200">
                      <History className="h-3 w-3" aria-hidden="true" />
                      {entry.eraLabel}
                    </span>
                  )}
                </div>

                <h3
                  id={headingId}
                  className={cn(
                    'mt-1 font-f1 font-black uppercase tracking-tight text-white',
                    isProfile ? 'text-xl sm:text-2xl' : 'text-lg sm:text-xl',
                  )}
                >
                  {entry.legend ?? 'No legend yet'}
                </h3>

                <p className="mt-0.5 inline-flex items-center gap-1.5 text-xs font-semibold tabular-nums text-gray-400">
                  <Calendar className="h-3.5 w-3.5 shrink-0 text-gray-500" aria-hidden="true" />
                  <span>{entry.years}</span>
                </p>
              </div>
            </div>

            {/* Stats grid */}
            <dl
              className={cn(
                'grid gap-2',
                entry.stats.length === 2 ? 'grid-cols-2' : 'grid-cols-3',
              )}
            >
              {entry.stats.map((stat) => (
                <div
                  key={stat.label}
                  className="flex min-w-0 flex-col justify-between rounded-lg border border-white/10 bg-gray-950/60 px-2.5 py-2"
                >
                  <dt className="break-words text-[10px] font-bold uppercase leading-tight tracking-wider text-gray-400">
                    {stat.label}
                  </dt>
                  <dd className="mt-1 break-words font-f1 text-sm font-black tabular-nums text-white sm:text-base">
                    {stat.value}
                  </dd>
                </div>
              ))}
            </dl>

            {/* One-sentence rationale */}
            <p className="text-sm leading-relaxed text-gray-200">{entry.rationale}</p>

            {/* Optional scope/honesty note */}
            {entry.note && (
              <p className="border-t border-white/5 pt-2 text-xs leading-relaxed text-gray-400">
                {entry.note}
              </p>
            )}
          </div>

          {showProfileLink && (
            <div className="mt-auto pt-2">
              <Link
                to={buildTeamProfilePath(entry.teamId)}
                aria-label={`View ${entry.team} team profile`}
                className="inline-flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg border border-white/15 bg-surface px-3.5 text-xs font-bold uppercase tracking-wider text-gray-100 transition-colors hover:border-rose-300/50 hover:bg-white/[0.06] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
              >
                <span>View {entry.team} profile</span>
                <ArrowRight className="h-4 w-4 shrink-0 text-rose-300" aria-hidden="true" />
              </Link>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
