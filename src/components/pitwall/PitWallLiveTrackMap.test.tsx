// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PitWallLiveTrackMap } from './PitWallLiveTrackMap';
import {
  clearOpenF1LocationCaches,
  type OpenF1LocationRaw,
} from '@/lib/openf1Location';
import { configureOpenF1Client } from '@/lib/openf1Client';

vi.mock('@/lib/trackPaths', async () => {
  const actual = await vi.importActual<typeof import('@/lib/trackPaths')>('@/lib/trackPaths');
  return {
    ...actual,
    useTrackPath: () => ({
      w: 400,
      h: 260,
      d: 'M40,40 L360,40 L360,220 L40,220 Z',
      bbox: [40, 40, 360, 220] as [number, number, number, number],
    }),
  };
});

vi.mock('@/lib/trackZones', async () => {
  const actual = await vi.importActual<typeof import('@/lib/trackZones')>('@/lib/trackZones');
  return {
    ...actual,
    loadTrackZones: async () => ({}),
  };
});

function makeLapSamples(startMs: number, count = 40, driverNumber = 1): OpenF1LocationRaw[] {
  return Array.from({ length: count }, (_, i) => {
    const a = (2 * Math.PI * i) / count;
    return {
      driver_number: driverNumber,
      date: new Date(startMs + i * 1000).toISOString(),
      x: Math.round(Math.cos(a) * 1000),
      y: Math.round(Math.sin(a) * 600),
    };
  });
}

const sampleDrivers = [
  { driverNumber: '1', code: 'VER', teamColor: '#3671C6', position: 1, inPit: false },
  { driverNumber: '4', code: 'NOR', teamColor: '#FF8000', position: 2, inPit: false },
];

