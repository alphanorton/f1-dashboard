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
  | { kind: 'snapshot'; data: LiveState }
  | { kind: 'update'; topic: keyof LiveState; data: unknown; timestamp?: string | null }
  | { kind: 'rotate' }
  | { kind: 'error'; message?: string };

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
