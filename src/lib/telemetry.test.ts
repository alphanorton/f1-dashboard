import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  pickBestLap,
  computeLapTimeWindow,
  summarizeTelemetry,
  buildAlignedTelemetryComparison,
  compareTelemetry,
  sectorDeltaSummary,
  type TelemetryLap,
  type TelemetryCarSample,
} from './telemetry.ts';

test('pickBestLap ignores pit-out laps and invalid durations when clean timed laps exist', () => {
  const laps: TelemetryLap[] = [
    { lap_number: 1, driver_number: 4, lap_duration: 78.5, is_pit_out_lap: true, date_start: '2025-05-04T19:00:00Z' },
    { lap_number: 2, driver_number: 4, lap_duration: 85.4, is_pit_out_lap: false, date_start: '2025-05-04T19:02:00Z' },
    { lap_number: 3, driver_number: 4, lap_duration: 83.2, is_pit_out_lap: false, date_start: '2025-05-04T19:04:00Z' },
    { lap_number: 4, driver_number: 4, lap_duration: null, is_pit_out_lap: false, date_start: '2025-05-04T19:06:00Z' },
  ];
  const best = pickBestLap(laps);
  assert.equal(best?.lap_number, 3);
});

test('computeLapTimeWindow produces padded ISO bounds around date_start + lap_duration', () => {
  const lap: TelemetryLap = {
    lap_number: 5,
    driver_number: 1,
    lap_duration: 80,
    date_start: '2025-05-04T19:00:00.000Z',
  };
  const win = computeLapTimeWindow(lap);
  assert.ok(win);
  assert.equal(win.durationSec, 80);
  assert.equal(win.startMs, Date.parse('2025-05-04T19:00:00.000Z'));
  assert.equal(win.endMs, Date.parse('2025-05-04T19:01:20.000Z'));
  assert.ok(Date.parse(win.startIso) < win.startMs);
  assert.ok(Date.parse(win.endIso) > win.endMs);
});

test('buildAlignedTelemetryComparison aligns two laps of different durations onto 0..100% progress', () => {
  const lapA: TelemetryLap = { lap_number: 1, driver_number: 1, lap_duration: 100, date_start: '2025-05-04T19:00:00.000Z' };
  const lapB: TelemetryLap = { lap_number: 2, driver_number: 4, lap_duration: 80, date_start: '2025-05-04T19:05:00.000Z' };

  const samplesA: TelemetryCarSample[] = [
    { date: '2025-05-04T19:00:00.000Z', speed: 200, rpm: 10000, n_gear: 5, throttle: 100, brake: 0, drs: 0 },
    { date: '2025-05-04T19:00:50.000Z', speed: 300, rpm: 11800, n_gear: 8, throttle: 100, brake: 0, drs: 12 },
    { date: '2025-05-04T19:01:40.000Z', speed: 120, rpm: 8000, n_gear: 3, throttle: 0, brake: 100, drs: 0 },
  ];
  const samplesB: TelemetryCarSample[] = [
    { date: '2025-05-04T19:05:00.000Z', speed: 210, rpm: 10200, n_gear: 5, throttle: 100, brake: 0, drs: 0 },
    { date: '2025-05-04T19:05:40.000Z', speed: 290, rpm: 11500, n_gear: 8, throttle: 100, brake: 0, drs: 0 },
    { date: '2025-05-04T19:06:20.000Z', speed: 110, rpm: 7900, n_gear: 3, throttle: 0, brake: 100, drs: 0 },
  ];

  const aligned = buildAlignedTelemetryComparison(samplesA, samplesB, lapA, lapB, 10);
  assert.equal(aligned.length, 11);
  assert.equal(aligned[0].progress, 0);
  assert.equal(aligned[0].speedA, 200);
  assert.equal(aligned[0].speedB, 210);
  assert.equal(aligned[0].speedDelta, -10);

  assert.equal(aligned[5].progress, 50);
  assert.equal(aligned[5].speedA, 300);
  assert.equal(aligned[5].speedB, 290);
  assert.equal(aligned[5].speedDelta, 10);

  assert.equal(aligned[10].progress, 100);
  assert.equal(aligned[10].brakeA, 100);
});

