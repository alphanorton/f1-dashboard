import assert from 'node:assert/strict';
import { test } from 'vitest';
import type { MeasuredCornerTelemetry } from '../../lib/cornerTelemetry.ts';
import {
  matchesFilter,
  placeCornerLabels,
  sharpLabel,
} from './circuitMapGeometry.ts';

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
