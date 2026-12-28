// Shared helpers for the live-timing proxy (Vercel serverless, Node runtime).
// Files starting with "_" are not exposed as routes.
//
// Why a proxy: livetiming.formula1.com sends no CORS headers, so the browser
// cannot negotiate or open the SignalR socket directly. The anonymous feed
// needs no account, API key or F1 TV token for the topics below. Position.z
// and CarData.z are gated behind an F1 TV subscription and are deliberately
// never requested.
//
// The feed is undocumented and Formula 1 can change or close it at any time;
// every failure path here degrades to an honest error event, never fake data.

export const F1_FEED_BASE = 'https://livetiming.formula1.com';
export const NEGOTIATE_URL = `${F1_FEED_BASE}/signalrcore/negotiate?negotiateVersion=1`;
export const STATIC_SESSION_INFO_URL = `${F1_FEED_BASE}/static/SessionInfo.json`;
export const USER_AGENT = 'f1-dashboard-live/1.0 (https://github.com/alphanorton/f1-dashboard)';

export const LIVE_TOPICS = [
  'TimingData',
  'DriverList',
  'RaceControlMessages',
  'WeatherData',
  'TrackStatus',
  'SessionInfo',
  'TimingAppData',
  'LapCount',
  'SessionStatus',
  'ExtrapolatedClock',
  'Heartbeat',
];

const RECORD_SEPARATOR = '\x1e';

/** SignalR JSON-protocol handshake frame. */
export function handshakeFrame() {
  return JSON.stringify({ protocol: 'json', version: 1 }) + RECORD_SEPARATOR;
}

/** Subscribe invocation for the anonymous topics. */
export function subscribeFrame(invocationId = '0') {
  return (
    JSON.stringify({
      type: 1,
      target: 'Subscribe',
      arguments: [LIVE_TOPICS],
      invocationId,
    }) + RECORD_SEPARATOR
  );
}

/** Split a raw socket payload into parsed SignalR messages (bad frames dropped). */
export function parseFrames(raw) {
  const messages = [];
  for (const part of String(raw).split(RECORD_SEPARATOR)) {
    if (!part) continue;
    try {
      messages.push(JSON.parse(part));
    } catch {
      // Ignore malformed frames; the stream must survive upstream noise.
    }
  }
  return messages;
}

/**
 * Translate one SignalR message into an SSE payload for the browser, or null
 * when the message carries nothing the UI needs.
 *  - Subscribe completion (type 3 with result) -> { kind: 'snapshot', data }
 *  - Feed delta (type 1, target 'feed')        -> { kind: 'update', topic, data, timestamp }
 *  - Ping (type 6)                              -> { kind: 'ping' }
 */
export function toClientEvent(message) {
  if (!message || typeof message !== 'object') return null;
  if (message.type === 3 && message.result && typeof message.result === 'object') {
    return { kind: 'snapshot', data: message.result };
  }
  if (message.type === 1 && message.target === 'feed' && Array.isArray(message.arguments)) {
    const [topic, data, timestamp] = message.arguments;
    if (typeof topic !== 'string' || !LIVE_TOPICS.includes(topic)) return null;
    return { kind: 'update', topic, data, timestamp: timestamp ?? null };
  }
  if (message.type === 6) return { kind: 'ping' };
  return null;
}

/** Anonymous negotiate; resolves to the connection token or throws. */
export async function negotiate(fetchImpl = fetch) {
  const response = await fetchImpl(NEGOTIATE_URL, {
    method: 'POST',
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    throw new Error(`Negotiate failed with status ${response.status}`);
  }
  const body = await response.json();
  if (!body || typeof body.connectionToken !== 'string' || !body.connectionToken) {
    throw new Error('Negotiate response had no connection token');
  }
  return body.connectionToken;
}

export function socketUrl(connectionToken) {
  return `wss://livetiming.formula1.com/signalrcore?id=${encodeURIComponent(connectionToken)}`;
}
