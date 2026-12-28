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
  { path: '/live', title: 'Formula 1 Live Timing, Sectors & Race Control | F1 Dashboard', description: 'Live Formula 1 timing tower with gaps, sector times, tyre stints, track status, weather and race control messages during every session.' },
  { path: '/pit-stops', title: 'Formula 1 Pit Stop Analysis & Fastest Stops | F1 Dashboard', description: 'Analyze Formula 1 pit lane transit times, fastest stops, team pit crew pace, and time lost in the pits across every Grand Prix.' },
  { path: '/replay', title: 'Formula 1 Session Replay & Timing Tower | F1 Dashboard', description: 'Replay finished Formula 1 races and sessions like live, with an updating timing tower, gaps, tyres, race control messages, and adjustable playback speed.' },
  { path: '/settings', title: 'Dashboard Settings | F1 Dashboard', description: 'Configure motion preferences, cached season bundles, and live data synchronization for F1 Dashboard.', indexable: false },
];

// Served by Vercel (with a real 404 status) for unknown paths, now that the
// SPA catch-all rewrite is gone. It must not canonicalize to the homepage.
export const NOT_FOUND_ROUTE = {
  path: '/404',
  title: 'Page Not Found | F1 Dashboard',
  description: 'The requested Formula 1 Dashboard page could not be found.',
  indexable: false,
  omitCanonical: true,
};


// Short display names, mirroring TEAM_DISPLAY_NAMES in src/lib/profiles.ts so
// the prerendered <title> matches what SeoManager sets after JS runs.
const TEAM_DISPLAY_NAMES = {
  red_bull: 'Red Bull Racing',
  mercedes: 'Mercedes',
  ferrari: 'Ferrari',
  mclaren: 'McLaren',
  racing_bulls: 'Racing Bulls',
  alphatauri: 'AlphaTauri',
  alpine: 'Alpine',
  haas: 'Haas',
  audi: 'Audi',
  sauber: 'Sauber',
  alfa_romeo: 'Alfa Romeo',
  williams: 'Williams',
  aston_martin: 'Aston Martin',
  cadillac: 'Cadillac',
  renault: 'Renault',
  racing_point: 'Racing Point',
};

export function teamDisplayName(constructorId, fallbackName) {
  return TEAM_DISPLAY_NAMES[constructorId] ?? fallbackName ?? constructorId;
}

/**
 * Dynamic profile/hub routes derived from the bundled current-season data
 * (public/data/drivers.json, constructors.json, calendar.json). Without a
 * static shell per route, Vercel's rewrite serves the homepage HTML — with
 * the homepage title/canonical — for every /drivers/:id, /teams/:id and
 * /grand-prix/:round URL, so Google treats them as homepage duplicates.
 * Title/description templates mirror src/lib/seo.ts; tests pin both sides.
 */
export function buildDynamicSeoRoutes({ driversData, constructorsData, calendarData }) {
  const season = calendarData.season;
  const routes = [];

  for (const driver of driversData.MRData.DriverTable.Drivers) {
    const name = `${driver.givenName} ${driver.familyName}`;
    routes.push({
      path: `/drivers/${driver.code.toLowerCase()}`,
      title: `${name} (${season}) Driver Profile | F1 Dashboard`,
      description: `Season stats, 2021\u20132026 dashboard career totals, points progression, and recent race results for ${name} (${driver.code}) in Formula 1.`,
      changefreq: 'weekly',
      priority: '0.7',
    });
  }

  for (const constructor of constructorsData.MRData.ConstructorTable.Constructors) {
    const name = teamDisplayName(constructor.constructorId, constructor.name);
    routes.push({
      path: `/teams/${constructor.constructorId}`,
      title: `${name} (${season}) Team Profile | F1 Dashboard`,
      description: `Line-up, season stats, 2021\u20132026 dashboard history, and recent race results for ${name} in Formula 1.`,
      changefreq: 'weekly',
      priority: '0.7',
    });
  }

  const races = [...calendarData.races].sort((a, b) => a.round - b.round);
  const cancelled = races.filter((r) => r.status === 'cancelled');
  const heldTotal = races.length - cancelled.length;
  let heldSoFar = 0;
  for (const race of races) {
    const isCancelled = race.status === 'cancelled';
    if (!isCancelled) heldSoFar += 1;
    const held = isCancelled ? null : heldSoFar;
    let description;
    if (isCancelled) {
      description = `The ${season} ${race.name} was scheduled as Round ${race.round} of the Formula 1 season but was cancelled, so no race was held.`;
    } else if (held !== race.round) {
      description = `Session schedule, weather forecast, circuit details, and weekend results for the ${season} ${race.name} \u2014 scheduled Round ${race.round} (held race ${held} of ${heldTotal}; ${cancelled.length} rounds cancelled).`;
    } else {
      description = `Session schedule, weather forecast, circuit details, and weekend results for the ${season} ${race.name} \u2014 Round ${race.round} of the Formula 1 season.`;
    }
    routes.push({
      path: `/grand-prix/${race.round}`,
      title: `${race.name} \u2014 Round ${race.round} (${season}) Race Weekend Hub | F1 Dashboard`,
      description,
      changefreq: 'weekly',
      priority: '0.7',
    });
  }

  return routes;
}

