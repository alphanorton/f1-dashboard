import {
  formatReplayClock,
  parseLapTimeToMs,
  type ReplayDataset,
  type ReplayTimingRow,
} from '@/lib/sessionReplay';
import {
  classifyRaceControlMessage,
  type PitWallSectorTone,
} from './pitWallPrimitives';

export type ReplayEventKind = 'pit' | 'safety-car' | 'red-flag' | 'yellow-flag' | 'flag';

export interface ReplayTimelineEvent {
  id: string;
  timeMs: number;
  elapsedMs: number;
  progress01: number;
  kind: ReplayEventKind;
  lap: number | null;
  label: string;
}

/**
 * Extracts real, chronological timeline markers (pit stops, safety cars, flags)
 * strictly from the loaded ReplayDataset without inventing any events.
 */
export function extractReplayEvents(dataset: ReplayDataset): ReplayTimelineEvent[] {
  const events: ReplayTimelineEvent[] = [];
  const duration = Math.max(1, dataset.durationMs);

  // 1. Race-control flags / safety car events (OpenF1)
  for (let i = 0; i < dataset.raceControl.length; i += 1) {
    const msg = dataset.raceControl[i];
    const severity = classifyRaceControlMessage(msg);
    if (severity === 'info') continue;
    const elapsedMs = Math.max(0, Math.min(duration, msg.timeMs - dataset.startTimeMs));
    let kind: ReplayEventKind = 'flag';
    if (severity === 'red') kind = 'red-flag';
    else if (severity === 'sc') kind = 'safety-car';
    else if (severity === 'yellow') kind = 'yellow-flag';

    events.push({
      id: `rc-${msg.timeMs}-${i}`,
      timeMs: msg.timeMs,
      elapsedMs,
      progress01: elapsedMs / duration,
      kind,
      lap: msg.lap,
      label: `${msg.lap != null ? `L${msg.lap} · ` : ''}${msg.flag ? `${msg.flag}: ` : ''}${msg.message}`,
    });
  }

  // 2. Pit stop events (matched to the driver's real lap timestamp)
  for (const driver of dataset.drivers) {
    for (const pitLap of driver.pitLaps) {
      const lapSample = driver.laps.find((l) => l.lapNumber === pitLap)
        ?? driver.laps.find((l) => l.lapNumber === pitLap + 1);
      if (!lapSample) continue;
      const elapsedMs = Math.max(0, Math.min(duration, lapSample.timeMs - dataset.startTimeMs));
      events.push({
        id: `pit-${driver.meta.key}-${pitLap}`,
        timeMs: lapSample.timeMs,
        elapsedMs,
        progress01: elapsedMs / duration,
        kind: 'pit',
        lap: pitLap,
        label: `L${pitLap} · PIT: ${driver.meta.code} (${formatReplayClock(elapsedMs)})`,
      });
    }
  }

  return events.sort((a, b) => a.elapsedMs - b.elapsedMs || a.id.localeCompare(b.id));
}

export function findNextReplayEvent(
  events: ReplayTimelineEvent[],
  currentElapsedMs: number,
): ReplayTimelineEvent | null {
  const threshold = currentElapsedMs + 250;
  return events.find((e) => e.elapsedMs > threshold) ?? null;
}

export interface ReplayRowTones {
  s1: PitWallSectorTone;
  s2: PitWallSectorTone;
  s3: PitWallSectorTone;
  lastLap: PitWallSectorTone;
  bestLap: PitWallSectorTone;
}

export interface ReplaySessionBestEntry {
  valueLabel: string;
  driverCode: string;
  lap: number;
}

export interface ReplaySessionBestSummary {
  bestLap: ReplaySessionBestEntry | null;
  s1: ReplaySessionBestEntry | null;
  s2: ReplaySessionBestEntry | null;
  s3: ReplaySessionBestEntry | null;
}

function parseSectorSec(raw: string): number | null {
  if (!raw) return null;
  const val = Number.parseFloat(raw);
  return Number.isFinite(val) && val > 0 ? val : null;
}

/**
 * Computes fixed-meaning sector & lap tones (purple = session best so far,
 * green = driver personal best so far, yellow = slower) strictly from existing
 * laps up to `currentTimeMs`.
 */
