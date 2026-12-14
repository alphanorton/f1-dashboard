import { ChevronRight, Flag, Trophy, Zap } from 'lucide-react';
import { FlagImage } from '@/components/ui/FlagImage';
import { getFlagUrl } from '@/lib/flags';
import type { GrandPrixRace } from '@/models/grandPrix';

export interface RaceMonthGroup {
  key: string;
  label: string;
  races: GrandPrixRace[];
}

interface RaceAgendaProps {
  groups: RaceMonthGroup[];
  onSelect: (race: GrandPrixRace) => void;
  countdownFor: (race: GrandPrixRace) => string | null;
}

function dateParts(dateStr: string) {
  const date = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return { day: '–', month: 'TBC' };
  return {
    day: String(date.getUTCDate()),
    month: date.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }),
  };
}

export function RaceAgenda({ groups, onSelect, countdownFor }: RaceAgendaProps) {
  return (
    <div className="gp-agenda">
      {groups.map((group) => (
        <section key={group.key} aria-label={`${group.label} Grand Prix`}>
          <div className="gp-month-heading">
            <h2>{group.label}</h2>
            <span>
              {group.races.length} {group.races.length === 1 ? 'race' : 'races'}
            </span>
          </div>
          <ul className="gp-agenda-list">
            {group.races.map((race) => {
              const { day, month } = dateParts(race.date);
              const countdown = countdownFor(race);
              const isDone = race.status === 'completed';
              const isNext = race.status === 'next';
              const isCancel = race.status === 'cancelled';
              return (
                <li key={race.round}>
                  <div
                    role="button"
                    tabIndex={0}
                    aria-label={`Open ${race.name} details`}
                    onClick={() => onSelect(race)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        onSelect(race);
                      }
                    }}
                    className={`gp-agenda-row gp-status-${race.status}`}
                  >
                    <div className="gp-agenda-date">
                      <strong>{day}</strong>
                      <span>{month}</span>
                    </div>
                    <span className="gp-agenda-round">R{String(race.round).padStart(2, '0')}</span>
                    {getFlagUrl(race.country) ? (
                      <FlagImage
                        country={race.country}
                        className="h-5 w-8 shrink-0 rounded-sm object-cover shadow ring-1 ring-white/10"
                      />
                    ) : (
                      <span className="flex h-5 w-8 shrink-0 items-center justify-center rounded-sm bg-gray-800 text-gray-300">
                        <Flag className="h-3 w-3" aria-hidden="true" />
                      </span>
                    )}
                    <div className="gp-agenda-main">
                      <h3>{race.name}</h3>
                      <p>
                        {race.circuit} · {race.locality} · {race.weekendDates}
                      </p>
                    </div>
                    {race.isSprint && (
                      <span className="gp-agenda-sprint">
                        <Zap className="h-3 w-3" aria-hidden="true" /> Sprint
                      </span>
                    )}
                    <div className="gp-agenda-status">
                      {isCancel ? (
                        <span className="gp-pill gp-pill-cancelled">Cancelled</span>
                      ) : isDone ? (
                        race.winner ? (
                          <span className="gp-agenda-winner">
                            <Trophy className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                            <span>{race.winner}</span>
                          </span>
                        ) : (
                          <span className="gp-pill gp-pill-done">Completed</span>
                        )
                      ) : isNext ? (
                        <span className="gp-pill gp-pill-next">Next · {countdown ?? 'Upcoming'}</span>
                      ) : (
                        <span className="gp-pill gp-pill-upcoming">{countdown ?? 'Upcoming'}</span>
                      )}
                    </div>
                    <ChevronRight className="gp-agenda-chevron h-4 w-4" aria-hidden="true" />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
