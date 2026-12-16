import { useEffect, useState } from 'react';
import { OrbitalHeroBackdrop } from '@/components/motion/OrbitalHeroBackdrop';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { isReducedMotionActive, subscribeReducedMotion } from '@/lib/motionPrefs';

interface FastestLapHeroLeader {
  code: string;
  name: string;
  team: string;
  count: number;
}

interface FastestLapsEntranceHeroProps {
  season: number;
  topDriver?: FastestLapHeroLeader | null;
  totalRaces: number;
  verifiedCount: number;
  sectorCompleteCount: number;
  peakSpeedKph?: number | null;
  replayTick: number;
}

export function FastestLapsEntranceHero({
  season,
  topDriver,
  totalRaces,
  verifiedCount,
  sectorCompleteCount,
  peakSpeedKph,
  replayTick,
}: FastestLapsEntranceHeroProps) {
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => isReducedMotionActive());

  useEffect(() => {
    setReducedMotion(isReducedMotionActive());
    return subscribeReducedMotion(setReducedMotion);
  }, []);

  const animate = !reducedMotion;

  return (
    <section
      key={animate ? `fastest-hero-${replayTick}` : 'fastest-hero-static'}
      aria-labelledby="fastest-laps-hero-heading"
      data-standings-animate={animate ? 'true' : 'false'}
      className="standings-hero-stage relative overflow-hidden rounded-[24px] border border-[rgba(214,112,122,0.22)]"
    >
      <OrbitalHeroBackdrop />

      <div className="relative z-10 flex min-h-[260px] flex-col items-center justify-center p-6 sm:min-h-[340px] sm:p-8 lg:min-h-[380px] lg:p-10">
        <div className="mx-auto flex max-w-3xl flex-col items-center text-center">
          <h1
            id="fastest-laps-hero-heading"
            className="standings-hero-title text-balance text-3xl font-normal tracking-[-0.035em] text-white sm:text-5xl lg:text-[3.5rem] lg:leading-[1.08]"
          >
            <span className="standings-title-line-1 block">{season} Fastest</span>{' '}
            <span className="standings-title-line-2 block font-light text-white/90">Laps</span>
          </h1>

          <div className="standings-hero-proof mt-5 flex flex-col items-center gap-2 sm:mt-6">
            {topDriver ? (
              <>
                <p className="text-[11px] font-medium tracking-wide text-gray-300/85 sm:text-xs">
                  One-lap pace leader
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 text-xs sm:text-sm">
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-white/15 bg-black/50 p-0.5">
                    <TeamLogo team={topDriver.team} size={18} />
                  </span>
                  <span className="font-bold text-white">{topDriver.name}</span>
                  <span aria-hidden="true" className="text-white/35">·</span>
                  <span className="text-gray-300">
                    {topDriver.team} ·{' '}
                    <span className="font-mono font-semibold tabular-nums text-white">
                      {topDriver.count} {topDriver.count === 1 ? 'fastest lap' : 'fastest laps'}
                    </span>
                  </span>
                </div>
              </>
            ) : (
              <p className="text-xs font-medium text-gray-300/85">
                One-lap pace, quantified across every Grand Prix
              </p>
            )}

            <p className="font-mono text-[11px] text-gray-300/75 tabular-nums">
              {totalRaces} {totalRaces === 1 ? 'race' : 'races'} · {verifiedCount} verified · {sectorCompleteCount} with sectors
              {peakSpeedKph != null ? ` · Peak ${peakSpeedKph.toFixed(1)} km/h` : ''}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
