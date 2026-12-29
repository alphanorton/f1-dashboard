import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildDynamicSeoRoutes, buildSitemapXml, buildStaticSeoRoutes, NOT_FOUND_ROUTE, renderRouteHtml, renderSummaryHtml, routeOutputFile, SEO_ROUTES } from './prerender-seo.mjs';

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
  assert.equal(routeOutputFile({ path: '/drivers' }), 'drivers.html');
  assert.equal(routeOutputFile({ path: '/teams' }), 'teams.html');
  assert.equal(routeOutputFile({ path: '/teams/legends' }), 'teams/legends.html');
  assert.equal(routeOutputFile({ path: '/drivers/ver' }), 'drivers/ver.html');
  assert.equal(routeOutputFile({ path: '/teams/red_bull' }), 'teams/red_bull.html');
  assert.equal(routeOutputFile({ path: '/grand-prix/25' }), 'grand-prix/25.html');
});

test('vercel.json redirects legacy paths permanently and restricts dynamic rewrites to valid IDs', () => {
  const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.equal(config.cleanUrls, true);
  assert.equal(config.trailingSlash, false);
  // Only validated dynamic routes rewrite to the SPA entry; no catch-all,
  // so unknown static and invalid dynamic paths return a real 404.
  assert.equal(config.rewrites.length, 3);
  for (const rw of config.rewrites) {
    assert.equal(rw.destination, '/');
    assert.notEqual(rw.source, '/(.*)');
    assert.notEqual(rw.source, '/grand-prix/:round');
    assert.notEqual(rw.source, '/drivers/:driverId');
    assert.notEqual(rw.source, '/teams/:teamId');
  }
  const matchers = config.rewrites.map((rw) => {
    const pattern = rw.source.replace(/:[A-Za-z0-9_]+\(([^)]+)\)/g, '(?:$1)');
    return new RegExp(`^${pattern}$`);
  });
  const matchesAny = (pathname) => matchers.some((re) => re.test(pathname));

  // Valid dynamic routes must match
  for (const valid of [
    '/grand-prix/1',
    '/grand-prix/12',
    '/grand-prix/25',
    '/drivers/ver',
    '/drivers/VER',
    '/drivers/max_verstappen',
    '/drivers/verstappen',
    '/drivers/ric',
    '/drivers/andrea_kimi_antonelli',
    '/drivers/de_vries',
    '/teams/red_bull',
    '/teams/racing_bulls',
    '/teams/rb',
    '/teams/alphatauri',
    '/teams/mercedes-amg',
    '/teams/cadillac',
  ]) {
    assert.ok(matchesAny(valid), `expected valid route to match rewrite: ${valid}`);
  }

  // Invalid dynamic and unknown paths must NOT match (real HTTP 404)
  for (const invalid of [
    '/grand-prix/0',
    '/grand-prix/01',
    '/grand-prix/26',
    '/grand-prix/999',
    '/grand-prix/abc',
    '/drivers/nonexistent',
    '/drivers/zzz',
    '/teams/fake-team',
    '/teams/unknown_team',
    '/this-does-not-exist',
  ]) {
    assert.ok(!matchesAny(invalid), `expected invalid route to 404: ${invalid}`);
  }

  const redirects = Object.fromEntries(config.redirects.map((r) => [r.source, r]));
  assert.deepEqual(redirects['/results'], { source: '/results', destination: '/grand-prix', permanent: true });
  assert.deepEqual(redirects['/calendar'], { source: '/calendar', destination: '/grand-prix', permanent: true });
  // /drivers is a real index page now (S1): no redirect may shadow it,
  // and /teams must not redirect either.
  assert.equal(redirects['/drivers'], undefined);
  assert.equal(redirects['/teams'], undefined);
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
    standingsData: read('standings.json'),
    fastestLapsData: read('fastest_laps_2026.json'),
    teamLegendsData: read('team-legends.json'),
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
  const data = loadBundledData();
  const routes = [...buildStaticSeoRoutes(data), ...buildDynamicSeoRoutes(data)];
  const xml = buildSitemapXml(routes);
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);

  assert.equal(locs.length, routes.filter((r) => r.indexable !== false).length);
  assert.equal(new Set(locs).size, locs.length, 'duplicate sitemap URLs');
  assert.ok(!xml.includes('/settings'), 'settings must stay out of the sitemap');
  for (const path of ['/drivers', '/teams', '/teams/legends', '/drivers/ver', '/drivers/law', '/teams/red_bull', '/teams/racing_bulls', '/grand-prix/1', '/grand-prix/25']) {
    assert.ok(locs.includes(`https://f1-dashboard-taupe.vercel.app${path}`), `missing ${path}`);
  }
  // The committed sitemap is generated from the same route list.
  const committed = readFileSync(new URL('../public/sitemap.xml', import.meta.url), 'utf8');
  assert.equal(committed, xml);
});

test('drivers/teams index and legends routes have unique metadata matching the client SEO titles', () => {
  for (const [path, title] of [
    ['/drivers', '2026 Formula 1 Drivers | F1 Dashboard'],
    ['/teams', '2026 Formula 1 Teams | F1 Dashboard'],
    ['/teams/legends', 'Formula 1 Team Legends Archive | F1 Dashboard'],
  ]) {
    const route = SEO_ROUTES.find((r) => r.path === path);
    assert.ok(route, `missing ${path}`);
    assert.equal(route.title, title);
    const html = renderRouteHtml(template, route);
    assert.ok(html.includes(`href="https://f1-dashboard-taupe.vercel.app${path}"`));
    assert.ok(html.includes('name="robots" content="index, follow"'));
  }
});

