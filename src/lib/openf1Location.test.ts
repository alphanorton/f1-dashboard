import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildLocationQueryPath,
  buildTrackOutlineFromLap,
  clearOpenF1LocationCaches,
  downsampleLocationSamples,
  fetchLocationChunk,
  fetchSingleLapOutline,
  fetchSingleLapOutlineWithFallback,
  getChunkBounds,
  getChunksForPlayback,
  interpolateDriverPosition,
  layoutCarMarkers,
  LOCATION_CHUNK_MS,
  mergeDownsampledSeries,
  pickOpenF1OutlineLap,
  pickReplayOutlineLapCandidates,
  pickReplayOutlineLapWindow,
  projectLocationToSvg,
  type OpenF1LocationRaw,
} from './openf1Location';
import { configureOpenF1Client } from './openf1Client';
import { buildOpenF1ReplayDataset } from './sessionReplay';

function makeCircularLap(
  startMs: number,
  count: number,
  stepMs = 1000,
  driverNumber = 1,
): OpenF1LocationRaw[] {
  const out: OpenF1LocationRaw[] = [];
  for (let i = 0; i < count; i += 1) {
    const angle = (2 * Math.PI * i) / count;
    out.push({
      driver_number: driverNumber,
      date: new Date(startMs + i * stepMs).toISOString(),
      x: Math.round(Math.cos(angle) * 1000),
      y: Math.round(Math.sin(angle) * 600),
    });
  }
  return out;
}

