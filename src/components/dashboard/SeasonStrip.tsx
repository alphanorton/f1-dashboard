import React from 'react';

interface StripRace {
  round: number;
  name: string;
  status: string;
  isSprint: boolean;
}

/** One segment per held Grand Prix (cancelled rounds are excluded by the
 *  caller): red = run, outlined + pulsing = up next, amber dot = sprint.
 *  Labels use scheduled round numbering (the site-wide primary label), so
 *  the last segment is R25 in a 25-round calendar with two cancellations;
 *  the held-race count is explained in the aria-label/tooltips. */
export function SeasonStrip({ races, nextRound }: { races: StripRace[]; nextRound?: number }) {
  const done = races.filter((r) => r.status === 'completed').length;
  return (
    <div>
      <div
        role="img"
        aria-label={`${done} of ${races.length} held races completed (scheduled rounds R${races[0]?.round ?? 1}–R${races[races.length - 1]?.round ?? races.length})`}
        className="flex items-end gap-[3px] pt-2 sm:gap-1"
      >
        {races.map((race, i) => {
          const state = race.status === 'completed' ? 'done' : race.round === nextRound ? 'next' : 'todo';
          return (
            <span
              key={race.round}
              className="dx-seg flex-1"
              data-state={state}
              data-sprint={race.isSprint ? 'true' : undefined}
              title={`Round ${race.round}${race.round !== i + 1 ? ` (held race ${i + 1})` : ''} · ${race.name}`}
              style={{ '--i': i } as React.CSSProperties}
            />
          );
        })}
      </div>
      <div aria-hidden="true" className="mt-1.5 flex justify-between text-xs tabular-nums text-gray-400">
        <span>R{races[0]?.round ?? 1}</span>
        <span>R{races[races.length - 1]?.round ?? races.length}</span>
      </div>
    </div>
  );
}
