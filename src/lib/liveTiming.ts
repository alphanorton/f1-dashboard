/**
 * Live timing state for the /live page.
 *
 * Data comes from the anonymous Formula 1 SignalR feed, bridged by
 * /api/live/stream as Server-Sent Events: one `snapshot` event with every
 * topic, then `update` deltas per topic. Deltas are partial — a TimingData
 * update may carry only one driver's gap — so updates are deep-merged into
 * the previous state. Everything here is pure and unit-tested; the page owns
 * the EventSource lifecycle.
 *
 * Position.z / CarData.z (live car positions and telemetry) are gated behind
 * an F1 TV subscription and are never requested.
 */

export interface LiveSector {
  Value?: string;
  PreviousValue?: string;
  Status?: number;
  OverallFastest?: boolean;
  PersonalFastest?: boolean;
  Stopped?: boolean;
  Segments?: Array<{ Status?: number }>;
}

export interface LiveTimingLine {
  RacingNumber?: string;
  Position?: string;
  Line?: number;
  ShowPosition?: boolean;
  GapToLeader?: string;
  IntervalToPositionAhead?: { Value?: string; Catching?: boolean };
  LastLapTime?: { Value?: string; OverallFastest?: boolean; PersonalFastest?: boolean };
  BestLapTime?: { Value?: string; Lap?: number };
  Sectors?: LiveSector[];
  NumberOfLaps?: number;
  NumberOfPitStops?: number;
  InPit?: boolean;
  PitOut?: boolean;
  Retired?: boolean;
  Stopped?: boolean;
  Status?: number;
}

export interface LiveDriver {
  RacingNumber?: string;
  BroadcastName?: string;
  FullName?: string;
  Tla?: string;
  TeamName?: string;
  TeamColour?: string;
  Line?: number;
}

export interface LiveStint {
  Compound?: string;
  New?: string;
  TotalLaps?: number;
  StartLaps?: number;
  LapNumber?: number;
  LapTime?: string;
}

export interface RaceControlMessage {
  Utc?: string;
  Lap?: number;
  Category?: string;
  Flag?: string;
  Scope?: string;
  Sector?: number;
  Message?: string;
}

export interface LiveSessionInfo {
  Meeting?: {
    Name?: string;
    OfficialName?: string;
    Location?: string;
    Country?: { Name?: string; Code?: string };
    Circuit?: { ShortName?: string };
  };
  Type?: string;
  Name?: string;
  StartDate?: string;
  EndDate?: string;
  GmtOffset?: string;
  SessionStatus?: string;
  ArchiveStatus?: { Status?: string };
  Path?: string;
}

export interface LiveState {
  TimingData?: { Lines?: Record<string, LiveTimingLine>; SessionPart?: number };
  DriverList?: Record<string, LiveDriver>;
  TimingAppData?: {
    Lines?: Record<string, { RacingNumber?: string; GridPos?: string; Stints?: LiveStint[] }>;
  };
  RaceControlMessages?: { Messages?: RaceControlMessage[] };
  WeatherData?: {
    AirTemp?: string;
    TrackTemp?: string;
    Humidity?: string;
    Pressure?: string;
    Rainfall?: string;
    WindSpeed?: string;
    WindDirection?: string;
  };
  TrackStatus?: { Status?: string; Message?: string };
  SessionInfo?: LiveSessionInfo;
  LapCount?: { CurrentLap?: number; TotalLaps?: number };
  SessionStatus?: { Status?: string; Started?: string };
  ExtrapolatedClock?: { Utc?: string; Remaining?: string; Extrapolating?: boolean };
  Heartbeat?: { Utc?: string };
}

export type LiveClientEvent =
  | { kind: 'connecting' }
  | { kind: 'ping' }
  | { kind: 'snapshot'; data: LiveState }
  | { kind: 'update'; topic: keyof LiveState; data: unknown; timestamp?: string | null }
  | { kind: 'rotate' }
  | { kind: 'error'; message?: string };

