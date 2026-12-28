import { ConfettiBurst } from '@/components/motion/ConfettiBurst';
import { useMemo } from 'react';
import { Trophy, Crown, ShieldCheck } from 'lucide-react';
import { DriverAvatar } from '@/components/ui/DriverAvatar';
import { getTeamColor2026 } from '@/lib/teamColors';
import { championImageFor } from '@/hooks/useChampion';

interface DriverRow { code: string; name: string; team: string; points: number }
interface RaceRow { status?: string; isSprint?: boolean }

interface TitleFightCardProps {
  drivers: DriverRow[];
  races: RaceRow[];
  season?: number;
}

const GP_MAX = 25;      // win
const SPRINT_MAX = 8;   // sprint win

// <logic>
/** Championship maths from the standings and the remaining calendar: points still available,
 *  who is still alive, whether the title is decided, and how much the leader can afford to lose next race. */

export function computeTitleFight(drivers: DriverRow[], races: RaceRow[]) {
  if (drivers.length < 2) return null;
  const sorted = [...drivers].sort((a, b) => b.points - a.points);
  const leader = sorted[0];
  const remaining = races.filter((r) => r.status === 'upcoming' || r.status === 'next');
  const maxLeft = remaining.reduce((s, r) => s + GP_MAX + (r.isSprint ? SPRINT_MAX : 0), 0);
  const next = remaining[0];
  const maxAfterNext = next ? maxLeft - (GP_MAX + (next.isSprint ? SPRINT_MAX : 0)) : 0;
  const rivals = sorted.slice(1);
  const alive = rivals.filter((d) => d.points + maxLeft >= leader.points);
  const gapToSecond = leader.points - rivals[0].points;
  // decided when no rival can reach the leader any more (also true once the season is over)
  const clinched = rivals.every((d) => d.points + maxLeft < leader.points) || (remaining.length === 0);
  // net points the leader can lose to the best-placed rival in the next race and still be champion
  const slack = Math.min(...rivals.map((d) => leader.points - d.points)) - maxAfterNext - 1;
  return { leader, second: rivals[0], gapToSecond, maxLeft, remainingCount: remaining.length, alive, clinched, slack };
}
// </logic>

