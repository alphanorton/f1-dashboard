import type { CSSProperties } from 'react';
import { ArrowUpRight } from 'lucide-react';
import type { GrandPrixRace } from '@/models/grandPrix';
import { getCircuitPhotoForRace } from '@/lib/circuitPhotos';

interface SeasonOverviewProps {
  season: number;
  races: GrandPrixRace[];
  onSelectRace: (race: GrandPrixRace) => void;
}

const MONTH_FMT = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });

function formatSeasonSpan(races: GrandPrixRace[]): string | null {
  const dates = races
    .map((r) => new Date(`${r.date}T00:00:00Z`))
    .filter((d) => !Number.isNaN(d.getTime()))
    .sort((a, b) => a.getTime() - b.getTime());
  if (dates.length === 0) return null;
  const first = MONTH_FMT.format(dates[0]);
  const last = MONTH_FMT.format(dates[dates.length - 1]);
  return first === last ? first : `${first} – ${last}`;
}

function cleanLocality(race: GrandPrixRace | undefined): string {
  if (!race) return '';
  const raw = race.locality?.trim() || race.country?.trim() || '';
  return raw.split(',')[0].trim();
}

function shortWinnerName(winner: string | undefined): string | null {
  if (!winner) return null;
  const name = winner.replace(/\s*\([^)]*\)\s*$/, '').trim();
  return name || null;
}

function renderDropWords(
  words: string[],
  startDelayMs: number,
  stepMs: number,
  wordClassName: string,
) {
  return words.map((word, idx) => (
    <span key={`${word}-${idx}`} className="gpx-word-mask">
      <span
        className={wordClassName}
        style={{ '--word-delay': `${startDelayMs + idx * stepMs}ms` } as CSSProperties}
      >
        {word}
      </span>
    </span>
  ));
}

/**
 * Sleek trackside editorial banner for the Grand Prix calendar with minimal
 * race-span telemetry and masked top-down word animations.
 */
export function SeasonOverview({ season, races, onSelectRace }: SeasonOverviewProps) {
  const activeRaces = races.filter((r) => r.status !== 'cancelled');
  const completedRaces = activeRaces.filter((r) => r.status === 'completed');
  const nextRace = activeRaces.find((r) => r.status === 'next') ?? activeRaces.find((r) => r.status === 'upcoming');
  const lastCompleted = completedRaces[completedRaces.length - 1];
  const spotlightRace = nextRace ?? lastCompleted ?? activeRaces[0];
  const bannerPhoto = getCircuitPhotoForRace(spotlightRace, season);

  const origin = cleanLocality(activeRaces[0]);
  const destination = cleanLocality(activeRaces[activeRaces.length - 1]);
  const hasRoute = Boolean(origin && destination && origin.toLowerCase() !== destination.toLowerCase());

  const headlineLine1 = hasRoute ? [...origin.toUpperCase().split(/\s+/), 'TO'] : [String(season), 'WORLD'];
  const headlineLine2 = hasRoute ? destination.toUpperCase().split(/\s+/) : ['TOUR', 'CALENDAR'];

  const span = formatSeasonSpan(activeRaces);
  const countriesCount = new Set(activeRaces.map((r) => r.country).filter(Boolean)).size;
  const sprintCount = activeRaces.filter((r) => r.isSprint).length;
  const winnerName = !nextRace ? shortWinnerName(lastCompleted?.winner) : null;

  const kickerText = span ? `${season} World Championship · ${span}` : `${season} World Championship`;
  const line2StartDelay = headlineLine1.length * 55 + 45;
  const ruleDelay = line2StartDelay + headlineLine2.length * 55 + 30;
  const metaDelay = ruleDelay + 90;

  return (
    <section className="gpx-banner" aria-label={`${season} Grand Prix editorial overview`}>
{bannerPhoto && (
        <img
          src={bannerPhoto.src}
          alt=""
          aria-hidden="true"
          loading="eager"
          decoding="async"
          className="gpx-banner-photo"
        />
      )}
      <div className="gpx-banner-scrim" aria-hidden="true" />
      <span className="gpx-banner-sheen" aria-hidden="true" />
      <span key={`trace-${season}`} className="gpx-banner-trace" aria-hidden="true" />
      <span className="gpx-banner-pulse" aria-hidden="true" />

      <div key={season} className="gpx-banner-content">
        <p className="gpx-banner-kicker">
          <span className="gpx-word-mask">
            <span className="gpx-kicker-drop">{kickerText}</span>
          </span>
        </p>

        <h2 className="gpx-banner-title">
          <span className="gpx-banner-line">
            {renderDropWords(headlineLine1, 50, 55, 'gpx-word-drop')}
          </span>
          <span className="gpx-banner-line">
            {renderDropWords(headlineLine2, line2StartDelay, 55, 'gpx-word-drop')}
          </span>
        </h2>

        <span
          className="gpx-banner-rule"
          style={{ '--rule-delay': `${ruleDelay}ms` } as CSSProperties}
          aria-hidden="true"
        />

        <div
          className="gpx-banner-meta"
          style={{ '--meta-delay': `${metaDelay}ms` } as CSSProperties}
        >
          {countriesCount > 0 && (
            <span className="gpx-meta-item">
              <strong className="tabular-nums">{countriesCount}</strong> Countries
            </span>
          )}
          {sprintCount > 0 && (
            <span className="gpx-meta-item">
              <strong className="tabular-nums">{sprintCount}</strong> Sprints
            </span>
          )}
          {spotlightRace && (
            <button
              type="button"
              onClick={() => onSelectRace(spotlightRace)}
              className="gpx-meta-action"
            >
              <span>
                {nextRace ? 'Up next' : 'Finale'}: <strong>{spotlightRace.name}</strong>
                {nextRace ? ` · ${spotlightRace.weekendDates}` : winnerName ? ` · ${winnerName}` : ''}
              </span>
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
