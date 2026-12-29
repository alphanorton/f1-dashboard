import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockFetchStaticJson = vi.fn();
vi.mock('@/hooks/useCachedData', () => ({
  fetchStaticJson: (...args: unknown[]) => mockFetchStaticJson(...args),
}));

import {
  clearOpenF1SnapshotCaches,
  loadOpenF1SnapshotIndex,
  loadSnapshotSessionData,
  parseSnapshotIndex,
  parseSnapshotMeeting,
  snapshotClassification,
  snapshotDrivers,
  snapshotLaps,
  snapshotRaceControl,
  snapshotStints,
  snapshotTelemetryPreset,
  type SnapshotSessionData,
} from './openf1Snapshots.ts';

const indexRaw = {
  snapshotVersion: 1,
  season: 2025,
  generatedAt: '2025-12-08T00:00:00.000Z',
  meetings: [
    {
      meeting_key: 1276,
      meeting_name: 'Abu Dhabi Grand Prix',
      meeting_official_name: 'FORMULA 1 ETIHAD AIRWAYS ABU DHABI GRAND PRIX 2025',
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
          bundled: {
            drivers: true,
            stints: true,
            classification: true,
            laps: true,
            raceControl: true,
            telemetryPresets: [1, 81],
          },
        },
      ],
    },
  ],
};

const sessionData: SnapshotSessionData = {
  drivers: [
    [1, 'VER', 'M VERSTAPPEN', 'Max VERSTAPPEN', 'Max', 'Verstappen', 'Red Bull Racing', '4781D7', 'NED'],
    [81, 'PIA', 'O PIASTRI', 'Oscar PIASTRI', 'Oscar', 'Piastri', 'McLaren', 'FF8000', 'AUS'],
  ],
  stints: [
    [1, 1, 1, 18, 'MEDIUM', 0],
    [1, 2, 19, 58, 'HARD', 2],
  ],
  classification: [
    [1, 1],
    [81, 2],
  ],
  lapsBaseMs: Date.parse('2025-12-07T13:00:00.000Z'),
  laps: [
    [1, 1, 91994, 21142, 38489, 32363, 0, 207584],
    [1, 2, 89450, 20500, 37500, 31450, 0, 299578],
    [81, 1, 92500, null, null, null, 1, 210000],
  ],
  raceControl: [[10, 'Flag', 'YELLOW', 'YELLOW FLAG']],
  raceControlAvailable: true,
  telemetryPresets: {
    '1': {
      lapNumber: 2,
      samples: [
        [0, 280, 100, 0, 8, 11800, 12],
        [45000, 120, 20, 90, 3, 8200, 0],
        [89450, 285, 100, 0, 8, 11900, 12],
      ],
    },
  },
};

describe('openf1Snapshots', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearOpenF1SnapshotCaches();
  });

  it('parses a valid index and rejects season mismatches / malformed payloads', () => {
    const index = parseSnapshotIndex(indexRaw, 2025);
    expect(index?.meetings).toHaveLength(1);
    expect(index?.meetings[0].sessions[0].bundled.telemetryPresets).toEqual([1, 81]);
    expect(parseSnapshotIndex(indexRaw, 2024)).toBeNull();
    expect(parseSnapshotIndex(null, 2025)).toBeNull();
    expect(parseSnapshotIndex({ season: 2025, meetings: [] }, 2025)).toBeNull();
  });

  it('parses meeting files only for the expected season/meeting', () => {
    const raw = { snapshotVersion: 1, season: 2025, meeting_key: 1276, sessions: { '9839': sessionData } };
    expect(parseSnapshotMeeting(raw, 2025, 1276)?.sessions['9839']).toBe(sessionData);
    expect(parseSnapshotMeeting(raw, 2025, 999)).toBeNull();
    expect(parseSnapshotMeeting(raw, 2024, 1276)).toBeNull();
  });

  it('expands compact tuples into OpenF1-shaped rows', () => {
    expect(snapshotDrivers(sessionData)?.[0]).toMatchObject({
      driver_number: 1,
      name_acronym: 'VER',
      team_name: 'Red Bull Racing',
      team_colour: '4781D7',
    });
    expect(snapshotStints(sessionData)).toHaveLength(2);
    expect(snapshotStints(sessionData)?.[1]).toMatchObject({ compound: 'HARD', tyre_age_at_start: 2 });
    expect(snapshotClassification(sessionData)).toEqual([
      { driverNumber: 1, position: 1 },
      { driverNumber: 81, position: 2 },
    ]);
    const laps = snapshotLaps(sessionData, 1);
    expect(laps).toHaveLength(2);
    expect(laps?.[0].lap_duration).toBeCloseTo(91.994);
    expect(laps?.[0].date_start).toBe('2025-12-07T13:03:27.584Z');
    expect(snapshotRaceControl(sessionData)).toEqual([
      { lap_number: 10, category: 'Flag', flag: 'YELLOW', message: 'YELLOW FLAG' },
    ]);
  });

  it('returns null (API fallback) for missing bundled data instead of guessing', () => {
    expect(snapshotDrivers(null)).toBeNull();
    expect(snapshotStints({ drivers: [] })).toBeNull();
    expect(snapshotClassification({})).toBeNull();
    expect(snapshotLaps({ laps: [] })).toBeNull();
    expect(snapshotRaceControl({ raceControl: [], raceControlAvailable: false })).toBeNull();
    expect(snapshotTelemetryPreset(sessionData, 81, 1)).toBeNull(); // not a preset driver
    expect(snapshotTelemetryPreset(sessionData, 1, 1)).toBeNull(); // not the preset lap
  });

  it('reconstructs telemetry preset sample dates from the lap start', () => {
    const samples = snapshotTelemetryPreset(sessionData, 1, 2);
    expect(samples).toHaveLength(3);
    expect(samples?.[0]).toMatchObject({ speed: 280, throttle: 100, n_gear: 8 });
    const lapStart = Date.parse(snapshotLaps(sessionData, 1)?.[1].date_start as string);
    expect(Date.parse(samples?.[1].date as string)).toBe(lapStart + 45000);
  });

  it('loads index then meeting lazily by session_key, and degrades to null on failure', async () => {
    mockFetchStaticJson.mockImplementation(async (path: string) => {
      if (path === '/data/openf1/2025/index.json') return indexRaw;
      if (path === '/data/openf1/2025/1276.json') {
        return { snapshotVersion: 1, season: 2025, meeting_key: 1276, sessions: { '9839': sessionData } };
      }
      throw new Error('404');
    });
    const index = await loadOpenF1SnapshotIndex(2025);
    expect(index?.meetings).toHaveLength(1);
    const data = await loadSnapshotSessionData(9839);
    expect(data?.stints).toHaveLength(2);
    expect(await loadSnapshotSessionData(424242)).toBeNull();
    expect(await loadOpenF1SnapshotIndex(2023)).toBeNull();
  });
});
