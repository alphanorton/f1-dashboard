import { useEffect, useState } from 'react';
import { Crown, Trophy } from 'lucide-react';
import { OrbitalHeroBackdrop } from '@/components/motion/OrbitalHeroBackdrop';
import { DriverAvatar } from '@/components/ui/DriverAvatar';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { isReducedMotionActive, subscribeReducedMotion } from '@/lib/motionPrefs';
import { getTeamColor2026 } from '@/lib/teamColors';

export interface StandingsLeadDriver {
  code: string;
  name: string;
  team: string;
  points: number;
  wins?: number | null;
  podiums?: number | null;
}

export interface StandingsTopDriver {
  code: string;
  name: string;
  team: string;
  points: number;
}

export interface StandingsLeadConstructor {
  name: string;
  points: number;
  /** Points gap from P1 to P2; null when the table does not carry it. */
  gapToSecond?: number | null;
  isChampion?: boolean;
}

interface StandingsEntranceHeroProps {
  season: number;
  leadDriver?: StandingsLeadDriver | null;
  isChampion?: boolean;
  /** Top three drivers, in championship order. Fills the right-hand panel. */
  topDrivers?: StandingsTopDriver[];
  leadConstructor?: StandingsLeadConstructor | null;
  /**
   * Held races completed out of the held total (cancelled rounds excluded),
   * plus the scheduled calendar so the label can explain e.g. "All 23 held
   * races complete · scheduled rounds R1–R25 (2 cancelled)" instead of
   * "All 23 rounds", which contradicted R21–R25 form/calendar labels.
   */
  rounds?: {
    completed: number;
    total: number;
    scheduled?: number;
    cancelled?: number;
    finalRound?: number;
  } | null;
  activeTab?: string;
  onSelectTab?: (tab: string) => void;
  replayTick: number;
}

