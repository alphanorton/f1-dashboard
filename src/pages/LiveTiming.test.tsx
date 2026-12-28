// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LiveTiming } from './LiveTiming';

class MockEventSource {
  static instances: MockEventSource[] = [];
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  constructor(public url: string) {
    MockEventSource.instances.push(this);
  }
  close() {
    this.closed = true;
  }
  emit(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }
}

const finishedSnapshot = {
  kind: 'snapshot',
  data: {
    SessionInfo: {
      Meeting: { Name: 'Abu Dhabi Grand Prix', Location: 'Yas Marina' },
      Name: 'Race',
      Type: 'Race',
      SessionStatus: 'Finalised',
    },
    SessionStatus: { Status: 'Ends', Started: 'Finished' },
    LapCount: { CurrentLap: 58, TotalLaps: 58 },
    TimingData: {
      Lines: {
        '12': {
          Position: '3',
          RacingNumber: '12',
          GapToLeader: '+2.315',
          IntervalToPositionAhead: { Value: '+0.643', Catching: true },
          LastLapTime: { Value: '1:28.659' },
          BestLapTime: { Value: '1:27.949' },
          Sectors: [{ Value: '17.949', PersonalFastest: true }, { Value: '37.463' }, { Value: '33.047' }],
          NumberOfPitStops: 2,
        },
      },
    },
    DriverList: {
      '12': { RacingNumber: '12', BroadcastName: 'K ANTONELLI', Tla: 'ANT', TeamName: 'Mercedes', TeamColour: '27F4D2' },
    },
    TimingAppData: {
      Lines: { '12': { Stints: [{ Compound: 'MEDIUM', New: 'true', TotalLaps: 27 }] } },
    },
    RaceControlMessages: {
      Messages: [{ Utc: '2026-12-06T12:14:41', Lap: 1, Flag: 'CLEAR', Message: 'CLEAR IN TRACK SECTOR 14' }],
    },
    WeatherData: { AirTemp: '25.4', TrackTemp: '28.8', Rainfall: '0' },
    TrackStatus: { Status: '1', Message: 'AllClear' },
  },
};

describe('LiveTiming page', () => {
  afterEach(() => {
    MockEventSource.instances = [];
    vi.unstubAllGlobals();
  });

  it('shows final timing labelled as no live session, never as live', async () => {
    vi.stubGlobal('EventSource', MockEventSource);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ races: [] }),
      })),
    );
    render(
      <MemoryRouter>
        <LiveTiming />
      </MemoryRouter>,
    );
    expect(MockEventSource.instances[0].url).toBe('/api/live/stream');

    await act(async () => {
      MockEventSource.instances[0].emit(finishedSnapshot);
    });

    expect(screen.getByText('No live session')).toBeInTheDocument();
    expect(screen.queryByText('Live', { selector: 'span' })).not.toBeInTheDocument();
    expect(screen.getByText(/Abu Dhabi Grand Prix/)).toBeInTheDocument();
    expect(screen.getByText(/final timing from the most recent session/)).toBeInTheDocument();
    expect(screen.getByText('ANT')).toBeInTheDocument();
    expect(screen.getByText('+2.315')).toBeInTheDocument();
    expect(screen.getByText('CLEAR IN TRACK SECTOR 14')).toBeInTheDocument();
    expect(screen.getByText(/Feed connected/)).toBeInTheDocument();
  });

  it('shows an honest unavailable state when the feed keeps failing', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', MockEventSource);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => ({
        ok: true,
        json: async () =>
          url.includes('/api/live/session')
            ? { Meeting: { Name: 'Abu Dhabi Grand Prix' }, Name: 'Race' }
            : { races: [] },
      })),
    );
    render(
      <MemoryRouter>
        <LiveTiming />
      </MemoryRouter>,
    );

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const source = MockEventSource.instances[MockEventSource.instances.length - 1];
      await act(async () => {
        source.onerror?.();
        vi.advanceTimersByTime(60000);
      });
    }

    expect(screen.getByText(/Feed unavailable/)).toBeInTheDocument();
    expect(
      screen.getByText(/live feed could not be reached right now/),
    ).toBeInTheDocument();
    vi.useRealTimers();
  });
});
