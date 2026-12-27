import React from 'react';

interface StripRace {
  round: number;
  name: string;
  status: string;
  isSprint: boolean;
}

/** One segment per held Grand Prix (cancelled rounds are excluded by the
 *  caller): red = run, outlined + pulsing = up next, amber dot = sprint.
 *  Labels use held-race numbering, so the last segment is R23 in a
 *  25-round calendar with two cancellations, not R25. */
export function SeasonStrip({ races, nextRound }: { races: StripRace[]; nextRound?: number }) {
  const done = races.filter((r) => r.status === 'completed').length;
  return (
    <div>
      <div
        role="img"
        aria-label={`${done} of ${races.length} held races completed`}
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
              title={`Held race ${i + 1}${race.round !== i + 1 ? ` · scheduled round ${race.round}` : ''} · ${race.name}`}
              style={{ '--i': i } as React.CSSProperties}
            />
          );
        })}
      </div>
      <div aria-hidden="true" className="mt-1.5 flex justify-between text-xs tabular-nums text-gray-400">
        <span>R1</span>
        <span>R{races.length}</span>
      </div>
    </div>
  );
}