/** 395.5 stays 395.5, 423.0 becomes 423 — never invents precision. */
export function formatPoints(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

const panelClass =
  'min-w-0 rounded-2xl border border-white/[0.14] bg-black/35 p-4 shadow-[0_14px_36px_rgba(0,0,0,0.35)] backdrop-blur-md';
const panelLabelClass = 'text-[11px] font-bold uppercase tracking-[0.18em] text-rose-100/70';

/**
 * Standings entrance hero. The crimson orbital stage, headline treatment and
 * entrance choreography are the original design; the redesign only fills the
 * previously empty side space on desktop with two frosted-glass panels built
 * from the same standings data the page already shows (leader card on the
 * left, top three + constructors' leader on the right). On mobile the panels
 * stack under the headline, the leader as a compact row.
 */
export function StandingsEntranceHero({
  season,
  leadDriver,
  isChampion = false,
  topDrivers = [],
  leadConstructor,
  rounds,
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

  const second = topDrivers[1] ?? null;
  const leadGap = leadDriver && second ? leadDriver.points - second.points : null;
  const podium = topDrivers.slice(0, 3);
  const maxPodiumPoints = Math.max(0, ...podium.map((d) => d.points));
  const hasSidePanels = Boolean(leadDriver || podium.length > 0 || leadConstructor);
  const seasonLine = rounds && rounds.total > 0
    ? rounds.cancelled && rounds.cancelled > 0
      ? rounds.completed >= rounds.total
        ? `All ${rounds.total} held races complete · scheduled rounds R1\u2013R${rounds.finalRound ?? rounds.scheduled ?? rounds.total} (${rounds.cancelled} cancelled)`
        : `${rounds.completed} of ${rounds.total} held races complete · ${rounds.scheduled ?? rounds.total + rounds.cancelled} scheduled rounds (${rounds.cancelled} cancelled)`
      : rounds.completed >= rounds.total
        ? `All ${rounds.total} rounds complete`
        : `${rounds.completed} of ${rounds.total} rounds complete`
    : null;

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

      <div className="relative z-10 flex min-h-[176px] flex-col justify-between p-4 sm:min-h-[204px] sm:p-6 lg:min-h-[220px] lg:px-8 lg:py-5">
        {/* Top chrome: wordmark | solid light CTA */}
        <div className="flex items-center justify-between gap-4">
          <span className="standings-hero-brand whitespace-nowrap text-xs font-extrabold uppercase tracking-[0.22em] text-white/95 [text-shadow:0_2px_12px_rgba(0,0,0,0.45)] sm:text-[13px]">
            F1 Standings
          </span>

          {onSelectTab && (
            <button
              type="button"
              onClick={() => onSelectTab(ctaTarget)}
              className="standings-hero-cta inline-flex min-h-[40px] shrink-0 items-center whitespace-nowrap rounded-full bg-white px-3.5 py-1.5 text-[11px] font-semibold text-[#160b0f] shadow-[0_10px_26px_rgba(0,0,0,0.32)] transition-colors hover:bg-rose-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-white sm:px-4 sm:text-xs"
            >
              {ctaLabel}
            </button>
          )}
        </div>

        <div
          className={
            hasSidePanels
              ? 'mt-3 grid items-stretch gap-3 sm:grid-cols-2 sm:gap-4 lg:mt-4 min-[1440px]:grid-cols-[minmax(248px,320px)_minmax(0,1fr)_minmax(248px,320px)] min-[1440px]:gap-6'
              : 'mt-3'
          }
        >
          {/* Centre focal headline — first in the DOM so the h1 leads on mobile. */}
          <div className="order-1 mx-auto flex w-full sm:col-span-2 min-[1440px]:col-span-1 max-w-3xl flex-col items-center justify-center py-2 text-center sm:py-3 min-[1440px]:order-2 min-[1440px]:py-0">
            <h1
              id="standings-hero-heading"
              className="standings-hero-title text-balance text-2xl font-normal tracking-[-0.03em] text-white [text-shadow:0_6px_28px_rgba(0,0,0,0.5)] sm:text-4xl lg:text-[2.95rem] lg:leading-[1.06]"
            >
              <span className="standings-title-line-1 block">{season} Championship</span>{' '}
              <span className="standings-title-line-2 block font-light text-rose-50/92">Standings</span>
            </h1>

            <div className="standings-hero-proof mt-3 flex flex-col items-center gap-1.5 sm:mt-3.5">
              <p className="text-[11px] font-medium tracking-[0.04em] text-rose-100/75">
                {isChampion ? `${season} title decided` : 'Drivers’ and constructors’ title fight'}
                {seasonLine ? (
                  <>
                    <span aria-hidden="true" className="mx-1.5 text-white/30">·</span>
                    <span className="tabular-nums">{seasonLine}</span>
                  </>
                ) : null}
              </p>
              {!hasSidePanels && leadDriver && (
                <div className="flex flex-wrap items-center justify-center gap-2 text-xs sm:text-sm">
                  <span className="font-semibold tracking-[-0.01em] text-white">{leadDriver.name}</span>
                  <span aria-hidden="true" className="text-white/35">·</span>
                  <span className="text-rose-50/85">
                    {leadDriver.team}
                    <span aria-hidden="true" className="mx-1.5 text-white/30">·</span>
                    <span className="font-mono font-semibold tabular-nums text-white">{formatPoints(leadDriver.points)} pts</span>
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Left panel: championship leader / champion card. */}
          {leadDriver && (
            <div className={`${panelClass} order-2 flex flex-col justify-center min-[1440px]:order-1`} aria-label={isChampion ? `${season} champion` : 'Championship leader'}>
              <p className={`${panelLabelClass} flex items-center gap-1.5`}>
                {isChampion ? (
                  <Crown className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
                ) : (
                  <Trophy className="h-3.5 w-3.5 text-rose-200" aria-hidden="true" />
                )}
                {isChampion ? `${season} World Champion` : 'Championship leader'}
              </p>
              <div className="mt-2.5 flex min-w-0 items-center gap-3">
                <DriverAvatar code={leadDriver.code} name={leadDriver.name} team={leadDriver.team} size={48} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-base font-bold leading-tight text-white sm:text-lg">{leadDriver.name}</p>
                  <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-rose-50/80">
                    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border border-white/20 bg-black/50 p-0.5">
                      <TeamLogo team={leadDriver.team} size={15} />
                    </span>
                    <span className="truncate">{leadDriver.team}</span>
                  </p>
                </div>
                <p className="shrink-0 text-right">
                  <span className="block font-mono text-2xl font-black tabular-nums leading-none text-white">
                    {formatPoints(leadDriver.points)}
                  </span>
                  <span className="mt-1 block text-[10px] font-bold uppercase tracking-[0.18em] text-rose-100/60">points</span>
                </p>
              </div>
              {(leadGap !== null || leadDriver.wins != null || leadDriver.podiums != null) && (
                <dl className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-white/10 pt-2.5 text-xs text-rose-50/85">
                  {leadGap !== null && second && (
                    <div className="flex items-baseline gap-1.5">
                      <dt className="text-rose-100/60">{leadGap > 0 ? 'Lead over P2' : 'Gap to P2'}</dt>
                      <dd className="font-mono font-semibold tabular-nums text-white">
                        {leadGap > 0 ? `+${formatPoints(leadGap)} pts` : 'Level'}
                      </dd>
                    </div>
                  )}
                  {leadDriver.wins != null && (
                    <div className="flex items-baseline gap-1.5">
                      <dt className="text-rose-100/60">Wins</dt>
                      <dd className="font-mono font-semibold tabular-nums text-white">{leadDriver.wins}</dd>
                    </div>
                  )}
                  {leadDriver.podiums != null && (
                    <div className="flex items-baseline gap-1.5">
                      <dt className="text-rose-100/60">Podiums</dt>
                      <dd className="font-mono font-semibold tabular-nums text-white">{leadDriver.podiums}</dd>
                    </div>
                  )}
                </dl>
              )}
            </div>
          )}

          {/* Right panel: mini podium + constructors' leader. Desktop/tablet
              side space; on phones the Podium section below covers the top 3. */}
          {(podium.length > 0 || leadConstructor) && (
            <div className={`${panelClass} order-3 hidden flex-col justify-center sm:flex`} aria-label="Championship top three and constructors' leader">
              {podium.length > 0 && (
                <>
                  <p className={panelLabelClass}>Drivers’ top three</p>
                  <ol className="mt-2 space-y-1.5">
                    {podium.map((driver, index) => (
                      <li key={driver.code} className="min-w-0">
                        <div className="flex min-w-0 items-baseline gap-2 text-xs sm:text-[13px]">
                          <span
                            aria-hidden="true"
                            className={`w-6 shrink-0 font-mono font-black tabular-nums ${index === 0 ? 'text-amber-300' : 'text-rose-100/60'}`}
                          >
                            P{index + 1}
                          </span>
                          <span className="min-w-0 flex-1 truncate font-semibold text-white">
                            {driver.name}
                            <span className="ml-1.5 font-normal text-rose-50/65">{driver.team}</span>
                          </span>
                          <span className="shrink-0 font-mono font-semibold tabular-nums text-white">
                            {formatPoints(driver.points)}
                            <span className="ml-0.5 text-[10px] font-medium text-rose-100/55">pts</span>
                          </span>
                        </div>
                        <div aria-hidden="true" className="ml-8 mt-1 h-1 overflow-hidden rounded-full bg-white/10">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${maxPodiumPoints > 0 ? (driver.points / maxPodiumPoints) * 100 : 0}%`,
                              backgroundColor: getTeamColor2026(driver.team),
                            }}
                          />
                        </div>
                      </li>
                    ))}
                  </ol>
                </>
              )}
              {leadConstructor && (
                <div className={podium.length > 0 ? 'mt-3 border-t border-white/10 pt-2.5' : ''}>
                  <p className={panelLabelClass}>
                    {leadConstructor.isChampion ? `${season} constructors’ champion` : 'Constructors’ leader'}
                  </p>
                  <div className="mt-1.5 flex min-w-0 items-center gap-2">
                    <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-white/20 bg-black/50 p-0.5">
                      <TeamLogo team={leadConstructor.name} size={18} />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm font-bold text-white">{leadConstructor.name}</span>
                    <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-white">
                      {formatPoints(leadConstructor.points)}
                      <span className="ml-0.5 text-[10px] font-medium text-rose-100/55">pts</span>
                    </span>
                  </div>
                  {leadConstructor.gapToSecond != null && leadConstructor.gapToSecond > 0 && (
                    <p className="mt-1 text-xs text-rose-50/75">
                      <span className="font-mono font-semibold tabular-nums text-white">
                        +{formatPoints(leadConstructor.gapToSecond)} pts
                      </span>{' '}
                      clear of P2
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Quiet balancing spacer to keep the headline optically centered inside the orbital aperture */}
        <div aria-hidden="true" className="hidden h-1 md:block" />
      </div>
    </section>
  );
}
