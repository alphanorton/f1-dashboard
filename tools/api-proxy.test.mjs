import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMetNoUrl, buildOpenMeteoUrl, USER_AGENT } from '../api/_proxy.js';
import forecastHandler from '../api/weather/forecast.js';
import metnoHandler from '../api/metno/compact.js';

function mockRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: undefined,
    setHeader(k, v) {
      this.headers[k] = v;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(obj) {
      this.body = JSON.stringify(obj);
      return this;
    },
    send(text) {
      this.body = text;
      return this;
    },
  };
  return res;
}

test('buildOpenMeteoUrl accepts the widget query and drops unknown parameters', () => {
  const url = buildOpenMeteoUrl({
    latitude: '-37.8497',
    longitude: '144.968',
    current: 'temperature_2m,is_day',
    hourly: 'temperature_2m,weather_code',
    forecast_days: '2',
    timezone: 'auto',
    evil: 'https://attacker.example',
  });
  assert.ok(url && url.startsWith('https://api.open-meteo.com/v1/forecast?'));
  assert.ok(!url.includes('evil'));
  assert.ok(url.includes('timezone=auto'));
});

test('buildOpenMeteoUrl rejects out-of-range or malformed input', () => {
  assert.equal(buildOpenMeteoUrl({ latitude: '95', longitude: '10' }), null);
  assert.equal(buildOpenMeteoUrl({ latitude: 'abc', longitude: '10' }), null);
  assert.equal(buildOpenMeteoUrl({ latitude: '10' }), null);
  assert.equal(buildOpenMeteoUrl({ latitude: '10', longitude: '10', current: 'a;b' }), null);
  assert.equal(buildOpenMeteoUrl({ latitude: '10', longitude: '10', forecast_days: '9' }), null);
  assert.equal(buildOpenMeteoUrl({ latitude: ['1', '2'], longitude: '10' }), null);
});

test('buildMetNoUrl validates coordinates and fixes precision', () => {
  assert.equal(buildMetNoUrl({ lat: '1.29140', lon: '103.864' }), 'https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=1.2914&lon=103.8640');
  assert.equal(buildMetNoUrl({ lat: '200', lon: '0' }), null);
  assert.equal(buildMetNoUrl({ lat: '1' }), null);
});

test('handlers return 400 for invalid queries', async () => {
  const a = mockRes();
  await forecastHandler({ method: 'GET', query: { latitude: 'x' } }, a);
  assert.equal(a.statusCode, 400);
  const b = mockRes();
  await metnoHandler({ method: 'GET', query: {} }, b);
  assert.equal(b.statusCode, 400);
});