export function computeReplayRowTones(
  dataset: ReplayDataset,
  currentTimeMs: number,
  rows: ReplayTimingRow[],
): Record<string, ReplayRowTones> {
  let sessionBestLapMs = Infinity;
  let sessionBestS1 = Infinity;
  let sessionBestS2 = Infinity;
  let sessionBestS3 = Infinity;

  const personalBest = new Map<
    string,
    { lapMs: number; s1: number; s2: number; s3: number }
  >();

  for (const driver of dataset.drivers) {
    let pbLap = Infinity;
    let pbS1 = Infinity;
    let pbS2 = Infinity;
    let pbS3 = Infinity;

    for (const lap of driver.laps) {
      if (lap.timeMs > currentTimeMs) break;
      const lapMs = lap.durationSec != null && lap.durationSec > 0
        ? Math.round(lap.durationSec * 1000)
        : parseLapTimeToMs(lap.durationLabel);
      if (lapMs != null && lapMs > 0) {
        if (lapMs < pbLap) pbLap = lapMs;
        if (lapMs < sessionBestLapMs) sessionBestLapMs = lapMs;
      }
      const s1 = parseSectorSec(lap.s1);
      const s2 = parseSectorSec(lap.s2);
      const s3 = parseSectorSec(lap.s3);
      if (s1 != null) {
        if (s1 < pbS1) pbS1 = s1;
        if (s1 < sessionBestS1) sessionBestS1 = s1;
      }
      if (s2 != null) {
        if (s2 < pbS2) pbS2 = s2;
        if (s2 < sessionBestS2) sessionBestS2 = s2;
      }
      if (s3 != null) {
        if (s3 < pbS3) pbS3 = s3;
        if (s3 < sessionBestS3) sessionBestS3 = s3;
      }
    }

    personalBest.set(driver.meta.key, {
      lapMs: pbLap,
      s1: pbS1,
      s2: pbS2,
      s3: pbS3,
    });
  }

  const out: Record<string, ReplayRowTones> = {};
  const eps = 0.002;

  for (const row of rows) {
    const pb = personalBest.get(row.key);
    const s1Val = parseSectorSec(row.s1);
    const s2Val = parseSectorSec(row.s2);
    const s3Val = parseSectorSec(row.s3);
    const lapMs = parseLapTimeToMs(row.lastLap);
    const bestLapMs = parseLapTimeToMs(row.bestLap);

    const toneFor = (val: number | null, sessionBest: number, driverBest: number | undefined): PitWallSectorTone => {
      if (val == null) return 'none';
      if (Number.isFinite(sessionBest) && val <= sessionBest + eps) return 'purple';
      if (driverBest != null && Number.isFinite(driverBest) && val <= driverBest + eps) return 'green';
      return 'yellow';
    };

    const lapTone = ((): PitWallSectorTone => {
      if (lapMs == null) return 'none';
      if (Number.isFinite(sessionBestLapMs) && lapMs <= sessionBestLapMs + 2) return 'purple';
      if (pb && Number.isFinite(pb.lapMs) && lapMs <= pb.lapMs + 2) return 'green';
      return 'yellow';
    })();

    const bestLapTone: PitWallSectorTone =
      bestLapMs != null && Number.isFinite(sessionBestLapMs) && bestLapMs <= sessionBestLapMs + 2
        ? 'purple'
        : 'none';

    out[row.key] = {
      s1: toneFor(s1Val, sessionBestS1, pb?.s1),
      s2: toneFor(s2Val, sessionBestS2, pb?.s2),
      s3: toneFor(s3Val, sessionBestS3, pb?.s3),
      lastLap: lapTone,
      bestLap: bestLapTone,
    };
  }

  return out;
}

/**
 * Returns the overall purple session-best lap and S1/S2/S3 benchmarks achieved up to `currentTimeMs`.
 */
