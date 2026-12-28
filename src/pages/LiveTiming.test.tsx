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

const bundledResults = {
  season: 2026,
  races: {
    '25': {
      round: 25,
      name: 'Abu Dhabi Grand Prix',
      date: '2026-12-06',
      circuit: 'Yas Marina Circuit',
      winnerTime: '1:27:36.635',
      results: [
        { pos: 1, driver: 'Max Verstappen', code: 'VER', team: 'Red Bull Racing', status: 'Finished', points: 25 },
        { pos: 2, driver: 'Oscar Piastri', code: 'PIA', team: 'McLaren', status: 'Finished', points: 18 },
        { pos: null, driver: 'Valtteri Bottas', code: 'BOT', team: 'Cadillac', status: 'DNF', points: 0 },
      ],
    },
  },
};

function mockFetch(calendarRaces: unknown[] = []) {
  return vi.fn(async (url: string) => ({
    ok: true,
    json: async () =>
      url.includes('/data/results.json')
        ? bundledResults
        : url.includes('/api/live/session')
          ? null
          : { races: calendarRaces },
  }));
}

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

  it('renders live status, flag edge glow, mini-sectors, speed trap, position deltas, and race control filters', async () => {
    vi.stubGlobal('EventSource', MockEventSource);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ races: [] }),
      })),
    );

    const { container } = render(
      <MemoryRouter>
        <LiveTiming />
      </MemoryRouter>,
    );

    await act(async () => {
      MockEventSource.instances[0].emit({
        kind: 'snapshot',
        data: {
          SessionInfo: {
            Meeting: { Name: 'Silverstone GP', Location: 'Silverstone', Circuit: { ShortName: 'Silverstone' } },
            Name: 'Race',
            Type: 'Race',
          },
          SessionStatus: { Status: 'Started', Started: 'Started' },
          ExtrapolatedClock: { Remaining: '01:12:45' },
          LapCount: { CurrentLap: 14, TotalLaps: 52 },
          TrackStatus: { Status: '4', Message: 'SCDeployed' },
          TimingData: {
            Lines: {
              '4': {
                Position: '1',
                RacingNumber: '4',
                GapToLeader: 'LEADER',
                LastLapTime: { Value: '1:29.100', OverallFastest: true },
                BestLapTime: { Value: '1:29.100' },
                Sectors: [
                  { Value: '28.1', OverallFastest: true, Segments: [{ Status: 2051 }, { Status: 2049 }] },
                  { Value: '36.0', PersonalFastest: true, Segments: [{ Status: 2049 }] },
                  { Value: '25.0', Segments: [{ Status: 2048 }] },
                ],
                Speeds: { ST: { Value: '324', OverallFastest: true } },
                NumberOfPitStops: 1,
              },
            },
          },
          DriverList: {
            '4': { RacingNumber: '4', BroadcastName: 'L NORRIS', Tla: 'NOR', TeamName: 'McLaren', TeamColour: 'FF8000' },
          },
          TimingAppData: {
            Lines: { '4': { GridPos: '3', Stints: [{ Compound: 'SOFT', New: 'true', TotalLaps: 14 }] } },
          },
          RaceControlMessages: {
            Messages: [
              { Utc: '2026-07-05T14:15:00Z', Lap: 14, Category: 'SafetyCar', Flag: 'YELLOW', Scope: 'Sector', Sector: 4, Message: 'SAFETY CAR DEPLOYED' },
              { Utc: '2026-07-05T14:16:00Z', Lap: 14, Category: 'Other', Message: 'DRS DISABLED' },
            ],
          },
          WeatherData: { AirTemp: '19.5', TrackTemp: '31.2', Rainfall: '0' },
        },
      });
    });

    // Live indicator & clock
    expect(screen.getByText('Live')).toBeInTheDocument();
    expect(screen.getByText('01:12:45')).toBeInTheDocument();

    // Screen-edge yellow glow for Safety Car
    expect(container.querySelector('[data-flag-glow="yellow"]')).toBeInTheDocument();

    // Speed trap header & value
    expect(screen.getByRole('columnheader', { name: 'Trap' })).toBeInTheDocument();
    expect(screen.getByText('324')).toBeInTheDocument();

    // Mini-sectors & position delta (+2 from GridPos 3 -> P1)
    expect(screen.getByLabelText(/sector 1 mini-sectors for nor/i)).toBeInTheDocument();
    expect(screen.getByTitle('Up 2 from start')).toBeInTheDocument();

    // Race control filter toggles
    expect(screen.getByText('SAFETY CAR DEPLOYED')).toBeInTheDocument();
    expect(screen.getByText('DRS DISABLED')).toBeInTheDocument();
    await act(async () => {
      screen.getByRole('button', { name: 'SC / VSC' }).click();
    });
    expect(screen.getByText('SAFETY CAR DEPLOYED')).toBeInTheDocument();
    expect(screen.queryByText('DRS DISABLED')).not.toBeInTheDocument();
  });

  it('connecting heartbeat extends the deadline; silent attempts resolve to unavailable with final classification', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', MockEventSource);
    vi.stubGlobal(
      'fetch',
      mockFetch([
        {
          round: 25,
          name: 'Abu Dhabi Grand Prix',
          circuit: 'Yas Marina Circuit',
          country: 'UAE',
          date: '2026-12-06',
          status: 'completed',
          winner: 'Max Verstappen (Red Bull Racing)',
        },
      ]),
    );

    render(
      <MemoryRouter>
        <LiveTiming />
      </MemoryRouter>,
    );

    // Explicit unavailable telemetry fields while still connecting.
    expect(screen.getByText('Clock: Unavailable')).toBeInTheDocument();
    expect(screen.getByText('Flag: Unavailable')).toBeInTheDocument();
    expect(screen.getByText('Track Temp: Unavailable')).toBeInTheDocument();
    expect(screen.getByText('Rainfall: Unavailable')).toBeInTheDocument();

    // One coherent state only: connecting, never "No live session" too.
    // The old 4.5s timeout fired here while the server was still
    // negotiating (up to 10s); the heartbeat must extend the deadline.
    await act(async () => {
      MockEventSource.instances[0].emit({ kind: 'connecting' });
      vi.advanceTimersByTime(14000);
    });
    expect(screen.getByText('Connecting to feed…')).toBeInTheDocument();
    expect(screen.queryByText('No live session')).not.toBeInTheDocument();
    expect(screen.queryByText(/Feed unavailable/)).not.toBeInTheDocument();
    // Final classification fallback is already labelled as not live.
    expect(screen.getByText(/Final classification — R25 Abu Dhabi Grand Prix/)).toBeInTheDocument();
    expect(screen.getByText(/not live timing/)).toBeInTheDocument();

    // Attempt 1 times out (15s), retries after backoff; attempts 2 and 3
    // also stay silent, then the page declares the feed unavailable.
    await act(async () => {
      vi.advanceTimersByTime(1000 + 2000);
    });
    expect(MockEventSource.instances).toHaveLength(2);
    await act(async () => {
      vi.advanceTimersByTime(15000 + 4000);
    });
    expect(MockEventSource.instances).toHaveLength(3);
    expect(screen.getByText('Connecting to feed…')).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(15000);
    });

    expect(screen.getByText('Feed unavailable')).toBeInTheDocument();
    expect(screen.queryByText('Connecting to feed…')).not.toBeInTheDocument();
    expect(screen.queryByText('No live session')).not.toBeInTheDocument();
    expect(screen.getByText(/live feed could not be reached right now/)).toBeInTheDocument();
    // Final timing table from bundled results, DNF unclassified last.
    const table = screen.getByLabelText(/final classification of the latest completed race/i);
    expect(table).toHaveTextContent('VER');
    expect(table).toHaveTextContent('Max Verstappen');
    expect(table).toHaveTextContent('NC');
    expect(screen.getByLabelText(/countdown unavailable/i)).toHaveTextContent('--');
    const summaryTiles = screen.getByLabelText(/latest completed session tiles/i);
    expect(summaryTiles).toHaveTextContent('R25 · Abu Dhabi Grand Prix');
    expect(summaryTiles).toHaveTextContent('Max Verstappen (Red Bull Racing)');
    vi.useRealTimers();
  });

  it('recovers from unavailable when a background retry gets a snapshot', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', MockEventSource);
    vi.stubGlobal('fetch', mockFetch());
    render(
      <MemoryRouter>
        <LiveTiming />
      </MemoryRouter>,
    );

    for (const backoff of [2000, 4000]) {
      await act(async () => {
        MockEventSource.instances[MockEventSource.instances.length - 1].onerror?.();
        vi.advanceTimersByTime(backoff);
      });
    }
    await act(async () => {
      MockEventSource.instances[MockEventSource.instances.length - 1].onerror?.();
    });
    expect(screen.getByText('Feed unavailable')).toBeInTheDocument();

    // Background retry (8s backoff) connects and receives the finalised
    // snapshot: coherent no-session state with real final timing.
    await act(async () => {
      vi.advanceTimersByTime(8000);
    });
    await act(async () => {
      MockEventSource.instances[MockEventSource.instances.length - 1].emit(finishedSnapshot);
    });
    expect(screen.queryByText('Feed unavailable')).not.toBeInTheDocument();
    expect(screen.getByText('No live session')).toBeInTheDocument();
    expect(screen.getByText(/Feed connected/)).toBeInTheDocument();
    expect(screen.getByText('ANT')).toBeInTheDocument();
    vi.useRealTimers();
  });

  it('ping heartbeats keep a live stream alive; a silent stall reconnects', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', MockEventSource);
    vi.stubGlobal('fetch', mockFetch());
    render(
      <MemoryRouter>
        <LiveTiming />
      </MemoryRouter>,
    );

    await act(async () => {
      MockEventSource.instances[0].emit({
        kind: 'snapshot',
        data: {
          SessionInfo: { Meeting: { Name: 'Test GP' }, Name: 'Race', Type: 'Race' },
          SessionStatus: { Status: 'Started', Started: 'Started' },
          TimingData: { Lines: { '4': { Position: '1', RacingNumber: '4' } } },
          DriverList: { '4': { RacingNumber: '4', Tla: 'NOR', BroadcastName: 'L NORRIS' } },
        },
      });
    });
    expect(screen.getByText('Live')).toBeInTheDocument();

    // Pings reset the stall watchdog.
    await act(async () => {
      vi.advanceTimersByTime(30000);
      MockEventSource.instances[0].emit({ kind: 'ping' });
      vi.advanceTimersByTime(30000);
    });
    expect(screen.getByText('Live')).toBeInTheDocument();
    expect(MockEventSource.instances).toHaveLength(1);

    // Silence beyond the stall window: drop and reconnect, showing the
    // connecting state rather than stale "Live".
    await act(async () => {
      vi.advanceTimersByTime(10001 + 2000);
    });
    expect(screen.queryByText('Live', { selector: 'span' })).not.toBeInTheDocument();
    expect(screen.getByText('Reconnecting to feed…')).toBeInTheDocument();
    expect(MockEventSource.instances.length).toBeGreaterThan(1);
    vi.useRealTimers();
  });

  it('shows numeric countdown tiles when calendar has an upcoming race', async () => {
    vi.stubGlobal('EventSource', MockEventSource);
    const futureYear = new Date().getFullYear() + 2;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          races: [
            {
              round: 1,
              name: 'Season Opener GP',
              circuit: 'Albert Park',
              country: 'Australia',
              date: `${futureYear}-03-08`,
              status: 'upcoming',
            },
          ],
        }),
      })),
    );

    render(
      <MemoryRouter>
        <LiveTiming />
      </MemoryRouter>,
    );

    const countdownRegion = await screen.findByLabelText(/countdown to next grand prix/i);
    expect(countdownRegion).toHaveTextContent('Days');
    expect(countdownRegion).toHaveTextContent('Hrs');
    expect(screen.getByText('R1 · Season Opener GP')).toBeInTheDocument();
  });
});

