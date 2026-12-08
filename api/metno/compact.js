import { buildMetNoUrl, proxyJson } from '../_proxy.js';

// GET /api/metno/compact?lat=..&lon=..
export default async function handler(req, res) {
  const url = buildMetNoUrl(req.query || {});
  if (!url) return res.status(400).json({ error: 'Invalid query' });
  return proxyJson(req, res, url);
}
