import { useEffect, useMemo, useState } from 'react';
import { RotateCcw, Target } from 'lucide-react';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { isReducedMotionActive, subscribeReducedMotion } from '@/lib/motionPrefs';
import { cn } from '@/lib/utils';

interface StandingsLeadDriver {
  code: string;
  name: string;
  team: string;
  points: number;
}

interface StandingsEntranceHeroProps {
  season: number;
  asOfRound: number;
  asOfRace: string;
  lastUpdated: string;
  leadDriver?: StandingsLeadDriver | null;
  driverMargin?: number | null;
  isChampion?: boolean;
  activeTab: string;
  onSelectTab: (tab: string) => void;
  replayTick: number;
  onReplayIntro: () => void;
}

const HERO_NAV_ITEMS = [
  { id: 'drivers', label: 'Drivers' },
  { id: 'constructors', label: 'Constructors' },
  { id: 'teammates', label: 'Teammates' },
  { id: 'comparison', label: 'Compare' },
] as const;

/** Precomputed radial dotted arcs framing left & right edges, echoing the orbital matrix ring. */
function buildOrbitalDots() {
  const dots: Array<{ cx: number; cy: number; r: number; o: number; crimson?: boolean }> = [];
  const cx0 = 600;
  const cy0 = 260;
  const rings = [
    { radius: 220, stepDeg: 6, r: 1.5, baseO: 0.44 },
    { radius: 252, stepDeg: 5, r: 1.45, baseO: 0.36 },
    { radius: 286, stepDeg: 4.5, r: 1.35, baseO: 0.28 },
    { radius: 322, stepDeg: 4, r: 1.25, baseO: 0.2 },
    { radius: 360, stepDeg: 3.6, r: 1.15, baseO: 0.14 },
  ];

  rings.forEach((ring, rIdx) => {
    for (let deg = 0; deg < 360; deg += ring.stepDeg) {
      // Keep top/bottom center airy and concentrate dot density on left & right orbital wings
      const rad = (deg * Math.PI) / 180;
      const horiz = Math.abs(Math.cos(rad));
      if (horiz < 0.34) continue;
      const x = cx0 + Math.cos(rad) * ring.radius * 1.38;
      const y = cy0 + Math.sin(rad) * ring.radius * 0.94;
      const edgeFade = Math.min(1, (horiz - 0.34) / 0.52);
      const o = Number((ring.baseO * edgeFade).toFixed(2));
      const crimson = rIdx <= 1 && deg % (ring.stepDeg * 4) === 0;
      dots.push({
        cx: Number(x.toFixed(1)),
        cy: Number(y.toFixed(1)),
        r: ring.r,
        o,
        crimson,
      });
    }
  });
  return dots;
}

const ORBITAL_DOTS = buildOrbitalDots();

