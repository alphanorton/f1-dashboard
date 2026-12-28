import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildDynamicSeoRoutes, buildSitemapXml, NOT_FOUND_ROUTE, renderRouteHtml, routeOutputFile, SEO_ROUTES } from './prerender-seo.mjs';

const template = `<!doctype html>
<html lang="en"><head>
<title>Generic title</title>
<meta name="robots" content="index, follow" />
<meta name="google-site-verification" content="test-verification-token" />
<meta name="description" content="Generic description" />
<script type="application/ld+json">{"@type":"WebApplication","url":"https://f1-dashboard-taupe.vercel.app/"}</script>
<link rel="canonical" href="https://f1-dashboard-taupe.vercel.app/" />
<meta property="og:title" content="Generic title" />
<meta property="og:description" content="Generic description" />
<meta property="og:url" content="https://f1-dashboard-taupe.vercel.app/" />
<meta name="twitter:title" content="Generic title" />
<meta name="twitter:description" content="Generic description" />
</head><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>`;

function escapeHtml(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

test('each public route receives unique initial metadata and canonical URL', () => {
  for (const route of SEO_ROUTES.filter((item) => item.indexable !== false)) {
    const html = renderRouteHtml(template, route);
    const canonical = `https://f1-dashboard-taupe.vercel.app${route.path === '/' ? '/' : route.path}`;
    assert.ok(html.includes(`<title>${escapeHtml(route.title)}</title>`), `missing title for ${route.path}`);
    assert.ok(html.includes(`href="${canonical}"`), `missing canonical for ${route.path}`);
    assert.ok(html.includes(`content="${escapeHtml(route.description)}"`), `missing description for ${route.path}`);
    assert.ok(html.includes(`content="${canonical}"`), `missing Open Graph URL for ${route.path}`);
    assert.ok(html.includes('id="root"'));
    assert.ok(html.includes('/src/main.tsx'));
  }
});

test('settings is excluded from indexing in the initial HTML', () => {
  const settings = SEO_ROUTES.find((route) => route.path === '/settings');
  const html = renderRouteHtml(template, settings);
  assert.ok(html.includes('name="robots" content="noindex, nofollow"'));
  assert.ok(html.includes('href="https://f1-dashboard-taupe.vercel.app/settings"'));
});

test('404 page is noindex with no canonical, and verification meta is preserved everywhere', () => {
  const html = renderRouteHtml(template, NOT_FOUND_ROUTE);
  assert.ok(html.includes('name="robots" content="noindex, nofollow"'));
  assert.ok(!html.includes('rel="canonical"'));
  assert.ok(!html.includes('property="og:url"'));
  for (const route of [...SEO_ROUTES, NOT_FOUND_ROUTE]) {
    assert.ok(
      renderRouteHtml(template, route).includes('name="google-site-verification" content="test-verification-token"'),
      `verification meta lost for ${route.path}`,
    );
  }
});

test('routes are emitted as flat files for Vercel cleanUrls', () => {
  assert.equal(routeOutputFile({ path: '/' }), 'index.html');
  assert.equal(routeOutputFile({ path: '/standings' }), 'standings.html');
  assert.equal(routeOutputFile({ path: '/fastest-laps' }), 'fastest-laps.html');
  assert.equal(routeOutputFile({ path: '/drivers/ver' }), 'drivers/ver.html');
  assert.equal(routeOutputFile({ path: '/teams/red_bull' }), 'teams/red_bull.html');
  assert.equal(routeOutputFile({ path: '/grand-prix/25' }), 'grand-prix/25.html');
});

test('vercel.json redirects legacy paths permanently and has no SPA catch-all rewrite', () => {
  const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.equal(config.cleanUrls, true);
  assert.equal(config.trailingSlash, false);
    // Only the dynamic routes rewrite to the SPA entry; no catch-all,
    // unknown paths still return a real 404.
    assert.deepEqual(config.rewrites, [
      { source: '/grand-prix/:round', destination: '/' },
      { source: '/drivers/:driverId', destination: '/' },
      { source: '/teams/:teamId', destination: '/' },
    ]);
  const redirects = Object.fromEntries(config.redirects.map((r) => [r.source, r]));
  assert.deepEqual(redirects['/results'], { source: '/results', destination: '/grand-prix', permanent: true });
  assert.deepEqual(redirects['/calendar'], { source: '/calendar', destination: '/grand-prix', permanent: true });
  assert.deepEqual(redirects['/drivers'], { source: '/drivers', destination: '/standings', permanent: true });
  // CSP/security headers must survive the routing change.
  const headerKeys = config.headers[0].headers.map((h) => h.key);
  assert.ok(headerKeys.includes('Content-Security-Policy'));
});

test('route metadata is escaped before being written into HTML', () => {
  const html = renderRouteHtml(template, { path: '/example', title: 'A "quoted" title <script>', description: 'A & B' });
  assert.ok(html.includes('<title>A &quot;quoted&quot; title &lt;script&gt;</title>'));
  assert.ok(html.includes('content="A &amp; B"'));
  assert.ok(!html.includes('<title>A "quoted" title <script></title>'));
});

function loadBundledData() {
  const read = (file) => JSON.parse(readFileSync(new URL(`../public/data/${file}`, import.meta.url), 'utf8'));
  return {
    driversData: read('drivers.json'),
    constructorsData: read('constructors.json'),
    calendarData: read('calendar.json'),
  };
}

test('dynamic profile/hub routes are derived from bundled data with unique metadata', () => {
  const data = loadBundledData();
  const routes = buildDynamicSeoRoutes(data);
  const drivers = data.driversData.MRData.DriverTable.Drivers;
  const constructors = data.constructorsData.MRData.ConstructorTable.Constructors;
  const races = data.calendarData.races;

  assert.equal(routes.length, drivers.length + constructors.length + races.length);
  assert.equal(routes.filter((r) => r.path.startsWith('/drivers/')).length, drivers.length);
  assert.equal(routes.filter((r) => r.path.startsWith('/teams/')).length, constructors.length);
  assert.equal(routes.filter((r) => r.path.startsWith('/grand-prix/')).length, races.length);

  // Every dynamic route gets its own title, description and canonical —
  // none may carry the homepage metadata Google saw as duplicates.
  const all = [...SEO_ROUTES.filter((r) => r.indexable !== false), ...routes];
  assert.equal(new Set(all.map((r) => r.path)).size, all.length, 'duplicate route paths');
  assert.equal(new Set(all.map((r) => r.title)).size, all.length, 'duplicate titles');
  assert.equal(new Set(all.map((r) => r.description)).size, all.length, 'duplicate descriptions');
  for (const route of routes) {
    const html = renderRouteHtml(template, route);
    assert.ok(html.includes(`href="https://f1-dashboard-taupe.vercel.app${route.path}"`), `canonical for ${route.path}`);
    assert.ok(!html.includes('href="https://f1-dashboard-taupe.vercel.app/"'), `homepage canonical leaked into ${route.path}`);
    assert.ok(html.includes('name="robots" content="index, follow"'), `robots for ${route.path}`);
  }

  const byPath = Object.fromEntries(routes.map((r) => [r.path, r]));
  assert.equal(byPath['/drivers/law'].title, 'Liam Lawson (2026) Driver Profile | F1 Dashboard');
  assert.equal(byPath['/teams/red_bull'].title, 'Red Bull Racing (2026) Team Profile | F1 Dashboard');
  // Scheduled round is the primary label; held-race number is explained.
  assert.equal(byPath['/grand-prix/25'].title, 'Abu Dhabi Grand Prix \u2014 Round 25 (2026) Race Weekend Hub | F1 Dashboard');
  assert.ok(byPath['/grand-prix/25'].description.includes('scheduled Round 25 (held race 23 of 23; 2 rounds cancelled)'));
  assert.ok(byPath['/grand-prix/4'].description.includes('was cancelled, so no race was held'));
});

test('sitemap lists every indexable static + dynamic route and matches public/sitemap.xml', () => {
  const routes = [...SEO_ROUTES, ...buildDynamicSeoRoutes(loadBundledData())];
  const xml = buildSitemapXml(routes);
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);

  assert.equal(locs.length, routes.filter((r) => r.indexable !== false).length);
  assert.equal(new Set(locs).size, locs.length, 'duplicate sitemap URLs');
  assert.ok(!xml.includes('/settings'), 'settings must stay out of the sitemap');
  for (const path of ['/drivers/ver', '/drivers/law', '/teams/red_bull', '/teams/racing_bulls', '/grand-prix/1', '/grand-prix/25']) {
    assert.ok(locs.includes(`https://f1-dashboard-taupe.vercel.app${path}`), `missing ${path}`);
  }
  // The committed sitemap is generated from the same route list.
  const committed = readFileSync(new URL('../public/sitemap.xml', import.meta.url), 'utf8');
  assert.equal(committed, xml);
});
