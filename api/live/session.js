// GET /api/live/session — latest-session info from the public static file,
// proxied because livetiming.formula1.com sends no CORS headers.
// Used for the off-session state and as a fallback when the stream is down.

import { STATIC_SESSION_INFO_URL, USER_AGENT } from './_feed.js';

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const upstream = await fetch(STATIC_SESSION_INFO_URL, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (!upstream.ok) {
      return res.status(502).json({ error: 'Upstream error', status: upstream.status });
    }
    // The static file is served with a UTF-8 BOM; strip it for JSON parsers.
    const body = (await upstream.text()).replace(/^\uFEFF/, '');
    JSON.parse(body);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=300');
    return res.status(200).send(body);
  } catch {
    return res.status(502).json({ error: 'Upstream unavailable' });
  }
}
