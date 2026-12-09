import { beforeEach, test } from 'vitest';
import assert from 'node:assert/strict';
import {
  configureJolpicaClient,
  fetchJolpicaJson,
  JolpicaClientError,
} from './jolpicaClient.ts';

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

beforeEach(() => configureJolpicaClient({ minGapMs: 0, timeoutMs: 2000, tryProxy: true }));

test('uses proxy first when tryProxy is enabled and learns if proxy is unavailable', async () => {
  const first = scripted([res(200, '<html>spa fallback</html>'), res(200, { MRData: { total: '1' } })]);
  const data = await fetchJolpicaJson<{ MRData: { total: string } }>('/2021.json', { fetchImpl: first.impl });
  assert.equal(data.MRData.total, '1');
  assert.equal(first.calls.length, 2);
  assert.equal(first.calls[0], '/api/jolpica/2021.json');
  assert.equal(first.calls[1], 'https://api.jolpi.ca/ergast/f1/2021.json');

  const second = scripted([res(200, { MRData: { total: '2' } })]);
  await fetchJolpicaJson('/2022.json', { fetchImpl: second.impl });
  assert.equal(second.calls.length, 1);
  assert.equal(second.calls[0], 'https://api.jolpi.ca/ergast/f1/2022.json');
});

test('skips proxy immediately when tryProxy is false (production default)', async () => {
  configureJolpicaClient({ minGapMs: 0, tryProxy: false });
  const { impl, calls } = scripted([res(200, { MRData: { ok: true } })]);
  const out = await fetchJolpicaJson<{ MRData: { ok: boolean } }>('/2023.json', { fetchImpl: impl });
  assert.equal(out.MRData.ok, true);
  assert.deepEqual(calls, ['https://api.jolpi.ca/ergast/f1/2023.json']);
});

test('retries on 429 rate-limit and succeeds', async () => {
  configureJolpicaClient({ minGapMs: 0, tryProxy: false });
  const { impl, calls } = scripted([
    res(429, { detail: 'rate limit' }, { 'retry-after': '0.001' }),
    res(200, { MRData: { season: '2021' } }),
  ]);
  const out = await fetchJolpicaJson<{ MRData: { season: string } }>('/2021/driverStandings.json', { fetchImpl: impl });
  assert.equal(out.MRData.season, '2021');
  assert.equal(calls.length, 2);
});

test('retries on transient 503 and throws rate_limited when 429 persists', async () => {
  configureJolpicaClient({ minGapMs: 0, tryProxy: false });
  const transient = scripted([
    res(503, 'Service unavailable'),
    res(200, { MRData: { season: '2024' } }),
  ]);
  const ok = await fetchJolpicaJson<{ MRData: { season: string } }>('/2024.json', { fetchImpl: transient.impl });
  assert.equal(ok.MRData.season, '2024');
  assert.equal(transient.calls.length, 2);

  const r429 = () => res(429, { detail: 'limit' }, { 'retry-after': '0.001' });
  const limited = scripted([r429(), r429(), r429(), r429()]);
  await assert.rejects(
    fetchJolpicaJson('/2021/results.json', { fetchImpl: limited.impl }),
    (err: unknown) => err instanceof JolpicaClientError && err.kind === 'rate_limited',
  );
});

test('never runs more than maxConcurrent requests simultaneously', async () => {
  configureJolpicaClient({ maxConcurrent: 2, minGapMs: 0, tryProxy: false });
  let inFlight = 0;
  let maxSeen = 0;
  const impl = (async () => {
    inFlight += 1;
    maxSeen = Math.max(maxSeen, inFlight);
    await new Promise((r) => setTimeout(r, 15));
    inFlight -= 1;
    return res(200, { MRData: { ok: true } });
  }) as unknown as typeof fetch;

  await Promise.all(
    Array.from({ length: 8 }, (_, i) => fetchJolpicaJson(`/2021/${i + 1}/results.json`, { fetchImpl: impl })),
  );
  assert.equal(maxSeen, 2);
});