/**
 * Connection timing. The server-side negotiate alone may take up to 10s
 * (AbortSignal.timeout in api/live/_feed.js) before the socket even opens,
 * so the client's first deadline must comfortably exceed that. A
 * `connecting` heartbeat from the bridge proves the request reached the
 * server and negotiation is under way, so it extends the deadline — but
 * only up to a hard cap, so a stream that heartbeats forever without a
 * snapshot still resolves instead of spinning.
 */
export const LIVE_INITIAL_TIMEOUT_MS = 15000;
export const LIVE_CONNECTING_EXTENSION_MS = 10000;
export const LIVE_MAX_CONNECT_MS = 30000;
/** After a snapshot, any event (update/ping) must arrive within this window. */
export const LIVE_STALL_TIMEOUT_MS = 40000;
/** Consecutive failed attempts before the page declares the feed unavailable. */
export const LIVE_FAILURES_BEFORE_UNAVAILABLE = 3;

export interface LiveAttempt {
  startedAt: number;
  deadline: number;
}

export function startLiveAttempt(now: number): LiveAttempt {
  return { startedAt: now, deadline: now + LIVE_INITIAL_TIMEOUT_MS };
}

/**
 * A `connecting` heartbeat pushes the deadline out, capped per attempt.
 * It never shortens the existing deadline: an early heartbeat (sent before
 * negotiation even starts) must not cut the initial window.
 */
export function extendLiveAttempt(attempt: LiveAttempt, now: number): LiveAttempt {
  return {
    startedAt: attempt.startedAt,
    deadline: Math.max(
      attempt.deadline,
      Math.min(now + LIVE_CONNECTING_EXTENSION_MS, attempt.startedAt + LIVE_MAX_CONNECT_MS),
    ),
  };
}

/** Exponential backoff between attempts: 2s, 4s, 8s, 16s, then capped 30s. */
export function liveRetryDelayMs(failures: number): number {
  const exponent = Math.max(0, Math.min(failures - 1, 4));
  return Math.min(30000, 2000 * 2 ** exponent);
}

export type LiveConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'unavailable';

/**
 * The single coherent state the page presents. Exactly one of these is
 * shown at a time — never "No live session" alongside "Connecting…".
 *  - connecting:  no snapshot yet, attempts still in flight
 *  - live:        connected and the feed says the session is running
 *  - no-session:  connected, but no session is running (final timing may show)
 *  - unavailable: repeated attempts failed; retries continue in background
 */
export type LiveDisplayState = 'connecting' | 'live' | 'no-session' | 'unavailable';

