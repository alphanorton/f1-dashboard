// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockFetchStaticJson = vi.fn();
const mockFetchOpenF1 = vi.fn();
const mockLoadTyrePresets = vi.fn();

vi.mock('@/hooks/useCachedData', () => ({
  fetchStaticJson: (...args: unknown[]) => mockFetchStaticJson(...args),
}));

vi.mock('@/lib/openf1Client', async () => {
  const actual = await vi.importActual<typeof import('@/lib/openf1Client')>('@/lib/openf1Client');
  return {
    ...actual,
    fetchOpenF1: (...args: unknown[]) => mockFetchOpenF1(...args),
  };
});

vi.mock('@/lib/tyrePresets', async () => {
  const actual = await vi.importActual<typeof import('@/lib/tyrePresets')>('@/lib/tyrePresets');
  return {
    ...actual,
    loadTyrePresets: (...args: unknown[]) => mockLoadTyrePresets(...args),
  };
});

import { OpenF1Error } from '@/lib/openf1Client';
import { clearOpenF1SnapshotCaches } from './openf1Snapshots.ts';
import { configureJolpicaClient } from '@/lib/jolpicaClient';
import {
  analyseRacePace,
  buildDriverRows,
  classificationFromPositions,
  classificationFromSessionResult,
  fetchClassification,
  fetchRacePaceData,
  formatPaceLapTime,
  meanOf,
  medianOf,
  neutralisedLapNumbers,
  quantileOf,
  regressionSlope,
  calendarMatchesMeeting,
  fetchCalendarRaces,
  fetchDrivers,
  fetchJolpicaPitStops,
  fetchMeetings,
  fetchSessions,
  fetchStints,
  formatSessionDate,
  normalizedRaceName,
  teamColorStyle,
} from './tyreStrategyApi';

