import test from 'node:test';
import assert from 'node:assert/strict';
import { renderRouteHtml, SEO_ROUTES } from './prerender-seo.mjs';

const template = `<!doctype html>
<html lang="en"><head>
<title>Generic title</title>
<meta name="robots" content="index, follow" />
<meta name="description" content="Generic description" />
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

test('route metadata is escaped before being written into HTML', () => {
  const html = renderRouteHtml(template, { path: '/example', title: 'A "quoted" title <script>', description: 'A & B' });
  assert.ok(html.includes('<title>A &quot;quoted&quot; title &lt;script&gt;</title>'));
  assert.ok(html.includes('content="A &amp; B"'));
  assert.ok(!html.includes('<title>A "quoted" title <script></title>'));
});
