import { FlagImage } from '@/components/ui/FlagImage';
import { getFlagUrl } from '@/lib/flags';
import type { GrandPrixRace } from '@/models/grandPrix';

interface SeasonRibbonProps {
  races: GrandPrixRace[];
  visibleRounds: Set<number>;
  onSelect: (race: GrandPrixRace) => void;
}

export function SeasonRibbon({ races, visibleRounds, onSelect }: SeasonRibbonProps) {
  return (
    <nav className="gp-ribbon" aria-label="Season at a glance">
      <ol>
        {races.map((race) => (
          <li key={race.round}>
            <button
              type="button"
              onClick={() => onSelect(race)}
              aria-label={`Round ${race.round}: ${race.name}`}
              className={`gp-ribbon-chip gp-status-${race.status} ${visibleRounds.has(race.round) ? '' : 'is-dim'}`}
            >
              <span className="gp-ribbon-round">R{String(race.round).padStart(2, '0')}</span>
              {getFlagUrl(race.country) ? (
                <FlagImage country={race.country} className="h-3.5 w-5 rounded-[2px] object-cover" />
              ) : (
                <span className="h-3.5 w-5 rounded-[2px] bg-gray-700" aria-hidden="true" />
              )}
              <span className="gp-ribbon-name">{race.country}</span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