export function StandingsEntranceHero({
  season,
  asOfRound,
  asOfRace,
  lastUpdated,
  leadDriver,
  driverMargin,
  isChampion = false,
  activeTab,
  onSelectTab,
  replayTick,
  onReplayIntro,
}: StandingsEntranceHeroProps) {
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => isReducedMotionActive());

  useEffect(() => {
    setReducedMotion(isReducedMotionActive());
    return subscribeReducedMotion(setReducedMotion);
  }, []);

  const animate = !reducedMotion;
  const activeNavId = useMemo(
    () => (activeTab === 'constructor-comparison' ? 'comparison' : activeTab),
    [activeTab],
  );

  return (
    <section
      key={animate ? `standings-hero-${replayTick}` : 'standings-hero-static'}
      aria-labelledby="standings-hero-heading"
      data-standings-animate={animate ? 'true' : 'false'}
      className="standings-hero-stage relative overflow-hidden rounded-[24px] border border-[rgba(214,112,122,0.22)]"
    >
      {/* Atmospheric soft-blurred crimson & obsidian light field */}
      <div aria-hidden="true" className="standings-hero-backdrop pointer-events-none absolute inset-0">
        <div className="standings-hero-aura" />
        <div className="standings-hero-iris" />
      </div>

      {/* Concentric dotted orbital matrix flanking left and right */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1200 520"
        preserveAspectRatio="xMidYMid slice"
        className="standings-orbital-svg pointer-events-none absolute inset-0 h-full w-full"
      >
        <ellipse
          cx="600"
          cy="260"
          rx="420"
          ry="245"
          fill="none"
          stroke="rgba(255, 255, 255, 0.09)"
          strokeWidth="1"
        />
        <ellipse
          cx="600"
          cy="260"
          rx="320"
          ry="195"
          fill="none"
          stroke="rgba(255, 90, 90, 0.16)"
          strokeWidth="1"
          strokeDasharray="3 8"
        />
        <ellipse
          cx="600"
          cy="260"
          rx="236"
          ry="148"
          fill="none"
          stroke="rgba(255, 255, 255, 0.06)"
          strokeWidth="1"
          strokeDasharray="2 10"
        />
        {ORBITAL_DOTS.map((d, i) => (
          <circle
            key={i}
            cx={d.cx}
            cy={d.cy}
            r={d.r}
            fill={d.crimson ? `rgba(255, 92, 96, ${Math.min(0.75, d.o + 0.14)})` : `rgba(232, 238, 248, ${d.o})`}
          />
        ))}
      </svg>

      {/* Subtle radial edge vignette so center text always reads crisply */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_54%,rgba(10,12,19,0.22)_0%,rgba(8,10,16,0.74)_100%)]"
      />

      <div className="relative z-10 flex min-h-[290px] flex-col justify-between p-4 sm:min-h-[385px] sm:p-6 lg:min-h-[430px] lg:p-7">
        {/* Top bar inspired by video: left brand mark, center frosted segmented nav + sub-strip, right capsule CTA */}
        <div className="standings-hero-top flex flex-wrap items-start justify-between gap-3">
          <div className="standings-hero-brand flex items-center gap-2 pt-1.5">
            <span className="font-f1 text-xs font-black uppercase tracking-[0.22em] text-white sm:text-sm">
              F1 <span className="text-[#FF5A5A]">/</span> {season}
            </span>
          </div>

          <div className="standings-hero-center-nav order-3 mx-auto flex w-full max-w-full flex-col items-center sm:order-none sm:w-auto">
            <div
              role="group"
              aria-label="Quick standings views"
              className="standings-frosted-nav flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg border border-white/15 bg-white/[0.08] px-1.5 py-1"
            >
              {HERO_NAV_ITEMS.map((item) => {
                const isCurrent = activeNavId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectTab(item.id)}
                    aria-pressed={isCurrent}
                    className={cn(
                      'shrink-0 whitespace-nowrap rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red sm:px-3 sm:text-xs',
                      isCurrent
                        ? 'bg-white/15 text-white shadow-sm'
                        : 'text-gray-200/80 hover:bg-white/[0.08] hover:text-white',
                    )}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            <div className="standings-frosted-sub mt-px inline-flex max-w-full items-center gap-1.5 rounded-b-lg border border-t-0 border-white/12 bg-white/[0.05] px-3 py-1 text-[10px] font-medium text-gray-300 sm:text-[11px]">
              <Target className="h-3 w-3 shrink-0 text-[#FF5A5A]" aria-hidden="true" />
              <span className="truncate tabular-nums">
                Round {asOfRound} · {asOfRace} · Updated {lastUpdated}
              </span>
            </div>
          </div>

          <div className="standings-hero-cta flex items-center justify-end">
            {animate ? (
              <button
                type="button"
                onClick={onReplayIntro}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-white px-4 py-2 text-xs font-bold text-[#0b0d14] shadow-md transition-colors hover:bg-rose-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
              >
                <RotateCcw className="h-3.5 w-3.5 text-[#e10600]" aria-hidden="true" />
                Replay intro
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onSelectTab(activeTab === 'constructors' ? 'drivers' : 'constructors')}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-white px-4 py-2 text-xs font-bold text-[#0b0d14] shadow-md transition-colors hover:bg-rose-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
              >
                {activeTab === 'constructors' ? 'View Drivers' : 'View Constructors'}
              </button>
            )}
          </div>
        </div>

        {/* Centered monumental headline & leader callout inside the orbital ring */}
        <div className="mx-auto my-auto flex max-w-3xl flex-col items-center py-6 text-center sm:py-8">
          <h1
            id="standings-hero-heading"
            className="standings-hero-title text-balance font-f1 text-2xl font-bold tracking-tight text-white sm:text-4xl lg:text-[3.15rem] lg:leading-[1.12]"
          >
            <span className="block">{season} Championship</span>{' '}
            <span className="block text-white/95">Standings</span>
          </h1>

          {leadDriver && (
            <div className="standings-hero-proof mt-5 flex flex-col items-center gap-1.5 sm:mt-6">
              <p className="text-[11px] font-medium tracking-wide text-gray-300/85 sm:text-xs">
                {isChampion ? `${season} World Champion` : 'Championship leader'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 text-xs sm:text-sm">
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-white/15 bg-black/50 p-0.5">
                  <TeamLogo team={leadDriver.team} size={18} />
                </span>
                <span className="font-bold text-white">{leadDriver.name}</span>
                <span aria-hidden="true" className="text-white/35">·</span>
                <span className="text-gray-300">
                  {leadDriver.team} · <span className="font-mono font-semibold tabular-nums text-white">{leadDriver.points} pts</span>
                  {driverMargin != null && driverMargin > 0 ? (
                    <span className="ml-1.5 font-mono text-emerald-400 tabular-nums">+{driverMargin} ahead</span>
                  ) : null}
                </span>
              </div>
            </div>
          )}
        </div>

        <div aria-hidden="true" className="h-1" />
      </div>
    </section>
  );
}