export function TitleFightCard({ drivers, races, season = 2026 }: TitleFightCardProps) {
  const info = useMemo(() => computeTitleFight(drivers, races), [drivers, races]);
  if (!info) return null;
  const { leader, second, gapToSecond, maxLeft, remainingCount, alive, clinched, slack } = info;
  const lc = getTeamColor2026(leader.team);
  const sc = getTeamColor2026(second.team);

  // ---- The title is decided: World Champion Banner ----
  if (clinched) {
    // Only this season's champion photo, from the championImages manifest.
    // No entry for the season means the plain gradient banner — never
    // another season's (or another driver's) picture.
    // Exception at the site owner's request (2026-12-28): the home banner
    // shows the previous bundled Antonelli artwork again for 2026. The
    // Standings champion hero keeps the freely licensed photograph.
    const heroImage = championImageFor(season, 'driver');
    const restoredArtwork = season === 2026 && leader.code === 'ANT' ? '/hero-champion.webp' : undefined;
    const heroArtwork = restoredArtwork ?? heroImage?.src;
    return (
      <section
        aria-label={`${leader.name} is the ${season} World Champion`}
        className="relative overflow-hidden rounded-2xl border bg-[#090c14] shadow-2xl transition-all duration-500 sm:min-h-[240px] lg:min-h-[268px]"
        style={{
          borderColor: 'rgba(250, 204, 21, 0.55)',
          boxShadow: '0 0 35px rgba(250, 204, 21, 0.14), 0 20px 40px rgba(0, 0, 0, 0.45)',
        }}
      >
        <ConfettiBurst id={`drivers-${season}`} />
        {heroArtwork && (
          <div className="relative h-[176px] w-full overflow-hidden sm:absolute sm:inset-0 sm:h-full">
            {restoredArtwork && (
              /* The restored artwork is 16:9 with Antonelli and the car spanning
                 most of its height, while the desktop banner is ~6:1 — object-cover
                 cropped it down to flag/helmet and cut the car off. Show the whole
                 artwork contained on the right over a blurred cover backdrop. */
              <img
                src={restoredArtwork}
                alt=""
                aria-hidden="true"
                className="absolute inset-0 h-full w-full scale-110 object-cover object-[72%_42%] opacity-45 blur-md"
                loading="lazy"
                decoding="async"
              />
            )}
            <img
              src={heroArtwork}
              alt={restoredArtwork ? `${leader.name} ${season} World Champion artwork` : heroImage?.alt ?? `${leader.name} ${season} World Champion`}
              className={
                restoredArtwork
                  ? 'relative h-full w-full object-contain object-right'
                  : 'h-full w-full object-cover object-[66%_50%] transition-transform duration-700 hover:scale-[1.02] sm:object-[64%_36%] lg:object-[64%_40%]'
              }
              style={!restoredArtwork && heroImage?.objectPosition ? { objectPosition: heroImage.objectPosition } : undefined}
              loading="lazy"
              decoding="async"
              {...({ fetchpriority: 'low' } as React.ImgHTMLAttributes<HTMLImageElement>)}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 sm:hidden"
              style={{
                background: 'linear-gradient(180deg, transparent 58%, rgba(9,12,20,0.92) 100%)',
              }}
            />
          </div>
        )}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 hidden sm:block"
          style={{
            background: heroArtwork
              ? `linear-gradient(90deg, rgba(9,12,20,0.82) 0%, rgba(9,12,20,0.42) 32%, transparent 58%), linear-gradient(135deg, ${lc}1c 0%, transparent 45%)`
              : `linear-gradient(90deg, rgba(10,12,20,0.92) 0%, rgba(10,12,20,0.68) 55%, transparent 100%), linear-gradient(135deg, ${lc}28 0%, transparent 55%)`,
          }}
        />
        <div className="relative z-10 flex items-center bg-[#090c14] p-4 pt-2 sm:min-h-[240px] sm:bg-transparent sm:p-6 lg:min-h-[268px] lg:p-7">
          <div
            className={
              heroArtwork
                ? 'w-full sm:max-w-[430px] lg:max-w-[470px] [text-shadow:0_2px_10px_rgba(0,0,0,0.9)]'
                : 'w-full rounded-xl border border-yellow-400/35 bg-[#090c14]/75 p-3.5 shadow-xl sm:max-w-3xl sm:p-5'
            }
          >
            <div className="flex items-center gap-3 sm:gap-4">
              <div className="relative shrink-0">
                <DriverAvatar code={leader.code} name={leader.name} team={leader.team} size={50} className="sm:h-[56px] sm:w-[56px]" season={season} />
                <div className="absolute -bottom-0.5 -right-0.5 rounded-full bg-yellow-400 p-0.5 text-black shadow-lg">
                  <ShieldCheck className="h-3 w-3" />
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <div className="mb-1 flex flex-wrap items-center gap-1.5 sm:gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full border border-yellow-300/60 bg-yellow-400/15 px-2 py-0.5 text-[11px] font-black uppercase tracking-[0.16em] text-yellow-300 sm:tracking-[0.2em]">
                    <Crown className="h-3 w-3 shrink-0" />
                    {season} Champion
                  </span>
                  <span className="rounded-full border border-white/15 bg-black/55 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-gray-200">
                    +{gapToSecond} points
                  </span>
                </div>
                <h2 className="truncate font-f1 text-base font-black text-white sm:text-xl">{leader.name}</h2>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs font-semibold text-gray-200">
                  <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: lc }} />
                  <span className="truncate">{leader.team}</span>
                  <span aria-hidden="true" className="text-white/30">|</span>
                  <span className="font-mono font-bold tabular-nums text-yellow-300">{leader.points} points</span>
                </p>
                {!restoredArtwork && (heroImage?.credit ?? heroImage?.license) && (
                  <p className="mt-1 text-[11px] font-medium text-white/55">{heroImage.sourceUrl ? 'Photo:' : 'Graphic:'} {heroImage.credit ?? heroImage.license}</p>
                )}
              </div>
              {!heroArtwork && (
                <Trophy className="ml-auto hidden h-9 w-9 shrink-0 text-yellow-300 drop-shadow-[0_0_15px_rgba(250,204,21,0.6)] sm:block" aria-hidden="true" />
              )}
            </div>
          </div>
        </div>
      </section>
    );
  }
  // ---- Title Still Open ----
  const pct = Math.min(100, Math.round((gapToSecond / Math.max(maxLeft, 1)) * 100));
  return (
    <section
      aria-label="Championship title fight"
      className="liquid-glass group relative overflow-hidden rounded-2xl border border-white/15 p-4 shadow-2xl sm:p-6"
    >
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2 sm:mb-4">
        <div className="flex items-center gap-2">
          <Trophy className="h-5 w-5 shrink-0 text-[#FF5A5A]" aria-hidden="true" />
          <h2 className="font-f1 text-sm font-black uppercase tracking-wide text-white sm:text-base">Championship Title Fight</h2>
        </div>
        <span className="rounded-full border border-white/10 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-gray-300 sm:px-3 sm:text-xs">
          {remainingCount} {remainingCount === 1 ? 'race' : 'races'} left | {maxLeft} {maxLeft === 1 ? 'point' : 'points'} available
        </span>
      </div>

      <div className="grid grid-cols-2 items-center gap-2.5 py-1 sm:flex sm:items-center sm:justify-between sm:gap-4 sm:py-2">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          <DriverAvatar code={leader.code} name={leader.name} team={leader.team} size={40} className="shrink-0 sm:h-12 sm:w-12" season={season} />
          <div className="min-w-0">
            <span className="text-[11px] font-bold uppercase tracking-widest text-amber-400">Leader</span>
            <p className="truncate text-sm font-black text-white sm:text-base">{leader.name}</p>
            <p className="font-mono text-[11px] font-bold tabular-nums text-gray-300 sm:text-xs">{leader.points} pts</p>
          </div>
        </div>

        <div className="order-3 col-span-2 flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-black/40 px-3 py-1.5 text-center backdrop-blur-md sm:order-none sm:col-span-1 sm:block sm:shrink-0 sm:py-2">
          <p className="font-f1 text-lg font-black tabular-nums text-amber-400 sm:text-2xl">+{gapToSecond}</p>
          <p className="text-[11px] font-bold uppercase tracking-widest text-gray-400">Gap</p>
        </div>

        <div className="flex min-w-0 items-center justify-end gap-2.5 text-right sm:gap-3">
          <div className="min-w-0">
            <span className="text-[11px] font-bold uppercase tracking-widest text-gray-400">Challenger</span>
            <p className="truncate text-sm font-black text-white sm:text-base">{second.name}</p>
            <p className="font-mono text-[11px] font-bold tabular-nums text-gray-300 sm:text-xs">{second.points} pts</p>
          </div>
          <DriverAvatar code={second.code} name={second.name} team={second.team} size={40} className="shrink-0 sm:h-12 sm:w-12" season={season} />
        </div>
      </div>

      <div className="mt-3.5 h-2.5 overflow-hidden rounded-full bg-white/10 p-0.5 sm:mt-4" role="img" aria-label={`Lead is ${pct}% of the points still available`}>
        <div className="h-full rounded-full transition-all duration-1000 motion-reduce:transition-none" style={{ width: `${pct}%`, background: `linear-gradient(90deg, ${sc}, ${lc})` }} />
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-gray-400">
        <span className="truncate">Lead share of points on offer ({gapToSecond} / {maxLeft} pts)</span>
        <span className="shrink-0 font-mono tabular-nums text-gray-300">{pct}%</span>
      </div>

      <p className="mt-3 border-t border-white/10 pt-3 text-xs font-medium leading-relaxed text-gray-200 sm:mt-3.5 sm:text-sm">
        {slack >= 0
          ? `${leader.name} clinches at the next race unless he loses ${slack + 1}+ net points to a rival. ${alive.length} drivers are still mathematically alive.`
          : `${leader.name} cannot clinch at the next race. ${alive.length} drivers are still mathematically alive.`}
      </p>
    </section>
  );
}

