import { describe, expect, it } from 'vitest';
import {
  circularMedianFrac,
  clusterDrsZones,
  distanceFracAtTime,
  drsIntervalsForLap,
  isValidTrackZonesEntry,
  lapFracToPathFrac,
  lapSegmentDash,
  sectorIntervals,
  type TimedPoint,
} from './trackZones';
import zonesFile from '../../public/data/track-zones.json';
import trackPaths from '../../public/data/track-paths.json';
import { isValidTrackPath, trackPathSlugForCircuitId } from './trackPaths';

/** Square loop trace, 100 units per side, one sample per second. */
function squareTrace(): TimedPoint[] {
  const pts: TimedPoint[] = [];
  const corners = [
    [0, 0],
    [100, 0],
    [100, 100],
    [0, 100],
    [0, 0],
  ];
  let t = 0;
  for (let s = 0; s < 4; s++) {
    for (let i = 0; i < 10; i++) {
      const r = i / 10;
      pts.push({
        t: t++ * 1000,
        x: corners[s][0] + r * (corners[s + 1][0] - corners[s][0]),
        y: corners[s][1] + r * (corners[s + 1][1] - corners[s][1]),
      });
    }
  }
  pts.push({ t: 40_000, x: 0, y: 0 });
  return pts;
}

describe('distanceFracAtTime', () => {
  it('maps timestamps to lap-distance fractions, not time fractions', () => {
    const trace = squareTrace();
    expect(distanceFracAtTime(trace, 0, 0, 40_000)).toBeCloseTo(0);
    expect(distanceFracAtTime(trace, 10_000, 0, 40_000)).toBeCloseTo(0.25);
    expect(distanceFracAtTime(trace, 25_000, 0, 40_000)).toBeCloseTo(0.625);
    expect(distanceFracAtTime(trace, 40_000, 0, 40_000)).toBeCloseTo(1);
    expect(distanceFracAtTime([], 0, 0, 1)).toBeNull();
  });
});

describe('drsIntervalsForLap', () => {
  it('joins a zone wrapping start/finish and drops noise runs', () => {
    const trace = squareTrace();
    const samples = [];
    for (let s = 0; s <= 40; s++) {
      // Open at lap start (wrap), closed 5-15s, open 15-20s, closed, open 37s-end.
      const open = s <= 4 || (s >= 15 && s <= 19) || s >= 37;
      samples.push({ t: s * 1000, drs: open ? 12 : 8 });
    }
    const intervals = drsIntervalsForLap(samples, trace, 0, 40_000);
    expect(intervals).toHaveLength(2);
    expect(intervals[0][0]).toBeCloseTo(0.3625, 3); // 14.5s boundary midpoint
    expect(intervals[1][0]).toBeGreaterThan(0.9);
    expect(intervals[1][1]).toBeGreaterThan(1); // wraps S/F
    expect(intervals[1][1] - intervals[1][0]).toBeCloseTo(0.2, 1);
  });

  it('returns nothing when the flap never opens (e.g. drs=9 feed)', () => {
    const trace = squareTrace();
    const samples = Array.from({ length: 41 }, (_, s) => ({ t: s * 1000, drs: 9 }));
    expect(drsIntervalsForLap(samples, trace, 0, 40_000)).toEqual([]);
  });
});

describe('clusterDrsZones', () => {
  it('clusters across laps with median edges and requires repeat sightings', () => {
    const zones = clusterDrsZones([
      [
        [0.1, 0.2],
        [0.97, 1.08],
        [0.5, 0.51], // one-lap noise
      ],
      [
        [0.11, 0.21],
        [0.96, 1.07],
      ],
      [
        [0.09, 0.19],
        [0.98, 1.09],
      ],
    ]);
    expect(zones).toHaveLength(2);
    expect(zones[0][0]).toBeCloseTo(0.1);
    expect(zones[1][0]).toBeCloseTo(0.97);
    expect(zones[1][1]).toBeGreaterThan(1);
  });

  it('circular median handles wrap-around starts', () => {
    expect(circularMedianFrac([0.99, 0.01, 0.0])).toBeCloseTo(0, 2);
  });
});

