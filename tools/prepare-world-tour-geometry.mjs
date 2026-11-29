import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceUrl = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson';
const outputPath = path.join(root, 'public', 'data', 'world-countries.geojson');
const toleranceDegrees = 0.22;

function segmentDistanceSquared(point, start, end) {
  let x = start[0];
  let y = start[1];
  let dx = end[0] - x;
  let dy = end[1] - y;

  if (dx !== 0 || dy !== 0) {
    const t = Math.max(0, Math.min(1, ((point[0] - x) * dx + (point[1] - y) * dy) / (dx * dx + dy * dy)));
    x += dx * t;
    y += dy * t;
  }

  dx = point[0] - x;
  dy = point[1] - y;
  return dx * dx + dy * dy;
}

function simplifyRing(ring) {
  if (ring.length <= 4) return ring;

  // Preserve antimeridian rings so the Pacific edge cannot become a false line.
  for (let i = 1; i < ring.length; i += 1) {
    if (Math.abs(ring[i][0] - ring[i - 1][0]) > 170) return ring;
  }

  const points = ring.slice(0, -1);
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  const threshold = toleranceDegrees * toleranceDegrees;

  while (stack.length) {
    const [first, last] = stack.pop();
    let maxDistance = threshold;
    let maxIndex = -1;

    for (let i = first + 1; i < last; i += 1) {
      const distance = segmentDistanceSquared(points[i], points[first], points[last]);
      if (distance > maxDistance) {
        maxDistance = distance;
        maxIndex = i;
      }
    }

    if (maxIndex !== -1) {
      keep[maxIndex] = 1;
      stack.push([first, maxIndex], [maxIndex, last]);
    }
  }

  const simplified = points.filter((_, index) => keep[index]);
  if (simplified.length < 3) return ring;
  simplified.push(simplified[0]);
  return simplified.map(([longitude, latitude]) => [
    Number(longitude.toFixed(4)),
    Number(latitude.toFixed(4)),
  ]);
}

function simplifyGeometry(geometry) {
  if (geometry.type === 'Polygon') {
    return { type: geometry.type, coordinates: geometry.coordinates.map(simplifyRing) };
  }
  if (geometry.type === 'MultiPolygon') {
    return {
      type: geometry.type,
      coordinates: geometry.coordinates.map((polygon) => polygon.map(simplifyRing)),
    };
  }
  return null;
}

const response = await fetch(sourceUrl);
if (!response.ok) throw new Error(`Natural Earth download failed: ${response.status}`);
const source = await response.json();
const features = source.features
  .map((feature) => simplifyGeometry(feature.geometry))
  .filter(Boolean)
  .map((geometry) => ({ type: 'Feature', geometry }));

if (features.length < 170) throw new Error(`Expected country polygons, received ${features.length} features`);

const output = {
  type: 'FeatureCollection',
  attribution: 'Natural Earth 1:110m Admin-0 countries, simplified for the F1 World Tour globe.',
  features,
};
fs.writeFileSync(outputPath, `${JSON.stringify(output)}\n`, 'utf8');
console.log(`Wrote ${features.length} country features to ${outputPath}`);

