import { describe, expect, it } from 'vitest';
import {
  advanceReplayClock,
  buildJolpicaLapReplayDataset,
  buildOpenF1ReplayDataset,
  buildReplayPath,
  clampElapsedMs,
  computeReplayFrame,
  findLastAtOrBefore,
  formatLapDuration,
  formatReplayClock,
  parseLapTimeToMs,
  seekReplayProgress,
} from './sessionReplay';

describe('sessionReplay helpers', () => {
  it('builds replay deep links cleanly', () => {
    expect(buildReplayPath()).toBe('/replay');
    expect(buildReplayPath(2026, 4)).toBe('/replay?round=4');
    expect(buildReplayPath(2025, 12, 'Qualifying')).toBe('/replay?season=2025&round=12&session=Qualifying');
  });

  it('clamps, advances, seeks, and formats the replay clock accurately', () => {
    expect(clampElapsedMs(-500, 10_000)).toBe(0);
    expect(clampElapsedMs(15_000, 10_000)).toBe(10_000);
    expect(clampElapsedMs(4_000, 10_000)).toBe(4_000);

    expect(advanceReplayClock(1_000, 500, 1, 10_000)).toEqual({ elapsedMs: 1_500, ended: false });
    expect(advanceReplayClock(1_000, 500, 10, 10_000)).toEqual({ elapsedMs: 6_000, ended: false });
    expect(advanceReplayClock(8_000, 500, 30, 10_000)).toEqual({ elapsedMs: 10_000, ended: true });

    expect(seekReplayProgress(-0.5, 60_000)).toBe(0);
    expect(seekReplayProgress(0.25, 60_000)).toBe(15_000);
    expect(seekReplayProgress(1.5, 60_000)).toBe(60_000);

    expect(formatReplayClock(0)).toBe('00:00');
    expect(formatReplayClock(65_000)).toBe('01:05');
    expect(formatReplayClock(3_723_000)).toBe('1:02:03');
  });

  it('parses and formats lap durations', () => {
    expect(parseLapTimeToMs('1:32.456')).toBe(92_456);
    expect(parseLapTimeToMs('29.100')).toBe(29_100);
    expect(parseLapTimeToMs('invalid')).toBeNull();
    expect(formatLapDuration(92.456)).toBe('1:32.456');
    expect(formatLapDuration(null)).toBe('');
  });

  it('binary-searches the latest sample at or before target time', () => {
    const items = [
      { t: 100, v: 'a' },
      { t: 200, v: 'b' },
      { t: 500, v: 'c' },
    ];
    expect(findLastAtOrBefore(items, 50, (x) => x.t)).toBeNull();
    expect(findLastAtOrBefore(items, 100, (x) => x.t)?.v).toBe('a');
    expect(findLastAtOrBefore(items, 350, (x) => x.t)?.v).toBe('b');
    expect(findLastAtOrBefore(items, 999, (x) => x.t)?.v).toBe('c');
  });

  it('normalizes OpenF1 timestamped feeds and evaluates state at any time', () => {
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
        { driver_number: 4, date: '2026-03-08T04:02:00Z', position: 1 },
        { driver_number: 1, date: '2026-03-08T04:02:00Z', position: 2 },
      ],
      intervals: [
        { driver_number: 1, date: '2026-03-08T04:00:30Z', gap_to_leader: 0, interval: 0 },
        { driver_number: 4, date: '2026-03-08T04:00:30Z', gap_to_leader: 1.25, interval: 1.25 },
      ],
      laps: [
        {
          driver_number: 1,
          lap_number: 1,
          date_start: '2026-03-08T04:00:00Z',
          lap_duration: 85.5,
          duration_sector_1: 28.1,
          duration_sector_2: 30.2,
          duration_sector_3: 27.2,
        },
        {
          driver_number: 4,
          lap_number: 2,
          date_start: '2026-03-08T04:01:20Z',
          lap_duration: 84.0,
          duration_sector_1: 27.5,
          duration_sector_2: 29.8,
          duration_sector_3: 26.7,
        },
      ],
      stints: [
        { driver_number: 1, stint_number: 1, lap_start: 1, lap_end: 20, compound: 'MEDIUM', tyre_age_at_start: 0 },
        { driver_number: 4, stint_number: 1, lap_start: 1, lap_end: 18, compound: 'SOFT', tyre_age_at_start: 2 },
      ],
      raceControl: [
        { date: '2026-03-08T04:00:10Z', lap_number: 1, flag: 'GREEN', message: 'GREEN LIGHT' },
        { date: '2026-03-08T04:01:50Z', lap_number: 2, flag: 'YELLOW', message: 'YELLOW IN SECTOR 2' },
      ],
      weather: [
        { date: '2026-03-08T04:00:00Z', air_temperature: 22.5, track_temperature: 34.0, humidity: 50, wind_speed: 2.1, rainfall: 0 },
      ],
    });

    expect(dataset).not.toBeNull();
    expect(dataset?.granularity).toBe('timestamped');
    expect(dataset?.capabilities.hasSectors).toBe(true);
    expect(dataset?.capabilities.hasTyres).toBe(true);
    expect(dataset?.capabilities.hasRaceControl).toBe(true);
    expect(dataset?.capabilities.hasWeather).toBe(true);

    // At 90s elapsed (after VER lap 1 finishes, before position swap at 120s)
    const frameEarly = computeReplayFrame(dataset!, 90_000);
    expect(frameEarly.rows[0].code).toBe('VER');
    expect(frameEarly.rows[0].compound).toBe('MEDIUM');
    expect(frameEarly.rows[0].stintAge).toBe(0);
    expect(frameEarly.rows[0].lastLap).toBe('1:25.500');
    expect(frameEarly.rows[1].gap).toBe('+1.250');
    expect(frameEarly.raceControl).toHaveLength(1);
    expect(frameEarly.trackFlag).toBe('GREEN');
    expect(frameEarly.weather?.airTemp).toBe(22.5);

    // At 180s elapsed (after NOR overtakes and completes lap 2)
    const frameLate = computeReplayFrame(dataset!, 180_000);
    expect(frameLate.rows[0].code).toBe('NOR');
    expect(frameLate.rows[0].compound).toBe('SOFT');
    expect(frameLate.rows[0].stintAge).toBe(3); // age 2 at lap 1 + (2 - 1) = 3
    expect(frameLate.trackFlag).toBe('YELLOW');
    expect(frameLate.raceControl).toHaveLength(2);
  });

  it('builds honest Jolpica lap-by-lap fallback dataset with derived gaps', () => {
    const dataset = buildJolpicaLapReplayDataset({
      season: 2022,
      round: 1,
      raceName: 'Bahrain Grand Prix',
      laps: [
        {
          number: '1',
          Timings: [
            { driverId: 'leclerc', position: '1', time: '1:38.000' },
            { driverId: 'verstappen', position: '2', time: '1:39.200' },
          ],
        },
        {
          number: '2',
          Timings: [
            { driverId: 'leclerc', position: '1', time: '1:35.000' },
            { driverId: 'verstappen', position: '2', time: '1:35.500' },
          ],
        },
      ],
      pitStops: [{ driverId: 'verstappen', lap: '2' }],
      results: [
        { pos: 1, driver: 'Charles Leclerc', code: 'LEC', team: 'Ferrari', points: 25, status: 'Finished' },
        { pos: 2, driver: 'Max Verstappen', code: 'VER', team: 'Red Bull Racing', points: 18, status: 'Finished' },
      ],
    });

    expect(dataset).not.toBeNull();
    expect(dataset?.granularity).toBe('lap-by-lap');
    expect(dataset?.capabilities.hasSectors).toBe(false);
    expect(dataset?.capabilities.hasTyres).toBe(false);
    expect(dataset?.capabilities.hasRaceControl).toBe(false);
    expect(dataset?.capabilities.hasWeather).toBe(false);
    expect(dataset?.capabilities.hasPitStops).toBe(true);

    const endFrame = computeReplayFrame(dataset!, dataset!.durationMs);
    expect(endFrame.currentLap).toBe(2);
    expect(endFrame.rows[0].code).toBe('LEC');
    expect(endFrame.rows[0].gap).toBe('LEADER');
    expect(endFrame.rows[1].code).toBe('VER');
    expect(endFrame.rows[1].gap).toBe('+1.700');
    expect(endFrame.rows[1].pitStops).toBe(1);
    expect(endFrame.raceControl).toEqual([]);
  });
});
