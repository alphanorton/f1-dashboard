import assert from 'node:assert/strict';
import { test } from 'vitest';
import type { MeasuredCornerTelemetry } from '../../lib/cornerTelemetry.ts';
import { readFileSync } from 'node:fs';
import {
  brakingSegments,
  clampView,
  documentedCornerName,
  fitViewBox,
  MAP_STAGE_MAX_HEIGHT,
  matchesFilter,
  netBendAngleRad,
  placeCornerLabels,
  schematicCoverage,
  sharpLabel,
} from './circuitMapGeometry.ts';
import { isValidTrackPath, trackPathSlugForCircuitId } from '../../lib/trackPaths.ts';

function makeCorner(
  overrides: Partial<MeasuredCornerTelemetry> & { number: number },
): MeasuredCornerTelemetry {
  return {
    lapPct: 10,
    x: 200,
    y: 200,
    nx: 0,
    ny: -1,
    avgSpeedKmh: 140,
    minSpeedKmh: 120,
    entrySpeedKmh: 240,
    gear: 3,
    gearLabel: '3',
    apexThrottlePct: 45,
    peakBrakePct: 60,
    turnAngleDeg: 90,
    direction: 'right',
    speedTier: 'medium',
    brakingDemand: 'medium',
    profileRange: [0, 5],
    ...overrides,
  };
}

test('matchesFilter correctly classifies slow, medium, fast, very_fast, and heavy_brake corners', () => {
  const slow = makeCorner({ number: 1, speedTier: 'slow', brakingDemand: 'heavy' });
  const veryFast = makeCorner({ number: 2, speedTier: 'very_fast', brakingDemand: 'flat' });

  assert.equal(matchesFilter(slow, 'slow'), true);
  assert.equal(matchesFilter(slow, 'heavy_brake'), true);
  assert.equal(matchesFilter(slow, 'fast'), false);
  assert.equal(matchesFilter(veryFast, 'fast'), true);
  assert.equal(matchesFilter(veryFast, 'heavy_brake'), false);
  assert.equal(matchesFilter(veryFast, 'all'), true);
});

test('sharpLabel categorizes bend radian angles accurately', () => {
  assert.equal(sharpLabel(2.7), 'Hairpin');
  assert.equal(sharpLabel(1.8), 'Tight');
  assert.equal(sharpLabel(1.1), 'Medium');
  assert.equal(sharpLabel(0.4), 'Fast kink');
});

test('netBendAngleRad is the net heading change, always within 0-180 degrees', () => {
  const deg = (r: number) => (r * 180) / Math.PI;
  assert.equal(Math.round(deg(netBendAngleRad(0, Math.PI / 2))), 90);
  assert.equal(Math.round(deg(netBendAngleRad(0, Math.PI))), 180);
  // Wrap-around headings: 170° -> -170° is a 20° net change, not 340°.
  assert.equal(Math.round(deg(netBendAngleRad((170 * Math.PI) / 180, (-170 * Math.PI) / 180))), 20);
  assert.ok(netBendAngleRad(2.9, -2.9) <= Math.PI);
});

test('placeCornerLabels resolves nearby chip collisions and always keeps active corner visible', () => {
  const c1 = makeCorner({ number: 1, x: 500, y: 300, avgSpeedKmh: 90, speedTier: 'slow' });
  const c2 = makeCorner({ number: 2, x: 504, y: 302, avgSpeedKmh: 180, speedTier: 'fast' });

  const placed = placeCornerLabels(
    [c1, c2],
    { x: 0, y: 0, w: 1000, h: 600 },
    { s: 1, tx: 0, ty: 0 },
    960,
    540,
    2,
    null,
    'all',
    false,
  );

  assert.equal(placed.length, 2);
  const p2 = placed.find((p) => p.corner.number === 2)!;
  assert.equal(p2.visible, true);
});


test('brakingSegments derives zones from brake trace and rejects full-throttle corruption', () => {
  const profile = [
    { brake: 0, throttle: 100 },
    { brake: 100, throttle: 0 },
    { brake: 80, throttle: 0 },
    { brake: 0, throttle: 40 },
    { brake: 60, throttle: 0 },
    { brake: 0, throttle: 100 },
    // Corrupted frozen tail pattern (brake + full throttle): not braking.
    { brake: 100, throttle: 100 },
    { brake: 100, throttle: 100 },
  ];
  assert.deepEqual(brakingSegments(profile), [
    { start: 1, end: 4, peakBrakePct: 100 },
  ]);
  assert.deepEqual(brakingSegments([]), []);
});

test('clampView keeps zoom and pan from losing the circuit', () => {
  const vb = { x: 0, y: 0, w: 1000, h: 600 };
  assert.equal(clampView({ s: 99, tx: 0, ty: 0 }, vb).s, 10);
  assert.equal(clampView({ s: 0.2, tx: 0, ty: 0 }, vb).s, 1);
  const panned = clampView({ s: 2, tx: -100000, ty: 100000 }, vb);
  const centreX = (500 - panned.tx) / panned.s;
  const centreY = (300 - panned.ty) / panned.s;
  assert.ok(centreX <= 1350 && centreX >= -350);
  assert.ok(centreY <= 810 && centreY >= -210);
  // Identity view is unchanged.
  assert.deepEqual(clampView({ s: 1, tx: 0, ty: 0 }, vb), { s: 1, tx: 0, ty: 0 });
});

