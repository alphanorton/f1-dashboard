import type { RefObject } from 'react';
import { Link } from 'react-router-dom';
import { Award, CalendarDays, CalendarPlus, ChevronRight, Clock, Download, Flag, Lightbulb, MapPin, Route, Share2, Timer, Trophy, X, Zap } from 'lucide-react';
import { FlagImage } from '@/components/ui/FlagImage';
import { SprintClassification } from '@/components/grandprix/SprintClassification';
import { getFlagUrl } from '@/lib/flags';
import { getTeamColor2026 } from '@/lib/teamColors';
import { buildGoogleCalendarUrl, buildSeasonIcs, downloadIcsFile } from '@/lib/icsCalendar';
import { buildRaceWeekendPath } from '@/lib/raceWeekend';
import { buildDriverProfilePath, buildTeamProfilePath } from '@/lib/profiles';
import {
  buildRaceReportPath,
  formatClassificationEntry,
  winnerLapCount,
  type GrandPrixRace,
  type RaceResultEntry,
  type RaceResults,
} from '@/models/grandPrix';
import { buildRaceInsights } from '@/components/grandprix/raceReport';

type RaceResult = RaceResults['races'][string];

interface RaceDetailDialogProps {
  race: GrandPrixRace;
  season: number;
  result: RaceResult | undefined;
  photoSrc: string | null;
  heroTransitionName?: string;
  dialogRef: RefObject<HTMLDivElement>;
  onClose: () => void;
}

function daysUntil(dateStr: string): number | null {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((new Date(y, m - 1, d).getTime() - today) / 86400000);
}

function splitName(full: string): { first: string; last: string } {
  const idx = full.indexOf(' ');
  if (idx < 0) return { first: '', last: full };
  return { first: full.slice(0, idx), last: full.slice(idx + 1) };
}

const STATUS_META: Record<GrandPrixRace['status'], { label: string; cls: string }> = {
  completed: { label: 'Completed', cls: 'rd-status-completed' },
  next: { label: 'Next race', cls: 'rd-status-next' },
  upcoming: { label: 'Upcoming', cls: 'rd-status-upcoming' },
  cancelled: { label: 'Cancelled', cls: 'rd-status-cancelled' },
};

interface PodiumSlot {
  pos: 1 | 2 | 3;
  driver: string;
  team: string | null;
  points: number | null;
  gap: string | null;
}

function buildPodium(race: GrandPrixRace, entries: RaceResultEntry[]): PodiumSlot[] {
  const slots: PodiumSlot[] = [];
  for (const pos of [1, 2, 3] as const) {
    const entry = entries.find((e) => e.pos === pos);
    const fallbackName = race.podium?.[pos - 1];
    if (entry) {
      slots.push({ pos, driver: entry.driver, team: entry.team, points: entry.points, gap: entry.gap ?? null });
    } else if (fallbackName) {
      slots.push({ pos, driver: fallbackName, team: null, points: null, gap: null });
    }
  }
  return slots;
}

