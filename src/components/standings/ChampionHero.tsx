import React, { lazy, Suspense, useCallback, useMemo, useState } from 'react';
import { Crown, Flag, Medal, Target, AlertTriangle, Share2 } from 'lucide-react';
import { ConfettiBurst } from '@/components/motion/ConfettiBurst';
// Lazy: the share dialog (and Radix dialog) only loads on first click.
const ShareCardDialog = lazy(() =>
  import('@/components/standings/ShareCardDialog').then((m) => ({ default: m.ShareCardDialog }))
);
import { DriverAvatar } from '@/components/ui/DriverAvatar';
import { AnimatedNumber } from '@/components/motion/AnimatedNumber';
import { getTeamColor, getTeamTextColor, teamTint } from '@/lib/teamColors';
import { computeTitleFight } from '@/components/dashboard/TitleFightCard';
import type { ResultsFile } from '@/lib/teammates';
import { findClinchRound, clinchHeadline } from '@/lib/titleClinch';
import { championImageFor } from '@/hooks/useChampion';
import { seasonDriverNumber } from '@/lib/points';
import { headshotUrlsFor } from '@/lib/driverHeadshots';
import { renderChampionCard } from '@/lib/championCard';

interface DriverRow { code: string; name: string; team: string; points: number; driverNumber?: number | null; nationality?: string | null; sprintPoints?: number | null }
interface RaceRow { round?: number; status?: string; isSprint?: boolean }

interface Props {
  drivers: DriverRow[];
  races: RaceRow[];
  results: ResultsFile | null;
  season?: number;
}

interface RaceChip { round: number; name: string; pos: number | null; status: string }

/** Season line for one driver, from the Grand Prix results (wins, podiums and finishes are Grand Prix only). */
export function seasonLine(results: ResultsFile | null, code: string) {
  const chips: RaceChip[] = [];
  if (results) {
    const rounds = Object.values(results.races).sort((a, b) => a.round - b.round);
    for (const race of rounds) {
      const row = race.results.find((r) => r.code === code);
      if (row) chips.push({ round: race.round, name: race.name, pos: row.pos, status: row.status });
    }
  }
  const classified = chips.filter((c) => c.pos != null && c.status !== 'DNF' && c.status !== 'DNS' && c.status !== 'DSQ' && c.status !== 'NC');
  return {
    chips,
    wins: chips.filter((c) => c.pos === 1).length,
    podiums: chips.filter((c) => c.pos != null && c.pos <= 3 && c.status !== 'DNF' && c.status !== 'DSQ').length,
    pointsFinishes: classified.filter((c) => (c.pos as number) <= 10).length,
    dnfs: chips.filter((c) => c.status === 'DNF').length,
  };
}

function isNonFinish(c: RaceChip): boolean {
  return c.pos == null || c.status === 'DNF' || c.status === 'DNS' || c.status === 'DSQ' || c.status === 'NC';
}

function chipClass(c: RaceChip): string {
  if (isNonFinish(c)) return 'champ-chip champ-chip-dnf';
  if (c.pos === 1) return 'champ-chip champ-chip-p1';
  if (c.pos === 2) return 'champ-chip champ-chip-p2';
  if (c.pos === 3) return 'champ-chip champ-chip-p3';
  if (c.pos != null && c.pos <= 10) return 'champ-chip champ-chip-pts';
  return 'champ-chip';
}

