import { useEffect, useMemo, useState } from 'react';
import { CalendarPlus, Clock3, Flag, PlayCircle } from 'lucide-react';
import { Link } from 'react-router-dom';

export interface CountdownRace {
  round: number;
  name: string;
  circuit: string;
  country: string;
  locality?: string;
  date: string;
  isSprint?: boolean;
  status?: string;
}

/** Milliseconds until `target`, broken into calendar-ish parts. Never negative. */
export function countdownParts(now: Date, target: Date): {
  totalMs: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  started: boolean;
} {
  const totalMs = Math.max(0, target.getTime() - now.getTime());
  const totalSeconds = Math.floor(totalMs / 1000);
  return {
    totalMs,
    days: Math.floor(totalSeconds / 86400),
    hours: Math.floor((totalSeconds % 86400) / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
    started: target.getTime() <= now.getTime(),
  };
}

/**
 * Convert a wall-clock time in an IANA timezone ("2026-03-08", "15:00",
 * "Australia/Melbourne") to the matching UTC instant, using Intl so DST
 * rules for that date are honoured. Returns null for unusable input.
 */
export function zonedTimeToUtc(date: string, time: string, timeZone: string): Date | null {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? '');
  const tm = /^(\d{1,2}):(\d{2})$/.exec(time ?? '');
  if (!dm || !tm || !timeZone) return null;
  const [, y, mo, d] = dm.map(Number) as unknown as [string, number, number, number];
  const hour = Number(tm[1]);
  const minute = Number(tm[2]);
  try {
    // Guess UTC = wall time, then correct by the zone's offset at that guess.
    let utc = Date.UTC(y, mo - 1, d, hour, minute);
    for (let i = 0; i < 2; i += 1) {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone,
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
      }).formatToParts(new Date(utc));
      const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? NaN);
      const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
      const wanted = Date.UTC(y, mo - 1, d, hour, minute);
      const diff = wanted - asUtc;
      if (diff === 0) break;
      utc += diff;
    }
    const result = new Date(utc);
    return Number.isNaN(result.getTime()) ? null : result;
  } catch {
    return null;
  }
}