describe('PitWallLiveTrackMap', () => {
  beforeEach(() => {
    clearOpenF1LocationCaches();
    configureOpenF1Client({ maxConcurrent: 4, minGapMs: 0, tryProxy: false });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('keeps bundled circuit outline and shows 2023+ unavailable note for pre-2023 sessions without fetching location', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    render(
      <PitWallLiveTrackMap
        mode="replay"
        circuitName="Yas Marina"
        drivers={sampleDrivers}
        season={2022}
        sessionKey={undefined}
        sessionStartMs={1_000_000}
        sessionEndMs={2_000_000}
        elapsedMs={0}
        isPlaying={false}
        outlineLapWindow={null}
      />,
    );

    expect(screen.getByText(/available for 2023\+ sessions only/i)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /yas marina track outline/i })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('builds single-lap SVG outline, fetches only short 2-minute chunk, plots driver dots with honest labels, and retries errors', async () => {
    const baseMs = Date.parse('2026-03-08T04:00:00.000Z');
    const lapSamples = makeLapSamples(baseMs, 40, 1);
    const chunkSamples: OpenF1LocationRaw[] = [
      { driver_number: 1, date: new Date(baseMs + 10_000).toISOString(), x: 500, y: 200 },
      { driver_number: 1, date: new Date(baseMs + 12_000).toISOString(), x: 600, y: 220 },
      { driver_number: 4, date: new Date(baseMs + 10_000).toISOString(), x: -400, y: -150 },
      { driver_number: 4, date: new Date(baseMs + 12_000).toISOString(), x: -350, y: -120 },
    ];

    let chunkCalls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('driver_number=1')) {
        return new Response(JSON.stringify(lapSamples), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      chunkCalls += 1;
      if (chunkCalls <= 3) {
        return new Response(JSON.stringify({ detail: 'Rate limit' }), {
          status: 429,
          headers: { 'Content-Type': 'application/json', 'retry-after': '0.01' },
        });
      }
      return new Response(JSON.stringify(chunkSamples), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <PitWallLiveTrackMap
        mode="replay"
        circuitName="Albert Park"
        flagRaw="GREEN"
        drivers={sampleDrivers}
        season={2026}
        sessionKey={9912}
        sessionStartMs={baseMs}
        sessionEndMs={baseMs + 300_000}
        elapsedMs={11_000}
        isPlaying={false}
        outlineLapWindow={{
          driverNumber: '1',
          lapNumber: 2,
          startMs: baseMs,
          endMs: baseMs + 40_000,
        }}
      />,
    );

    // Wait for single-lap outline + initial chunk attempt (which gets 429) -> retry button shown
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
    });
    expect(screen.getByText(/approximate car positions from openf1/i)).toBeInTheDocument();
    expect(screen.getByText(/no lateral \(left\/right\) track placement/i)).toBeInTheDocument();

    // Retry succeeds and plots both drivers on the OpenF1 outline
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));

    await waitFor(() => {
      expect(screen.getByText('2/2 cars')).toBeInTheDocument();
    });
    expect(screen.getByText('VER')).toBeInTheDocument();
    expect(screen.getByText('NOR')).toBeInTheDocument();
    // All location calls are strictly time-bounded
    const locationUrls = fetchMock.mock.calls.map(([u]) => String(u)).filter((u) => u.includes('/location'));
    expect(locationUrls.length).toBeGreaterThanOrEqual(2);
    for (const u of locationUrls) {
      expect(u).toContain('date>=');
      expect(u).toContain('date<=');
    }
  });

  it('aborts in-flight chunk request when seeking across chunk boundaries', async () => {
    const baseMs = Date.parse('2026-03-08T04:00:00.000Z');
    const lapSamples = makeLapSamples(baseMs, 40, 1);
    const abortSignals: AbortSignal[] = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('driver_number=1')) {
        return new Response(JSON.stringify(lapSamples), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (init?.signal) abortSignals.push(init.signal);
      // Hang the first chunk until aborted
      if (abortSignals.length === 1) {
        return new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('Aborted');
            err.name = 'AbortError';
            reject(err);
          });
        });
      }
      return new Response(
        JSON.stringify([
          { driver_number: 1, date: new Date(baseMs + 250_000).toISOString(), x: 100, y: 100 },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const { rerender } = render(
      <PitWallLiveTrackMap
        mode="replay"
        circuitName="Albert Park"
        drivers={sampleDrivers}
        season={2026}
        sessionKey={9912}
        sessionStartMs={baseMs}
        sessionEndMs={baseMs + 600_000}
        elapsedMs={10_000}
        isPlaying={false}
        outlineLapWindow={{
          driverNumber: '1',
          lapNumber: 2,
          startMs: baseMs,
          endMs: baseMs + 40_000,
        }}
      />,
    );

    await waitFor(() => {
      expect(abortSignals.length).toBe(1);
    });

    // Seek far forward into a later 2-minute chunk -> first chunk request must abort
    rerender(
      <PitWallLiveTrackMap
        mode="replay"
        circuitName="Albert Park"
        drivers={sampleDrivers}
        season={2026}
        sessionKey={9912}
        sessionStartMs={baseMs}
        sessionEndMs={baseMs + 600_000}
        elapsedMs={250_000}
        isPlaying={false}
        outlineLapWindow={{
          driverNumber: '1',
          lapNumber: 2,
          startMs: baseMs,
          endMs: baseMs + 40_000,
        }}
      />,
    );

    await waitFor(() => {
      expect(abortSignals[0].aborted).toBe(true);
      expect(screen.getByText('1/2 cars')).toBeInTheDocument();
    });
  });

  it('resolves live 2023+ session, builds outline from lap 2, and polls latest short location window', async () => {
    const startIso = '2026-07-05T14:00:00.000Z';
    const heartbeatIso = '2026-07-05T14:20:00.000Z';
    const heartbeatMs = Date.parse(heartbeatIso);
    const lapSamples = makeLapSamples(Date.parse('2026-07-05T14:01:30.000Z'), 40, 1);

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/sessions?year=2026')) {
        return new Response(
          JSON.stringify([
            {
              session_key: 7777,
              meeting_key: 555,
              session_name: 'Race',
              location: 'Silverstone',
              circuit_short_name: 'Silverstone',
              date_start: startIso,
              year: 2026,
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/laps?session_key=7777')) {
        return new Response(
          JSON.stringify([
            { driver_number: 1, lap_number: 2, date_start: '2026-07-05T14:01:30.000Z', lap_duration: 85, is_pit_out_lap: false },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/location?') && url.includes('driver_number=1')) {
        return new Response(JSON.stringify(lapSamples), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/location?')) {
        return new Response(
          JSON.stringify([
            { driver_number: 1, date: new Date(heartbeatMs - 2000).toISOString(), x: 400, y: 200 },
            { driver_number: 4, date: new Date(heartbeatMs - 1500).toISOString(), x: -300, y: -150 },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <PitWallLiveTrackMap
        mode="live"
        circuitName="Silverstone"
        flagRaw="All clear"
        drivers={sampleDrivers}
        liveSessionInfo={{
          Meeting: { Name: 'British Grand Prix', Location: 'Silverstone', Circuit: { ShortName: 'Silverstone' } },
          Name: 'Race',
          StartDate: startIso,
        }}
        heartbeatUtc={heartbeatIso}
        isLive={true}
        phase="live"
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('2/2 cars')).toBeInTheDocument();
    });
    expect(screen.getByText('VER')).toBeInTheDocument();
    expect(screen.getByText('NOR')).toBeInTheDocument();
  });

  it('prefetches the next 2-minute chunk in background while playing', async () => {
    const baseMs = Date.parse('2026-03-08T04:00:00.000Z');
    const lapSamples = makeLapSamples(baseMs, 40, 1);

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('driver_number=1')) {
        return new Response(JSON.stringify(lapSamples), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify([
          { driver_number: 1, date: new Date(baseMs + 50_000).toISOString(), x: 200, y: 100 },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <PitWallLiveTrackMap
        mode="replay"
        circuitName="Albert Park"
        drivers={sampleDrivers}
        season={2026}
        sessionKey={9912}
        sessionStartMs={baseMs}
        sessionEndMs={baseMs + 360_000}
        elapsedMs={50_000}
        isPlaying={true}
        outlineLapWindow={{
          driverNumber: '1',
          lapNumber: 2,
          startMs: baseMs,
          endMs: baseMs + 40_000,
        }}
      />,
    );

    // 1 single-lap outline call + 1 current chunk call + 1 background prefetch for next chunk
    await waitFor(() => {
      const locationUrls = fetchMock.mock.calls.map(([u]) => String(u)).filter((u) => u.includes('/location'));
      expect(locationUrls).toHaveLength(3);
    });
  });

  it('renders crisp dark-pill code labels with overlap avoidance when cars are co-located', async () => {
    const baseMs = Date.parse('2026-11-22T06:00:00.000Z');
    const lapSamples = makeLapSamples(baseMs, 40, 1);

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('driver_number=1')) {
        return new Response(JSON.stringify(lapSamples), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      // VER and NOR at the exact same coordinate
      return new Response(
        JSON.stringify([
          { driver_number: 1, date: new Date(baseMs + 10_000).toISOString(), x: 500, y: 200 },
          { driver_number: 4, date: new Date(baseMs + 10_000).toISOString(), x: 500, y: 200 },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const { container } = render(
      <PitWallLiveTrackMap
        mode="replay"
        circuitName="Las Vegas Strip"
        drivers={sampleDrivers}
        season={2025}
        sessionKey={9966}
        sessionStartMs={baseMs}
        sessionEndMs={baseMs + 300_000}
        elapsedMs={10_000}
        isPlaying={false}
        outlineLapWindow={{
          driverNumber: '1',
          lapNumber: 2,
          startMs: baseMs,
          endMs: baseMs + 40_000,
        }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('2/2 cars')).toBeInTheDocument();
    });

    const verGroup = container.querySelector('[data-driver-marker="VER"]');
    const norGroup = container.querySelector('[data-driver-marker="NOR"]');
    expect(verGroup?.querySelector('rect')).toBeInTheDocument();
    expect(norGroup?.querySelector('rect')).toBeInTheDocument();
    const verLabelY = Number(verGroup?.querySelector('text')?.getAttribute('y'));
    const norLabelY = Number(norGroup?.querySelector('text')?.getAttribute('y'));
    const verLabelX = Number(verGroup?.querySelector('text')?.getAttribute('x'));
    const norLabelX = Number(norGroup?.querySelector('text')?.getAttribute('x'));
    expect(verLabelX !== norLabelX || verLabelY !== norLabelY).toBe(true);
  });

  it('recovers replay outline via bounded multi-driver fallback when initial lap candidate has no points', async () => {
    const baseMs = Date.parse('2026-12-06T13:00:00.000Z');
    const driver4Lap = makeLapSamples(baseMs + 20_000, 40, 4);

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('driver_number=1')) {
        return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('driver_number=4')) {
        return new Response(JSON.stringify(driver4Lap), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/laps')) {
        return new Response(
          JSON.stringify([
            { driver_number: 4, lap_number: 5, date_start: new Date(baseMs + 20_000).toISOString(), lap_duration: 86 },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify([
          { driver_number: 4, date: new Date(baseMs + 10_000).toISOString(), x: 300, y: 150 },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <PitWallLiveTrackMap
        mode="replay"
        circuitName="Yas Marina"
        drivers={sampleDrivers}
        season={2026}
        sessionKey={9988}
        sessionStartMs={baseMs}
        sessionEndMs={baseMs + 600_000}
        elapsedMs={10_000}
        isPlaying={false}
        outlineCandidates={[
          { driverNumber: '1', lapNumber: 2, startMs: baseMs, endMs: baseMs + 45_000 },
          { driverNumber: '4', lapNumber: 5, startMs: baseMs + 20_000, endMs: baseMs + 65_000 },
        ]}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Outline: #4 L5')).toBeInTheDocument();
    });
    expect(screen.getByText('1/2 cars')).toBeInTheDocument();
  });
});
