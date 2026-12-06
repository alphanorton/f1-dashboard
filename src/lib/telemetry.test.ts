import test from 'node:test';
import assert from 'node:assert/strict';
import {
  pickBestLap,
  computeLapTimeWindow,
  summarizeTelemetry,
  buildAlignedTelemetryComparison,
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
