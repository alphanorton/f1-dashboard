// Shared helpers for the weather proxy functions (Vercel serverless, Node runtime).
// Files starting with "_" are not exposed as routes.
//
// The proxy exists so that (a) MET Norway receives a proper identifying User-Agent, which browsers
// cannot set, and (b) responses are cached at the edge. It only forwards a fixed set of validated
// parameters to two fixed upstream hosts, so it cannot be used as an open proxy.

export const OPEN_METEO_URL = 'https://api.open-meteo.com/v1/forecast';
export const MET_NO_URL = 'https://api.met.no/weatherapi/locationforecast/2.0/compact';
export const USER_AGENT = 'f1-dashboard-weather/1.0 (https://github.com/alphanorton/f1-dashboard)';

const FIELD_LIST = /^[a-z0-9_]{1,40}(,[a-z0-9_]{1,40}){0,29}$/;
const TIMEZONE = /^(auto|[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2})$/;
const UPSTREAM_TIMEOUT_MS = 8000;

function number(value, min, max) {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

/** Returns the upstream Open-Meteo URL for a validated query, or null if the query is invalid. */
export function buildOpenMeteoUrl(query) {
  const latitude = number(query.latitude, -90, 90);
  const longitude = number(query.longitude, -180, 180);
  if (latitude === null || longitude === null) return null;

  const params = new URLSearchParams({ latitude: String(latitude), longitude: String(longitude) });
  for (const key of ['current', 'hourly']) {
    const value = query[key];
    if (value === undefined) continue;
    if (typeof value !== 'string' || !FIELD_LIST.test(value)) return null;
    params.set(key, value);
  }
  const days = query.forecast_days === undefined ? 2 : number(query.forecast_days, 1, 3);
  if (days === null || !Number.isInteger(days)) return null;
  params.set('forecast_days', String(days));

  const timezone = query.timezone === undefined ? 'auto' : query.timezone;
  if (typeof timezone !== 'string' || !TIMEZONE.test(timezone)) return null;
  params.set('timezone', timezone);

  return `${OPEN_METEO_URL}?${params.toString()}`;
}

/** Returns the upstream MET Norway URL for a validated query, or null if the query is invalid. */
export function buildMetNoUrl(query) {
  const lat = number(query.lat, -90, 90);
  const lon = number(query.lon, -180, 180);
  if (lat === null || lon === null) return null;
  const params = new URLSearchParams({ lat: lat.toFixed(4), lon: lon.toFixed(4) });
  return `${MET_NO_URL}?${params.toString()}`;
}

/** Fetches `url` and relays the JSON body with edge caching. */
export async function proxyJson(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const upstream = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!upstream.ok) {
      return res.status(502).json({ error: 'Upstream error', status: upstream.status });
    }
    const body = await upstream.text();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
    return res.status(200).send(body);
  } catch {
    return res.status(502).json({ error: 'Upstream unavailable' });
  }
}
