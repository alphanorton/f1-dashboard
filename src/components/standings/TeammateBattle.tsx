import { useMemo } from 'react';
import { DriverAvatar } from '@/components/ui/DriverAvatar';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { getTeamColor2026 } from '@/lib/teamColors';
import { Link } from 'react-router-dom';
import { computeTeammatePairs, type ResultsFile, type TeammatePair } from '@/lib/teammates';
import { buildDriverProfilePath, buildTeamProfilePath } from '@/lib/profiles';
import { cn } from '@/lib/utils';

interface TeammateBattleProps {
  results: ResultsFile;
  season?: number;
  /** team short names in championship order (used to sort the cards) */
  teamOrder: string[];
}

function PairCard({ pair, season }: { pair: TeammatePair; season?: number }) {
  const color = getTeamColor2026(pair.team);
  const aLead = pair.aAhead > pair.bAhead;
  const bLead = pair.bAhead > pair.aAhead;
  const aShare = pair.compared ? (pair.aAhead / pair.compared) * 100 : 50;
  const avg = (v: number | null) => (v == null ? '—' : v.toFixed(1));
  const aBetterAvg = pair.aAvg != null && pair.bAvg != null && pair.aAvg < pair.bAvg;
  const bBetterAvg = pair.aAvg != null && pair.bAvg != null && pair.bAvg < pair.aAvg;

  const side = (d: { code: string; name: string }, lead: boolean, align: 'left' | 'right') => (
    <div className={cn('flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2', align === 'right' && 'flex-row-reverse text-right')}>
      <DriverAvatar code={d.code} name={d.name} team={pair.team} size={44} season={season} />
      <div className="min-w-0 flex-1">
        <Link
          to={buildDriverProfilePath(d.code, season)}
          className={cn('block truncate text-xs font-bold leading-tight hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded sm:text-sm', lead ? 'text-white' : 'text-gray-400')}
          title={d.name}
        >
          {d.name}
        </Link>
        <p className="text-xs text-gray-500">{d.code}</p>
      </div>
    </div>
  );

  return (
    <article className="w-full min-w-0 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03] p-3 sm:p-4" aria-label={`${pair.team} teammate battle`}>
      <header className="mb-3 flex min-w-0 items-center gap-2">
        <TeamLogo team={pair.team} size={24} />
        <h3 className="min-w-0 flex-1 truncate text-sm font-black uppercase tracking-wide text-white" title={pair.team}>
          <Link
            to={buildTeamProfilePath(pair.team, season)}
            className="hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
          >
            {pair.team}
          </Link>
        </h3>
        <span className="ml-auto shrink-0 text-xs text-gray-500">{pair.compared} races</span>
      </header>

      <div className="flex min-w-0 flex-wrap items-center gap-y-2 sm:flex-nowrap sm:gap-x-2">
        <div className="order-1 w-1/2 min-w-0 sm:order-1 sm:w-auto sm:flex-1">{side(pair.a, aLead, 'left')}</div>
        <p className="order-3 w-full shrink-0 text-center font-f1 text-xl font-black tabular-nums text-white sm:order-2 sm:w-auto sm:text-left sm:text-2xl" aria-label={`${pair.a.name} ahead ${pair.aAhead} times, ${pair.b.name} ahead ${pair.bAhead} times`}>
          <span className={aLead ? '' : 'text-gray-400'}>{pair.aAhead}</span>
          <span className="px-1 text-gray-600">-</span>
          <span className={bLead ? '' : 'text-gray-400'}>{pair.bAhead}</span>
        </p>
        <div className="order-2 w-1/2 min-w-0 sm:order-3 sm:w-auto sm:flex-1">{side(pair.b, bLead, 'right')}</div>
      </div>

      <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-white/10" role="img" aria-label="Share of races finished ahead of the teammate">
        <div style={{ width: `${aShare}%`, background: color }} />
        <div className="flex-1 bg-white/25" />
      </div>

      <dl className="mt-3 grid min-w-0 grid-cols-[minmax(2.25rem,1fr)_minmax(0,1.4fr)_minmax(2.25rem,1fr)] items-center gap-1.5 text-center text-sm tabular-nums sm:gap-2">
        <dd className={cn('min-w-0 font-semibold', aBetterAvg ? 'text-white' : 'text-gray-400')}>{avg(pair.aAvg)}</dd>
        <dt className="min-w-0 break-words text-[11px] leading-tight uppercase tracking-[0.08em] text-gray-500 sm:text-[11px] sm:tracking-widest">Average finishing position</dt>
        <dd className={cn('min-w-0 font-semibold', bBetterAvg ? 'text-white' : 'text-gray-400')}>{avg(pair.bAvg)}</dd>
      </dl>
    </article>
  );
}

export function TeammateBattle({ results, teamOrder, season }: TeammateBattleProps) {
  const { current, earlier } = useMemo(() => {
    const pairs = computeTeammatePairs(results).filter((p) => p.compared > 0);
    const latest = Math.max(0, ...pairs.map((p) => p.lastRound));
    const order = (team: string) => {
      const i = teamOrder.indexOf(team);
      return i === -1 ? 999 : i;
    };
    const sort = (list: TeammatePair[]) => [...list].sort((x, y) => order(x.team) - order(y.team) || y.compared - x.compared);
    return {
      current: sort(pairs.filter((p) => p.lastRound === latest)),
      earlier: sort(pairs.filter((p) => p.lastRound !== latest)),
    };
  }, [results, teamOrder]);

  return (
    <div className="w-full min-w-0 space-y-6">
      <p className="text-sm text-gray-400">
        Head-to-head race finishes (excludes double DNFs and DNS).
      </p>
      <div className="stagger-group grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {current.map((p) => <PairCard key={`${p.team}-${p.a.code}-${p.b.code}`} pair={p} season={season} />)}
      </div>
      {earlier.length > 0 && (
        <section aria-label="Earlier line-ups">
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-widest text-gray-500">Earlier line-ups this season</h3>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {earlier.map((p) => <PairCard key={`${p.team}-${p.a.code}-${p.b.code}`} pair={p} season={season} />)}
          </div>
        </section>
      )}
    </div>
  );
}
