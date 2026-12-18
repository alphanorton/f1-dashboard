import { useEffect, useState } from 'react';
import { OrbitalHeroBackdrop } from '@/components/motion/OrbitalHeroBackdrop';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { isReducedMotionActive, subscribeReducedMotion } from '@/lib/motionPrefs';

interface StandingsLeadDriver {
  code: string;
  name: string;
  team: string;
  points: number;
}

interface StandingsEntranceHeroProps {
  season: number;
  leadDriver?: StandingsLeadDriver | null;
  isChampion?: boolean;
  replayTick: number;
}

export function StandingsEntranceHero({
  season,
  leadDriver,
  isChampion = false,
  replayTick,
}: StandingsEntranceHeroProps) {
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => isReducedMotionActive());

  useEffect(() => {
    setReducedMotion(isReducedMotionActive());
    return subscribeReducedMotion(setReducedMotion);
  }, []);

  const animate = !reducedMotion;

  return (
    <section
      key={animate ? `standings-hero-${replayTick}` : 'standings-hero-static'}
      aria-labelledby="standings-hero-heading"
      data-standings-animate={animate ? 'true' : 'false'}
      className="standings-hero-stage relative overflow-hidden rounded-[24px] border border-[rgba(214,112,122,0.22)]"
    >
      <OrbitalHeroBackdrop />

      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-20 h-px bg-gradient-to-r from-transparent via-rose-300/50 to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-20 bg-gradient-to-t from-black/40 to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-px bg-gradient-to-r from-transparent via-white/[0.10] to-transparent"
      />

      <div className="relative z-10 flex min-h-[260px] flex-col items-center justify-center p-6 sm:min-h-[340px] sm:p-8 lg:min-h-[380px] lg:p-10">
        <div className="mx-auto flex max-w-3xl flex-col items-center text-center">
          <p className="mb-3 text-[11px] font-medium uppercase tracking-[0.22em] text-rose-200/80 sm:mb-4">
            Formula 1 · {season} World Championship
          </p>
          <h1
            id="standings-hero-heading"
            className="standings-hero-title text-balance text-3xl font-normal tracking-[-0.035em] text-white [text-shadow:0_4px_24px_rgba(0,0,0,0.45)] sm:text-5xl lg:text-[3.5rem] lg:leading-[1.08]"
          >
            <span className="standings-title-line-1 block">{season} Championship</span>{' '}
            <span className="standings-title-line-2 block font-light text-white/90">Standings</span>
          </h1>

          {leadDriver && (
            <div className="standings-hero-proof mt-6 flex flex-col items-center gap-2 border-t border-white/[0.10] pt-4 sm:mt-7 sm:pt-5">
              <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-gray-300/75">
                {isChampion ? `${season} World Champion` : 'Championship leader'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5 text-xs sm:text-sm">
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-white/15 bg-black/55 p-0.5 shadow-sm">
                  <TeamLogo team={leadDriver.team} size={18} />
                </span>
                <span className="font-semibold tracking-[-0.01em] text-white">{leadDriver.name}</span>
                <span aria-hidden="true" className="text-white/30">·</span>
                <span className="text-gray-300/90">
                  {leadDriver.team}{' '}
                  <span aria-hidden="true" className="mx-1 text-white/25">·</span>
                  <span className="font-mono font-semibold tabular-nums text-white">{leadDriver.points} pts</span>
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