export function liveDisplayState(
  connection: LiveConnectionState,
  phase: SessionPhase,
): LiveDisplayState {
  if (connection === 'unavailable') return 'unavailable';
  if (connection === 'connected') return phase === 'live' ? 'live' : 'no-session';
  return 'connecting';
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Deep-merge a feed delta into previous state. Objects merge key by key,
 * arrays merge element by element (sector/stint deltas are sparse), and
 * primitives replace. `undefined` never overwrites a known value.
 */
export function mergeDelta<T>(previous: T, delta: unknown): T {
  if (delta === undefined) return previous;
  if (Array.isArray(delta)) {
    const prevArray = Array.isArray(previous) ? previous : [];
    const merged = prevArray.slice();
    delta.forEach((item, index) => {
      merged[index] = mergeDelta(prevArray[index], item);
    });
    return merged as T;
  }
  if (isPlainObject(delta)) {
    const prevObject: Record<string, unknown> = isPlainObject(previous) ? previous : {};
    const merged: Record<string, unknown> = { ...prevObject };
    for (const [key, value] of Object.entries(delta)) {
      if (key === '_kf') continue; // feed-internal marker
      merged[key] = mergeDelta(prevObject[key], value);
    }
    return merged as T;
  }
  return delta as T;
}

/** Race-control deltas append new messages instead of replacing by index. */
function mergeRaceControl(
  previous: LiveState['RaceControlMessages'],
  delta: unknown,
): LiveState['RaceControlMessages'] {
  if (!isPlainObject(delta) || !Array.isArray(delta.Messages)) {
    return mergeDelta(previous, delta);
  }
  const existing = previous?.Messages ?? [];
  const seen = new Set(existing.map((m) => `${m.Utc ?? ''}|${m.Message ?? ''}`));
  const appended = (delta.Messages as RaceControlMessage[]).filter(
    (m) => !seen.has(`${m.Utc ?? ''}|${m.Message ?? ''}`),
  );
  return { Messages: [...existing, ...appended] };
}

/** Apply one SSE event to the state. Snapshot replaces; update merges. */
export function applyLiveEvent(state: LiveState, event: LiveClientEvent): LiveState {
  if (event.kind === 'snapshot') return mergeDelta<LiveState>({}, event.data);
  if (event.kind !== 'update') return state;
  if (event.topic === 'RaceControlMessages') {
    return { ...state, RaceControlMessages: mergeRaceControl(state.RaceControlMessages, event.data) };
  }
  return { ...state, [event.topic]: mergeDelta(state[event.topic], event.data) };
}

export type SessionPhase = 'live' | 'finished' | 'scheduled' | 'unknown';

/**
 * Whether a session is actually running. Never guess "live": only the feed's
 * own SessionStatus (Started/Aborted/Finished) plus SessionInfo decides.
 */
export function sessionPhase(state: LiveState): SessionPhase {
  const started = state.SessionStatus?.Started;
  if (started === 'Started') return 'live';
  if (started === 'Finished' || started === 'Finalised') return 'finished';
  const infoStatus = state.SessionInfo?.SessionStatus;
  if (infoStatus === 'Finalised' || infoStatus === 'Ends') return 'finished';
  if (started === 'Aborted') return 'live';
  return 'unknown';
}

export interface TimingRow {
  racingNumber: string;
  position: number | null;
  tla: string;
  name: string;
  team: string;
  teamColour: string;
  gap: string;
  interval: string;
  catching: boolean;
  lastLap: string;
  lastLapFastest: boolean;
  lastLapPersonalBest: boolean;
  bestLap: string;
  sectors: LiveSector[];
  laps: number | null;
  pitStops: number | null;
  compound: string | null;
  tyreAge: number | null;
  tyreNew: boolean;
  inPit: boolean;
  pitOut: boolean;
  retired: boolean;
  stopped: boolean;
}

function numericPosition(line: LiveTimingLine): number | null {
  const parsed = Number.parseInt(line.Position ?? '', 10);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Timing tower rows in running order. */
export function timingRows(state: LiveState): TimingRow[] {
  const lines = state.TimingData?.Lines ?? {};
  const drivers = state.DriverList ?? {};
  const appLines = state.TimingAppData?.Lines ?? {};

  const rows = Object.entries(lines).map(([key, line]) => {
    const racingNumber = line.RacingNumber ?? key;
    const driver = drivers[racingNumber] ?? drivers[key] ?? {};
    const stints = appLines[racingNumber]?.Stints ?? appLines[key]?.Stints ?? [];
    const stint = stints.length > 0 ? stints[stints.length - 1] : undefined;
    return {
      racingNumber,
      position: numericPosition(line),
      tla: driver.Tla ?? racingNumber,
      name: driver.BroadcastName ?? driver.FullName ?? racingNumber,
      team: driver.TeamName ?? '',
      teamColour: driver.TeamColour ? `#${driver.TeamColour.replace(/^#/, '')}` : '#6b7280',
      gap: line.GapToLeader ?? '',
      interval: line.IntervalToPositionAhead?.Value ?? '',
      catching: Boolean(line.IntervalToPositionAhead?.Catching),
      lastLap: line.LastLapTime?.Value ?? '',
      lastLapFastest: Boolean(line.LastLapTime?.OverallFastest),
      lastLapPersonalBest: Boolean(line.LastLapTime?.PersonalFastest),
      bestLap: line.BestLapTime?.Value ?? '',
      sectors: line.Sectors ?? [],
      laps: typeof line.NumberOfLaps === 'number' ? line.NumberOfLaps : null,
      pitStops: typeof line.NumberOfPitStops === 'number' ? line.NumberOfPitStops : null,
      compound: stint?.Compound ?? null,
      tyreAge: typeof stint?.TotalLaps === 'number' ? stint.TotalLaps : null,
      tyreNew: stint?.New === 'true',
      inPit: Boolean(line.InPit),
      pitOut: Boolean(line.PitOut),
      retired: Boolean(line.Retired),
      stopped: Boolean(line.Stopped),
      sortLine: typeof line.Line === 'number' ? line.Line : Number.MAX_SAFE_INTEGER,
    };
  });

  rows.sort((a, b) => {
    const pa = a.position ?? Number.MAX_SAFE_INTEGER;
    const pb = b.position ?? Number.MAX_SAFE_INTEGER;
    return pa - pb || a.sortLine - b.sortLine;
  });
  return rows.map(({ sortLine: _sortLine, ...row }) => row);
}

export type SectorTone = 'purple' | 'green' | 'yellow' | 'none';

/** Sector colour from the feed's fastest flags (purple = session best). */
export function sectorTone(sector: LiveSector | undefined): SectorTone {
  if (!sector || !sector.Value) return 'none';
  if (sector.OverallFastest) return 'purple';
  if (sector.PersonalFastest) return 'green';
  return 'yellow';
}

const TRACK_STATUS_LABELS: Record<string, string> = {
  '1': 'All clear',
  '2': 'Yellow flag',
  '4': 'Safety car',
  '5': 'Red flag',
  '6': 'Virtual safety car',
  '7': 'Virtual safety car ending',
};

export function trackStatusLabel(state: LiveState): string | null {
  const status = state.TrackStatus;
  if (!status) return null;
  return TRACK_STATUS_LABELS[status.Status ?? ''] ?? status.Message ?? null;
}

/**
 * Final-classification fallback from the bundled season results
 * (/data/results.json). Shown when the feed is unavailable or no session
 * is running and no feed timing exists, clearly labelled as the latest
 * completed race — never presented as live.
 */
export interface FinalClassificationRow {
  position: number | null;
  driver: string;
  code: string;
  team: string;
  status: string;
  points: number | null;
}

export interface FinalClassification {
  round: number;
  name: string;
  date: string;
  circuit: string;
  winnerTime: string | null;
  rows: FinalClassificationRow[];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return isPlainObject(value) ? value : null;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Latest race with a classification in bundled results data, or null. */
export function latestFinalClassification(data: unknown): FinalClassification | null {
  const races = asRecord(asRecord(data)?.races);
  if (!races) return null;

  let best: FinalClassification | null = null;
  for (const raceValue of Object.values(races)) {
    const race = asRecord(raceValue);
    if (!race || !Array.isArray(race.results) || race.results.length === 0) continue;
    const round = asNumber(race.round);
    if (round === null) continue;
    if (best && round <= best.round) continue;

    const rows: FinalClassificationRow[] = [];
    for (const entryValue of race.results) {
      const entry = asRecord(entryValue);
      if (!entry || !asString(entry.driver)) continue;
      rows.push({
        position: asNumber(entry.pos),
        driver: asString(entry.driver),
        code: asString(entry.code),
        team: asString(entry.team),
        status: asString(entry.status),
        points: asNumber(entry.points),
      });
    }
    if (rows.length === 0) continue;
    // Classified finishers first in position order; unclassified (DNF)
    // entries keep their bundled order after them.
    rows.sort((a, b) => {
      if (a.position === null && b.position === null) return 0;
      if (a.position === null) return 1;
      if (b.position === null) return -1;
      return a.position - b.position;
    });

    best = {
      round,
      name: asString(race.name),
      date: asString(race.date),
      circuit: asString(race.circuit),
      winnerTime: asString(race.winnerTime) || null,
      rows,
    };
  }
  return best;
}
