// GET /api/live/stream — Server-Sent Events bridge to the anonymous
// Formula 1 live-timing SignalR feed.
//
// The browser cannot talk to livetiming.formula1.com directly (no CORS), so
// this function negotiates, opens the socket server-side, subscribes to the
// anonymous topics and forwards the snapshot + deltas as SSE. It closes
// after ~50s (inside the function duration budget); the client reconnects
// and receives a fresh snapshot, so no state is lost.
//
// Headers and a `connecting` heartbeat are sent immediately, before the
// negotiate (which alone may take up to 10s), so the client knows the
// bridge is alive and can extend its deadline instead of giving up early.
// Keepalives are `ping` data events (SSE comments are invisible to
// EventSource), letting the client detect a silently stalled stream.
// Failure is honest: any upstream problem becomes an `error` SSE event and
// the page shows its unavailable state. Nothing here invents timing data.

import {
  handshakeFrame,
  negotiate,
  parseFrames,
  socketUrl,
  subscribeFrame,
  toClientEvent,
} from './_feed.js';

export const config = { maxDuration: 60 };

const STREAM_LIFETIME_MS = 50000;
const KEEPALIVE_MS = 15000;
// Negotiate is capped at 10s in _feed.js; allow the same again for the
// socket handshake + subscribe snapshot before declaring the feed stalled.
const SNAPSHOT_TIMEOUT_MS = 20000;

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (typeof WebSocket === 'undefined') {
    return res.status(502).json({ error: 'Live feed unavailable in this runtime' });
  }
  if (req.method === 'HEAD') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
    });
    return res.end();
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });

  let closed = false;
  let socket = null;
  const send = (event) => {
    if (!closed) res.write(`data: ${JSON.stringify(event)}\n\n`);
  };
  // Heartbeat first: negotiation can take seconds and the client extends
  // its connect deadline when it sees this.
  send({ kind: 'connecting' });

  const keepalive = setInterval(() => send({ kind: 'ping' }), KEEPALIVE_MS);

  const finish = (event) => {
    if (closed) return;
    if (event) send(event);
    closed = true;
    clearInterval(keepalive);
    clearTimeout(lifetime);
    clearTimeout(snapshotTimer);
    try {
      socket?.close();
    } catch {
      // Already gone.
    }
    res.end();
  };

  const lifetime = setTimeout(() => finish({ kind: 'rotate' }), STREAM_LIFETIME_MS);
  const snapshotTimer = setTimeout(
    () => finish({ kind: 'error', message: 'Live feed did not send a snapshot in time' }),
    SNAPSHOT_TIMEOUT_MS,
  );

  req.on('close', () => finish());

  let token;
  try {
    token = await negotiate();
  } catch {
    return finish({ kind: 'error', message: 'Live feed unavailable' });
  }
  if (closed) return;

  socket = new WebSocket(socketUrl(token));
  let subscribed = false;

  socket.addEventListener('open', () => socket.send(handshakeFrame()));
  socket.addEventListener('message', (event) => {
    for (const message of parseFrames(event.data)) {
      if (!subscribed && message.type === undefined) {
        // Handshake acknowledgement ({}), now subscribe.
        subscribed = true;
        socket.send(subscribeFrame());
        continue;
      }
      const clientEvent = toClientEvent(message);
      if (!clientEvent) continue;
      if (clientEvent.kind === 'snapshot') clearTimeout(snapshotTimer);
      send(clientEvent);
    }
  });
  socket.addEventListener('error', () =>
    finish({ kind: 'error', message: 'Live feed connection failed' }),
  );
  socket.addEventListener('close', () => {
    if (!closed) finish({ kind: 'error', message: 'Live feed closed the connection' });
  });
}