describe('openf1Location chunking, downsampling & interpolation', () => {
  beforeEach(() => {
    clearOpenF1LocationCaches();
    configureOpenF1Client({ maxConcurrent: 4, minGapMs: 0, tryProxy: false });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('aligns timestamps to deterministic 2-minute chunks and plans playback prefetch', () => {
    const base = Date.parse('2026-03-08T04:00:00.000Z');
    const c0 = getChunkBounds(base + 15_000, LOCATION_CHUNK_MS);
    const c0Later = getChunkBounds(base + 95_000, LOCATION_CHUNK_MS);
    expect(c0.chunkIndex).toBe(c0Later.chunkIndex);
    expect(c0.endMs - c0.startMs).toBe(LOCATION_CHUNK_MS);

    const sessionEnd = base + 300_000;
    // Paused: never prefetches
    const pausedPlan = getChunksForPlayback(c0.startMs + 80_000, base, sessionEnd, false, LOCATION_CHUNK_MS);
    expect(pausedPlan.current.chunkIndex).toBe(c0.chunkIndex);
    expect(pausedPlan.prefetch).toBeNull();

    // Playing early in chunk (<25%): no prefetch yet
    const earlyPlay = getChunksForPlayback(c0.startMs + 5_000, base, sessionEnd, true, LOCATION_CHUNK_MS);
    expect(earlyPlay.prefetch).toBeNull();

    // Playing past 25% of chunk: schedules next chunk prefetch
    const midPlay = getChunksForPlayback(c0.startMs + 45_000, base, sessionEnd, true, LOCATION_CHUNK_MS);
    expect(midPlay.prefetch?.chunkIndex).toBe(c0.chunkIndex + 1);

    // Near session end: no prefetch past sessionEnd
    const tailPlay = getChunksForPlayback(sessionEnd - 5_000, base, sessionEnd, true, LOCATION_CHUNK_MS);
    expect(tailPlay.prefetch).toBeNull();
  });

  it('builds strictly time-bounded OpenF1 location query URLs', () => {
    const startMs = Date.parse('2026-03-08T04:00:00.000Z');
    const endMs = startMs + 120_000;
    const urlAll = buildLocationQueryPath({ sessionKey: 9912, startMs, endMs });
    expect(urlAll).toBe(
      '/location?session_key=9912&date>=2026-03-08T04:00:00.000Z&date<=2026-03-08T04:02:00.000Z',
    );

    const urlSingle = buildLocationQueryPath({ sessionKey: 9912, driverNumber: '1', startMs, endMs });
    expect(urlSingle).toContain('&driver_number=1&');
  });

  it('downsamples ~4 Hz OpenF1 samples to ~1 point per second per driver', () => {
    const t0 = Date.parse('2026-03-08T04:00:00.000Z');
    const raw: OpenF1LocationRaw[] = [
      // Second 0: 4 points -> should pick the one closest to t0 + 500ms
      { driver_number: 1, date: new Date(t0 + 100).toISOString(), x: 10, y: 10 },
      { driver_number: 1, date: new Date(t0 + 480).toISOString(), x: 15, y: 25 },
      { driver_number: 1, date: new Date(t0 + 800).toISOString(), x: 20, y: 30 },
      // Second 1: 2 points -> should pick t0 + 1500ms
      { driver_number: 1, date: new Date(t0 + 1500).toISOString(), x: 50, y: 60 },
      { driver_number: 1, date: new Date(t0 + 1900).toISOString(), x: 60, y: 70 },
      // Another driver + an invalid NaN point that should be ignored
      { driver_number: 4, date: new Date(t0 + 300).toISOString(), x: 200, y: 300 },
      { driver_number: 4, date: 'invalid-date', x: 999, y: 999 },
    ];

    const grouped = downsampleLocationSamples(raw, 1000);
    const d1 = grouped.get('1') ?? [];
    const d4 = grouped.get('4') ?? [];

    expect(d1).toHaveLength(2);
    expect(d1[0]).toEqual({ timeMs: t0 + 480, x: 15, y: 25 });
    expect(d1[1]).toEqual({ timeMs: t0 + 1500, x: 50, y: 60 });
    expect(d4).toHaveLength(1);
    expect(d4[0]).toEqual({ timeMs: t0 + 300, x: 200, y: 300 });
  });

  it('merges live sliding windows and prunes expired samples', () => {
    const t0 = 1_000_000;
    const prev = new Map([
      [
        '1',
        [
          { timeMs: t0, x: 1, y: 1 },
          { timeMs: t0 + 5_000, x: 5, y: 5 },
        ],
      ],
    ]);
    const incoming = new Map([
      [
        '1',
        [
          { timeMs: t0 + 5_500, x: 5.5, y: 5.5 },
          { timeMs: t0 + 10_000, x: 10, y: 10 },
        ],
      ],
    ]);

    const merged = mergeDownsampledSeries(prev, incoming, t0 + 2_000, 1000);
    const d1 = merged.get('1') ?? [];
    expect(d1.map((s) => s.x)).toEqual([5.5, 10]);
  });

  it('interpolates smoothly between adjacent points and guards large time gaps', () => {
    const samples = [
      { timeMs: 1_000, x: 0, y: 100 },
      { timeMs: 3_000, x: 200, y: 300 },
      { timeMs: 25_000, x: 1000, y: 1000 }, // > 10s gap
    ];

    // Linear midpoint between 1000 and 3000
    expect(interpolateDriverPosition(samples, 2_000)).toEqual({ x: 100, y: 200 });
    // Quarter point
    expect(interpolateDriverPosition(samples, 1_500)).toEqual({ x: 50, y: 150 });
    // Short lead-in before first point
    expect(interpolateDriverPosition(samples, 500)).toEqual({ x: 0, y: 100 });
    // Too far before first point
    expect(interpolateDriverPosition(samples, -5_000)).toBeNull();
    // Inside >10s gap far from endpoints -> returns null instead of teleporting
    expect(interpolateDriverPosition(samples, 14_000)).toBeNull();
    // Short hold right after last point
    expect(interpolateDriverPosition(samples, 27_000)).toEqual({ x: 1000, y: 1000 });
    // Expired long after last point
    expect(interpolateDriverPosition(samples, 35_000)).toBeNull();
  });

  it('builds a closed SVG outline from one lap of location points and projects coordinates consistently', () => {
    const t0 = Date.parse('2026-03-08T04:01:00.000Z');
    const raw = makeCircularLap(t0, 80, 1000, 1);
    const samples = downsampleLocationSamples(raw, 500).get('1') ?? [];

    const outline = buildTrackOutlineFromLap({
      sessionKey: 9912,
      driverNumber: '1',
      lapNumber: 2,
      samples,
    });

    expect(outline).not.toBeNull();
    expect(outline!.pathD.startsWith('M')).toBe(true);
    expect(outline!.pathD.endsWith('Z')).toBe(true);
    expect(outline!.startPoint).not.toBeNull();

    const [bx0, by0, bx1, by1] = outline!.viewBoxBounds;
    const projected = projectLocationToSvg({ x: 1000, y: 0 }, outline!.transform);
    expect(projected.x).toBeGreaterThan(200);
    expect(projected.x).toBeLessThan(bx1);
    expect(projected.x).toBeGreaterThan(bx0);
    expect(projected.y).toBeGreaterThan(by0);
    expect(projected.y).toBeLessThan(by1);

    // Rejects too few samples
    expect(
      buildTrackOutlineFromLap({
        sessionKey: 9912,
        driverNumber: '1',
        lapNumber: 2,
        samples: samples.slice(0, 5),
      }),
    ).toBeNull();
  });

  it('picks a clean single-lap outline window from replay datasets and OpenF1 lap lists', () => {
    const dataset = buildOpenF1ReplayDataset({
      season: 2026,
      round: 1,
      raceName: 'Australian GP',
      sessionName: 'Race',
      sessionKey: 9912,
      drivers: [{ driver_number: 1, name_acronym: 'VER' }],
      positions: [{ driver_number: 1, date: '2026-03-08T04:00:00Z', position: 1 }],
      laps: [
        { driver_number: 1, lap_number: 1, date_start: '2026-03-08T04:00:00Z', lap_duration: 90, is_pit_out_lap: true },
        { driver_number: 1, lap_number: 2, date_start: '2026-03-08T04:01:30Z', lap_duration: 84 },
      ],
    });
    const replayWin = pickReplayOutlineLapWindow(dataset!);
    expect(replayWin).not.toBeNull();
    expect(replayWin!.driverNumber).toBe('1');
    expect(replayWin!.lapNumber).toBe(2);

    const openF1Win = pickOpenF1OutlineLap([
      { driver_number: 4, lap_number: 2, date_start: '2026-03-08T04:01:30Z', lap_duration: 82.5, is_pit_out_lap: false },
    ]);
    expect(openF1Win?.driverNumber).toBe('4');
    expect(openF1Win?.lapNumber).toBe(2);
  });

  it('caches fetched chunks and single-lap outlines in memory without duplicate network calls', async () => {
    const t0 = Date.parse('2026-03-08T04:00:00.000Z');
    const lapRaw = makeCircularLap(t0, 60, 1000, 1);

    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify(lapRaw), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const outline1 = await fetchSingleLapOutline({
      sessionKey: 9912,
      lapWindow: { driverNumber: '1', lapNumber: 2, startMs: t0, endMs: t0 + 60_000 },
    });
    const outline2 = await fetchSingleLapOutline({
      sessionKey: 9912,
      lapWindow: { driverNumber: '1', lapNumber: 2, startMs: t0, endMs: t0 + 60_000 },
    });

    expect(outline1).not.toBeNull();
    expect(outline2).toEqual(outline1);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const chunk = getChunkBounds(t0, LOCATION_CHUNK_MS);
    const c1 = await fetchLocationChunk({ sessionKey: 9912, chunk });
    const c2 = await fetchLocationChunk({ sessionKey: 9912, chunk });
    expect(c1.byDriver.get('1')?.length).toBeGreaterThan(0);
    expect(c2).toBe(c1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('strips stray (0,0)/spike outliers and fits wide/tall circuits tightly to their aspect ratio', () => {
    const t0 = Date.parse('2026-11-22T06:00:00.000Z');
    // Offset loop far from origin (like Yas Marina) + stray (0,0) and single-frame spike + 3:1 wide proportion
    const raw: OpenF1LocationRaw[] = Array.from({ length: 60 }, (_, i) => {
      const a = (2 * Math.PI * i) / 60;
      return {
        driver_number: 1,
        date: new Date(t0 + i * 1000).toISOString(),
        x: Math.round(8000 + Math.cos(a) * 1500),
        y: Math.round(8000 + Math.sin(a) * 450),
      };
    });
    raw.splice(15, 0, { driver_number: 1, date: new Date(t0 + 15_500).toISOString(), x: 0, y: 0 });
    raw.splice(30, 0, { driver_number: 1, date: new Date(t0 + 30_500).toISOString(), x: 25000, y: 25000 });

    const samples = downsampleLocationSamples(raw, 500).get('1') ?? [];
    const outline = buildTrackOutlineFromLap({
      sessionKey: 9955,
      driverNumber: '1',
      lapNumber: 3,
      samples,
    });

    expect(outline).not.toBeNull();
    // Outliers stripped -> wide aspect ratio preserved (width noticeably greater than height)
    expect(outline!.width / outline!.height).toBeGreaterThan(2.0);
    // Start point should remain well inside main loop rather than shrunk to a tiny corner
    expect(outline!.startPoint!.x).toBeGreaterThan(300);
  });

  it('separates overlapping driver label pills around bunched cars while keeping leaders on top', () => {
    const positioned = layoutCarMarkers(
      [
        { driverNumber: '1', code: 'VER', teamColor: '#3671C6', position: 1 },
        { driverNumber: '4', code: 'NOR', teamColor: '#FF8000', position: 2 },
        { driverNumber: '16', code: 'LEC', teamColor: '#E80020', position: 3 },
      ].map((d) => ({ ...d, x: 200, y: 120 })),
      1,
      [-40, -35, 440, 295],
    );

    expect(positioned).toHaveLength(3);
    // Rendered back-to-front so P1 leader is last in DOM order (on top)
    expect(positioned[positioned.length - 1].code).toBe('VER');

    // No two label pills should overlap
    for (let i = 0; i < positioned.length; i += 1) {
      const a = positioned[i];
      for (let j = i + 1; j < positioned.length; j += 1) {
        const b = positioned[j];
        const overlapsX = Math.abs(a.labelX - b.labelX) < (a.pillW + b.pillW) / 2;
        const overlapsY = Math.abs(a.labelY - b.labelY) < (a.pillH + b.pillH) / 2;
        expect(overlapsX && overlapsY).toBe(false);
      }
    }
  });

  it('falls back across multiple drivers/laps and bounded short windows before returning null', async () => {
    const t0 = Date.parse('2026-12-06T13:00:00.000Z');
    const dataset = buildOpenF1ReplayDataset({
      season: 2026,
      round: 24,
      raceName: 'Abu Dhabi Grand Prix',
      sessionName: 'Race',
      sessionKey: 9999,
      drivers: [
        { driver_number: 1, name_acronym: 'VER' },
        { driver_number: 4, name_acronym: 'NOR' },
      ],
      positions: [
        { driver_number: 1, date: new Date(t0).toISOString(), position: 1 },
        { driver_number: 4, date: new Date(t0).toISOString(), position: 2 },
      ],
      laps: [
        // Missing explicit lap_duration on first lap; derived from next lap timestamp
        { driver_number: 1, lap_number: 2, date_start: new Date(t0 + 90_000).toISOString(), lap_duration: null },
        { driver_number: 1, lap_number: 3, date_start: new Date(t0 + 178_000).toISOString(), lap_duration: 87 },
        { driver_number: 4, lap_number: 2, date_start: new Date(t0 + 91_000).toISOString(), lap_duration: 86 },
      ],
    });

    const candidates = pickReplayOutlineLapCandidates(dataset!);
    expect(candidates.length).toBeGreaterThanOrEqual(2);
    expect(new Set(candidates.map((c) => c.driverNumber)).size).toBe(2);

    const validLap = makeCircularLap(t0 + 91_000, 45, 1000, 4);
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('driver_number=4')) {
        return new Response(JSON.stringify(validLap), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    vi.stubGlobal('fetch', fetchMock);

    const outline = await fetchSingleLapOutlineWithFallback({
      sessionKey: 9999,
      candidates,
      driverNumbers: ['1', '4'],
      sessionStartMs: t0,
      sessionEndMs: t0 + 300_000,
    });
    expect(outline).not.toBeNull();
    expect(outline!.driverNumber).toBe('4');

    // When all bounded windows genuinely have empty location data, returns null honestly
    clearOpenF1LocationCaches();
    const emptyFetch = vi.fn(
      async () => new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } }),
    );
    vi.stubGlobal('fetch', emptyFetch);
    const missing = await fetchSingleLapOutlineWithFallback({
      sessionKey: 9998,
      candidates: [],
      driverNumbers: ['1', '4'],
      sessionStartMs: t0,
      sessionEndMs: t0 + 600_000,
      fallbackAnchorMs: t0 + 300_000,
    });
    expect(missing).toBeNull();
    // All location calls remained short bounded windows (never omitted date>= or date<=)
    for (const [callUrl] of emptyFetch.mock.calls) {
      const u = String(callUrl);
      if (u.includes('/location')) {
        expect(u).toContain('date>=');
        expect(u).toContain('date<=');
        expect(u).toContain('driver_number=');
      }
    }
  });
});
