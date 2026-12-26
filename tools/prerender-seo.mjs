import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE_URL = 'https://f1-dashboard-taupe.vercel.app';

export const SEO_ROUTES = [
  { path: '/', title: 'F1 Dashboard | 2026 Formula 1 Standings, Calendar & Analytics', description: 'Follow the 2026 Formula 1 season with live championship standings, Grand Prix calendar, race results, circuit maps, fastest laps, and tyre strategy.' },
  { path: '/grand-prix', title: '2026 Formula 1 Calendar & Race Results | F1 Dashboard', description: 'Explore the 2026 Formula 1 race calendar, Grand Prix weekend schedules, race classifications, and sprint results.' },
  { path: '/standings', title: '2026 F1 Championship Standings & Analytics | F1 Dashboard', description: 'Explore 2026 Formula 1 driver and constructor standings, points progression, teammate battles, and head-to-head comparisons.' },
  { path: '/track-map', title: 'Formula 1 Circuit Maps & Track Guide | F1 Dashboard', description: 'Explore interactive Formula 1 circuit layouts, DRS zones, track lengths, lap records, and Grand Prix locations.' },
  { path: '/tyres', title: '2026 F1 Tyre Strategy & Stint Analysis | F1 Dashboard', description: 'Analyze 2026 Formula 1 tyre compounds, pit stop windows, and stint lengths across Grand Prix weekends.' },
  { path: '/fastest-laps', title: '2026 F1 Fastest Laps & Speed Records | F1 Dashboard', description: 'Browse 2026 Formula 1 fastest laps, lap numbers, average speeds, and constructor benchmarks.' },
  { path: '/telemetry', title: '2026 F1 Lap Telemetry & Corner Comparison | F1 Dashboard', description: 'Inspect 2026 Formula 1 lap traces, sector splits, and corner-speed telemetry powered by OpenF1.' },
  { path: '/settings', title: 'Dashboard Settings | F1 Dashboard', description: 'Configure motion preferences, cached season bundles, and live data synchronization for F1 Dashboard.', indexable: false },
];

function escapeHtml(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function replaceOrInsert(html, matcher, replacement) {
  if (matcher.test(html)) return html.replace(matcher, replacement);
  return html.replace('</head>', `  ${replacement}\n  </head>`);
}

function setMeta(html, attribute, key, content) {
  const matcher = new RegExp(
    `<meta\\b(?=[^>]*\\b${attribute}\\s*=\\s*["']${escapeRegExp(key)}["'])[^>]*>`,
    'i',
  );
  return replaceOrInsert(html, matcher, `<meta ${attribute}="${escapeHtml(key)}" content="${escapeHtml(content)}" />`);
}

function setCanonical(html, canonicalUrl) {
  const matcher = /<link\b(?=[^>]*\brel\s*=\s*["']canonical["'])[^>]*>/i;
  return replaceOrInsert(html, matcher, `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`);
}

export function renderRouteHtml(template, route) {
  const canonicalUrl = new URL(route.path, SITE_URL).toString();
  const robots = route.indexable === false ? 'noindex, nofollow' : 'index, follow';
  let html = template.replace(/<title>[^<]*<\/title>/i, `<title>${escapeHtml(route.title)}</title>`);

  html = setCanonical(html, canonicalUrl);
  html = setMeta(html, 'name', 'robots', robots);
  html = setMeta(html, 'name', 'description', route.description);
  html = setMeta(html, 'property', 'og:title', route.title);
  html = setMeta(html, 'property', 'og:description', route.description);
  html = setMeta(html, 'property', 'og:url', canonicalUrl);
  html = setMeta(html, 'name', 'twitter:title', route.title);
  html = setMeta(html, 'name', 'twitter:description', route.description);
  return html;
}

async function main() {
  const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
  const distDirectory = path.resolve(scriptDirectory, '../dist');
  const template = await readFile(path.join(distDirectory, 'index.html'), 'utf8');

  for (const route of SEO_ROUTES) {
    const html = renderRouteHtml(template, route);
    if (route.path === '/') {
      await writeFile(path.join(distDirectory, 'index.html'), html);
      continue;
    }
    const outputDirectory = path.join(distDirectory, route.path.slice(1));
    await mkdir(outputDirectory, { recursive: true });
    await writeFile(path.join(outputDirectory, 'index.html'), html);
  }
  console.log(`Generated route-specific SEO HTML for ${SEO_ROUTES.length} routes.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error('Failed to generate route-specific SEO HTML:', error);
    process.exitCode = 1;
  });
}