export function computeReplaySessionBest(
  dataset: ReplayDataset,
  currentTimeMs: number,
): ReplaySessionBestSummary {
  let bestLapMs = Infinity;
  let bestLap: ReplaySessionBestEntry | null = null;
  let bestS1 = Infinity;
  let s1Entry: ReplaySessionBestEntry | null = null;
  let bestS2 = Infinity;
  let s2Entry: ReplaySessionBestEntry | null = null;
  let bestS3 = Infinity;
  let s3Entry: ReplaySessionBestEntry | null = null;

  for (const driver of dataset.drivers) {
    for (const lap of driver.laps) {
      if (lap.timeMs > currentTimeMs) break;
      const lapMs = lap.durationSec != null && lap.durationSec > 0
        ? Math.round(lap.durationSec * 1000)
        : parseLapTimeToMs(lap.durationLabel);
      if (lapMs != null && lapMs > 0 && lapMs < bestLapMs) {
        bestLapMs = lapMs;
        bestLap = {
          valueLabel: lap.durationLabel || `${(lapMs / 1000).toFixed(3)}`,
          driverCode: driver.meta.code,
          lap: lap.lapNumber,
        };
      }
      const s1 = parseSectorSec(lap.s1);
      if (s1 != null && s1 < bestS1) {
        bestS1 = s1;
        s1Entry = { valueLabel: lap.s1, driverCode: driver.meta.code, lap: lap.lapNumber };
      }
      const s2 = parseSectorSec(lap.s2);
      if (s2 != null && s2 < bestS2) {
        bestS2 = s2;
        s2Entry = { valueLabel: lap.s2, driverCode: driver.meta.code, lap: lap.lapNumber };
      }
      const s3 = parseSectorSec(lap.s3);
      if (s3 != null && s3 < bestS3) {
        bestS3 = s3;
        s3Entry = { valueLabel: lap.s3, driverCode: driver.meta.code, lap: lap.lapNumber };
      }
    }
  }

  return { bestLap, s1: s1Entry, s2: s2Entry, s3: s3Entry };
}

export interface CircleOfDoomDriver {
  key: string;
  code: string;
  position: number | null;
  teamColor: string;
  gapSec: number;
  gapLabel: string;
  angleDeg: number;
  lapped: boolean;
}

export interface CircleOfDoomUnplottedDriver {
  key: string;
  code: string;
  position: number | null;
  teamColor: string;
  reasonLabel: string;
}

export function parseGapSeconds(raw: string): number | null {
  if (!raw) return null;
  const trimmed = raw.trim().toUpperCase();
  if (trimmed === 'LEADER' || trimmed === '0' || trimmed === '0.000') return 0;
  if (trimmed.includes('LAP')) return null;
  const val = Number.parseFloat(trimmed.replace(/^\+/, '').replace(/s$/i, ''));
  return Number.isFinite(val) && val >= 0 ? val : null;
}

/**
 * Builds Circle of Doom gap-wheel coordinates strictly from real timing gaps
 * and the leader's real recorded lap duration (best or last lap).
 * Drivers without a numeric gap (e.g. missing interval or lapped) are kept
 * accounted for in `unplotted` instead of being silently dropped.
 */
export function computeCircleOfDoom(rows: ReplayTimingRow[]): {
  ready: boolean;
  refLapSec: number | null;
  drivers: CircleOfDoomDriver[];
  unplotted: CircleOfDoomUnplottedDriver[];
} {
  if (rows.length === 0) {
    return { ready: false, refLapSec: null, drivers: [], unplotted: [] };
  }

  const leader = rows[0];
  const leaderLapMs = parseLapTimeToMs(leader.bestLap) ?? parseLapTimeToMs(leader.lastLap);
  if (leaderLapMs == null || leaderLapMs <= 0) {
    return { ready: false, refLapSec: null, drivers: [], unplotted: [] };
  }

  const refLapSec = leaderLapMs / 1000;
  const drivers: CircleOfDoomDriver[] = [];
  const unplotted: CircleOfDoomUnplottedDriver[] = [];

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    const parsedGap = i === 0 ? 0 : parseGapSeconds(row.gap);
    if (parsedGap == null) {
      const trimmedGap = row.gap.trim();
      const reasonLabel = trimmedGap.toUpperCase().includes('LAP')
        ? trimmedGap
        : 'No gap data';
      unplotted.push({
        key: row.key,
        code: row.code,
        position: row.position,
        teamColor: row.teamColor,
        reasonLabel,
      });
      continue;
    }
    const wrappedSec = parsedGap % refLapSec;
    const angleDeg = (wrappedSec / refLapSec) * 360;
    drivers.push({
      key: row.key,
      code: row.code,
      position: row.position,
      teamColor: row.teamColor,
      gapSec: parsedGap,
      gapLabel: i === 0 ? 'LEADER' : `+${parsedGap.toFixed(2)}s`,
      angleDeg,
      lapped: parsedGap >= refLapSec,
    });
  }

  return {
    ready: drivers.length > 0,
    refLapSec,
    drivers,
    unplotted,
  };
}
