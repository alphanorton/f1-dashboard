import { CheckCircle2, Clock, Flag, Zap } from 'lucide-react';
import type { GrandPrixRace } from '@/models/grandPrix';

interface SeasonOverviewProps {
  season: number;
  totalRounds: number;
  races: GrandPrixRace[];
  /** Opens the detail dialog for a round when its segment is activated. */
  onSelectRace: (race: GrandPrixRace) => void;
}

function daysUntil(dateStr: string): number | null {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((new Date(y, m - 1, d).getTime() - today) / 86400000);
}

function statusLabel(race: GrandPrixRace): string {
  switch (race.status) {
    case 'completed':
      return 'completed';
    case 'next':
      return 'next race';
    case 'cancelled':
      return 'cancelled';
    default:
      return 'upcoming';
  }
}

/**
 * Season overview: one panel with a headline, four key numbers and a round-by-round
 * progress track (one segment per Grand Prix). Everything is derived from the calendar.
 */
export function SeasonOverview({ season, totalRounds, races, onSelectRace }: SeasonOverviewProps) {
  const completed = races.filter((r) => r.status === 'completed');
  const upcomingCount = races.filter((r) => r.status === 'upcoming' || r.status === 'next').length;
  const cancelledCount = races.filter((r) => r.status === 'cancelled').length;
  const sprintCount = races.filter((r) => r.isSprint).length;
  const nextRace = races.find((r) => r.status === 'next');
  const lastDone = completed.length > 0 ? completed[completed.length - 1] : undefined;
  const percent = totalRounds > 0 ? Math.round((completed.length / totalRounds) * 100) : 0;
  const nextDays = nextRace ? daysUntil(nextRace.date) : null;

  let headline: string;
  let detail: string;
  if (nextRace) {
    headline = `Next: ${nextRace.name}`;
    detail =
      nextDays === null || nextDays < 0
        ? `Round ${nextRace.round} · ${nextRace.weekendDates}`
        : nextDays === 0
          ? `Round ${nextRace.round} · Race day`
          : `Round ${nextRace.round} · ${nextDays} day${nextDays === 1 ? '' : 's'} to lights out`;
  } else if (totalRounds > 0 && completed.length >= totalRounds - cancelledCount && completed.length > 0) {
    headline = 'Season complete';
    detail = lastDone
      ? `Final round: ${lastDone.name}${lastDone.winner ? ` · won by ${lastDone.winner}` : ''}`
      : 'Every round has been run';
  } else {
    headline = 'Season archive';
    detail = 'Race calendar and results history';
  }

  const stats = [
    { id: 'total', label: 'Grand Prix', value: totalRounds, tone: 'red', Icon: Flag },
    { id: 'done', label: 'Completed', value: completed.length, tone: 'green', Icon: CheckCircle2 },
    { id: 'left', label: 'Upcoming', value: upcomingCount, tone: 'blue', Icon: Clock },
    { id: 'sprint', label: 'Sprint weekends', value: sprintCount, tone: 'amber', Icon: Zap },
  ] as const;

  return (
    <section className="gpx-overview" aria-label={`${season} season overview`}>
      <div className="gpx-overview-head">
        <div className="gpx-overview-copy">
          <span className="gpx-kicker">{season} season</span>
          <h2 className="gpx-headline">{headline}</h2>
          <p className="gpx-detail">{detail}</p>
        </div>
        <div className="gpx-percent" aria-hidden="true">
          <strong>{percent}</strong>
          <span>% done</span>
        </div>
      </div>

      <ul className="gpx-stats" aria-label="Season numbers">
        {stats.map(({ id, label, value, tone, Icon }) => (
          <li key={id} className={`gpx-stat gpx-tone-${tone}`}>
            <span className="gpx-stat-icon" aria-hidden="true">
              <Icon className="h-4 w-4" />
            </span>
            <span className="gpx-stat-value">{value}</span>
            <span className="gpx-stat-label">{label}</span>
          </li>
        ))}
      </ul>

      <div className="gpx-track-block">
        <div className="gpx-track-head">
          <span>Season progress</span>
          <span className="gpx-mono">
            {completed.length}/{totalRounds} completed
          </span>
        </div>
        <div
          className="gpx-track"
          role="progressbar"
          aria-label="Completed Grand Prix"
          aria-valuemin={0}
          aria-valuemax={totalRounds}
          aria-valuenow={completed.length}
        >
          {races.map((race) => (
            <button
              key={race.round}
              type="button"
              className={`gpx-seg gpx-seg-${race.status}${race.isSprint ? ' gpx-seg-sprint' : ''}`}
              onClick={() => onSelectRace(race)}
              aria-label={`Round ${race.round}, ${race.name}, ${statusLabel(race)}${race.isSprint ? ', sprint weekend' : ''}`}
              title={`R${race.round} · ${race.name}`}
            >
              <span className="gpx-seg-bar" />
            </button>
          ))}
        </div>
        <ul className="gpx-legend" aria-hidden="true">
          <li><i className="gpx-dot gpx-dot-completed" />Completed</li>
          {nextRace && <li><i className="gpx-dot gpx-dot-next" />Next</li>}
          <li><i className="gpx-dot gpx-dot-upcoming" />Upcoming</li>
          {cancelledCount > 0 && <li><i className="gpx-dot gpx-dot-cancelled" />Cancelled</li>}
          <li><i className="gpx-dot gpx-dot-sprint" />Sprint weekend</li>
        </ul>
      </div>
    </section>
  );
}
