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
  activeTab?: string;
  onSelectTab?: (tab: string) => void;
  replayTick: number;
}

export function StandingsEntranceHero({
  season,
  leadDriver,
  isChampion = false,
  activeTab = 'drivers',
  onSelectTab,
  replayTick,
}: StandingsEntranceHeroProps) {
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => isReducedMotionActive());

  useEffect(() => {
    setReducedMotion(isReducedMotionActive());
    return subscribeReducedMotion(setReducedMotion);
  }, []);

  const animate = !reducedMotion;
  const ctaTarget = activeTab === 'comparison' ? 'drivers' : 'comparison';
  const ctaLabel = activeTab === 'comparison' ? 'View standings' : 'Compare drivers';

  return (
    <section
      key={animate ? `standings-hero-${replayTick}` : 'standings-hero-static'}
      aria-labelledby="standings-hero-heading"
      data-standings-animate={animate ? 'true' : 'false'}
      className="standings-hero-stage relative overflow-hidden rounded-[24px] border border-[rgba(226,118,128,0.28)]"
    >
      <OrbitalHeroBackdrop />

      {/* Top specular rim + bottom edge depth */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-20 h-px bg-gradient-to-r from-transparent via-rose-200/45 to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-20 bg-gradient-to-t from-black/45 to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-px bg-gradient-to-r from-transparent via-white/[0.12] to-transparent"
      />

      <div className="relative z-10 flex min-h-[208px] flex-col justify-between p-4 sm:min-h-[244px] sm:p-6 lg:min-h-[264px] lg:px-8 lg:py-5">
        {/* Top chrome: wordmark | solid light CTA */}
        <div className="flex items-center justify-between gap-4">
          <span className="standings-hero-brand whitespace-nowrap text-xs font-extrabold uppercase tracking-[0.22em] text-white/95 [text-shadow:0_2px_12px_rgba(0,0,0,0.45)] sm:text-[13px]">
            F1 Standings
          </span>

          {onSelectTab && (
            <button
              type="button"
              onClick={() => onSelectTab(ctaTarget)}
              className="standings-hero-cta inline-flex min-h-[36px] shrink-0 items-center whitespace-nowrap rounded-full bg-white px-3.5 py-1.5 text-[11px] font-semibold text-[#160b0f] shadow-[0_10px_26px_rgba(0,0,0,0.32)] transition-colors hover:bg-rose-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-white sm:px-4 sm:text-xs"
            >
              {ctaLabel}
            </button>
          )}
        </div>

        {/* Center focal headline + proof lockup matching the video's exact spatial balance */}
        <div className="mx-auto my-auto flex max-w-3xl flex-col items-center py-4 text-center sm:py-5">
          <h1
            id="standings-hero-heading"
            className="standings-hero-title text-balance text-2xl font-normal tracking-[-0.03em] text-white [text-shadow:0_6px_28px_rgba(0,0,0,0.5)] sm:text-4xl lg:text-[2.95rem] lg:leading-[1.06]"
          >
            <span className="standings-title-line-1 block">{season} Championship</span>{' '}
            <span className="standings-title-line-2 block font-light text-rose-50/92">Standings</span>
          </h1>

          {leadDriver && (
            <div className="standings-hero-proof mt-3.5 flex flex-col items-center gap-1.5 sm:mt-4">
              <p className="text-[11px] font-medium tracking-[0.04em] text-rose-100/75">
                {isChampion ? `${season} World Champion` : 'Championship leader'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 text-xs sm:text-sm">
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-white/20 bg-white/95 p-0.5 shadow-[0_4px_14px_rgba(0,0,0,0.35)]">
                  <TeamLogo team={leadDriver.team} size={18} />
                </span>
                <span className="font-semibold tracking-[-0.01em] text-white">{leadDriver.name}</span>
                <span aria-hidden="true" className="text-white/35">·</span>
                <span className="text-rose-50/85">
                  {leadDriver.team}
                  <span aria-hidden="true" className="mx-1.5 text-white/30">·</span>
                  <span className="font-mono font-semibold tabular-nums text-white">{leadDriver.points} pts</span>
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Quiet balancing spacer to keep the headline optically centered inside the orbital aperture */}
        <div aria-hidden="true" className="hidden h-1 md:block" />
      </div>
    </section>
  );
}