test('summarizeTelemetry calculates top speed, average speed, throttle %, and braking %', () => {
  const lap: TelemetryLap = { lap_number: 1, driver_number: 1, lap_duration: 30, date_start: '2025-05-04T19:00:00.000Z' };
  const win = computeLapTimeWindow(lap);
  const samples: TelemetryCarSample[] = [
    { date: '2025-05-04T19:00:00.000Z', speed: 200, rpm: 10000, n_gear: 5, throttle: 100, brake: 0, drs: 12 },
    { date: '2025-05-04T19:00:10.000Z', speed: 320, rpm: 12000, n_gear: 8, throttle: 100, brake: 0, drs: 12 },
    { date: '2025-05-04T19:00:20.000Z', speed: 140, rpm: 8200, n_gear: 3, throttle: 20, brake: 100, drs: 0 },
    { date: '2025-05-04T19:00:30.000Z', speed: 220, rpm: 10500, n_gear: 6, throttle: 80, brake: 0, drs: 0 },
  ];
  const summary = summarizeTelemetry(samples, win);
  assert.ok(summary);
  assert.equal(summary.topSpeed, 320);
  assert.equal(summary.avgSpeed, 220);
  assert.equal(summary.fullThrottlePct, 50);
  assert.equal(summary.brakingPct, 25);
  assert.equal(summary.drsPct, 50);
  assert.equal(summary.maxRpm, 12000);
});

// ---- helpers for the cases below ----------------------------------------------------------
const T0 = Date.parse('2025-05-04T19:00:00.000Z');
const iso = (offsetSec: number) => new Date(T0 + offsetSec * 1000).toISOString();

/** Dense (4 Hz) samples from a speed function of time, like real OpenF1 car_data. */
function denseSamples(durationSec: number, speedAt: (t: number) => number, extra: Partial<TelemetryCarSample> = {}): TelemetryCarSample[] {
  const out: TelemetryCarSample[] = [];
  for (let t = 0; t <= durationSec + 1e-9; t += 0.25) {
    out.push({ date: iso(t), speed: speedAt(t), rpm: 10000, n_gear: 5, throttle: 100, brake: 0, drs: 0, ...extra });
  }
  return out;
}

test('distance alignment compares the same spot on track, time alignment does not', () => {
  // Both cars run 1388.9 m slowly, then 4166.7 m fast, but at different speeds,
  // so the switch happens at 50 % of lap time for A and at 44 % for B. Both are at 25 % of distance.
  const lapA: TelemetryLap = { lap_number: 1, driver_number: 1, lap_duration: 100, date_start: iso(0) };
  const lapB: TelemetryLap = { lap_number: 1, driver_number: 2, lap_duration: 75, date_start: iso(0) };
  const samplesA = denseSamples(100, (t) => (t < 50 ? 100 : 300));
  const samplesB = denseSamples(75, (t) => (t < 33.3333 ? 150 : 360));

  const dist = compareTelemetry(samplesA, samplesB, lapA, lapB, { alignBy: 'distance' });
  assert.equal(dist.alignment, 'distance');
  assert.equal(dist.points[40].speedA, 300);
  assert.equal(dist.points[40].speedB, 360);
  assert.equal(dist.points[10].speedA, 100);
  assert.equal(dist.points[10].speedB, 150);

  const time = compareTelemetry(samplesA, samplesB, lapA, lapB, { alignBy: 'time' });
  assert.equal(time.alignment, 'time');
  assert.equal(time.points[40].speedA, 100); // A is still in its slow part at 40 % of lap time
  assert.equal(time.points[40].speedB, 150);
  assert.equal(time.points[40].deltaTime, null);
});

test('distance alignment yields a cumulative time delta that ends at the lap-time difference', () => {
  const lapA: TelemetryLap = { lap_number: 1, driver_number: 1, lap_duration: 100, date_start: iso(0) };
  const lapB: TelemetryLap = { lap_number: 1, driver_number: 2, lap_duration: 75, date_start: iso(0) };
  const cmp = compareTelemetry(
    denseSamples(100, (t) => (t < 50 ? 100 : 300)),
    denseSamples(75, (t) => (t < 33.3333 ? 150 : 360)),
    lapA,
    lapB,
    { alignBy: 'distance' },
  );
  assert.equal(cmp.points[0].deltaTime, 0);
  // A reaches the 25 % mark after 50 s, B after 33.3 s.
  assert.ok(Math.abs((cmp.points[25].deltaTime as number) - 16.667) < 0.6);
  // Positive means B was ahead; at the line the gap equals the lap-time difference (25 s).
  assert.ok(Math.abs((cmp.points[100].deltaTime as number) - 25) < 0.6);
});

