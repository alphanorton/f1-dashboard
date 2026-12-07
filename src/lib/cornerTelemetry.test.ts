import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  alignLocationsToTrack,
  buildCircuitCornerTelemetry,
  classifyBraking,
  classifyCornerSpeed,
  sampleSvgPathUniform,
  speedToHeatColor,
} from './cornerTelemetry.ts';
import type { TrackPath } from './trackPaths.ts';

function circlePath(cx: number, cy: number, r: number): TrackPath {
  const k = 0.5522847498 * r;
  const d =
    `M${cx + r},${cy}` +
    `C${cx + r},${cy + k} ${cx + k},${cy + r} ${cx},${cy + r}` +
    `C${cx - k},${cy + r} ${cx - r},${cy + k} ${cx - r},${cy}` +
    `C${cx - r},${cy - k} ${cx - k},${cy - r} ${cx},${cy - r}` +
    `C${cx + k},${cy - r} ${cx + r},${cy - k} ${cx + r},${cy}Z`;
  return { w: 1000, h: 1000, d, bbox: [cx - r, cy - r, cx + r, cy + r] };
}

test('sampleSvgPathUniform returns uniform samples along closed cubic Bezier track', () => {
  const track = circlePath(500, 400, 200);
  const pts = sampleSvgPathUniform(track.d, 100);
  assert.equal(pts.length, 100);
  const radii = pts.map((p) => Math.hypot(p.x - 500, p.y - 400));
  for (const r of radii) {
    assert.ok(Math.abs(r - 200) < 2, `expected radius ~200, got ${r}`);
  }
});

test('alignLocationsToTrack recovers rotated & Y-flipped coordinates with tiny RMSE', () => {
  const track = circlePath(500, 400, 200);
  const trackPts = sampleSvgPathUniform(track.d, 200);
  // Create rotated OpenF1-like coordinates for an ellipse/oval with slight asymmetry
  const trackRaw = JSON.parse(fs.readFileSync(new URL('../../public/data/track-paths.json', import.meta.url), 'utf8'));
  const tp = trackRaw.albert_park as TrackPath;
  const sampled = sampleSvgPathUniform(tp.d, 180);
  const rad = (73 * Math.PI) / 180;
  const locPts = sampled.map((p) => {
    const dx = p.x * 12;
    const dy = -p.y * 12; // flipped Y + scaled by 12x
    return {
      x: dx * Math.cos(rad) - dy * Math.sin(rad) + 1500,
      y: dx * Math.sin(rad) + dy * Math.cos(rad) - 900,
    };
  });

  const aligned = alignLocationsToTrack(locPts, sampled);
  assert.equal(aligned.points.length, sampled.length);
  assert.ok(aligned.rmsePx < 2.5, `expected alignment RMSE < 2.5px, got ${aligned.rmsePx}`);
});

test('buildCircuitCornerTelemetry extracts average speed and gear at braking corners on a synthetic circuit', () => {
  const trackRaw = JSON.parse(fs.readFileSync(new URL('../../public/data/track-paths.json', import.meta.url), 'utf8'));
  const tp = trackRaw.monza as TrackPath;
  const sampled = sampleSvgPathUniform(tp.d, 160);

  const t0 = Date.parse('2026-09-05T14:00:00.000Z');
  const lapDurationSec = 80;
  const locations = sampled.map((p, i) => ({
    date: new Date(t0 + (i / sampled.length) * lapDurationSec * 1000).toISOString(),
    x: p.x * 10 + 500,
    y: -p.y * 10 + 200,
  }));

  // Inject 3 distinct heavy braking corners at indices 25, 80, 125
  const carSamples = sampled.map((_, i) => {
    const d1 = Math.abs(i - 25);
    const d2 = Math.abs(i - 80);
    const d3 = Math.abs(i - 125);
    let speed = 320;
    let gear = 8;
    let throttle = 100;
    let brake = 0;

    if (d1 <= 5) {
      speed = 78 + d1 * 22;
      gear = d1 <= 2 ? 2 : 4;
      throttle = d1 <= 2 ? 10 : 60;
      brake = i < 25 ? 95 : 0;
    } else if (d2 <= 5) {
      speed = 118 + d2 * 20;
      gear = d2 <= 2 ? 3 : 5;
      throttle = d2 <= 2 ? 25 : 70;
      brake = i < 80 ? 80 : 0;
    } else if (d3 <= 5) {
      speed = 162 + d3 * 18;
      gear = d3 <= 2 ? 4 : 6;
      throttle = d3 <= 2 ? 55 : 85;
      brake = i < 125 ? 45 : 0;
    }

    return {
      date: new Date(t0 + (i / sampled.length) * lapDurationSec * 1000).toISOString(),
      speed,
      n_gear: gear,
      throttle,
      brake,
    };
  });

  const result = buildCircuitCornerTelemetry({
    circuitId: 'monza',
    circuitSlug: 'monza',
    season: 2026,
    sessionKey: 11357,
    sessionName: 'Qualifying',
    driverNumber: 1,
    driverCode: 'NOR',
    driverName: 'Lando Norris',
    lapNumber: 12,
    lapStartIso: new Date(t0).toISOString(),
    lapDurationSec,
    trackPath: tp,
    locations,
    carSamples,
  });

  assert.ok(result, 'expected telemetry dataset');
  assert.ok(result.alignmentRmsePx < 5, `expected clean alignment, got ${result.alignmentRmsePx}`);
  assert.ok(result.corners.length >= 3, `expected at least 3 corners, got ${result.corners.length}`);
  const slowCorner = result.corners.find((c) => c.gear === 2);
  assert.ok(slowCorner, 'expected slow G2 braking corner');
  assert.ok(slowCorner.avgSpeedKmh >= 78 && slowCorner.avgSpeedKmh <= 145);
  assert.equal(slowCorner.brakingDemand, 'heavy');
  assert.equal(result.summary.topSpeedKmh, 320);
});

test('speed tier and braking classification classify corner demands accurately', () => {
  assert.equal(classifyCornerSpeed(82), 'slow');
  assert.equal(classifyCornerSpeed(145), 'medium');
  assert.equal(classifyCornerSpeed(210), 'fast');
  assert.equal(classifyCornerSpeed(275), 'very_fast');

  assert.equal(classifyBraking(185, 100), 'heavy');
  assert.equal(classifyBraking(70, 50), 'medium');
  assert.equal(classifyBraking(25, 10), 'light');
  assert.equal(classifyBraking(5, 0), 'flat');
  assert.match(speedToHeatColor(200), /^rgb\(\d+, \d+, \d+\)$/);
});
