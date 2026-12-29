import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  advanceReplayClock,
  buildJolpicaLapReplayDataset,
  buildOpenF1ReplayDataset,
  buildReplayPath,
  clampElapsedMs,
  computeReplayFrame,
  deriveLapOrderSamples,
  findLastAtOrBefore,
  formatLapDuration,
  formatReplayClock,
  loadSessionReplayDataset,
  mergeJolpicaLapPages,
  parseLapTimeToMs,
  seekReplayProgress,
} from './sessionReplay';
import type { GrandPrixRace } from '@/models/grandPrix';

const mockFetchOpenF1 = vi.fn();
const mockFetchJolpica = vi.fn();
const mockLoadSnapshotIndex = vi.fn();
const mockLoadSnapshotMeeting = vi.fn();

vi.mock('@/lib/openf1Client', () => ({
  fetchOpenF1: (...args: unknown[]) => mockFetchOpenF1(...args),
}));
vi.mock('@/lib/jolpicaClient', () => ({
  fetchJolpicaJson: (...args: unknown[]) => mockFetchJolpica(...args),
}));
vi.mock('@/lib/openf1Snapshots', async () => {
  const actual = await vi.importActual<typeof import('@/lib/openf1Snapshots')>('@/lib/openf1Snapshots');
  return {
    ...actual,
    loadOpenF1SnapshotIndex: (...args: unknown[]) => mockLoadSnapshotIndex(...args),
    loadOpenF1SnapshotMeeting: (...args: unknown[]) => mockLoadSnapshotMeeting(...args),
  };
});

const abuDhabi2026: GrandPrixRace = {
  round: 25,
  name: 'Abu Dhabi Grand Prix',
  circuit: 'Yas Marina Circuit',
  locality: 'Yas Island',
  country: 'UAE',
  flag: '',
  date: '2026-12-06',
  weekendDates: 'Dec 4–6',
  isSprint: false,
  status: 'completed',
};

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

