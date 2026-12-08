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
