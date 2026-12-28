import { beforeEach, test } from 'vitest';
import assert from 'node:assert/strict';
import { configureOpenF1Client, fetchOpenF1, OpenF1Error } from './openf1Client.ts';

function res(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  const isHtml = typeof body === 'string';
  return new Response(isHtml ? body : JSON.stringify(body), {
    status,
    headers: { 'content-type': isHtml ? 'text/html' : 'application/json', ...headers },
  });
}

function scripted(responses: Array<Response | Error>) {
  const calls: string[] = [];
  const impl = (async (url: string) => {
    calls.push(String(url));
    const next = responses.shift();
    if (!next) throw new Error('unexpected extra request: ' + url);
    if (next instanceof Error) throw next;
    return next;
  }) as unknown as typeof fetch;
  return { impl, calls };
}

beforeEach(() => configureOpenF1Client({ minGapMs: 0 }));

test('returns the list from the first working base', async () => {
  const { impl, calls } = scripted([res(200, [{ a: 1 }])]);
  const data = await fetchOpenF1<{ a: number }>('/meetings?year=2025', { fetchImpl: impl });
  assert.deepEqual(data, [{ a: 1 }]);
  assert.equal(calls[0], '/api/openf1/meetings?year=2025');
});

test('learns that the proxy does not exist and stops asking for it', async () => {
  const first = scripted([res(200, '<html>spa</html>'), res(200, [{ ok: true }])]);
  await fetchOpenF1('/meetings?year=2025', { fetchImpl: first.impl });
  assert.equal(first.calls.length, 2);
  assert.ok(first.calls[1].startsWith('https://api.openf1.org/v1/'));

  const second = scripted([res(200, [])]);
  await fetchOpenF1('/sessions?meeting_key=1', { fetchImpl: second.impl });
  assert.equal(second.calls.length, 1);
  assert.ok(second.calls[0].startsWith('https://api.openf1.org/v1/'));
});

test('treats a 404 with a detail message as "no results", not as a failure', async () => {
  const { impl, calls } = scripted([res(404, { detail: 'No results found.' })]);
  assert.deepEqual(await fetchOpenF1('/laps?session_key=9', { fetchImpl: impl }), []);
  assert.equal(calls.length, 1);
});

test('retries a 429 and succeeds', async () => {
  const { impl, calls } = scripted([res(429, { detail: 'slow down' }, { 'retry-after': '0.001' }), res(200, [{ n: 1 }])]);
  assert.deepEqual(await fetchOpenF1('/drivers?session_key=1', { fetchImpl: impl }), [{ n: 1 }]);
  assert.equal(calls.length, 2);
});

test('throws rate_limited when 429 persists, so the failure is never cached as data', async () => {
  const r = () => res(429, {}, { 'retry-after': '0.001' });
  // 3 attempts on the proxy, 3 on the direct API
  const { impl } = scripted([r(), r(), r(), r(), r(), r()]);
  await assert.rejects(fetchOpenF1('/laps?session_key=1', { fetchImpl: impl }), (e: unknown) => e instanceof OpenF1Error && e.kind === 'rate_limited');
});

test('throws locked on 401 from every base', async () => {
  const { impl } = scripted([res(401, { detail: 'live' }), res(401, { detail: 'live' })]);
  await assert.rejects(
    fetchOpenF1('/car_data?session_key=1', { fetchImpl: impl }),
    (e: unknown) =>
      e instanceof OpenF1Error && e.kind === 'locked' && e.status === 401 && !/live/i.test(e.message),
  );
});

test('throws network when nothing is reachable, after one direct retry', async () => {
  const { impl, calls } = scripted([
    new TypeError('fetch failed'), // proxy
    new TypeError('fetch failed'), // direct
    new TypeError('fetch failed'), // direct retry
  ]);
  await assert.rejects(fetchOpenF1('/meetings?year=2025', { fetchImpl: impl }), (e: unknown) => e instanceof OpenF1Error && e.kind === 'network');
  assert.equal(calls.length, 3);
});

test('aborted requests reject with AbortError and are not reported as network errors', async () => {
  const controller = new AbortController();
  controller.abort();
  const { impl } = scripted([]);
  await assert.rejects(fetchOpenF1('/meetings?year=2025', { fetchImpl: impl, signal: controller.signal }), (e: unknown) => e instanceof Error && e.name === 'AbortError');
});

test('never runs more than the configured number of requests at once', async () => {
  configureOpenF1Client({ minGapMs: 0, maxConcurrent: 2 });
  let inFlight = 0;
  let peak = 0;
  const impl = (async () => {
    inFlight += 1;
    peak = Math.max(peak, inFlight);
    await new Promise((r) => setTimeout(r, 15));
    inFlight -= 1;
    return res(200, []);
  }) as unknown as typeof fetch;
  await Promise.all(Array.from({ length: 6 }, (_, i) => fetchOpenF1(`/laps?x=${i}`, { fetchImpl: impl })));
  assert.equal(peak, 2);
});

test('times out a hanging historical request and surfaces a typed timeout error', async () => {
  configureOpenF1Client({ minGapMs: 0, timeoutMs: 40, tryProxy: false });
  let calls = 0;
  const impl = (async () => {
    calls += 1;
    return new Promise<Response>(() => {}); // never settles, ignores signal
  }) as unknown as typeof fetch;
  const started = Date.now();
  await assert.rejects(
    fetchOpenF1('/laps?session_key=1', { fetchImpl: impl }),
    (e: unknown) => e instanceof OpenF1Error && e.kind === 'timeout',
  );
  assert.equal(calls, 2); // initial + one network/timeout retry, bounded
  assert.ok(Date.now() - started < 2000);
});

test('skips the proxy entirely when tryProxy is false (production default)', async () => {
  configureOpenF1Client({ minGapMs: 0, tryProxy: false });
  const { impl, calls } = scripted([res(200, [{ ok: true }])]);
  await fetchOpenF1('/meetings?year=2024', { fetchImpl: impl });
  assert.deepEqual(calls, ['https://api.openf1.org/v1/meetings?year=2024']);
});