describe('lap fraction to outline mapping', () => {
  it('applies offset and direction modulo 1', () => {
    expect(lapFracToPathFrac(0, 0.6, 1)).toBeCloseTo(0.6);
    expect(lapFracToPathFrac(0.5, 0.6, 1)).toBeCloseTo(0.1);
    expect(lapFracToPathFrac(0.5, 0.6, -1)).toBeCloseTo(0.1);
    expect(lapFracToPathFrac(0.25, 0.6, -1)).toBeCloseTo(0.35);
  });

  it('dash segment covers exactly the lap interval in both directions', () => {
    const fwd = lapSegmentDash(0.9, 1.1, 0, 1);
    expect(fwd.strokeDasharray).toBe('200.00 800.00');
    expect(fwd.strokeDashoffset).toBeCloseTo(-900);
    const rev = lapSegmentDash(0.1, 0.3, 0.5, -1);
    // Path coords: start at 0.4, segment runs backwards to 0.2.
    expect(rev.strokeDashoffset).toBeCloseTo(-200);
  });

  it('sector intervals partition the lap', () => {
    expect(sectorIntervals([0.33, 0.72])).toEqual([
      [0, 0.33],
      [0.33, 0.72],
      [0.72, 1],
    ]);
  });
});

describe('bundled track-zones snapshot', () => {
  const circuits = zonesFile.circuits as Record<string, unknown>;

  it('every entry is valid and coverage is explicit', () => {
    const ids = Object.keys(circuits);
    expect(ids).toHaveLength(30);
    for (const id of ids) expect(isValidTrackZonesEntry(circuits[id]), id).toBe(true);
    const derived = ids.filter(
      (id) => (circuits[id] as { status: string }).status === 'derived',
    );
    const unavailable = ids.filter(
      (id) => (circuits[id] as { status: string }).status === 'unavailable',
    );
    expect(derived).toHaveLength(26);
    expect(unavailable.sort()).toEqual(['istanbul_park', 'paul_ricard', 'portimao', 'sochi']);
  });

  it('derived entries have plausible sectors, DRS counts and an outline', () => {
    const expectedDrs: Record<string, number> = {
      albert_park: 4, bahrain: 3, jeddah: 3, imola: 1, monaco: 1, spa: 2,
      marina_bay: 4, silverstone: 2, monza: 2, suzuka: 1, lusail: 1,
    };
    for (const [id, entry] of Object.entries(circuits)) {
      const e = entry as {
        status: string;
        sectorBoundariesLapFrac?: [number, number];
        drsZonesLapFrac?: Array<[number, number]>;
        season?: number;
      };
      if (e.status !== 'derived') continue;
      const [b1, b2] = e.sectorBoundariesLapFrac!;
      expect(b1, id).toBeGreaterThan(0.15);
      expect(b1, id).toBeLessThan(0.55);
      expect(b2, id).toBeGreaterThan(b1);
      expect(b2, id).toBeLessThan(0.9);
      if (id in expectedDrs) expect(e.drsZonesLapFrac, id).toHaveLength(expectedDrs[id]);
      const slug = trackPathSlugForCircuitId(id);
      expect(slug, id).not.toBeNull();
      expect(isValidTrackPath((trackPaths as Record<string, unknown>)[slug!]), id).toBe(true);
    }
  });

  it('Bahrain/Jeddah/Imola outlines are present and telemetry-derived', () => {
    for (const slug of ['bahrain', 'jeddah', 'imola']) {
      const path = (trackPaths as Record<string, { source?: string }>)[slug];
      expect(isValidTrackPath(path), slug).toBe(true);
      expect(path.source, slug).toBe('openf1-location');
    }
  });
});