test('distance alignment falls back to time when car data has holes', () => {
  const lapA: TelemetryLap = { lap_number: 1, driver_number: 1, lap_duration: 100, date_start: iso(0) };
  const lapB: TelemetryLap = { lap_number: 1, driver_number: 2, lap_duration: 80, date_start: iso(0) };
  const sparse: TelemetryCarSample[] = [
    { date: iso(0), speed: 200, rpm: 10000, n_gear: 5, throttle: 100, brake: 0, drs: 0 },
    { date: iso(50), speed: 300, rpm: 11000, n_gear: 8, throttle: 100, brake: 0, drs: 0 },
    { date: iso(100), speed: 120, rpm: 8000, n_gear: 3, throttle: 0, brake: 100, drs: 0 },
  ];
  const cmp = compareTelemetry(sparse, denseSamples(80, () => 200), lapA, lapB, { alignBy: 'distance' });
  assert.equal(cmp.requested, 'distance');
  assert.equal(cmp.alignment, 'time');
});

test('holes in the data stay empty instead of being filled with edge values', () => {
  const lap: TelemetryLap = { lap_number: 1, driver_number: 1, lap_duration: 100, date_start: iso(0) };
  // Car data only for the first 30 s of the lap.
  const partial = denseSamples(30, () => 250);
  const cmp = compareTelemetry(partial, [], lap, null, { alignBy: 'time' });
  assert.equal(cmp.points[10].speedA, 250);
  assert.equal(cmp.points[60].speedA, null);
  assert.equal(cmp.points[100].speedA, null);
  assert.equal(cmp.points[60].speedDelta, null);
  assert.ok((cmp.coverageA as number) > 0.29 && (cmp.coverageA as number) < 0.31);
});

test('brake, gear and DRS are not interpolated between samples', () => {
  const lap: TelemetryLap = { lap_number: 1, driver_number: 1, lap_duration: 20, date_start: iso(0) };
  const samples: TelemetryCarSample[] = [
    { date: iso(0), speed: 300, rpm: 12000, n_gear: 8, throttle: 100, brake: 0, drs: 12 },
    { date: iso(1), speed: 100, rpm: 8000, n_gear: 3, throttle: 0, brake: 100, drs: 0 },
    { date: iso(20), speed: 100, rpm: 8000, n_gear: 3, throttle: 0, brake: 100, drs: 0 },
  ];
  // 4 % of 20 s = 0.8 s: between the first two samples, closer to the second.
  const pt = compareTelemetry(samples, [], lap, null, { steps: 25, alignBy: 'time' }).points.find((x) => x.progress === 4);
  assert.ok(pt);
  assert.ok(pt.brakeA === 0 || pt.brakeA === 100);
  assert.ok(pt.gearA === 8 || pt.gearA === 3);
  assert.ok(pt.speedA !== null && pt.speedA > 100 && pt.speedA < 300); // continuous channels still blend
});

test('samples without a usable speed are dropped, not drawn as 0 km/h', () => {
  const lap: TelemetryLap = { lap_number: 1, driver_number: 1, lap_duration: 30, date_start: iso(0) };
  const win = computeLapTimeWindow(lap);
  const samples: TelemetryCarSample[] = [
    { date: iso(0), speed: 200, rpm: 10000, n_gear: 5, throttle: 100, brake: 0, drs: 0 },
    { date: iso(10), speed: Number.NaN, rpm: 10000, n_gear: 5, throttle: 100, brake: 0, drs: 0 },
    { date: iso(20), speed: 260, rpm: 10000, n_gear: 6, throttle: 100, brake: 0, drs: 0 },
  ];
  const summary = summarizeTelemetry(samples, win);
  assert.ok(summary);
  assert.equal(summary.sampleCount, 2);
  assert.equal(summary.avgSpeed, 230);
});


test('sectorDeltaSummary names where time was lost', () => {
  const lapA: TelemetryLap = {
    lap_number: 12, driver_number: 4, lap_duration: 90.0, date_start: '2025-03-01T14:20:00Z',
    duration_sector_1: 28.0, duration_sector_2: 37.5, duration_sector_3: 24.5,
  };
  const lapB: TelemetryLap = {
    lap_number: 12, driver_number: 1, lap_duration: 89.7, date_start: '2025-03-01T14:20:00Z',
    duration_sector_1: 28.1, duration_sector_2: 37.2, duration_sector_3: 24.4,
  };
  const result = sectorDeltaSummary(lapA, lapB, 'NOR', 'VER');
  assert.equal(result.biggestLossSector, 2);
  assert.match(result.summary ?? '', /NOR lost most time in sector 2/);
  assert.match(result.summary ?? '', /clawing some back in sector 1/);
  assert.equal(sectorDeltaSummary(null, lapB, 'NOR', 'VER').summary, null);
  const missing = sectorDeltaSummary({ ...lapA, duration_sector_2: null }, lapB, 'NOR', 'VER');
  assert.equal(missing.sectors[1].deltaSec, null);
});