function icsEscape(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

function icsDate(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/** A minimal RFC 5545 calendar file for one Grand Prix, generated locally. */
export function buildRaceIcs(race: CountdownRace, startAt: Date, season: number, now: Date = new Date()): string {
  const endAt = new Date(startAt.getTime() + 2 * 60 * 60 * 1000);
  const location = [race.circuit, race.locality, race.country].filter(Boolean).join(', ');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//F1 Dashboard//Next Race//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:f1-${season}-round-${race.round}@f1-dashboard`,
    `DTSTAMP:${icsDate(now)}`,
    `DTSTART:${icsDate(startAt)}`,
    `DTEND:${icsDate(endAt)}`,
    `SUMMARY:${icsEscape(`${season} ${race.name}`)}`,
    `LOCATION:${icsEscape(location)}`,
    `DESCRIPTION:${icsEscape(`Formula 1 ${race.name} at ${race.circuit}${race.isSprint ? ' (sprint weekend)' : ''}. Times shown in your calendar's local timezone.`)}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT30M',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsEscape(`${race.name} starts in 30 minutes`)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return `${lines.join('\r\n')}\r\n`;
}

/** Start instant in the viewer's own timezone, e.g. "Sunday, 8 March 2026 at 07:00 GMT+3:30". */
export function formatLocalStart(startAt: Date, timeZone?: string): string {
  return new Intl.DateTimeFormat('en', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
    ...(timeZone ? { timeZone } : {}),
  }).format(startAt);
}

function downloadIcs(race: CountdownRace, startAt: Date, season: number) {
  const blob = new Blob([buildRaceIcs(race, startAt, season)], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `f1-${season}-${race.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * Countdown to the next Grand Prix in the viewer's local timezone, with an
 * add-to-calendar (.ics) download generated entirely in the browser.
 * With no future race it renders a plain off-season / season-complete note.
 */
export function NextRaceCountdown({
  race,
  season,
  startAt,
  initialNow,
}: {
  race: CountdownRace | null;
  season: number;
  /** Lights-out instant; null when the start time is not known yet. */
  startAt: Date | null;
  initialNow?: Date;
}) {
  const [now, setNow] = useState<Date>(() => initialNow ?? new Date());

  useEffect(() => {
    if (initialNow) return undefined;
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, [initialNow]);

  // Fall back to the start of race day (viewer-local) when no start time is known.
  const target = useMemo(() => {
    if (startAt) return startAt;
    if (!race) return null;
    const d = new Date(`${race.date}T00:00:00`);
    return Number.isNaN(d.getTime()) ? null : d;
  }, [race, startAt]);

  if (!race || !target || target.getTime() <= now.getTime() - 2 * 60 * 60 * 1000) {
    return (
      <section aria-label="Next race countdown" className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5">
        <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-gray-400">
          <Flag className="h-4 w-4 text-[#FF5A5A]" aria-hidden="true" /> Next race
        </p>
        <p className="mt-2 text-sm text-gray-300">
          Season complete — no upcoming Grand Prix in the {season} calendar, or the season is in its
          off-season break. The countdown will return when a future race is scheduled.
        </p>
        <Link
          to={season === 2026 ? '/replay' : `/replay?season=${season}`}
          className="mt-3 inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-rose-300/35 bg-rose-950/35 px-3.5 py-1.5 text-xs font-bold text-rose-100 transition-colors hover:border-rose-300/60 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
        >
          <PlayCircle className="h-4 w-4 text-[#FF5A5A]" aria-hidden="true" />
          Replay a finished session
        </Link>
      </section>
    );
  }

  const parts = countdownParts(now, target);
  const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const cells: Array<[number, string]> = [
    [parts.days, parts.days === 1 ? 'day' : 'days'],
    [parts.hours, parts.hours === 1 ? 'hour' : 'hours'],
    [parts.minutes, parts.minutes === 1 ? 'minute' : 'minutes'],
    [parts.seconds, parts.seconds === 1 ? 'second' : 'seconds'],
  ];

  return (
    <section aria-label={`Countdown to the ${race.name}`} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-gray-400">
          <Clock3 className="h-4 w-4 text-[#FF5A5A]" aria-hidden="true" />
          {parts.started ? 'Lights out — race under way' : `Countdown to ${race.name}`}
        </p>
        <button
          type="button"
          onClick={() => downloadIcs(race, target, season)}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs font-semibold text-gray-200 transition-colors hover:border-rose-300/35 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
        >
          <CalendarPlus className="h-4 w-4 text-[#FF5A5A]" aria-hidden="true" />
          Add to calendar (.ics)
        </button>
      </div>

      <div className="mt-3 grid grid-cols-4 gap-2" role="timer" aria-label={
        parts.started
          ? `${race.name} has started`
          : `${parts.days} days, ${parts.hours} hours, ${parts.minutes} minutes and ${parts.seconds} seconds until the ${race.name}`
      }>
        {cells.map(([value, label]) => (
          <div key={label} className="rounded-xl border border-white/10 bg-black/30 px-2 py-2.5 text-center">
            <p className="font-f1 text-2xl font-black tabular-nums text-white sm:text-3xl">{String(value).padStart(2, '0')}</p>
            <p className="text-[11px] font-semibold uppercase tracking-widest text-gray-400">{label}</p>
          </div>
        ))}
      </div>

      <p className="mt-3 text-sm text-gray-300">
        {startAt ? (
          <>Lights out <span className="font-semibold text-white">{formatLocalStart(startAt)}</span> in your timezone ({localZone}).</>
        ) : (
          <>Race day is <span className="font-semibold text-white">{formatLocalStart(target)}</span> in your timezone ({localZone}); the exact start time is still to be confirmed.</>
        )}
      </p>
    </section>
  );
}