test('documentedCornerName only when measured numbering matches official turns', () => {
  const doc = [
    { number: 1, name: 'La Source Hairpin', type: 'right', speed: 'slow', gear: 1 },
    { number: 2, name: 'Turn 2', type: 'left', speed: 'fast', gear: 7 },
  ];
  assert.equal(documentedCornerName(doc, 1, 19, 19), 'La Source Hairpin');
  assert.equal(documentedCornerName(doc, 1, 21, 18), null); // Suzuka-style mismatch
  assert.equal(documentedCornerName(doc, 2, 19, 19), null); // generic name
  assert.equal(documentedCornerName(doc, 9, 19, 19), null);
});

test('schematicCoverage never invents sector or DRS geometry', () => {
  assert.deepEqual(
    schematicCoverage({ hasOutline: true, measuredCorners: 14, brakingZoneCount: 5 }),
    { outline: 'yes', corners: 'derived', sectors: 'unavailable', drs: 'unavailable', braking: 'derived' },
  );
  assert.deepEqual(
    schematicCoverage({
      hasOutline: true,
      measuredCorners: 14,
      brakingZoneCount: 5,
      hasSectors: true,
      drsZoneCount: 3,
    }),
    { outline: 'yes', corners: 'derived', sectors: 'derived', drs: 'derived', braking: 'derived' },
  );
  assert.equal(
    schematicCoverage({ hasOutline: false, measuredCorners: 0, brakingZoneCount: 0 }).outline,
    'unavailable',
  );
});

test('track path slug mapping and validation', () => {
  assert.equal(trackPathSlugForCircuitId('gilles_villeneuve'), 'montreal');
  assert.equal(trackPathSlugForCircuitId('madring'), 'madrid');
  assert.equal(trackPathSlugForCircuitId('bahrain'), 'bahrain'); // OpenF1-derived outline
  assert.equal(trackPathSlugForCircuitId('istanbul_park'), 'istanbul');
  assert.equal(isValidTrackPath({ w: 960, h: 720, d: 'M1,2C3,4 5,6 7,8Z', bbox: [0, 0, 10, 10] }), true);
  assert.equal(isValidTrackPath({ w: 960, h: 720, d: '', bbox: [0, 0, 10, 10] }), false);
  assert.equal(isValidTrackPath(null), false);
});

test('placeCornerLabels on a narrow mobile stage keeps chips in bounds', () => {
  const corners = Array.from({ length: 14 }, (_, i) =>
    makeCorner({ number: i + 1, x: 80 + i * 60, y: 120 + (i % 4) * 90, avgSpeedKmh: 90 + i * 8 }),
  );
  const placed = placeCornerLabels(
    corners, { x: 0, y: 0, w: 1000, h: 600 }, { s: 1, tx: 0, ty: 0 },
    375, 260, null, null, 'all', true,
  );
  for (const pl of placed.filter((x) => x.visible)) {
    assert.ok(pl.labelLeftPct >= 0 && pl.labelLeftPct <= 100);
    assert.ok(pl.labelTopPct >= 0 && pl.labelTopPct <= 100);
  }
  // Crowded labels are hidden rather than stacked; markers still show numbers.
  assert.ok(placed.some((x) => x.visible));
});

test('fitViewBox contains every bundled outline whole at zoom 1', () => {
  const paths = JSON.parse(
    readFileSync(new URL('../../../public/data/track-paths.json', import.meta.url), 'utf8'),
  ) as Record<string, { w: number; h: number; d: string; bbox: [number, number, number, number] }>;
  const slugs = Object.keys(paths);
  assert.equal(slugs.length, 30);
  // The four pre-OpenF1 circuits carry OpenStreetMap-derived outlines
  // with the ODbL attribution the legend displays.
  for (const slug of ['paul_ricard', 'portimao', 'sochi', 'istanbul']) {
    const t = paths[slug] as { source?: string; attribution?: string };
    assert.equal(t.source, 'openstreetmap', `${slug} source`);
    assert.match(t.attribution ?? '', /OpenStreetMap/, `${slug} attribution`);
  }
  for (const slug of slugs) {
    const t = paths[slug];
    const vb = fitViewBox(t.bbox, t.w, t.h);
    // Whole bbox inside the viewBox with padding on every side.
    assert.ok(vb.x < t.bbox[0] && vb.y < t.bbox[1], `${slug} top-left padded`);
    assert.ok(vb.x + vb.w > t.bbox[2] && vb.y + vb.h > t.bbox[3], `${slug} bottom-right padded`);
    assert.ok(vb.pad > 0, `${slug} pad`);
    // Stored bbox must match the path geometry (no stale bounds clipping
    // the initial view), within curve-control-point slack.
    const nums = [...t.d.matchAll(/-?\d+\.?\d*/g)].map((m) => Number(m[0]));
    const xs = nums.filter((_, i) => i % 2 === 0);
    const ys = nums.filter((_, i) => i % 2 === 1);
    assert.ok(Math.abs(Math.min(...xs) - t.bbox[0]) < 2, `${slug} bbox x0`);
    assert.ok(Math.abs(Math.max(...xs) - t.bbox[2]) < 2, `${slug} bbox x1`);
    assert.ok(Math.abs(Math.min(...ys) - t.bbox[1]) < 2, `${slug} bbox y0`);
    assert.ok(Math.abs(Math.max(...ys) - t.bbox[3]) < 2, `${slug} bbox y1`);
  }
  // Jeddah regression: long/thin outline, stage height is capped so the
  // full circuit fits the viewport instead of rendering screens tall.
  const jeddah = paths.jeddah;
  const jvb = fitViewBox(jeddah.bbox, jeddah.w, jeddah.h);
  assert.ok(jvb.h > jvb.w * 2, 'jeddah viewBox is tall/thin as traced');
  assert.match(MAP_STAGE_MAX_HEIGHT, /vh/);
});