describe('sessionReplay loader tiers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLoadSnapshotIndex.mockResolvedValue(null);
    mockLoadSnapshotMeeting.mockResolvedValue(null);
    mockFetchOpenF1.mockRejectedValue(new Error('OpenF1 rate limit reached. Please retry in a moment.'));
    mockFetchJolpica.mockResolvedValue({
      MRData: { total: '0', RaceTable: { Races: [] } },
    });
  });

  it('derives lap-resolution positions and gaps from lap-completion order', () => {
    const { positions, intervals } = deriveLapOrderSamples([
      { driver_number: 1, lap_number: 1, date_start: '2026-12-06T13:00:00Z', lap_duration: 90 },
      { driver_number: 4, lap_number: 1, date_start: '2026-12-06T13:00:01Z', lap_duration: 91 },
      { driver_number: 4, lap_number: 2, date_start: '2026-12-06T13:01:32Z', lap_duration: 88 },
      { driver_number: 1, lap_number: 2, date_start: '2026-12-06T13:01:30Z', lap_duration: 92 },
      { driver_number: 1, lap_number: 3, date_start: null, lap_duration: null },
    ]);
    expect(positions).toHaveLength(4);
    const lap2 = positions.slice(2).sort((a, b) => a.position - b.position);
    expect(lap2.map((p) => p.driver_number)).toEqual([4, 1]); // NOR completes lap 2 first
    const norLap2 = intervals.find((i) => i.driver_number === 4 && i.gap_to_leader === 0);
    expect(norLap2).toBeTruthy();
  });

  it('merges Jolpica lap pages split mid-lap without duplicating drivers', () => {
    const merged = mergeJolpicaLapPages([
      [{ number: '1', Timings: [{ driverId: 'a', position: '1', time: '1:30.000' }] }],
      [
        {
          number: '1',
          Timings: [
            { driverId: 'a', position: '1', time: '1:30.000' },
            { driverId: 'b', position: '2', time: '1:31.000' },
          ],
        },
        { number: '2', Timings: [{ driverId: 'a', position: '1', time: '1:29.000' }] },
      ],
    ]);
    expect(merged).toHaveLength(2);
    expect(merged[0].Timings?.map((t) => t.driverId)).toEqual(['a', 'b']);
  });

  it('loads from the bundled snapshot even when every OpenF1 enrichment feed fails', async () => {
    const lapsBaseMs = Date.parse('2026-12-06T13:00:00Z');
    mockLoadSnapshotIndex.mockResolvedValue({
      snapshotVersion: 1,
      season: 2026,
      meetings: [
        {
          meeting_key: 1302,
          meeting_name: 'Abu Dhabi Grand Prix',
          meeting_official_name: null,
          location: 'Yas Marina',
          country_name: 'UAE',
          country_code: 'UAE',
          circuit_short_name: 'Yas Marina',
          date_start: '2026-12-04T09:30:00Z',
          date_end: null,
          is_cancelled: false,
          sessions: [
            {
              session_key: 11436,
              meeting_key: 1302,
              session_name: 'Race',
              session_type: 'Race',
              date_start: '2026-12-06T13:00:00Z',
              date_end: null,
              is_cancelled: false,
              bundled: { drivers: true, stints: true, classification: true, laps: true, raceControl: true, telemetryPresets: [] },
            },
          ],
        },
      ],
    });
    mockLoadSnapshotMeeting.mockResolvedValue({
      snapshotVersion: 1,
      season: 2026,
      meeting_key: 1302,
      sessions: {
        '11436': {
          drivers: [
            [1, 'VER', 'M VERSTAPPEN', 'Max Verstappen', 'Max', 'Verstappen', 'Red Bull Racing', '3671C6', 'NED'],
            [4, 'NOR', 'L NORRIS', 'Lando Norris', 'Lando', 'Norris', 'McLaren', 'FF8000', 'GBR'],
          ],
          // LapTuple: [driver, lap, durationMs, s1Ms, s2Ms, s3Ms, pitOut, startOffsetMs]
          laps: [
            [1, 1, 90_000, 30_000, 30_000, 30_000, 0, 0],
            [4, 1, 92_000, 30_500, 30_500, 31_000, 0, 1_000],
            [1, 2, 89_000, 29_500, 29_500, 30_000, 0, 90_000],
            [4, 2, 89_500, 29_800, 29_800, 29_900, 0, 93_000],
          ],
          lapsBaseMs,
          stints: [[1, 1, 1, 2, 'MEDIUM', 0], [4, 1, 1, 2, 'SOFT', 0]],
          raceControl: [[1, 'Flag', 'GREEN', 'GREEN LIGHT']],
          raceControlAvailable: true,
        },
      },
    });

    const dataset = await loadSessionReplayDataset({
      season: 2026,
      race: abuDhabi2026,
      allRaces: [abuDhabi2026],
      sessionType: 'Race',
    });

    expect(dataset).not.toBeNull();
    expect(dataset?.sourceLabel).toBe('Bundled OpenF1 snapshot');
    expect(dataset?.note).toMatch(/derived from lap-completion order/i);
    expect(dataset?.capabilities.hasSectors).toBe(true);
    expect(dataset?.capabilities.hasTyres).toBe(true);
    // Enrichment was attempted against the snapshot session_key, no meetings lookup.
    const requested = mockFetchOpenF1.mock.calls.map((c) => String(c[0]));
    expect(requested).toContain('/position?session_key=11436');
    expect(requested.some((p) => p.startsWith('/meetings'))).toBe(false);
    expect(mockFetchJolpica).not.toHaveBeenCalled();

    const endFrame = computeReplayFrame(dataset!, dataset!.durationMs);
    expect(endFrame.rows[0].code).toBe('VER');
    expect(endFrame.rows[0].position).toBe(1);
    expect(endFrame.rows[1].gap).toMatch(/^\+\d/);
    expect(endFrame.raceControl.map((m) => m.message)).toContain('GREEN LIGHT');
  });

  it('surfaces the OpenF1 error instead of a silent empty result when no tier has data', async () => {
    await expect(
      loadSessionReplayDataset({
        season: 2026,
        race: abuDhabi2026,
        allRaces: [abuDhabi2026],
        sessionType: 'Race',
      }),
    ).rejects.toThrow(/rate limit/i);
  });

  it('paginates Jolpica laps (limit is capped at 100 timings per page)', async () => {
    const bahrain2022: GrandPrixRace = {
      ...abuDhabi2026,
      round: 1,
      name: 'Bahrain Grand Prix',
      locality: 'Sakhir',
      date: '2022-03-20',
    };
    const page = (offset: number) => {
      // 150 timings total: lap 1 (2 drivers) split across the page boundary.
      if (offset === 0) {
        return {
          MRData: {
            total: '150',
            RaceTable: {
              Races: [
                {
                  Laps: [
                    { number: '1', Timings: [{ driverId: 'leclerc', position: '1', time: '1:38.000' }] },
                  ],
                },
              ],
            },
          },
        };
      }
      return {
        MRData: {
          total: '150',
          RaceTable: {
            Races: [
              {
                Laps: [
                  {
                    number: '1',
                    Timings: [{ driverId: 'verstappen', position: '2', time: '1:39.000' }],
                  },
                  {
                    number: '2',
                    Timings: [
                      { driverId: 'leclerc', position: '1', time: '1:35.000' },
                      { driverId: 'verstappen', position: '2', time: '1:35.500' },
                    ],
                  },
                ],
              },
            ],
          },
        },
      };
    };
    mockFetchJolpica.mockImplementation((path: string) => {
      if (path.includes('pitstops')) {
        return Promise.resolve({ MRData: { RaceTable: { Races: [{ PitStops: [] }] } } });
      }
      const offset = Number.parseInt(new URLSearchParams(path.split('?')[1]).get('offset') ?? '0', 10);
      // Emulate the real API returning an empty page once exhausted.
      if (offset >= 200) {
        return Promise.resolve({ MRData: { total: '150', RaceTable: { Races: [{ Laps: [] }] } } });
      }
      return Promise.resolve(page(offset));
    });

    const dataset = await loadSessionReplayDataset({
      season: 2022,
      race: bahrain2022,
      allRaces: [bahrain2022],
      sessionType: 'Race',
    });

    const lapPaths = mockFetchJolpica.mock.calls.map((c) => String(c[0])).filter((p) => p.includes('laps.json'));
    expect(lapPaths[0]).toContain('limit=100&offset=0');
    expect(lapPaths[1]).toContain('limit=100&offset=100');
    expect(dataset?.granularity).toBe('lap-by-lap');
    expect(dataset?.totalLaps).toBe(2);
    const endFrame = computeReplayFrame(dataset!, dataset!.durationMs);
    expect(endFrame.rows.map((r) => r.position)).toEqual([1, 2]);
  });
});