test('handlers relay JSON with cache headers and send the identifying User-Agent', async () => {
  const origFetch = globalThis.fetch;
  let seen;
  globalThis.fetch = async (url, init) => {
    seen = { url: String(url), ua: init.headers['User-Agent'] };
    return new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    const res = mockRes();
    await metnoHandler({ method: 'GET', query: { lat: '1.2914', lon: '103.864' } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body, '{"ok":true}');
    assert.match(res.headers['Cache-Control'], /s-maxage=300/);
    assert.equal(seen.ua, USER_AGENT);
    assert.ok(seen.url.startsWith('https://api.met.no/'));
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('handlers map upstream failures to 502 and reject non-GET methods', async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('nope', { status: 503 });
  try {
    const res = mockRes();
    await forecastHandler({ method: 'GET', query: { latitude: '1', longitude: '2' } }, res);
    assert.equal(res.statusCode, 502);

    const post = mockRes();
    await forecastHandler({ method: 'POST', query: { latitude: '1', longitude: '2' } }, post);
    assert.equal(post.statusCode, 405);
  } finally {
    globalThis.fetch = origFetch;
  }
});

import {
  LIVE_TOPICS,
  handshakeFrame,
  negotiate,
  parseFrames,
  socketUrl,
  subscribeFrame,
  toClientEvent,
} from '../api/live/_feed.js';
import liveSessionHandler from '../api/live/session.js';

test('live feed subscribes only to anonymous topics, never gated ones', () => {
  assert.ok(!LIVE_TOPICS.includes('Position.z'));
  assert.ok(!LIVE_TOPICS.includes('CarData.z'));
  const frame = JSON.parse(subscribeFrame().split('\x1e')[0]);
  assert.equal(frame.target, 'Subscribe');
  assert.deepEqual(frame.arguments[0], LIVE_TOPICS);
  assert.match(handshakeFrame(), /"protocol":"json"/);
  assert.equal(socketUrl('a b'), 'wss://livetiming.formula1.com/signalrcore?id=a%20b');
});

test('live feed frames parse and translate to client events', () => {
  const raw = '{"type":6}\x1e{"type":3,"invocationId":"0","result":{"LapCount":{"CurrentLap":58}}}\x1e{"type":1,"target":"feed","arguments":["TimingData",{"Lines":{}},"2026-12-06T12:00:00Z"]}\x1enot-json\x1e';
  const events = parseFrames(raw).map(toClientEvent);
  assert.deepEqual(events[0], { kind: 'ping' });
  assert.deepEqual(events[1], { kind: 'snapshot', data: { LapCount: { CurrentLap: 58 } } });
  assert.deepEqual(events[2], {
    kind: 'update',
    topic: 'TimingData',
    data: { Lines: {} },
    timestamp: '2026-12-06T12:00:00Z',
  });
  // Gated/unknown topics are never forwarded to the browser.
  assert.equal(
    toClientEvent({ type: 1, target: 'feed', arguments: ['Position.z', {}, null] }),
    null,
  );
});

test('negotiate returns the connection token and rejects bad responses', async () => {
  const ok = async () => new Response('{"connectionToken":"tok"}', { status: 200 });
  assert.equal(await negotiate(ok), 'tok');
  await assert.rejects(() => negotiate(async () => new Response('no', { status: 403 })));
  await assert.rejects(() => negotiate(async () => new Response('{}', { status: 200 })));
});

test('live session handler strips BOM, caches, and maps failures to 502', async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('\uFEFF{"Name":"Race"}', { status: 200 });
  try {
    const res = mockRes();
    await liveSessionHandler({ method: 'GET' }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body, '{"Name":"Race"}');
    assert.match(res.headers['Cache-Control'], /s-maxage=120/);
  } finally {
    globalThis.fetch = origFetch;
  }
  globalThis.fetch = async () => new Response('nope', { status: 401 });
  try {
    const res = mockRes();
    await liveSessionHandler({ method: 'GET' }, res);
    assert.equal(res.statusCode, 502);
    const post = mockRes();
    await liveSessionHandler({ method: 'POST' }, post);
    assert.equal(post.statusCode, 405);
  } finally {
    globalThis.fetch = origFetch;
  }
});

import liveStreamHandler from '../api/live/stream.js';

function mockStreamRes() {
  const res = mockRes();
  res.chunks = [];
  res.ended = false;
  res.writeHead = function (code, headers) {
    this.statusCode = code;
    Object.assign(this.headers, headers);
    return this;
  };
  res.write = function (chunk) {
    this.chunks.push(String(chunk));
    return true;
  };
  res.end = function () {
    this.ended = true;
    return this;
  };
  return res;
}

class MockSocket {
  static instances = [];
  constructor(url) {
    this.url = url;
    this.listeners = {};
    this.sent = [];
    MockSocket.instances.push(this);
  }
  addEventListener(name, fn) {
    (this.listeners[name] ??= []).push(fn);
  }
  emit(name, event = {}) {
    for (const fn of this.listeners[name] ?? []) fn(event);
  }
  send(data) {
    this.sent.push(data);
  }
  close() {
    this.closed = true;
  }
}

test('live stream sends connecting heartbeat before negotiate resolves, then snapshot and ping', async () => {
  const origFetch = globalThis.fetch;
  const origWebSocket = globalThis.WebSocket;
  MockSocket.instances = [];
  let resolveNegotiate;
  globalThis.fetch = () =>
    new Promise((resolve) => {
      resolveNegotiate = () =>
        resolve(new Response('{"connectionToken":"tok"}', { status: 200 }));
    });
  globalThis.WebSocket = MockSocket;
  try {
    const res = mockStreamRes();
    const done = liveStreamHandler({ method: 'GET', on() {} }, res);
    // Heartbeat is already out while negotiation is still pending, so the
    // client can extend its deadline instead of timing out at 4.5s.
    assert.match(res.chunks.join(''), /"kind":"connecting"/);
    assert.equal(res.headers['Content-Type'], 'text/event-stream; charset=utf-8');

    resolveNegotiate();
    await done;
    const socket = MockSocket.instances[0];
    assert.match(socket.url, /id=tok/);
    socket.emit('open');
    assert.match(socket.sent[0], /"protocol":"json"/);
    socket.emit('message', { data: '{}\x1e' });
    assert.match(socket.sent[1], /"target":"Subscribe"/);
    socket.emit('message', {
      data: '{"type":3,"invocationId":"0","result":{"LapCount":{"CurrentLap":58}}}\x1e{"type":6}\x1e',
    });
    const body = res.chunks.join('');
    assert.match(body, /"kind":"snapshot"/);
    assert.match(body, /"kind":"ping"/);
    socket.emit('close');
    assert.match(res.chunks.join(''), /"kind":"error"/);
    assert.equal(res.ended, true);
  } finally {
    globalThis.fetch = origFetch;
    globalThis.WebSocket = origWebSocket;
  }
});

test('live stream reports negotiate failure as an error event after the heartbeat', async () => {
  const origFetch = globalThis.fetch;
  const origWebSocket = globalThis.WebSocket;
  globalThis.fetch = async () => new Response('no', { status: 403 });
  globalThis.WebSocket = MockSocket;
  try {
    const res = mockStreamRes();
    await liveStreamHandler({ method: 'GET', on() {} }, res);
    const body = res.chunks.join('');
    assert.match(body, /"kind":"connecting"/);
    assert.match(body, /"kind":"error"/);
    assert.equal(res.ended, true);
    const post = mockStreamRes();
    await liveStreamHandler({ method: 'POST', on() {} }, post);
    assert.equal(post.statusCode, 405);
  } finally {
    globalThis.fetch = origFetch;
    globalThis.WebSocket = origWebSocket;
  }
});