export function ChampionHero({ drivers, races, results, season = 2026 }: Props) {
  const info = useMemo(() => computeTitleFight(drivers, races), [drivers, races]);
  const line = useMemo(() => seasonLine(results, info?.leader.code ?? ''), [results, info]);
  // the round that really decided the title, worked out from the points
  const clinch = useMemo(() => (results ? findClinchRound(Object.values(results.races), races) : null), [results, races]);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareMounted, setShareMounted] = useState(false);
  const card = useMemo(() => {
    if (!info) return null;
    const { leader, remainingCount } = info;
    // computeTitleFight only carries code/name/team/points; look the full row up for the extra fields.
    const full = drivers.find((d) => d.code === leader.code);
    return {
      name: leader.name,
      team: leader.team,
      teamColor: getTeamColor(leader.team),
      code: leader.code,
      number: seasonDriverNumber(season, leader.code, full?.driverNumber),
      points: leader.points,
      wins: line.wins,
      podiums: line.podiums,
      pointsFinishes: line.pointsFinishes,
      dnfs: line.dnfs,
      chips: line.chips.map((c) => {
        const out = isNonFinish(c);
        const kind = out ? 'dnf' : c.pos === 1 ? 'p1' : c.pos === 2 ? 'p2' : c.pos === 3 ? 'p3' : c.pos != null && c.pos <= 10 ? 'pts' : 'other';
        return { round: c.round, label: out ? (c.status || 'DNF') : `P${c.pos}`, kind } as const;
      }),
      headline: clinchHeadline({ clinch, remainingCount }),
      sprintPoints: drivers.find((d) => d.code === leader.code)?.sprintPoints ?? null,
    };
  }, [info, line, drivers, clinch, season]);
  const drawChampionCard = useCallback(
    async (canvas: HTMLCanvasElement) => {
      if (!card) return;
      await renderChampionCard(canvas, { ...card, season, headshotUrls: headshotUrlsFor(card.code, season) });
    },
    [card, season],
  );
  if (!info || !info.clinched || !card) return null;

  const { leader } = info;
  const fullLeader = drivers.find((d) => d.code === leader.code);
  const leaderNumber = seasonDriverNumber(season, leader.code, fullLeader?.driverNumber);
  // Only this season's champion photo; otherwise the gradient + avatar.
  const championPhoto = championImageFor(season, 'driver');
  const color = getTeamColor(leader.team);
  const stats = [
    { icon: Flag, label: 'GP wins', value: line.wins },
    { icon: Medal, label: 'Podiums', value: line.podiums },
    { icon: Target, label: 'Points finishes', value: line.pointsFinishes },
    { icon: AlertTriangle, label: 'Retirements', value: line.dnfs },
  ];
  const sprintPts = drivers.find((d) => d.code === leader.code)?.sprintPoints ?? null;

  return (
    <section
      aria-label={`${leader.name}, ${season} World Champion`}
      className="champ-hero standings-card-rise relative overflow-hidden rounded-[22px] border"
      style={
        {
          '--champ': color,
          '--st-step': 0.8,
          backgroundImage: `radial-gradient(560px 280px at 0% 0%, ${teamTint(color, 0.24)}, transparent 68%), radial-gradient(460px 240px at 96% 14%, rgba(225, 6, 0, 0.16), transparent 68%), linear-gradient(148deg, rgba(16, 12, 18, 0.96) 0%, rgba(10, 9, 14, 0.98) 100%)`,
        } as React.CSSProperties
      }
    >
      {/* Subtle orbital ring motif matching StandingsEntranceHero */}
      <svg
        aria-hidden="true"
        viewBox="0 0 420 260"
        className="pointer-events-none absolute -right-10 -top-8 h-[240px] w-[360px] opacity-65 sm:h-[290px] sm:w-[440px]"
      >
        <circle cx="290" cy="120" r="142" fill="none" stroke="rgba(255, 255, 255, 0.08)" strokeWidth="1" />
        <circle cx="290" cy="120" r="112" fill="none" stroke="rgba(255, 90, 90, 0.16)" strokeWidth="1" strokeDasharray="3 8" />
        <circle cx="290" cy="120" r="82" fill="none" stroke={teamTint(color, 0.34)} strokeWidth="1" strokeDasharray="2 7" />
      </svg>
      {championPhoto && (
        <>
          <img
            src={championPhoto.src}
            alt={championPhoto.alt}
            loading="lazy"
            decoding="async"
            className="pointer-events-none absolute inset-0 h-full w-full object-cover object-[center_35%] opacity-40"
            style={championPhoto.objectPosition ? { objectPosition: championPhoto.objectPosition } : undefined}
          />
          <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#100c12]/95 via-[#100c12]/60 to-transparent" />
        </>
      )}
      <span aria-hidden="true" className="champ-hero-rim" />
      <span aria-hidden="true" className="dx-ghost pointer-events-none absolute -bottom-3 right-3 text-[96px] sm:text-[150px]">{leader.code}</span>
      <ConfettiBurst id={`drivers-${season}`} color={color} />

      <div className="relative z-10 p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="dx-pos dx-pos-pill" data-p="1"><Crown className="h-3.5 w-3.5" aria-hidden="true" /> World Champion {season}</span>
          {card.headline && (
            <span className="rounded-full border border-white/12 bg-white/[0.05] px-3 py-1 text-[11px] font-medium text-gray-300 backdrop-blur-sm">
              {card.headline}
            </span>
          )}
        </div>

        <div className="mt-4 flex items-center gap-4 sm:gap-6">
          <div className="champ-avatar shrink-0"><DriverAvatar code={leader.code} name={leader.name} team={leader.team} size={88} season={season} /></div>
          <div className="min-w-0">
            <h2 className="text-balance font-f1 text-2xl font-black uppercase leading-tight text-white sm:text-4xl">{leader.name}</h2>
            <p className="mt-1 text-sm font-semibold" style={{ color: getTeamTextColor(leader.team) }}>
              {leader.team}{leaderNumber ? ` · #${leaderNumber}` : ''}{fullLeader?.nationality ? ` · ${fullLeader.nationality}` : ''}
            </p>
            <p className="mt-2 flex items-end gap-2">
              <span className="font-f1 text-4xl font-black tabular-nums text-white sm:text-5xl"><AnimatedNumber value={leader.points} /></span>
              <span className="pb-1.5 text-xs font-bold uppercase tracking-[0.2em] text-gray-400">points</span>
            </p>
          </div>
        </div>

        <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {stats.map(({ icon: Icon, label, value }) => (
            <div key={label} className="champ-stat-tile rounded-xl border border-[rgba(214,112,122,0.18)] bg-[#0f0c14]/80 p-3 backdrop-blur-sm">
              <dt className="flex items-center gap-1.5 text-[11px] font-medium text-gray-400"><Icon className="h-3.5 w-3.5 text-yellow-300" aria-hidden="true" />{label}</dt>
              <dd className="mt-1 font-f1 text-2xl font-black tabular-nums text-white">{results ? value : '—'}</dd>
            </div>
          ))}
        </dl>

        <button
          type="button"
          onClick={() => { setShareMounted(true); setShareOpen(true); }}
          disabled={!results}
          className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-full border border-yellow-300/45 bg-yellow-300/10 px-5 text-sm font-bold text-yellow-200 shadow-sm transition-colors hover:border-yellow-300/70 hover:bg-yellow-300/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red disabled:opacity-50"
        >
          <Share2 className="h-4 w-4" aria-hidden="true" /> Share champion card
        </button>
        {shareMounted && (
          <Suspense fallback={null}>
            <ShareCardDialog
              open={shareOpen}
              onOpenChange={setShareOpen}
              title="Champion card"
              ariaLabel="Share the champion card"
              shareTitle={`${card.name} · ${season} World Champion`}
              canvasAriaLabel={`${card.name}, ${season} World Champion card preview`}
              fileName={`${card.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${season}-world-champion.png`}
              draw={drawChampionCard}
            />
          </Suspense>
        )}

        {line.chips.length > 0 && (
          <div className="mt-5 border-t border-white/[0.07] pt-4">
            <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.2em] text-gray-400">Season run · Grand Prix finishes</p>
            <ol className="flex flex-wrap gap-1.5">
              {line.chips.map((c) => {
                const label = isNonFinish(c) ? (c.status || 'DNF') : `P${c.pos}`;
                return (
                  <li key={c.round} className={chipClass(c)} title={`R${c.round} ${c.name}: ${label}`}>
                    <span className="champ-chip-r">R{c.round}</span>
                    <span className="champ-chip-p">{label}</span>
                  </li>
                );
              })}
            </ol>
            {sprintPts ? (
              <p className="mt-2 text-[11px] text-gray-500">Includes {sprintPts} sprint points.</p>
            ) : null}
          </div>
        )}
        {(championPhoto?.credit ?? championPhoto?.license) && (
          <p className="mt-3 text-[11px] font-medium tracking-wide text-white/55">{championPhoto.sourceUrl ? 'Photo:' : 'Graphic:'} {championPhoto.credit ?? championPhoto.license}</p>
        )}
      </div>
    </section>
  );
}
