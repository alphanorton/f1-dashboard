import { buildOpenMeteoUrl, proxyJson } from '../_proxy.js';

// GET /api/weather/forecast?latitude=..&longitude=..&current=..&hourly=..
export default async function handler(req, res) {
  const url = buildOpenMeteoUrl(req.query || {});
  if (!url) return res.status(400).json({ error: 'Invalid query' });
  return proxyJson(req, res, url);
}
