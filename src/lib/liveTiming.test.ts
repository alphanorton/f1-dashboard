import { describe, expect, it } from 'vitest';
import {
  applyLiveEvent,
  mergeDelta,
  sectorTone,
  sessionPhase,
  timingRows,
  trackStatusLabel,
  type LiveState,
} from './liveTiming';

// Shapes recorded from the real anonymous feed snapshot (Abu Dhabi 2026 race,
// finalised) on 2026-12-28, trimmed to two drivers.
const snapshot: LiveState = {
  TimingData: {
    Lines: {
      '12': {
        GapToLeader: '+2.315',
        IntervalToPositionAhead: { Value: '+0.643', Catching: true },
        Line: 3,
        Position: '3',
        RacingNumber: '12',
        Retired: false,
        InPit: false,
        PitOut: false,
        Stopped: false,
        NumberOfLaps: 58,
        NumberOfPitStops: 2,
        Sectors: [
          { Value: '17.949', OverallFastest: false, PersonalFastest: true, Segments: [{ Status: 2052 }] },
          { Value: '37.463', OverallFastest: true, PersonalFastest: true },
          { Value: '33.047', OverallFastest: false, PersonalFastest: false },
        ],
        BestLapTime: { Value: '1:27.949', Lap: 33 },
        LastLapTime: { Value: '1:28.659', OverallFastest: false, PersonalFastest: false },
      },
      '1': {
        GapToLeader: '+8.790',
        IntervalToPositionAhead: { Value: '+6.475', Catching: false },
        Line: 4,
        Position: '4',
        RacingNumber: '1',
        NumberOfLaps: 58,
        NumberOfPitStops: 1,
        Sectors: [{ Value: '18.100' }],
        BestLapTime: { Value: '1:28.109', Lap: 40 },
        LastLapTime: { Value: '1:28.900' },
      },
    },
  },
  DriverList: {
    '12': { RacingNumber: '12', BroadcastName: 'K ANTONELLI', Tla: 'ANT', TeamName: 'Mercedes', TeamColour: '27F4D2' },
    '1': { RacingNumber: '1', BroadcastName: 'L NORRIS', Tla: 'NOR', TeamName: 'McLaren', TeamColour: 'F47600' },
  },
  TimingAppData: {
    Lines: {
      '12': {
        RacingNumber: '12',
        GridPos: '2',
        Stints: [
          { Compound: 'SOFT', New: 'true', TotalLaps: 20, StartLaps: 0 },
          { Compound: 'MEDIUM', New: 'true', TotalLaps: 27, StartLaps: 0 },
        ],
      },
    },
  },
  RaceControlMessages: {
    Messages: [{ Utc: '2026-12-06T12:14:41', Lap: 1, Category: 'Flag', Flag: 'CLEAR', Message: 'CLEAR IN TRACK SECTOR 14' }],
  },
  TrackStatus: { Status: '1', Message: 'AllClear' },
  SessionStatus: { Status: 'Ends', Started: 'Finished' },
  SessionInfo: {
    Meeting: { Name: 'Abu Dhabi Grand Prix', Location: 'Yas Marina' },
    Type: 'Race',
    Name: 'Race',
    SessionStatus: 'Finalised',
  },
  LapCount: { CurrentLap: 58, TotalLaps: 58 },
};

describe('applyLiveEvent', () => {
  it('snapshot replaces state', () => {
    const state = applyLiveEvent({ LapCount: { CurrentLap: 1 } }, { kind: 'snapshot', data: snapshot });
    expect(state.LapCount).toEqual({ CurrentLap: 58, TotalLaps: 58 });
    expect(state.TimingData?.Lines?.['12']?.Position).toBe('3');
  });

  it('sparse TimingData delta merges without wiping other fields', () => {
    const state = applyLiveEvent(snapshot, {
      kind: 'update',
      topic: 'TimingData',
      data: { Lines: { '12': { GapToLeader: '+1.900', Position: '2' } } },
    });
    const line = state.TimingData?.Lines?.['12'];
    expect(line?.GapToLeader).toBe('+1.900');
    expect(line?.Position).toBe('2');
    expect(line?.BestLapTime?.Value).toBe('1:27.949');
    expect(state.TimingData?.Lines?.['1']?.GapToLeader).toBe('+8.790');
  });

  it('sector array delta merges by index', () => {
    const state = applyLiveEvent(snapshot, {
      kind: 'update',
      topic: 'TimingData',
      data: { Lines: { '12': { Sectors: [{ Value: '17.500', OverallFastest: true }] } } },
    });
    const sectors = state.TimingData?.Lines?.['12']?.Sectors;
    expect(sectors?.[0]?.Value).toBe('17.500');
    expect(sectors?.[0]?.PersonalFastest).toBe(true);
    expect(sectors?.[1]?.Value).toBe('37.463');
  });

  it('race control deltas append and dedupe', () => {
    const message = { Utc: '2026-12-06T13:00:00', Lap: 30, Category: 'Flag', Flag: 'YELLOW', Message: 'YELLOW IN TRACK SECTOR 5' };
    const once = applyLiveEvent(snapshot, {
      kind: 'update',
      topic: 'RaceControlMessages',
      data: { Messages: [message] },
    });
    const twice = applyLiveEvent(once, {
      kind: 'update',
      topic: 'RaceControlMessages',
      data: { Messages: [message] },
    });
    expect(twice.RaceControlMessages?.Messages).toHaveLength(2);
    expect(twice.RaceControlMessages?.Messages?.[1]?.Message).toContain('YELLOW');
  });

  it('non-data events leave state untouched', () => {
    expect(applyLiveEvent(snapshot, { kind: 'rotate' })).toBe(snapshot);
    expect(applyLiveEvent(snapshot, { kind: 'error', message: 'x' })).toBe(snapshot);
  });
});

describe('mergeDelta', () => {
  it('undefined never overwrites and _kf markers are dropped', () => {
    expect(mergeDelta({ a: 1 }, { a: undefined, _kf: true })).toEqual({ a: 1 });
  });
});

describe('timingRows', () => {
  it('orders by position and joins driver + tyre data', () => {
    const rows = timingRows(snapshot);
    expect(rows.map((r) => r.tla)).toEqual(['ANT', 'NOR']);
    expect(rows[0]).toMatchObject({
      position: 3,
      team: 'Mercedes',
      teamColour: '#27F4D2',
      gap: '+2.315',
      interval: '+0.643',
      catching: true,
      compound: 'MEDIUM',
      tyreAge: 27,
      tyreNew: true,
      pitStops: 2,
    });
    expect(rows[1].compound).toBeNull();
  });
});

describe('sessionPhase / sectorTone / trackStatusLabel', () => {
  it('finalised snapshot is finished, never live', () => {
    expect(sessionPhase(snapshot)).toBe('finished');
    expect(sessionPhase({ SessionStatus: { Started: 'Started' } })).toBe('live');
    expect(sessionPhase({})).toBe('unknown');
  });

  it('sector tones follow fastest flags', () => {
    const sectors = snapshot.TimingData?.Lines?.['12']?.Sectors ?? [];
    expect(sectors.map(sectorTone)).toEqual(['green', 'purple', 'yellow']);
    expect(sectorTone(undefined)).toBe('none');
    expect(sectorTone({})).toBe('none');
  });

  it('track status labels', () => {
    expect(trackStatusLabel(snapshot)).toBe('All clear');
    expect(trackStatusLabel({ TrackStatus: { Status: '4', Message: 'SCDeployed' } })).toBe('Safety car');
    expect(trackStatusLabel({})).toBeNull();
  });
});