const SITEMAP_DEFAULTS = {
  '/': { changefreq: 'weekly', priority: '1.0' },
  '/standings': { changefreq: 'weekly', priority: '0.9' },
  '/grand-prix': { changefreq: 'weekly', priority: '0.9' },
  '/live': { changefreq: 'daily', priority: '0.9' },
};

/** Sitemap for every indexable route (static + dynamic); /settings stays out. */
export function buildSitemapXml(routes) {
  const entries = routes
    .filter((route) => route.indexable !== false)
    .map((route) => {
      const defaults = SITEMAP_DEFAULTS[route.path] ?? { changefreq: 'weekly', priority: '0.8' };
      const loc = new URL(route.path, SITE_URL).toString();
      return [
        '  <url>',
        `    <loc>${loc}</loc>`,
        `    <changefreq>${route.changefreq ?? defaults.changefreq}</changefreq>`,
        `    <priority>${route.priority ?? defaults.priority}</priority>`,
        '  </url>',
      ].join('\n');
    });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>\n`;
}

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

function removeTag(html, matcher) {
  return html.replace(matcher, '');
}

export function renderRouteHtml(template, route) {
  const canonicalUrl = new URL(route.path, SITE_URL).toString();
  const robots = route.indexable === false ? 'noindex, nofollow' : 'index, follow';
  let html = template.replace(/<title>[^<]*<\/title>/i, `<title>${escapeHtml(route.title)}</title>`);

  if (route.omitCanonical) {
    html = removeTag(html, /<link\b(?=[^>]*\brel\s*=\s*["']canonical["'])[^>]*>\s*/i);
    html = removeTag(html, /<meta\b(?=[^>]*\bproperty\s*=\s*["']og:url["'])[^>]*>\s*/i);
  } else {
    html = setCanonical(html, canonicalUrl);
    html = setMeta(html, 'property', 'og:url', canonicalUrl);
  }
  html = setMeta(html, 'name', 'robots', robots);
  html = setMeta(html, 'name', 'description', route.description);
  html = setMeta(html, 'property', 'og:title', route.title);
  html = setMeta(html, 'property', 'og:description', route.description);
  html = setMeta(html, 'name', 'twitter:title', route.title);
  html = setMeta(html, 'name', 'twitter:description', route.description);
  if (!route.omitCanonical) {
    // Point the WebApplication JSON-LD at this route, not always the homepage.
    html = html.replace(
      /("url"\s*:\s*")https:\/\/f1-dashboard-taupe\.vercel\.app\/?(")/,
      `$1${canonicalUrl}$2`,
    );
  }
  return html;
}

// Flat files (dist/standings.html, dist/drivers/ver.html, ...) so Vercel's
// cleanUrls serves each route at its extensionless canonical URL
// (/standings, /drivers/ver) and 308-redirects the .html and trailing-slash
// forms to it. The filesystem takes precedence over rewrites on Vercel, so
// these files win; the dynamic rewrites in vercel.json remain only as the
// SPA fallback for ids/seasons without a prerendered shell, and unknown
// non-dynamic paths still return the real 404.html.
export function routeOutputFile(route) {
  return route.path === '/' ? 'index.html' : `${route.path.slice(1)}.html`;
}

async function main() {
  const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
  const distDirectory = path.resolve(scriptDirectory, '../dist');
  const dataDirectory = path.resolve(scriptDirectory, '../public/data');
  const template = await readFile(path.join(distDirectory, 'index.html'), 'utf8');

  const [driversData, constructorsData, calendarData] = await Promise.all(
    ['drivers.json', 'constructors.json', 'calendar.json'].map(async (file) =>
      JSON.parse(await readFile(path.join(dataDirectory, file), 'utf8')),
    ),
  );
  const dynamicRoutes = buildDynamicSeoRoutes({ driversData, constructorsData, calendarData });
  const allRoutes = [...SEO_ROUTES, ...dynamicRoutes];

  for (const route of allRoutes) {
    const outputFile = path.join(distDirectory, routeOutputFile(route));
    await mkdir(path.dirname(outputFile), { recursive: true });
    await writeFile(outputFile, renderRouteHtml(template, route));
  }
  await writeFile(
    path.join(distDirectory, '404.html'),
    renderRouteHtml(template, NOT_FOUND_ROUTE),
  );
  // Regenerate the sitemap from the same route list so profile/hub URLs
  // can never drift from the prerendered shells.
  await writeFile(path.join(distDirectory, 'sitemap.xml'), buildSitemapXml(allRoutes));
  console.log(
    `Generated route-specific SEO HTML for ${SEO_ROUTES.length} static + ${dynamicRoutes.length} dynamic routes plus 404.html and sitemap.xml.`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error('Failed to generate route-specific SEO HTML:', error);
    process.exitCode = 1;
  });
}