test('every route prerenders real summary content inside #root without breaking the SPA shell', () => {
  const data = loadBundledData();
  const routes = [...buildStaticSeoRoutes(data), ...buildDynamicSeoRoutes(data), NOT_FOUND_ROUTE];
  for (const route of routes) {
    assert.ok(route.summary?.heading, `missing summary for ${route.path}`);
    const html = renderRouteHtml(template, route);
    assert.ok(html.includes('data-prerender-summary'), `summary not injected for ${route.path}`);
    assert.ok(html.includes(`<h1`), `missing h1 for ${route.path}`);
    assert.ok(html.includes(escapeHtml(route.summary.heading)), `heading text for ${route.path}`);
    // SPA entry and root container survive; React replaces the summary.
    assert.ok(html.includes('id="root"'), `root lost for ${route.path}`);
    assert.ok(html.includes('/src/main.tsx'), `script lost for ${route.path}`);
    // Summary must be visible content, not hidden-text SEO.
    assert.ok(!html.includes('display:none') && !html.includes('display: none'), `hidden summary for ${route.path}`);
    assert.ok(!html.includes('visibility:hidden'), `hidden summary for ${route.path}`);
  }
});

test('index, profile and hub summaries carry bundled facts and internal links', () => {
  const data = loadBundledData();
  const byPath = Object.fromEntries(
    [...buildStaticSeoRoutes(data), ...buildDynamicSeoRoutes(data)].map((r) => [r.path, r]),
  );
  const drivers = data.standingsData.drivers;
  const constructors = data.standingsData.constructors;

  const driversHtml = renderRouteHtml(template, byPath['/drivers']);
  assert.ok(driversHtml.includes(`All ${drivers.length} drivers`));
  for (const d of drivers) {
    assert.ok(driversHtml.includes(`href="/drivers/${d.code.toLowerCase()}"`), `driver link ${d.code}`);
    assert.ok(driversHtml.includes(escapeHtml(d.name)), `driver name ${d.code}`);
  }

  const teamsHtml = renderRouteHtml(template, byPath['/teams']);
  assert.ok(teamsHtml.includes(`All ${constructors.length} constructors`));
  for (const c of constructors) {
    assert.ok(teamsHtml.includes(escapeHtml(c.shortName)), `team name ${c.shortName}`);
  }
  assert.ok(teamsHtml.includes('href="/teams/legends"'));
  assert.ok(teamsHtml.includes('href="/teams/red_bull"'));
  assert.ok(teamsHtml.includes('href="/teams/aston_martin"'));

  const legendsHtml = renderRouteHtml(template, byPath['/teams/legends']);
  assert.ok(legendsHtml.includes('Formula 1 Team Legends Archive'));
  assert.ok(legendsHtml.includes('Ayrton Senna'));
  assert.ok(legendsHtml.includes('Cadillac'));
  assert.ok(legendsHtml.includes('Sergio Pérez'));
  assert.ok(legendsHtml.includes('Valtteri Bottas'));
  for (const entry of data.teamLegendsData) {
    assert.ok(legendsHtml.includes(`href="/teams/${entry.teamId}"`), `legend link ${entry.teamId}`);
  }

  const verHtml = renderRouteHtml(template, byPath['/drivers/ver']);
  const ver = drivers.find((d) => d.code === 'VER');
  assert.ok(verHtml.includes('Max Verstappen'));
  assert.ok(verHtml.includes(`${ver.points} points`));
  assert.ok(verHtml.includes('href="/teams/red_bull"'));
  assert.ok(verHtml.includes('href="/drivers"'));

  const rbHtml = renderRouteHtml(template, byPath['/teams/red_bull']);
  assert.ok(rbHtml.includes('Red Bull Racing'));
  assert.ok(rbHtml.includes('href="/drivers/ver"'));
  assert.ok(rbHtml.includes('href="/teams"'));

  const hubHtml = renderRouteHtml(template, byPath['/grand-prix/25']);
  assert.ok(hubHtml.includes('Abu Dhabi Grand Prix'));
  assert.ok(hubHtml.includes('href="/grand-prix"'));
  const cancelledHtml = renderRouteHtml(template, byPath['/grand-prix/4']);
  assert.ok(cancelledHtml.includes('was cancelled, so no race was held'));

  const homeHtml = renderRouteHtml(template, byPath['/']);
  assert.ok(homeHtml.includes('href="/drivers"') && homeHtml.includes('href="/teams"'));
});

test('summary content is escaped and absent summaries leave the shell untouched', () => {
  const html = renderSummaryHtml({
    heading: 'A <script> heading',
    paragraphs: ['Fish & Chips'],
    items: [{ label: 'x" onmouseover="y', href: '/drivers?a="b"', detail: '<b>detail</b>' }],
  });
  assert.ok(!html.includes('<script> heading'));
  assert.ok(html.includes('Fish &amp; Chips'));
  assert.ok(!html.includes('<b>detail</b>'));
  assert.equal(renderSummaryHtml(undefined), '');
  const bare = renderRouteHtml(template, { path: '/example', title: 'T', description: 'D' });
  assert.ok(bare.includes('<div id="root"></div>'));
});
