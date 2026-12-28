// GET /api/live/stream — Server-Sent Events bridge to the anonymous
// Formula 1 live-timing SignalR feed.
//
// The browser cannot talk to livetiming.formula1.com directly (no CORS), so
// this function negotiates, opens the socket server-side, subscribes to the
// anonymous topics and forwards the snapshot + deltas as SSE. It closes
// after ~50s (inside the function duration budget); the client reconnects
// and receives a fresh snapshot, so no state is lost.
//
// Failure is honest: any upstream problem becomes an `error` SSE event (or a
// 502 before headers) and the page shows its unavailable state. Nothing here
// invents timing data.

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

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (typeof WebSocket === 'undefined') {
    return res.status(502).json({ error: 'Live feed unavailable in this runtime' });
  }

  let token;
  try {
    token = await negotiate();
  } catch {
    return res.status(502).json({ error: 'Live feed unavailable' });
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });

  let closed = false;
  const send = (event) => {
    if (!closed) res.write(`data: ${JSON.stringify(event)}\n\n`);
  };
  send({ kind: 'connecting' });

  const socket = new WebSocket(socketUrl(token));
  let subscribed = false;

  const keepalive = setInterval(() => {
    if (!closed) res.write(': keepalive\n\n');
  }, KEEPALIVE_MS);

  const finish = (event) => {
    if (closed) return;
    if (event) send(event);
    closed = true;
    clearInterval(keepalive);
    clearTimeout(lifetime);
    try {
      socket.close();
    } catch {
      // Already gone.
    }
    res.end();
  };

  const lifetime = setTimeout(() => finish({ kind: 'rotate' }), STREAM_LIFETIME_MS);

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
      if (clientEvent && clientEvent.kind !== 'ping') send(clientEvent);
    }
  });
  socket.addEventListener('error', () =>
    finish({ kind: 'error', message: 'Live feed connection failed' }),
  );
  socket.addEventListener('close', () => {
    if (!closed) finish({ kind: 'error', message: 'Live feed closed the connection' });
  });

  req.on('close', () => finish());
}
