import React from 'react';
import { Activity, MapPin } from 'lucide-react';
import { DriverAvatar } from '@/components/ui/DriverAvatar';
import { getTeamTextColor2026 } from '@/lib/teamColors';
import type { FormGuide } from '@/lib/formGuide';

export interface FormCircuitFacts {
  name: string;
  country?: string;
  city?: string;
  length?: number;
  laps?: number;
  turns?: number;
  lapRecord?: string;
}

interface FormGuideCardProps {
  guide: FormGuide;
  circuit?: FormCircuitFacts | null;
  season?: number;
}

export const FormGuideCard = React.memo(function FormGuideCard({ guide, circuit, season }: FormGuideCardProps) {
  const roundCount = guide.rounds.length;

  return (
    <section
      aria-label="Form guide"
      className="lg-panel p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-[#FF5A5A]" aria-hidden="true" />
          <h2 className="font-f1 text-sm font-black uppercase tracking-wide text-white sm:text-base">
            Form guide
          </h2>
        </div>
        <span className="text-xs font-medium text-gray-400">
          Last {roundCount} {roundCount === 1 ? 'Grand Prix' : 'Grands Prix'}
        </span>
      </div>

      {guide.rows.length === 0 ? (
        <p className="mt-4 text-sm text-gray-400">No completed Grands Prix yet.</p>
      ) : (
        <ol className="mt-4 space-y-2" aria-label="Form of the top six">
          {guide.rows.map((row, rowIdx) => (
            <li
              key={row.code}
              className="fg-row"
              style={{ '--i': rowIdx } as React.CSSProperties}
            >
              <span className="fg-pos">{row.position}</span>
              <DriverAvatar code={row.code} name={row.name} team={row.team} size={34} season={season} />
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-white">{row.name}</p>
                <p
                  className="truncate text-xs font-medium"
                  style={{ color: getTeamTextColor2026(row.team) }}
                >
                  {row.team}
                </p>
              </div>

              <ol
                className="fg-chips"
                aria-label={`${row.name} last ${row.chips.length} Grand Prix finishes`}
              >
                {row.chips.map((chip, chipIdx) => {
                  const kindClass = chip.kind === 'other' ? '' : `champ-chip-${chip.kind}`;
                  return (
                    <li
                      key={chip.round}
                      className={`champ-chip ${kindClass}`.trim()}
                      style={{ '--c': chipIdx } as React.CSSProperties}
                      title={`R${chip.round} ${chip.race}: ${chip.label}`}
                    >
                      <span className="champ-chip-r">R{chip.round}</span>
                      <span className="champ-chip-p">{chip.label}</span>
                    </li>
                  );
                })}
              </ol>

              <div className="fg-stat fg-stat-average">
                <span className="fg-stat-v tabular-nums">
                  {row.avgFinish != null ? `P${row.avgFinish.toFixed(1)}` : '—'}
                </span>
                <span className="fg-stat-l">Average finishing position</span>
              </div>

              <div className="fg-stat fg-stat-points">
                <span className="fg-stat-v tabular-nums">{row.formPoints}</span>
                <span className="fg-stat-l">Points</span>
              </div>
            </li>
          ))}
        </ol>
      )}

      {guide.nextRace && (
        <div className="mt-4 border-t border-white/10 pt-3">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-gray-300">
            <MapPin className="h-3.5 w-3.5 text-[#FF5A5A]" aria-hidden="true" />
            <span>
              Next venue: <strong className="text-white">{guide.nextRace.circuit}</strong>
            </span>
          </p>
          {circuit && (
            <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {circuit.length != null && (
                <div className="fg-fact">
                  <p className="text-[11px] uppercase tracking-wider text-gray-400">Length</p>
                  <p className="font-f1 text-sm font-bold tabular-nums text-white">{circuit.length} km</p>
                </div>
              )}
              {circuit.laps != null && (
                <div className="fg-fact">
                  <p className="text-[11px] uppercase tracking-wider text-gray-400">Race laps</p>
                  <p className="font-f1 text-sm font-bold tabular-nums text-white">{circuit.laps}</p>
                </div>
              )}
              {circuit.turns != null && (
                <div className="fg-fact">
                  <p className="text-[11px] uppercase tracking-wider text-gray-400">Turns</p>
                  <p className="font-f1 text-sm font-bold tabular-nums text-white">{circuit.turns}</p>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
});
