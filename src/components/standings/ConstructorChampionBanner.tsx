import React, { lazy, Suspense, useCallback, useMemo, useState } from 'react';
import { Crown, Share2, Trophy, Users } from 'lucide-react';
import { ConfettiBurst } from '@/components/motion/ConfettiBurst';
// Lazy: the share dialog (and Radix dialog) only loads on first click.
const ShareCardDialog = lazy(() =>
  import('@/components/standings/ShareCardDialog').then((m) => ({ default: m.ShareCardDialog }))
);
import { renderConstructorCard, type ConstructorCardData } from '@/lib/championCard';
import { teamSeason, type TeamBlock } from '@/lib/constructorSeason';
import { assetUrl, teamSlug } from '@/lib/teamAssets';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { getTeamColor2026, getTeamTextColor2026, teamTint } from '@/lib/teamColors';
import { computeConstructorTitle, type ConstructorRow, type CalendarRaceRow } from '@/lib/constructorTitle';
import { championImageFor } from '@/hooks/useChampion';

interface Props {
  constructors: Array<ConstructorRow & { drivers: string[] }>;
  races: CalendarRaceRow[];
  /** race results; with them the decided banner offers a shareable card */
  results?: { races: Record<string, TeamBlock> } | null;
  /** render nothing until the title is decided (the dashboard does not need the "still open" card) */
  onlyWhenDecided?: boolean;
  /** championship year for banner labels and share card */
  season?: number;
  /** Show this season's constructors' champion photo (from the championImages
   *  manifest) when one exists. Seasons without an entry get the plain
   *  gradient + team logo — never another season's celebration photo. */
  showChampionPhoto?: boolean;
}

/** Gold champion banner once the constructors' title is mathematically decided; until then a
 *  compact status card shows how much is still on offer, so the banner appears by itself. */