export function RaceDetailDialog({ race, season, result, photoSrc, heroTransitionName, dialogRef, onClose }: RaceDetailDialogProps) {
  const entries = result?.results ?? [];
  const status = STATUS_META[race.status];
  const isCompleted = race.status === 'completed';
  const podium = isCompleted ? buildPodium(race, entries) : [];
  const podiumOrder = [2, 1, 3]
    .map((p) => podium.find((s) => s.pos === p))
    .filter((s): s is PodiumSlot => Boolean(s));
  const days = daysUntil(race.date);

  const facts: Array<{ id: string; label: string; value: string; Icon: typeof Flag }> = [];
  if (result?.raceLaps) facts.push({ id: 'laps', label: 'Laps', value: String(result.raceLaps), Icon: Route });
  if (result?.distanceKm) facts.push({ id: 'dist', label: 'Distance', value: `${result.distanceKm} km`, Icon: Route });
  if (result?.winnerTime) facts.push({ id: 'time', label: 'Winning time', value: result.winnerTime, Icon: Timer });
  if (result?.poleTime) facts.push({ id: 'pole', label: 'Pole time', value: result.poleTime, Icon: Timer });

  return (
    <div
      className="rd-overlay fixed inset-0 z-50 animate-in fade-in"
      onClick={onClose}
    >
      <div className="rd-scroll">
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="gp-dialog-title"
          tabIndex={-1}
          className="rd-panel"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="rd-close-pin">
            <button type="button" onClick={onClose} className="rd-close" aria-label="Close">
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Header: scrolls with the content while the close button stays pinned. */}
          <header className="rd-hero">
            {photoSrc && (
              <img
                src={photoSrc}
                alt=""
                className="rd-hero-photo"
                loading="eager"
                decoding="async"
                style={heroTransitionName ? { viewTransitionName: heroTransitionName } : undefined}
              />
            )}
            <div className="rd-hero-scrim" aria-hidden="true" />

            <div className="rd-hero-top">
              <div className="rd-chips">
                <span className="rd-chip rd-chip-round">Round {race.round}</span>
                <span className={`rd-chip ${status.cls}`}>{status.label}</span>
                {race.isSprint && (
                  <span className="rd-chip rd-chip-sprint">
                    <Zap className="h-3 w-3" aria-hidden="true" />
                    Sprint weekend
                  </span>
                )}
              </div>
            </div>

            <div className="rd-hero-title">
              {getFlagUrl(race.country) ? (
                <FlagImage country={race.country} className="rd-flag" />
              ) : (
                <span className="rd-flag rd-flag-fallback">
                  <Flag className="h-4 w-4" aria-hidden="true" />
                </span>
              )}
              <div className="min-w-0">
                <h2 id="gp-dialog-title">{race.name}</h2>
                <p>{race.circuit}</p>
              </div>
            </div>
          </header>

          <div className="rd-body">
            {/* Key facts */}
            <dl className="rd-facts">
              <div>
                <dt>
                  <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                  Weekend
                </dt>
                <dd className="tabular-nums">
                  {race.weekendDates} {season}
                </dd>
              </div>
              <div>
                <dt>
                  <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                  Location
                </dt>
                <dd>
                  {race.locality}
                  <span>{race.country}</span>
                </dd>
              </div>
              {facts.map(({ id, label, value, Icon }) => (
                <div key={id}>
                  <dt>
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    {label}
                  </dt>
                  <dd className="tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>

            {/* Not raced yet */}
            {(race.status === 'next' || race.status === 'upcoming') && (
              <div className="rd-pending">
                <Clock className="h-5 w-5" aria-hidden="true" />
                <div>
                  <strong>
                    {days === null || days < 0
                      ? 'Results will appear after the race'
                      : days === 0
                        ? 'Race day'
                        : `${days} day${days === 1 ? '' : 's'} to lights out`}
                  </strong>
                  <span>The podium and full classification are added once the race is finished.</span>
                </div>
              </div>
            )}

            {/* Podium */}
            {isCompleted && podiumOrder.length > 0 && (
              <section className="rd-section" aria-label="Race podium">
                <h3 className="rd-section-title">
                  <Trophy className="h-4 w-4 text-amber-400" aria-hidden="true" />
                  Podium
                </h3>
                <ol className="rd-podium">
                  {podiumOrder.map((slot) => {
                    const { first, last } = splitName(slot.driver);
                    const color = getTeamColor2026(slot.team);
                    return (
                      <li
                        key={slot.pos}
                        className={`rd-podium-slot rd-podium-p${slot.pos}`}
                        style={{ ['--team' as string]: color }}
                      >
                        <span className="rd-podium-pos">{slot.pos}</span>
                        <span className="rd-podium-name">
                          {first && <small>{first}</small>}
                          <strong>{last}</strong>
                        </span>
                        {slot.team && <span className="rd-podium-team">{slot.team}</span>}
                        {slot.points !== null && (
                          <span className="rd-podium-pts">
                            +{slot.points} {slot.points === 1 ? 'pt' : 'pts'}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </section>
            )}

            {isCompleted && entries.length > 0 && (
              <section className="rd-section" aria-label="Race insights">
                <h3 className="rd-section-title">
                  <Lightbulb className="h-4 w-4 text-amber-300" aria-hidden="true" />
                  Insights
                </h3>
                <ul className="space-y-2 text-sm leading-relaxed text-gray-200">
                  {buildRaceInsights(race, result).map((insight) => (
                    <li key={insight} className="flex gap-2">
                      <span aria-hidden="true" className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-f1-red" />
                      <span className="min-w-0">{insight}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* Full classification: one flowing list, no inner scrollbar. */}
            {isCompleted && entries.length > 0 && (
              <section className="rd-section" aria-label="Full classification">
                <h3 className="rd-section-title">
                  <Award className="h-4 w-4 text-red-400" aria-hidden="true" />
                  Classification
                  <span className="rd-count">{entries.length} entries</span>
                </h3>
                <ol className="rd-table">
                  {entries.map((r, idx) => {
                    const display = formatClassificationEntry(r, winnerLapCount(entries, result?.raceLaps));
                    const out = display.isRetirement;
                    const color = getTeamColor2026(r.team);
                    const posCls =
                      r.pos === 1 ? 'rd-pos-1' : r.pos === 2 ? 'rd-pos-2' : r.pos === 3 ? 'rd-pos-3' : '';
                    return (
                      <li
                        key={`${r.code}-${idx}`}
                        className={`rd-row${out ? ' rd-row-out' : ''}${display.badge === 'DNF' ? ' rd-row-dnf' : ''}`}
                        style={{ ['--team' as string]: color }}
                      >
                        <span className={`rd-row-pos ${posCls}`}>{r.pos ?? '—'}</span>
                        <span className="rd-row-driver">
                          <strong>
                            <Link
                              to={buildDriverProfilePath(r.code, season)}
                              onClick={onClose}
                              className="hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                            >
                              {r.driver}
                            </Link>
                          </strong>
                          <small>
                            <Link
                              to={buildTeamProfilePath(r.team, season)}
                              onClick={onClose}
                              className="hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                            >
                              {r.team}
                            </Link>
                          </small>
                        </span>
                        <span className="rd-row-gap">
                          {display.badge && (
                            <em className={display.badge === 'DNF' ? 'rd-badge-dnf' : 'rd-badge-nc'}>{display.badge}</em>
                          )}
                          <span>
                            {display.primary}
                            {display.detail ? <small className="block text-[11px] font-normal text-gray-500">{display.detail}</small> : null}
                          </span>
                        </span>
                        <span className="rd-row-pts">{r.points > 0 ? `+${r.points}` : '—'}</span>
                      </li>
                    );
                  })}
                </ol>
              </section>
            )}

            {isCompleted && entries.length === 0 && podiumOrder.length === 0 && (
              <div className="rd-pending">
                <Flag className="h-5 w-5" aria-hidden="true" />
                <div>
                  <strong>Classification not available</strong>
                  <span>{race.resultsNote ?? 'No results data has been published for this round yet.'}</span>
                </div>
              </div>
            )}

            {isCompleted && <SprintClassification raceName={race.name} sprint={result?.sprint} season={season} />}

            {race.notes && <div className="rd-note">📌 {race.notes}</div>}

            <Link
              to={buildRaceWeekendPath(season, race.round)}
              className="mb-2 flex min-h-11 items-center justify-center gap-2 rounded-lg border border-rose-300/30 bg-rose-950/35 px-4 text-sm font-bold text-white transition-colors hover:border-rose-300/50 hover:bg-rose-950/55 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
            >
              <span>Open Race Weekend Hub</span>
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Link>

            {race.status !== 'cancelled' && (
              <div className="mb-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <a
                  href={buildGoogleCalendarUrl(race, season, {
                    origin: typeof window !== 'undefined' ? window.location.origin : undefined,
                  })}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Add ${race.name} to Google Calendar (opens in a new tab)`}
                  className="flex min-h-11 items-center justify-center gap-2 rounded-lg border border-gray-700 bg-gray-900/80 px-4 text-sm font-semibold text-gray-100 transition-colors hover:border-rose-300/40 hover:bg-gray-800 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
                >
                  <CalendarPlus className="h-4 w-4 text-f1-red" aria-hidden="true" />
                  <span>Add to Google Calendar</span>
                </a>
                <button
                  type="button"
                  onClick={() => {
                    const ics = buildSeasonIcs({
                      season,
                      races: [race],
                      origin: typeof window !== 'undefined' ? window.location.origin : undefined,
                      calendarName: `${season} ${race.name}`,
                    });
                    const slug = race.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
                    downloadIcsFile(ics, `f1-${season}-r${String(race.round).padStart(2, '0')}-${slug}.ics`);
                  }}
                  aria-label={`Download ${race.name} weekend sessions as .ics file`}
                  className="flex min-h-11 items-center justify-center gap-2 rounded-lg border border-gray-700 bg-gray-900/80 px-4 text-sm font-semibold text-gray-100 transition-colors hover:border-rose-300/40 hover:bg-gray-800 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
                >
                  <Download className="h-4 w-4 text-f1-red" aria-hidden="true" />
                  <span>Download weekend .ics</span>
                </button>
              </div>
            )}

            <a
              href={buildRaceReportPath(season, race.round)}
              className="mb-2 flex min-h-11 items-center justify-center gap-2 rounded-lg bg-f1-red px-4 text-sm font-bold text-white transition-colors hover:bg-red-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <Share2 className="h-4 w-4" aria-hidden="true" />
              Open shareable race report
            </a>
            <button type="button" onClick={onClose} className="rd-footer-close">
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
