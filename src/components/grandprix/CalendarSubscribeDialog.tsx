import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarPlus, Download, ExternalLink, Globe, Loader2, X } from 'lucide-react';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import { fetchJolpicaJson } from '@/lib/jolpicaClient';
import {
  buildGoogleCalendarUrl,
  buildSeasonIcs,
  downloadIcsFile,
  formatSessionLocalTime,
  getUserTimeZone,
  hasExactSessionTimes,
  mergeJolpicaSessionTimes,
  resolveRaceSessions,
} from '@/lib/icsCalendar';
import type { GrandPrixRace, JolpicaRace } from '@/models/grandPrix';

interface CalendarSubscribeDialogProps {
  open: boolean;
  season: number;
  races: GrandPrixRace[];
  onClose: () => void;
}

export function CalendarSubscribeDialog({
  open,
  season,
  races,
  onClose,
}: CalendarSubscribeDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [includePractice, setIncludePractice] = useState(true);
  const [includeQualifying, setIncludeQualifying] = useState(true);
  const [includeSprint, setIncludeSprint] = useState(true);
  const [enrichedRaces, setEnrichedRaces] = useState<GrandPrixRace[]>(races);
  const [syncState, setSyncState] = useState<'idle' | 'loading' | 'exact' | 'fallback'>('idle');
  const [downloadedMessage, setDownloadedMessage] = useState<string | null>(null);

  useDialogA11y(open, dialogRef, onClose);

  useEffect(() => {
    setEnrichedRaces(races);
    setDownloadedMessage(null);
  }, [races, season]);

  useEffect(() => {
    if (!open) return;
    if (hasExactSessionTimes(races)) {
      setSyncState('exact');
      return;
    }

    const controller = new AbortController();
    setSyncState('loading');

    fetchJolpicaJson<{ MRData?: { RaceTable?: { Races?: JolpicaRace[] } } }>(
      `/${season}.json?limit=100`,
      { signal: controller.signal },
    )
      .then((payload) => {
        if (controller.signal.aborted) return;
        const schedule = payload.MRData?.RaceTable?.Races ?? [];
        const merged = mergeJolpicaSessionTimes(races, schedule);
        setEnrichedRaces(merged);
        setSyncState(hasExactSessionTimes(merged) ? 'exact' : 'fallback');
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setSyncState('fallback');
        }
      });

    return () => controller.abort();
  }, [open, season, races]);

  const timeZone = useMemo(() => getUserTimeZone(), []);
  const activeRaces = useMemo(
    () => enrichedRaces.filter((r) => r.status !== 'cancelled'),
    [enrichedRaces],
  );
  const cancelledCount = enrichedRaces.length - activeRaces.length;

  const eventCount = useMemo(() => {
    let total = 0;
    for (const race of activeRaces) {
      const sessions = resolveRaceSessions(race);
      for (const s of sessions) {
        if (s.id === 'race') total += 1;
        else if ((s.id === 'fp1' || s.id === 'fp2' || s.id === 'fp3') && includePractice) total += 1;
        else if (s.id === 'quali' && includeQualifying) total += 1;
        else if ((s.id === 'sq' || s.id === 'sprint') && includeSprint) total += 1;
      }
    }
    return total;
  }, [activeRaces, includePractice, includeQualifying, includeSprint]);

  if (!open) return null;

  const origin = typeof window !== 'undefined' ? window.location.origin : undefined;

  const handleDownloadSeason = () => {
    const ics = buildSeasonIcs({
      season,
      races: enrichedRaces,
      origin,
      includePractice,
      includeQualifying,
      includeSprint,
    });
    const filename = `f1-${season}-calendar.ics`;
    downloadIcsFile(ics, filename);
    setDownloadedMessage(`Downloaded ${filename} (${eventCount} events).`);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cal-subscribe-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-gray-700/70 bg-gray-950 text-white shadow-2xl sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-gray-800 px-5 py-4">
          <div className="min-w-0">
            <h2
              id="cal-subscribe-title"
              className="flex items-center gap-2 text-lg font-black text-white"
            >
              <CalendarPlus className="h-5 w-5 shrink-0 text-f1-red" aria-hidden="true" />
              <span>Add {season} Calendar</span>
            </h2>
            <p className="mt-1 text-xs text-gray-400">
              {activeRaces.length} active rounds
              {cancelledCount > 0 ? ` (${cancelledCount} cancelled excluded)` : ''} · {eventCount}{' '}
              events
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close calendar export dialog"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-gray-800 text-gray-400 transition-colors hover:border-gray-600 hover:bg-white/5 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* Timezone & data status */}
          <div className="flex items-start gap-2.5 rounded-xl border border-gray-800 bg-gray-900/70 px-3.5 py-2.5 text-xs text-gray-300">
            {syncState === 'loading' ? (
              <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-f1-red" aria-hidden="true" />
            ) : (
              <Globe className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" aria-hidden="true" />
            )}
            <div className="min-w-0 space-y-0.5">
              <p>
                Local timezone: <strong className="text-white">{timeZone}</strong>
              </p>
              <p className="text-gray-400">
                {syncState === 'loading'
                  ? 'Checking for official UTC session start times…'
                  : syncState === 'exact'
                    ? 'Exact UTC session times loaded — calendar apps convert them to your local time automatically.'
                    : 'Using bundled weekend dates as all-day events because exact session start times could not be loaded right now.'}
              </p>
            </div>
          </div>

          {/* Session toggles */}
          <fieldset className="space-y-2">
            <legend className="text-xs font-bold uppercase tracking-wider text-gray-400">
              Sessions to include in .ics download
            </legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                { id: 'cal-inc-race', label: 'Race', checked: true, disabled: true, onChange: () => {} },
                { id: 'cal-inc-quali', label: 'Qualifying', checked: includeQualifying, disabled: false, onChange: setIncludeQualifying },
                { id: 'cal-inc-sprint', label: 'Sprint', checked: includeSprint, disabled: false, onChange: setIncludeSprint },
                { id: 'cal-inc-fp', label: 'Practice', checked: includePractice, disabled: false, onChange: setIncludePractice },
              ].map((item) => (
                <label
                  key={item.id}
                  htmlFor={item.id}
                  className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                    item.checked
                      ? 'border-f1-red/50 bg-f1-red/10 text-white'
                      : 'border-gray-800 bg-gray-900/50 text-gray-400'
                  } ${item.disabled ? 'cursor-default opacity-80' : 'hover:border-gray-600'}`}
                >
                  <input
                    id={item.id}
                    type="checkbox"
                    checked={item.checked}
                    disabled={item.disabled}
                    onChange={(e) => item.onChange(e.target.checked)}
                    className="h-4 w-4 accent-[#E10600]"
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
          </fieldset>

          {/* Primary full-season download */}
          <div className="space-y-2">
            <button
              type="button"
              onClick={handleDownloadSeason}
              aria-label={`Download ${season} Formula 1 calendar as .ics file`}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-f1-red px-4 py-2.5 text-sm font-bold text-white shadow-lg shadow-f1-red/20 transition-colors hover:bg-red-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Download {season} .ics ({eventCount} events)</span>
            </button>
            <p className="text-[11px] leading-relaxed text-gray-400">
              Import the downloaded <span className="font-mono text-gray-300">.ics</span> file into
              Apple Calendar, Google Calendar, or Outlook.
            </p>
            {downloadedMessage && (
              <p role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                {downloadedMessage}
              </p>
            )}
          </div>

          {/* Individual race Google Calendar links */}
          <section aria-label={`Add individual ${season} races to Google Calendar`} className="space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400">
              Add a race to Google Calendar
            </h3>
            <ul className="divide-y divide-gray-800/80 overflow-hidden rounded-xl border border-gray-800 bg-gray-900/40">
              {activeRaces.map((race) => {
                const sessions = resolveRaceSessions(race);
                const raceSession = sessions.find((s) => s.id === 'race') ?? sessions[sessions.length - 1];
                const gcalUrl = buildGoogleCalendarUrl(race, season, { session: raceSession, origin });
                return (
                  <li
                    key={race.round}
                    className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-white">
                        <span className="mr-2 font-mono text-xs text-gray-500 tabular-nums">
                          R{String(race.round).padStart(2, '0')}
                        </span>
                        {race.name}
                      </p>
                      <p className="truncate text-xs text-gray-400">
                        {formatSessionLocalTime(raceSession, timeZone)} · {race.locality}
                      </p>
                    </div>
                    <a
                      href={gcalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Add ${race.name} to Google Calendar (opens in a new tab)`}
                      className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border border-gray-700 bg-gray-800/80 px-3 text-xs font-semibold text-gray-200 transition-colors hover:border-rose-300/40 hover:bg-gray-800 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
                    >
                      <span>Google Calendar</span>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    </a>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
