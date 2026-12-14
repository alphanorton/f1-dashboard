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
import {
  buildDriverRows,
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
});