export function ConstructorChampionBanner({ constructors, races, results = null, onlyWhenDecided = false, season = 2026, showChampionPhoto = false }: Props) {
  const info = useMemo(() => computeConstructorTitle(constructors, races), [constructors, races]);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareMounted, setShareMounted] = useState(false);
  const card = useMemo<ConstructorCardData | null>(() => {
    if (!info?.clinched || !results) return null;
    const { leader, second, gap, remainingCount } = info;
      const teamStats = teamSeason(Object.values(results.races), leader.shortName);
    const slug = teamSlug(leader.shortName);
    return {
      season,
      team: leader.name,
      teamColor: getTeamColor2026(leader.shortName),
      points: leader.points,
      wins: teamStats.wins,
      podiums: teamStats.podiums,
      oneTwos: teamStats.oneTwos,
      margin: gap,
      second: second.shortName,
      remaining: remainingCount,
      drivers: teamStats.drivers.slice(0, 2).map((d) => ({ name: d.name, points: d.points })),
      chips: teamStats.weekends.map((w) => ({
        round: w.round,
        label: String(w.points),
        kind: w.points >= 35 ? 'p1' : w.points >= 20 ? 'p2' : w.points >= 10 ? 'p3' : w.points > 0 ? 'pts' : 'other',
      } as const)),
      logoUrls: slug ? [assetUrl(`logos/teams/${slug}.png`), assetUrl(`logos/teams/${slug}.svg`)] : [],
    };
  }, [info, results, season]);
  const draw = useCallback((canvas: HTMLCanvasElement) => (card ? renderConstructorCard(canvas, card) : Promise.resolve()), [card]);
  if (!info) return null;
  if (onlyWhenDecided && !info.clinched) return null;
  const { leader, second, gap, maxLeft, remainingCount, clinched } = info;
  const full = constructors.find((c) => c.shortName === leader.shortName);
  const color = getTeamColor2026(leader.shortName);
  const championPhoto = showChampionPhoto ? championImageFor(season, 'constructor') : null;

  if (!clinched) {
    const pct = Math.min(100, Math.round((gap / Math.max(maxLeft, 1)) * 100));
    return (
      <section aria-label="Constructors' title status" className="standings-card-rise rounded-[20px] border border-[rgba(214,112,122,0.2)] bg-[#100d14]/90 p-4 sm:p-5" style={{ '--st-step': 0.8 } as React.CSSProperties}>
        <div className="flex flex-wrap items-center gap-2">
          <Users className="h-4 w-4 shrink-0 text-[#FF5A5A]" aria-hidden="true" />
          <h3 className="font-f1 text-xs font-bold uppercase tracking-[0.18em] text-gray-300 sm:tracking-[0.2em]">Constructors' title still open</h3>
          <span className="ml-auto text-xs text-gray-400">{remainingCount} {remainingCount === 1 ? 'race' : 'races'} | up to {maxLeft} {maxLeft === 1 ? 'point' : 'points'}</span>
        </div>
        <p className="mt-3 text-sm text-gray-300">
          {leader.shortName} lead {second.shortName} by <span className="font-bold tabular-nums text-white">{gap}</span> points.
        </p>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
          <div className="h-full rounded-full" style={{ width: `${pct}%`, background: color }} />
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label={`${leader.name}, ${season} Constructors' Champion`}
      className={`champ-hero standings-card-rise relative flex flex-col justify-center overflow-hidden rounded-2xl border ${championPhoto ? 'sm:min-h-[240px] lg:min-h-[268px]' : ''}`}
      style={
        {
          '--champ': color,
          '--st-step': 0.8,
          backgroundImage: `radial-gradient(560px 260px at 0% 0%, ${teamTint(color, 0.24)}, transparent 68%), radial-gradient(460px 220px at 96% 16%, rgba(225, 6, 0, 0.16), transparent 68%), linear-gradient(148deg, rgba(16, 12, 18, 0.96) 0%, rgba(10, 9, 14, 0.98) 100%)`,
        } as React.CSSProperties
      }
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 420 220"
        className="pointer-events-none absolute -right-10 -top-8 h-[200px] w-[320px] opacity-60 sm:h-[240px] sm:w-[390px]"
      >
        <circle cx="290" cy="110" r="126" fill="none" stroke="rgba(255, 255, 255, 0.08)" strokeWidth="1" />
        <circle cx="290" cy="110" r="96" fill="none" stroke="rgba(255, 90, 90, 0.16)" strokeWidth="1" strokeDasharray="3 8" />
      </svg>
      {championPhoto && (
        <>
          <img
            src={championPhoto.src}
            alt={championPhoto.alt}
            loading="lazy"
            decoding="async"
            className="pointer-events-none absolute inset-0 h-full w-full object-cover object-[center_35%] opacity-50"
            style={championPhoto.objectPosition ? { objectPosition: championPhoto.objectPosition } : undefined}
          />
          <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#100c12]/95 via-[#100c12]/60 to-transparent" />
        </>
      )}
      <span aria-hidden="true" className="champ-hero-rim" />
      <ConfettiBurst id={`constructors-${season}`} color={color} />
      <div className="relative z-10 p-4 sm:p-7">
        <div className="flex min-w-0 items-start gap-3 sm:items-center sm:gap-6">
          <span className="inline-flex shrink-0 items-center justify-center rounded-2xl border border-white/12 bg-black/45 p-2"><TeamLogo team={leader.shortName} size={72} className="!h-12 !w-12 sm:!h-16 sm:!w-16" /></span>
          <div className="min-w-0 flex-1">
            <span className="dx-pos dx-pos-pill max-w-full whitespace-normal rounded-xl px-2.5 py-1 text-left leading-snug sm:whitespace-nowrap sm:rounded-full sm:px-[10px]" data-p="1"><Crown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> Constructors' Champion {season}</span>
            <h2 className="mt-2 break-words text-balance font-f1 text-xl font-black uppercase leading-tight text-white sm:mt-3 sm:text-3xl">{leader.name}</h2>
            <p className="mt-1 break-words text-sm font-semibold leading-snug" style={{ color: getTeamTextColor2026(leader.shortName) }}>
              {full?.drivers.join(' | ')} | {leader.points} points
            </p>
          </div>
          <Trophy className="ml-auto hidden h-14 w-14 shrink-0 text-yellow-300/90 sm:block" aria-hidden="true" />
        </div>
      </div>
      {card && (
        <div className="relative z-10 px-4 pb-4 sm:px-7 sm:pb-7">
          <button
            type="button"
            onClick={() => { setShareMounted(true); setShareOpen(true); }}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full border border-yellow-300/45 bg-yellow-300/10 px-5 text-sm font-bold text-yellow-200 shadow-sm transition-colors hover:border-yellow-300/70 hover:bg-yellow-300/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red sm:w-auto"
          >
            <Share2 className="h-4 w-4" aria-hidden="true" /> Share constructors' card
          </button>
          {shareMounted && (
            <Suspense fallback={null}>
              <ShareCardDialog
                open={shareOpen}
                onOpenChange={setShareOpen}
                title="Constructors' champion card"
                fileName={`${leader.shortName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${season}-constructors-champion.png`}
                draw={draw}
              />
            </Suspense>
          )}
        </div>
      )}
      {(championPhoto?.credit ?? championPhoto?.license) && (
        <p className="relative z-10 px-4 pb-3 sm:px-7 text-[11px] font-medium tracking-wide text-white/55">
          {championPhoto.sourceUrl ? 'Photo:' : 'Graphic:'}{' '}
          {championPhoto.sourceUrl ? (
            <a href={championPhoto.sourceUrl} target="_blank" rel="noreferrer" className="underline decoration-white/30 underline-offset-2 hover:text-white">{championPhoto.credit ?? championPhoto.license}</a>
          ) : (
            championPhoto.credit ?? championPhoto.license
          )}
        </p>
      )}
    </section>
  );
}
