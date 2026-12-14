/* F1 Dashboard service worker: offline support without any build-time dependency.
   - pages and /data/* : network first (always fresh after a new race), cached copy when offline
   - /assets/* (hashed build files): cache first
   - images, fonts, other static files: show cached copy, refresh in the background
   Bump VERSION to force every phone to drop old caches. */
const VERSION = 'v6';
const CACHE = `ehi-f1-${VERSION}`;
const SHELL = ['/', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png'];

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('install', (event) => {
  // Do not activate an update over an open dashboard automatically.
  // Existing clients can review the update and explicitly send SKIP_WAITING.
  event.waitUntil(
    caches.open(CACHE).then((c) => Promise.allSettled(SHELL.map((u) => c.add(u))))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('ehi-f1-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function put(req, res) {
  if (res && res.ok && (res.type === 'basic' || res.type === 'cors')) {
    try {
      const c = await caches.open(CACHE);
      await c.put(req, res.clone());
    } catch {
      // Ignore mobile quota / private-browsing cache errors; never discard a good network response
    }
  }
  return res;
}

async function safeMatch(key) {
  try {
    return await caches.match(key);
  } catch {
    return undefined;
  }
}

async function fetchNetworkFresh(req) {
  // Using req.url avoids Safari/WebKit TypeError when passing RequestInit alongside navigate Requests
  try {
    return await fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' });
  } catch {
    return await fetch(req);
  }
}

async function networkFirst(req, fallbackKey) {
  try {
    const res = await fetchNetworkFresh(req);
    if (res && res.ok) {
      return await put(req, res);
    }
    const hit = (await safeMatch(req)) || (fallbackKey && (await safeMatch(fallbackKey)));
    return hit || res;
  } catch (err) {
    const hit = (await safeMatch(req)) || (fallbackKey && (await safeMatch(fallbackKey)));
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(req) {
  const hit = await safeMatch(req);
  if (hit) return hit;
  return put(req, await fetch(req));
}

async function staleWhileRevalidate(req) {
  const hit = await safeMatch(req);
  const refresh = fetch(req).then((res) => put(req, res));
  if (hit) {
    refresh.catch(() => {});
    return hit;
  }
  return refresh;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin === self.location.origin) {
    if (
      url.pathname === '/sw.js' ||
      url.pathname.startsWith('/api/') ||
      url.pathname.startsWith('/src/') ||
      url.pathname.startsWith('/@') ||
      url.pathname.startsWith('/node_modules/')
    ) {
      return;
    }
    if (req.mode === 'navigate') return event.respondWith(networkFirst(req, '/'));
    if (url.pathname.startsWith('/data/')) return event.respondWith(networkFirst(req));
    if (url.pathname.startsWith('/assets/')) return event.respondWith(cacheFirst(req));
    return event.respondWith(staleWhileRevalidate(req));
  }
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    return event.respondWith(staleWhileRevalidate(req));
  }
});