describe('tyreStrategyApi', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearOpenF1SnapshotCaches();
    window.localStorage.clear();
    // Fast, deterministic shared-client behaviour (no pacing delays in tests).
    configureJolpicaClient({ minGapMs: 0, maxRetries: 2, timeoutMs: 1000, tryProxy: false });
    mockLoadTyrePresets.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('normalizes race names and matches calendar races with OpenF1 meetings', () => {
    expect(normalizedRaceName('Formula 1 Australian Grand Prix 2026')).toBe('australian');
    expect(
      calendarMatchesMeeting(
        { round: 1, name: 'Australian Grand Prix', date: '2026-03-08', country: 'Australia', locality: 'Melbourne' },
        {
          meeting_key: 100,
          meeting_name: 'Australian Grand Prix',
          meeting_official_name: null,
          location: 'Melbourne',
          country_name: 'Australia',
          country_code: 'AUS',
          circuit_short_name: 'Melbourne',
          date_start: '2026-03-06T00:00:00Z',
        },
      ),
    ).toBe(true);

    expect(
      calendarMatchesMeeting(
        { round: 2, name: 'Bahrain GP', date: '2026-03-15', country: 'Bahrain', locality: 'Sakhir' },
        {
          meeting_key: 101,
          meeting_name: 'Desert Showcase',
          meeting_official_name: null,
          location: 'Sakhir',
          country_name: 'Bahrain',
          country_code: 'BHR',
          circuit_short_name: null,
          date_start: '2026-03-14T00:00:00Z',
        },
      ),
    ).toBe(true);
  });

  it('merges preset, remote OpenF1, and calendar meetings and detects live lock', async () => {
    mockLoadTyrePresets.mockResolvedValue([
      {
        season: 2026,
        grand_prix: 'Singapore Grand Prix',
        date: '2026-10-11',
        session_key: 9016,
        meeting_key: 8016,
        stints: [
          {
            driver: 'Max Verstappen',
            driver_code: 'VER',
            driver_number: 1,
            team: 'Red Bull Racing',
            stint_number: 1,
            compound: 'SOFT',
            start_lap: 1,
            end_lap: 15,
            tyre_age_at_start: 2,
          },
        ],
      },
    ]);

    mockFetchStaticJson.mockResolvedValue({
      season: 2026,
      races: [
        { round: 1, name: 'Australian Grand Prix', date: '2026-03-08', country: 'Australia', locality: 'Melbourne' },
        { round: 16, name: 'Singapore Grand Prix', date: '2026-10-11', country: 'Singapore', locality: 'Marina Bay' },
      ],
    });

    mockFetchOpenF1.mockRejectedValueOnce(new OpenF1Error('locked', 'Live locked', 403));

    const res = await fetchMeetings(2026);
    expect(res.openF1LiveLocked).toBe(true);
    const sgMeeting = res.meetings.find((m) => m.meeting_key === 8016);
    expect(sgMeeting).toBeDefined();
    expect(sgMeeting?.country_name).toBe('Singapore');
    expect(sgMeeting?.location).toBe('Marina Bay');
    expect(res.meetings.some((m) => m.meeting_key === -1)).toBe(true);

    const presetSessions = await fetchSessions(8016);
    expect(presetSessions).toHaveLength(1);
    expect(await fetchSessions(-1)).toEqual([]);

    const drivers = await fetchDrivers(9016);
    expect(drivers[0].name_acronym).toBe('VER');
    const stints = await fetchStints(9016);
    expect(stints).toHaveLength(1);
    expect(stints[0].tyre_age_at_start).toBe(2);

    expect(await fetchCalendarRaces(2025)).toEqual([]);
  });


  it('serves meetings/sessions/stints/race pace from the bundled snapshot without OpenF1 calls', async () => {
    const lapStartMs = Date.parse('2025-12-07T13:00:00.000Z');
    mockFetchStaticJson.mockImplementation(async (path: string) => {
      if (path === '/data/openf1/2025/index.json') {
        return {
          snapshotVersion: 1,
          season: 2025,
          generatedAt: '2025-12-08T00:00:00.000Z',
          meetings: [
            {
              meeting_key: 1276,
              meeting_name: 'Abu Dhabi Grand Prix',
              meeting_official_name: 'Abu Dhabi Grand Prix',
              location: 'Yas Island',
              country_name: 'United Arab Emirates',
              country_code: 'UAE',
              circuit_short_name: 'Yas Marina Circuit',
              date_start: '2025-12-05T09:30:00+00:00',
              date_end: '2025-12-07T15:00:00+00:00',
              is_cancelled: false,
              sessions: [
                {
                  session_key: 9839,
                  meeting_key: 1276,
                  session_name: 'Race',
                  session_type: 'Race',
                  date_start: '2025-12-07T13:00:00+00:00',
                  date_end: '2025-12-07T15:00:00+00:00',
                  is_cancelled: false,
                  bundled: { drivers: true, stints: true, classification: true, laps: true, raceControl: true, telemetryPresets: [1, 81] },
                },
              ],
            },
          ],
        };
      }
      if (path === '/data/openf1/2025/1276.json') {
        return {
          snapshotVersion: 1,
          season: 2025,
          meeting_key: 1276,
          sessions: {
            '9839': {
              drivers: [[1, 'VER', 'M VERSTAPPEN', 'Max VERSTAPPEN', 'Max', 'Verstappen', 'Red Bull Racing', '4781D7', 'NED']],
              stints: [[1, 1, 1, 18, 'MEDIUM', 0], [1, 2, 19, 58, 'HARD', 2]],
              classification: [[1, 1]],
              lapsBaseMs: lapStartMs,
              laps: [[1, 1, 91994, 21142, 38489, 32363, 0, 207584], [1, 2, 89450, 20500, 37500, 31450, 0, 299578]],
              raceControl: [],
              raceControlAvailable: true,
              telemetryPresets: {},
            },
          },
        };
      }
      if (path === '/data/seasons/2025.json') {
        return {
          season: 2025,
          calendar: {
            season: 2025,
            races: [
              { round: 24, name: 'Abu Dhabi Grand Prix', date: '2025-12-07', country: 'United Arab Emirates', locality: 'Yas Island', status: 'completed' },
            ],
          },
        };
      }
      return { season: 2026, races: [] };
    });
    mockFetchOpenF1.mockRejectedValue(new Error('API must not be called for bundled data'));

    const meetings = await fetchMeetings(2025);
    expect(meetings.meetings.map((m) => m.meeting_key)).toContain(1276);
    expect(meetings.openF1LiveLocked).toBe(false);
    expect(await fetchSessions(1276)).toHaveLength(1);
    expect((await fetchDrivers(9839))[0].name_acronym).toBe('VER');
    expect(await fetchStints(9839)).toHaveLength(2);
    expect(await fetchClassification(9839)).toEqual([{ driverNumber: 1, position: 1 }]);
    const pace = await fetchRacePaceData(9839);
    expect(pace.fromBundle).toBe(true);
    expect(pace.laps).toHaveLength(2);
    expect(mockFetchOpenF1).not.toHaveBeenCalled();
  });

  it('builds driver stint rows, formats dates, and validates team hex colors', () => {
    expect(formatSessionDate(null)).toBe('Date unavailable');
    expect(formatSessionDate('invalid-date')).toBe('Date unavailable');
    expect(formatSessionDate('2026-03-08T05:00:00Z')).toContain('2026');
    expect(teamColorStyle('3671C6')).toEqual({ backgroundColor: '#3671C6' });
    expect(teamColorStyle('bad')).toEqual({});

    const rows = buildDriverRows(
      [
        { driver_number: 1, stint_number: 1, lap_start: 1, lap_end: 20, compound: 'MEDIUM', tyre_age_at_start: 0 },
        { driver_number: 1, stint_number: 2, lap_start: 21, lap_end: 50, compound: 'HARD', tyre_age_at_start: 2 },
      ],
      [
        {
          driver_number: 1,
          broadcast_name: 'M VERSTAPPEN',
          full_name: 'Max Verstappen',
          first_name: 'Max',
          last_name: 'Verstappen',
          name_acronym: 'VER',
          team_name: 'Red Bull Racing',
          team_colour: '3671C6',
          country_code: 'NED',
        },
      ],
    );

    expect(rows).toHaveLength(1);
    expect(rows[0].pitLaps).toEqual([20]);
    expect(rows[0].maxLap).toBe(50);
    expect(rows[0].totalStints).toBe(2);
  });

  it('fetches and normalizes Jolpica pit stops into stint summaries', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('pitstops.json')) {
          return new Response(
            JSON.stringify({
              MRData: {
                RaceTable: {
                  Races: [
                    {
                      PitStops: [
                        { driverId: 'verstappen', lap: '18', stop: '1', time: '15:25:00', duration: '21.450' },
                      ],
                    },
                  ],
                },
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response(
          JSON.stringify({
            MRData: {
              RaceTable: {
                Races: [
                  {
                    Results: [
                      {
                        position: '1',
                        laps: '58',
                        Driver: { driverId: 'verstappen', code: 'VER', givenName: 'Max', familyName: 'Verstappen' },
                        Constructor: { name: 'Red Bull Racing' },
                      },
                    ],
                  },
                ],
              },
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }),
    );

    mockFetchStaticJson.mockResolvedValue(null);

    const summaries = await fetchJolpicaPitStops(2026, 1, 1, 'Albert Park');
    expect(summaries).toHaveLength(1);
    expect(summaries[0].code).toBe('VER');
    expect(summaries[0].stints).toHaveLength(2);
    expect(summaries[0].stints[0]).toMatchObject({ lapStart: 1, lapEnd: 18, laps: 18 });
    expect(summaries[0].stints[1]).toMatchObject({ lapStart: 19, lapEnd: 58, laps: 40 });
  });

  it('throws when pit-stop endpoints only return HTML fallback responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<!doctype html><html></html>', { status: 200, headers: { 'content-type': 'text/html' } })),
    );

    await expect(fetchJolpicaPitStops(2026, 1, 1, 'Albert Park')).rejects.toThrow(/non-JSON/i);
  });

  it('retries transient network failures instead of surfacing "Failed to fetch"', async () => {
    let pitAttempts = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('pitstops.json')) {
          pitAttempts += 1;
          if (pitAttempts < 3) throw new TypeError('Failed to fetch');
          return new Response(
            JSON.stringify({
              MRData: {
                RaceTable: {
                  Races: [
                    {
                      PitStops: [
                        { driverId: 'verstappen', lap: '18', stop: '1', time: '15:25:00', duration: '21.450' },
                      ],
                    },
                  ],
                },
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify({ MRData: { RaceTable: { Races: [{ Results: [] }] } } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }),
    );
    mockFetchStaticJson.mockResolvedValue(null);

    const summaries = await fetchJolpicaPitStops(2025, 3, 3, 'Suzuka');
    expect(pitAttempts).toBe(3);
    expect(summaries).toHaveLength(1);
    expect(summaries[0].code).toBe('VER');
  });

  it('throws a friendly, actionable message when the network is unreachable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );

    const err = await fetchJolpicaPitStops(2025, 4, 4, 'Sakhir').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toMatch(/couldn't reach the pit-stop data service/i);
    expect((err as Error).message).not.toMatch(/^failed to fetch$/i);
  });

  it('serves a repeat visit from the localStorage cache without refetching', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('pitstops.json')) {
        return new Response(
          JSON.stringify({
            MRData: {
              RaceTable: {
                Races: [
                  {
                    PitStops: [
                      { driverId: 'norris', lap: '20', stop: '1', time: '15:30:00', duration: '20.900' },
                    ],
                  },
                ],
              },
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ MRData: { RaceTable: { Races: [{ Results: [] }] } } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    mockFetchStaticJson.mockResolvedValue(null);

    const first = await fetchJolpicaPitStops(2024, 5, 5, 'Shanghai');
    const callsAfterFirst = fetchMock.mock.calls.length;
    const second = await fetchJolpicaPitStops(2024, 5, 5, 'Shanghai');
    expect(second).toEqual(first);
    expect(fetchMock.mock.calls.length).toBe(callsAfterFirst);
  });
});


describe('classification ordering', () => {
  it('orders drivers by finishing position, not alphabetically', () => {
    const driver = (n: number, name: string, code: string) => ({
      driver_number: n, broadcast_name: name, full_name: name, first_name: name.split(' ')[0],
      last_name: name.split(' ')[1], name_acronym: code, team_name: 'Williams', team_colour: '005AFF', country_code: null,
    });
    const stint = (n: number) => ({
      driver_number: n, stint_number: 1, lap_start: 1, lap_end: 57, compound: 'MEDIUM', tyre_age_at_start: 0,
    });
    const rows = buildDriverRows(
      [stint(23), stint(55), stint(4)],
      [driver(23, 'Alex Albon', 'ALB'), driver(55, 'Carlos Sainz', 'SAI'), driver(4, 'Lando Norris', 'NOR')],
      [
        { driverNumber: 4, position: 1 },
        { driverNumber: 55, position: 2 },
        { driverNumber: 23, position: 9 },
      ],
    );
    expect(rows.map((r) => r.acronym)).toEqual(['NOR', 'SAI', 'ALB']);
    expect(rows[0].position).toBe(1);
  });

  it('parses session_result and latest-position classifications', () => {
    expect(classificationFromSessionResult([
      { driver_number: 55, position: 2 }, { driver_number: 4, position: 1 }, { driver_number: 23, position: null },
    ])).toEqual([{ driverNumber: 4, position: 1 }, { driverNumber: 55, position: 2 }]);
    expect(classificationFromPositions([
      { driver_number: 4, position: 3, date: '2025-01-01T10:00:00Z' },
      { driver_number: 4, position: 1, date: '2025-01-01T12:00:00Z' },
      { driver_number: 55, position: 2, date: '2025-01-01T12:00:00Z' },
    ])).toEqual([{ driverNumber: 4, position: 1 }, { driverNumber: 55, position: 2 }]);
  });

  it('fetchClassification never throws and falls back to position feed', async () => {
    mockFetchOpenF1.mockImplementation(async (path: string) =>
      path.startsWith('/session_result')
        ? []
        : [{ driver_number: 4, position: 1, date: '2025-01-01T12:00:00Z' }],
    );
    await expect(fetchClassification(999001)).resolves.toEqual([{ driverNumber: 4, position: 1 }]);
    mockFetchOpenF1.mockRejectedValue(new Error('down'));
    await expect(fetchClassification(999002)).resolves.toEqual([]);
  });
});

describe('race pace statistics', () => {
  it('computes median, mean, quantiles and regression slope', () => {
    expect(medianOf([3, 1, 2])).toBe(2);
    expect(medianOf([1, 2, 3, 4])).toBe(2.5);
    expect(medianOf([])).toBeNull();
    expect(meanOf([90, 92])).toBe(91);
    expect(quantileOf([80, 90, 100], 0.25)).toBe(85);
    expect(regressionSlope([{ x: 0, y: 0 }, { x: 10, y: 1 }])).toBeCloseTo(0.1);
    expect(regressionSlope([{ x: 5, y: 1 }, { x: 5, y: 2 }])).toBeNull();
    expect(formatPaceLapTime(92.345)).toBe('1:32.345');
  });

  it('derives neutralised laps from race-control messages', () => {
    expect(neutralisedLapNumbers([
      { lap_number: 10, category: 'SafetyCar', flag: 'SAFETY CAR', message: 'SAFETY CAR DEPLOYED' },
      { lap_number: 13, category: 'SafetyCar', flag: 'SAFETY CAR', message: 'SAFETY CAR IN THIS LAP' },
      { lap_number: 20, category: 'Flag', flag: 'YELLOW', message: 'YELLOW IN SECTOR 2' },
      { lap_number: 30, category: 'SafetyCar', flag: 'VIRTUAL SAFETY CAR', message: 'VIRTUAL SAFETY CAR DEPLOYED' },
      { lap_number: 31, category: 'SafetyCar', flag: 'VIRTUAL SAFETY CAR', message: 'VIRTUAL SAFETY CAR ENDING' },
    ])).toEqual([10, 11, 12, 13, 30, 31]);
  });

  it('excludes lap 1, pit laps, neutralised laps and outliers; normalises to field', () => {
    // 4 drivers, laps 1..12. Driver 1 is 1s/lap quicker than the field middle.
    const laps = [];
    for (const [driver, base] of [[1, 89], [2, 90], [3, 91], [4, 92]] as const) {
      for (let lap = 1; lap <= 12; lap++) {
        laps.push({
          driver_number: driver,
          lap_number: lap,
          lap_duration: lap === 1 ? base + 8 : lap === 6 ? base + 25 : lap === 9 ? base + 12 : base,
          is_pit_out_lap: lap === 7,
        });
      }
    }
    // One traffic outlier for driver 1 on a counted lap.
    laps.push({ driver_number: 1, lap_number: 11, lap_duration: 105, is_pit_out_lap: false });
    const stints = [1, 2, 3, 4].flatMap((driver) => [
      { driver_number: driver, stint_number: 1, lap_start: 1, lap_end: 6, compound: 'MEDIUM', tyre_age_at_start: 0 },
      { driver_number: driver, stint_number: 2, lap_start: 7, lap_end: 12, compound: 'HARD', tyre_age_at_start: 0 },
    ]);
    const analysis = analyseRacePace(laps, stints, [
      { lap_number: 9, category: 'SafetyCar', flag: 'SAFETY CAR', message: 'SAFETY CAR DEPLOYED' },
      { lap_number: 9, category: 'SafetyCar', flag: 'SAFETY CAR', message: 'SAFETY CAR ENDING' },
    ]);
    expect(analysis.neutralisedLaps).toEqual([9]);
    expect(analysis.excluded.firstLap).toBe(4);
    expect(analysis.excluded.pitInOut).toBe(8); // lap 6 in + lap 7 out, per driver
    expect(analysis.excluded.neutralised).toBe(4);
    expect(analysis.excluded.outlier).toBeGreaterThanOrEqual(1);
    expect(analysis.drivers[0].driverNumber).toBe(1);
    expect(analysis.drivers[0].medianSec).toBe(89);
    expect(analysis.drivers[0].medianDeltaToFieldSec).toBeCloseTo(-1.5);
    expect(analysis.drivers[0].gapToQuickestMedianSec).toBe(0);
    expect(analysis.drivers[3].gapToQuickestMedianSec).toBe(3);
  });

  it('estimates degradation slope from pace vs tyre age', () => {
    // 4 drivers on MEDIUM for 20 laps; everyone slows 0.1s per lap of tyre age,
    // but the field also speeds up 0.05s/lap (fuel), which normalisation removes.
    const laps = [];
    for (const [driver, base] of [[1, 88], [2, 89], [3, 90], [4, 91]] as const) {
      for (let lap = 2; lap <= 21; lap++) {
        const age = lap - 1;
        laps.push({
          driver_number: driver,
          lap_number: lap,
          lap_duration: base + age * 0.1 - lap * 0.05,
          is_pit_out_lap: false,
        });
      }
    }
    const stints = [1, 2, 3, 4].map((driver) => ({
      driver_number: driver, stint_number: 1, lap_start: 1, lap_end: 21, compound: 'MEDIUM', tyre_age_at_start: 0,
    }));
    const analysis = analyseRacePace(laps, stints, []);
    const medium = analysis.compounds.find((c) => c.compoundKey === 'MEDIUM');
    expect(medium).toBeDefined();
    // All drivers share the same age profile, so field-normalised delta is flat:
    // slope ~0 proves normalisation removed the shared fuel/age trend rather
    // than inventing degradation. (Real races differ because ages differ.)
    expect(Math.abs(medium!.slopeSecPerLapOfAge ?? 99)).toBeLessThan(0.01);
    expect(medium!.ageBuckets.length).toBeGreaterThan(5);
  });

  it('finds a positive slope when one compound ages faster than the field', () => {
    // Drivers 1-2 on SOFT ageing 0.15s/lap, drivers 3-4 on HARD ageing 0.02s/lap.
    const laps = [];
    for (const [driver, base, wear] of [[1, 88, 0.15], [2, 88.5, 0.15], [3, 89, 0.02], [4, 89.5, 0.02]] as const) {
      for (let lap = 2; lap <= 21; lap++) {
        laps.push({
          driver_number: driver, lap_number: lap,
          lap_duration: base + (lap - 1) * wear, is_pit_out_lap: false,
        });
      }
    }
    const stints = [1, 2, 3, 4].map((driver) => ({
      driver_number: driver, stint_number: 1, lap_start: 1, lap_end: 21,
      compound: driver <= 2 ? 'SOFT' : 'HARD', tyre_age_at_start: 0,
    }));
    const analysis = analyseRacePace(laps, stints, []);
    const soft = analysis.compounds.find((c) => c.compoundKey === 'SOFT');
    const hard = analysis.compounds.find((c) => c.compoundKey === 'HARD');
    expect(soft!.slopeSecPerLapOfAge).toBeGreaterThan(0.03);
    expect(hard!.slopeSecPerLapOfAge).toBeLessThan(soft!.slopeSecPerLapOfAge as number);
    expect((soft!.lateMedianDeltaSec ?? 0)).toBeGreaterThan(soft!.earlyMedianDeltaSec ?? 0);
  });

  it('fetchRacePaceData caches and rejects preset sessions', async () => {
    localStorage.clear();
    mockFetchOpenF1.mockImplementation(async (path: string) =>
      path.startsWith('/laps')
        ? [{ driver_number: 1, lap_number: 2, lap_duration: 90, is_pit_out_lap: false }]
        : [],
    );
    const first = await fetchRacePaceData(888001);
    expect(first.fromCache).toBe(false);
    expect(first.laps).toHaveLength(1);
    const calls = mockFetchOpenF1.mock.calls.length;
    const second = await fetchRacePaceData(888001);
    expect(second.fromCache).toBe(true);
    expect(mockFetchOpenF1.mock.calls.length).toBe(calls);

    mockLoadTyrePresets.mockResolvedValue([{ session_key: 888002 }]);
    await expect(fetchRacePaceData(888002)).rejects.toThrow(/bundled preset/i);
  });
});
