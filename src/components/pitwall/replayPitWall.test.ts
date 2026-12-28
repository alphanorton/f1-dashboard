import { describe, expect, it } from 'vitest';
import {
  buildOpenF1ReplayDataset,
  computeReplayFrame,
} from '@/lib/sessionReplay';
import {
  computeCircleOfDoom,
  computeReplayRowTones,
  computeReplaySessionBest,
  extractReplayEvents,
  findNextReplayEvent,
  parseGapSeconds,
} from './replayPitWall';

describe('replayPitWall helpers', () => {
  it('extracts race control flag/SC and pit stop events in chronological order and finds next event', () => {
    const dataset = buildOpenF1ReplayDataset({
      season: 2026,
      round: 1,
      raceName: 'Australian Grand Prix',
      sessionName: 'Race',
      drivers: [
        { driver_number: 1, name_acronym: 'VER', full_name: 'Max Verstappen', team_name: 'Red Bull Racing', team_colour: '3671C6' },
      ],
      positions: [
        { driver_number: 1, date: '2026-03-08T04:00:00Z', position: 1 },
      ],
      laps: [
        { driver_number: 1, lap_number: 1, date_start: '2026-03-08T04:00:00Z', lap_duration: 85.0 },
        { driver_number: 1, lap_number: 18, date_start: '2026-03-08T04:25:00Z', lap_duration: 105.0, is_pit_out_lap: false },
      ],
      stints: [
        { driver_number: 1, stint_number: 1, lap_start: 1, lap_end: 18, compound: 'MEDIUM', tyre_age_at_start: 0 },
        { driver_number: 1, stint_number: 2, lap_start: 19, lap_end: 58, compound: 'HARD', tyre_age_at_start: 0 },
      ],
      raceControl: [
        { date: '2026-03-08T04:10:00Z', lap_number: 7, category: 'SafetyCar', flag: 'YELLOW', message: 'SAFETY CAR DEPLOYED' },
      ],
      weather: [],
    });

    const events = extractReplayEvents(dataset);
    expect(events).toHaveLength(2);
    expect(events[0].kind).toBe('safety-car');
    expect(events[1].kind).toBe('pit');
    expect(events[1].label).toContain('PIT: VER');

    const first = findNextReplayEvent(events, 0);
    expect(first?.id).toBe(events[0].id);

    const second = findNextReplayEvent(events, events[0].elapsedMs);
    expect(second?.id).toBe(events[1].id);

    expect(findNextReplayEvent(events, events[1].elapsedMs)).toBeNull();
  });

  it('computes purple/green/yellow sector, best-lap tones, and session-best benchmarks strictly from recorded laps', () => {
    const dataset = buildOpenF1ReplayDataset({
      season: 2026,
      round: 1,
      raceName: 'Australian Grand Prix',
      sessionName: 'Race',
      drivers: [
        { driver_number: 1, name_acronym: 'VER', full_name: 'Max Verstappen', team_name: 'Red Bull Racing', team_colour: '3671C6' },
        { driver_number: 4, name_acronym: 'NOR', full_name: 'Lando Norris', team_name: 'McLaren', team_colour: 'FF8000' },
      ],
      positions: [
        { driver_number: 1, date: '2026-03-08T04:00:00Z', position: 1 },
        { driver_number: 4, date: '2026-03-08T04:00:00Z', position: 2 },
      ],
      laps: [
        { driver_number: 1, lap_number: 1, date_start: '2026-03-08T04:00:00Z', lap_duration: 85.0, duration_sector_1: 27.0, duration_sector_2: 30.0, duration_sector_3: 28.0 },
        { driver_number: 4, lap_number: 1, date_start: '2026-03-08T04:00:01Z', lap_duration: 86.0, duration_sector_1: 27.5, duration_sector_2: 29.8, duration_sector_3: 28.7 },
        { driver_number: 4, lap_number: 2, date_start: '2026-03-08T04:02:00Z', lap_duration: 85.5, duration_sector_1: 27.2, duration_sector_2: 30.1, duration_sector_3: 28.2 },
      ],
      stints: [],
      raceControl: [],
      weather: [],
    });

    const frame = computeReplayFrame(dataset, dataset.durationMs);
    const tones = computeReplayRowTones(dataset, frame.currentTimeMs, frame.rows);
    const summary = computeReplaySessionBest(dataset, frame.currentTimeMs);

    const verKey = dataset.drivers[0].meta.key;
    const norKey = dataset.drivers[1].meta.key;
    expect(tones[verKey].s1).toBe('purple');
    expect(tones[verKey].lastLap).toBe('purple');
    expect(tones[verKey].bestLap).toBe('purple');
    expect(tones[norKey].bestLap).toBe('none');
    expect(tones[norKey].s1).toBe('green'); // NOR lap 2 S1 (27.2) faster than NOR lap 1 (27.5), slower than VER (27.0)
    expect(tones[norKey].s2).toBe('yellow'); // NOR lap 2 S2 (30.1) slower than NOR lap 1 (29.8)

    expect(summary.s1).toEqual({ valueLabel: '27.000', driverCode: 'VER', lap: 1 });
    expect(summary.s2).toEqual({ valueLabel: '29.800', driverCode: 'NOR', lap: 1 });
    expect(summary.bestLap).toEqual({ valueLabel: '1:25.000', driverCode: 'VER', lap: 1 });
  });

  it('parses numeric gaps, computes Circle of Doom angles, and tracks missing/lapped drivers in unplotted', () => {
    expect(parseGapSeconds('LEADER')).toBe(0);
    expect(parseGapSeconds('+4.500s')).toBe(4.5);
    expect(parseGapSeconds('+1 LAP')).toBeNull();
    expect(parseGapSeconds('—')).toBeNull();

    const wheel = computeCircleOfDoom([
      { key: 'a', code: 'VER', name: 'Max', team: 'RBR', teamColor: '#3671C6', position: 1, gap: 'LEADER', interval: '', lastLap: '1:20.000', bestLap: '1:20.000', s1: '', s2: '', s3: '', compound: null, stintAge: null, pitStops: 0, lap: 5, inPit: false },
      { key: 'b', code: 'NOR', name: 'Lando', team: 'MCL', teamColor: '#FF8000', position: 2, gap: '+40.000s', interval: '+40.000s', lastLap: '1:21.000', bestLap: '1:21.000', s1: '', s2: '', s3: '', compound: null, stintAge: null, pitStops: 0, lap: 5, inPit: false },
      { key: 'c', code: 'HAM', name: 'Lewis', team: 'FER', teamColor: '#E80020', position: 3, gap: '', interval: '', lastLap: '1:22.000', bestLap: '1:21.500', s1: '', s2: '', s3: '', compound: null, stintAge: null, pitStops: 0, lap: 5, inPit: false },
      { key: 'd', code: 'ALB', name: 'Alex', team: 'WIL', teamColor: '#64C4FF', position: 4, gap: '+1 LAP', interval: '', lastLap: '1:24.000', bestLap: '1:22.000', s1: '', s2: '', s3: '', compound: null, stintAge: null, pitStops: 0, lap: 4, inPit: false },
    ]);

    expect(wheel.ready).toBe(true);
    expect(wheel.refLapSec).toBe(80);
    expect(wheel.drivers).toHaveLength(2);
    expect(wheel.drivers[0].angleDeg).toBe(0);
    expect(wheel.drivers[1].angleDeg).toBeCloseTo(180);
    expect(wheel.drivers[1].lapped).toBe(false);
    expect(wheel.unplotted).toEqual([
      { key: 'c', code: 'HAM', position: 3, teamColor: '#E80020', reasonLabel: 'No gap data' },
      { key: 'd', code: 'ALB', position: 4, teamColor: '#64C4FF', reasonLabel: '+1 LAP' },
    ]);
  });
});
