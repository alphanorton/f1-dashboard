import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Ban, Check, Clock, Copy, Flag, Lightbulb, MapPin, Timer, Trophy } from 'lucide-react';
import { FlagImage } from '@/components/ui/FlagImage';
import { SprintClassification } from '@/components/grandprix/SprintClassification';
import { getFlagUrl } from '@/lib/flags';
import { getTeamColor2026 } from '@/lib/teamColors';
import { buildDriverProfilePath, buildTeamProfilePath } from '@/lib/profiles';
import {
  buildRaceReportPath,
  formatClassificationEntry,
  winnerLapCount,
  type GrandPrixRace,
} from '@/models/grandPrix';
import {
  buildRaceInsights,
  formatReportLapTime,
  type RaceResultBlock,
  type ReportFastestLap,
} from '@/components/grandprix/raceReport';

export interface RaceReportProps {
  race: GrandPrixRace;
  season: number;
  result: RaceResultBlock | undefined;
  fastestLap: ReportFastestLap | null;
  fastestLapState: 'loading' | 'ready' | 'error';
  onRetryFastestLap: () => void;
  onBack: () => void;
}

export function RaceReport({
  race,
  season,
  result,
  fastestLap,
  fastestLapState,
  onRetryFastestLap,
  onBack,
}: RaceReportProps) {
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const entries = result?.results ?? [];
  const winnerLaps = winnerLapCount(entries, result?.raceLaps);
  const podium = entries
    .filter((e) => e.pos !== null && e.pos <= 3)
    .sort((a, b) => (a.pos ?? 99) - (b.pos ?? 99));
  const insights = buildRaceInsights(race, result, fastestLap);
  const sharePath = buildRaceReportPath(season, race.round);
  const shareUrl =
    typeof window !== 'undefined' ? `${window.location.origin}${sharePath}` : sharePath;

  const copyShareLink = async () => {
    setCopyFailed(false);
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopyFailed(true);
    }
  };

  return (
    <article aria-label={`${season} ${race.name} report`} className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-gray-700 bg-gray-900/70 px-3.5 text-sm font-semibold text-gray-200 transition-colors hover:border-rose-300/40 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          All {season} Grand Prix
        </button>
        <button
          type="button"
          onClick={copyShareLink}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-f1-red px-4 text-sm font-bold text-white transition-colors hover:bg-red-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
          {copied ? 'Link copied' : 'Copy share link'}
        </button>
      </div>
      {copyFailed && (
        <p role="status" className="break-all rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
          Copying was blocked by the browser — share this link manually: <span className="font-mono">{shareUrl}</span>
        </p>
      )}

      <header className="rounded-2xl border border-rose-300/20 bg-gray-950/70 p-5 sm:p-6">
        <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#FF5A5A]">
          Race report · Round {race.round} · {season}
        </p>
        <h2 className="mt-2 flex flex-wrap items-center gap-3 text-2xl font-black text-white sm:text-3xl">
          {getFlagUrl(race.country) ? (
            <FlagImage country={race.country} className="h-7 w-10 shrink-0 rounded-sm object-cover" />
          ) : (
            <Flag className="h-6 w-6 shrink-0 text-gray-400" aria-hidden="true" />
          )}
          <span className="min-w-0 break-words">{race.name}</span>
        </h2>
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-300">
          <span className="inline-flex items-center gap-1.5">
            <MapPin className="h-4 w-4 text-red-400" aria-hidden="true" />
            {race.circuit} — {race.locality}, {race.country}
          </span>
          <span className="tabular-nums">
            {race.weekendDates} {season}
          </span>
          {result?.raceLaps ? <span className="tabular-nums">{result.raceLaps} laps</span> : null}
          {result?.distanceKm ? <span className="tabular-nums">{result.distanceKm} km</span> : null}
          {result?.winnerTime ? <span className="tabular-nums">Winning time {result.winnerTime}</span> : null}
        </p>
      </header>

      {race.status === 'cancelled' && (
        <div className="flex items-start gap-3 rounded-2xl border border-gray-700 bg-gray-900/60 p-5 text-sm text-gray-300">
          <Ban className="mt-0.5 h-5 w-5 shrink-0 text-rose-300" aria-hidden="true" />
          <div>
            <p className="font-bold text-white">This Grand Prix was cancelled</p>
            <p className="mt-1">{race.notes ?? 'It was scheduled but not held, so there is no classification.'}</p>
          </div>
        </div>
      )}

      {(race.status === 'next' || race.status === 'upcoming') && (
        <div className="flex items-start gap-3 rounded-2xl border border-gray-700 bg-gray-900/60 p-5 text-sm text-gray-300">
          <Clock className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" aria-hidden="true" />
          <div>
            <p className="font-bold text-white">Not raced yet</p>
            <p className="mt-1">
              This shareable report will fill in with the podium, fastest lap and classification once the race is held.
            </p>
          </div>
        </div>
      )}

      {race.status === 'completed' && entries.length === 0 && (
        <div className="rounded-2xl border border-dashed border-gray-700 bg-gray-900/40 p-5 text-sm text-gray-300">
          <p className="font-bold text-white">Classification not available</p>
          <p className="mt-1">{race.resultsNote ?? 'No results data has been published for this round yet.'}</p>
        </div>
      )}

      {podium.length > 0 && (
        <section aria-label="Podium" className="rounded-2xl border border-gray-800 bg-gray-950/60 p-5">
          <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-gray-200">
            <Trophy className="h-4 w-4 text-amber-400" aria-hidden="true" /> Podium
          </h3>
          <ol className="mt-4 grid gap-3 sm:grid-cols-3">
            {podium.map((e) => {
              const display = formatClassificationEntry(e, winnerLaps);
              return (
                <li
                  key={e.code}
                  className="min-w-0 rounded-xl border border-white/[0.08] bg-white/[0.03] p-4"
                  style={{ borderBottom: `3px solid ${getTeamColor2026(e.team)}` }}
                >
                  <p className="font-f1 text-2xl font-black text-white">P{e.pos}</p>
                  <p className="mt-1 break-words font-bold text-white">
                    <Link
                      to={buildDriverProfilePath(e.code, season)}
                      className="hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                    >
                      {e.driver}
                    </Link>
                  </p>
                  <p className="text-xs text-gray-400">
                    <Link
                      to={buildTeamProfilePath(e.team, season)}
                      className="hover:text-gray-200 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                    >
                      {e.team}
                    </Link>
                  </p>
                  <p className="mt-2 font-mono text-xs text-gray-300 tabular-nums">
                    {display.primary}
                    {display.detail ? ` · ${display.detail}` : ''} · +{e.points} pts
                  </p>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <section aria-label="Fastest lap" className="min-w-0 rounded-2xl border border-gray-800 bg-gray-950/60 p-5">
          <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-gray-200">
            <Timer className="h-4 w-4 text-purple-300" aria-hidden="true" /> Fastest lap
          </h3>
          {fastestLapState === 'loading' ? (
            <p role="status" className="mt-3 text-sm text-gray-400">Loading fastest lap…</p>
          ) : fastestLapState === 'error' ? (
            <div className="mt-3 text-sm text-gray-300">
              <p>Fastest-lap data could not be loaded.</p>
              <button
                type="button"
                onClick={onRetryFastestLap}
                className="mt-2 inline-flex min-h-10 items-center rounded-lg border border-gray-700 px-3 text-xs font-semibold text-white hover:border-rose-300/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
              >
                Retry fastest lap
              </button>
            </div>
          ) : fastestLap?.driver_name ? (
            <div className="mt-3">
              <p className="break-words font-bold text-white">
                {fastestLap.driver_code ? (
                  <Link
                    to={buildDriverProfilePath(fastestLap.driver_code, season)}
                    className="hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                  >
                    {fastestLap.driver_name}
                  </Link>
                ) : (
                  fastestLap.driver_name
                )}
              </p>
              <p className="text-xs text-gray-400">
                {fastestLap.team ? (
                  <Link
                    to={buildTeamProfilePath(fastestLap.team, season)}
                    className="hover:text-gray-200 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                  >
                    {fastestLap.team}
                  </Link>
                ) : (
                  ''
                )}
              </p>
              <p className="mt-2 font-mono text-xl font-bold text-purple-300 tabular-nums">
                {formatReportLapTime(fastestLap.lap_time)}
                {fastestLap.lap_number ? (
                  <span className="ml-2 text-xs font-semibold text-gray-400">lap {fastestLap.lap_number}</span>
                ) : null}
              </p>
            </div>
          ) : (
            <p className="mt-3 text-sm text-gray-400">No fastest lap is published for this race in the season data.</p>
          )}
        </section>

        <section aria-label="Race insights" className="min-w-0 rounded-2xl border border-gray-800 bg-gray-950/60 p-5">
          <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-gray-200">
            <Lightbulb className="h-4 w-4 text-amber-300" aria-hidden="true" /> Insights
          </h3>
          {insights.length > 0 ? (
            <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-gray-200">
              {insights.map((insight) => (
                <li key={insight} className="flex gap-2">
                  <span aria-hidden="true" className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-f1-red" />
                  <span className="min-w-0">{insight}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-gray-400">Insights appear once a classification is published.</p>
          )}
        </section>
      </div>

      {entries.length > 0 && (
        <section aria-label="Full classification" className="overflow-hidden rounded-2xl border border-gray-800 bg-gray-950/60">
          <h3 className="border-b border-gray-800 px-5 py-4 text-sm font-bold uppercase tracking-wider text-gray-200">
            Classification · {entries.length} entries
          </h3>
          <ol className="divide-y divide-gray-800/70">
            {entries.map((e, idx) => {
              const display = formatClassificationEntry(e, winnerLaps);
              return (
                <li key={`${e.code}-${idx}`} className="flex min-w-0 items-center gap-3 px-4 py-2.5 sm:px-5">
                  <span className="w-8 shrink-0 text-center font-mono text-sm font-bold text-gray-300 tabular-nums">
                    {e.pos ?? '—'}
                  </span>
                  <span
                    aria-hidden="true"
                    className="h-8 w-1 shrink-0 rounded-full"
                    style={{ backgroundColor: getTeamColor2026(e.team) }}
                  />
                  <span className="min-w-0 flex-1">
                    <Link
                      to={buildDriverProfilePath(e.code, season)}
                      className="block truncate text-sm font-semibold text-white hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                    >
                      {e.driver}
                    </Link>
                    <Link
                      to={buildTeamProfilePath(e.team, season)}
                      className="block truncate text-xs text-gray-400 hover:text-gray-200 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                    >
                      {e.team}
                    </Link>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="flex items-center justify-end gap-1.5 font-mono text-xs font-semibold text-gray-200 tabular-nums">
                      {display.badge && (
                        <em className={`not-italic ${display.badge === 'DNF' ? 'rd-badge-dnf' : 'rd-badge-nc'} rounded px-1.5 py-0.5 text-[11px] font-bold`}>
                          {display.badge}
                        </em>
                      )}
                      {display.primary}
                    </span>
                    {display.detail && <span className="block text-[11px] text-gray-500">{display.detail}</span>}
                  </span>
                  <span className="w-10 shrink-0 text-right font-mono text-xs text-gray-300 tabular-nums">
                    {e.points > 0 ? `+${e.points}` : '—'}
                  </span>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {result?.sprint && result.sprint.length > 0 ? (
        <section aria-label="Sprint and strategy" className="rounded-2xl border border-gray-800 bg-gray-950/60 p-5">
          <SprintClassification raceName={race.name} sprint={result.sprint} season={season} />
        </section>
      ) : race.status === 'completed' ? (
        <p className="text-xs text-gray-500">
          Tyre strategy and pit-stop detail are not published for this race in the free data sources used here, so this
          report does not estimate them.
        </p>
      ) : null}
    </article>
  );
}
