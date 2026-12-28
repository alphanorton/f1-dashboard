/**
 * Small OpenF1 client for historical (completed-session) data only. This app does
 * not use OpenF1 for any real-time timing; every request here is for a past session.
 *
 * - Every failure is thrown as an OpenF1Error, so react-query never caches a failed request
 *   as if it were an empty answer (the old code cached "rate limited" for 10 minutes).
 * - Requests go through a tiny scheduler (2 in flight, spaced out) to stay under OpenF1's
 *   free-tier limit of about 3 requests per second.
 * - 429 answers are retried with back-off, honouring Retry-After (capped); transient
 *   network/timeout failures on the direct API get one retry.
 * - Queue waits, the fetch, and reading the body are each time-bounded and abortable,
 *   so a stalled request always settles instead of hanging a page on its skeleton.
 * - "/api/openf1" (dev proxy) is tried first in dev, then the public API. In production
 *   builds, and once the proxy turns out not to exist, it is skipped instead of costing
 *   an extra failed request every time.
 */

export type OpenF1ErrorKind = 'locked' | 'rate_limited' | 'network' | 'timeout';

export class OpenF1Error extends Error {
  readonly kind: OpenF1ErrorKind;
  readonly status?: number;
  constructor(kind: OpenF1ErrorKind, message: string, status?: number) {
    super(message);
    this.name = 'OpenF1Error';
    this.kind = kind;
    this.status = status;
  }
}

const PROXY_BASE = '/api/openf1';
const DIRECT_BASE = 'https://api.openf1.org/v1';
export const OPENF1_REQUEST_TIMEOUT_MS = 8_000;
const MAX_RATE_LIMIT_RETRIES = 2;
const MAX_NETWORK_RETRIES = 1;
const MAX_RETRY_AFTER_MS = 6_000;
const WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 26;

function detectDevMode(): boolean {
  try {
    const meta = import.meta as unknown as { env?: { DEV?: boolean } };
    return Boolean(meta?.env?.DEV);
  } catch {
    return false;
  }
}

let maxConcurrent = 2;
let minGapMs = 350;
let timeoutMs = OPENF1_REQUEST_TIMEOUT_MS;
let proxyState: 'unknown' | 'ok' | 'unavailable' = detectDevMode() ? 'unknown' : 'unavailable';
let active = 0;
let nextSlot = 0;
const cooldownUntilByBase = { proxy: 0, direct: 0 };
const recentRequests: number[] = [];
interface Waiter {
  resolve: () => void;
  reject: (err: Error) => void;
}
const waiting = new Set<Waiter>();
let paceChain: Promise<void> = Promise.resolve();

export interface OpenF1ClientConfig {
  maxConcurrent?: number;
  minGapMs?: number;
  timeoutMs?: number;
  tryProxy?: boolean;
}

/** Test hook: adjust the scheduler and forget what was learned about the proxy. */
export function configureOpenF1Client(config: OpenF1ClientConfig = {}): void {
  maxConcurrent = config.maxConcurrent ?? 2;
  minGapMs = config.minGapMs ?? 350;
  timeoutMs = config.timeoutMs ?? OPENF1_REQUEST_TIMEOUT_MS;
  const shouldTryProxy = config.tryProxy ?? detectDevMode();
  proxyState = shouldTryProxy ? 'unknown' : 'unavailable';
  active = 0;
  nextSlot = 0;
  cooldownUntilByBase.proxy = 0;
  cooldownUntilByBase.direct = 0;
  recentRequests.length = 0;
  waiting.clear();
  paceChain = Promise.resolve();
}

function abortError(): Error {
  const err = new Error('Aborted');
  err.name = 'AbortError';
  return err;
}

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

/** Sleep that rejects promptly when `signal` aborts instead of running to completion. */
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return signal?.aborted ? Promise.reject(abortError()) : Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/** Races `promise` against `signal` aborting, so a stalled fetch/body cannot hang callers. */
function raceAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    promise.catch(() => {});
    return Promise.reject(abortError());
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(err instanceof Error ? err : new Error(String(err)));
      },
    );
  });
}

async function reservePaceSlot(baseKey: 'proxy' | 'direct', signal?: AbortSignal): Promise<void> {
  const myTurn = paceChain.then(async () => {
    if (signal?.aborted) throw abortError();
    if (minGapMs <= 0) return;

    const now = Date.now();
    // Respect global 429 cooldown for this base across concurrent callers.
    let waitUntil = Math.max(now, nextSlot, cooldownUntilByBase[baseKey]);

    // Stay comfortably below OpenF1's 30 requests/minute limit.
    while (recentRequests.length > 0 && recentRequests[0] <= waitUntil - WINDOW_MS) {
      recentRequests.shift();
    }
    if (recentRequests.length >= MAX_REQUESTS_PER_WINDOW) {
      waitUntil = Math.max(waitUntil, recentRequests[0] + WINDOW_MS + 150);
    }

    const wait = waitUntil - now;
    nextSlot = waitUntil + minGapMs;
    if (wait > 0) await sleep(wait, signal);
    if (signal?.aborted) throw abortError();

    const sentAt = Date.now();
    while (recentRequests.length > 0 && recentRequests[0] <= sentAt - WINDOW_MS) {
      recentRequests.shift();
    }
    recentRequests.push(sentAt);
  });
  paceChain = myTurn.catch(() => {});
  return myTurn;
}

async function acquireSlot(baseKey: 'proxy' | 'direct', signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw abortError();
  while (active >= maxConcurrent) {
    await new Promise<void>((resolve, reject) => {
      const waiter: Waiter = {
        resolve: () => {
          signal?.removeEventListener('abort', onAbort);
          resolve();
        },
        reject,
      };
      const onAbort = () => {
        waiting.delete(waiter);
        reject(abortError());
      };
      waiting.add(waiter);
      signal?.addEventListener('abort', onAbort, { once: true });
    });
    if (signal?.aborted) throw abortError();
  }
  active += 1;
  try {
    await reservePaceSlot(baseKey, signal);
  } catch (err) {
    releaseSlot();
    throw err;
  }
}

function releaseSlot(): void {
  active = Math.max(0, active - 1);
  const next = waiting.values().next().value as Waiter | undefined;
  if (next) {
    waiting.delete(next);
    next.resolve();
  }
}

function retryDelayMs(response: Response | null, attempt: number): number {
  if (response) {
    const header = Number(response.headers.get('retry-after'));
    const fromHeader = Number.isFinite(header) && header > 0 ? header * 1000 : 0;
    if (fromHeader > 0) return Math.min(MAX_RETRY_AFTER_MS, Math.max(50, fromHeader));
  }
  return minGapMs > 0 ? Math.min(4_000, 1000 * 2 ** attempt) : Math.min(500, 20 * 2 ** attempt);
}

async function readJson(response: Response, signal: AbortSignal): Promise<unknown | undefined> {
  const type = response.headers.get('content-type') ?? '';
  if (!type.toLowerCase().includes('json')) return undefined;
  try {
    return await raceAbort(response.json() as Promise<unknown>, signal);
  } catch (err) {
    if (isAbortError(err) || signal.aborted) throw abortError();
    return undefined;
  }
}

/** Links an external signal + a timeout into one controller; call `done()` to clean up. */
function phaseController(external: AbortSignal | undefined, phaseTimeoutMs: number) {
  const controller = new AbortController();
  let timedOut = false;
  const onExternalAbort = () => controller.abort();
  if (external?.aborted) controller.abort();
  else external?.addEventListener('abort', onExternalAbort, { once: true });
  const timer =
    phaseTimeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, phaseTimeoutMs)
      : null;
  return {
    signal: controller.signal,
    get timedOut() {
      return timedOut;
    },
    done() {
      if (timer) clearTimeout(timer);
      external?.removeEventListener('abort', onExternalAbort);
    },
  };
}

/**
 * Fetches an OpenF1 endpoint that returns a list. "No results" (OpenF1 answers 404 with a
 * `detail` message) is an empty list, every real failure throws an OpenF1Error.
 */
export async function fetchOpenF1<T>(
  pathAndQuery: string,
  options: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {},
): Promise<T[]> {
  const doFetch = options.fetchImpl ?? fetch;
  const bases = proxyState === 'unavailable' ? [DIRECT_BASE] : [PROXY_BASE, DIRECT_BASE];
  let locked = false;
  let lockedStatus: number | undefined;
  let rateLimited = false;
  let timedOut = false;

  for (const base of bases) {
    const isProxy = base === PROXY_BASE;
    const baseKey: 'proxy' | 'direct' = isProxy ? 'proxy' : 'direct';
    let networkRetries = 0;
    for (let attempt = 0; attempt <= MAX_RATE_LIMIT_RETRIES; attempt++) {
      if (options.signal?.aborted) throw abortError();

      const queuePhase = phaseController(options.signal, timeoutMs);
      try {
        await acquireSlot(baseKey, queuePhase.signal);
      } catch (err) {
        queuePhase.done();
        if (options.signal?.aborted) throw abortError();
        if (queuePhase.timedOut || isAbortError(err)) {
          timedOut = true;
          break; // try the next base (or give up with a typed timeout)
        }
        throw err;
      }
      queuePhase.done();

      const fetchPhase = phaseController(options.signal, timeoutMs);
      let response: Response;
      let body: unknown;
      let bodyRead = false;
      try {
        response = await raceAbort(
          doFetch(`${base}${pathAndQuery}`, { signal: fetchPhase.signal }),
          fetchPhase.signal,
        );
        if (response.ok || response.status === 404) {
          body = await readJson(response, fetchPhase.signal);
          bodyRead = true;
        } else {
          try {
            await raceAbort(response.body?.cancel() ?? Promise.resolve(), fetchPhase.signal).catch(() => {});
          } catch {
            // ignore
          }
        }
      } catch (err) {
        fetchPhase.done();
        releaseSlot();
        if (options.signal?.aborted) throw abortError();
        if (fetchPhase.timedOut || isAbortError(err)) timedOut = true;
        if (isProxy) {
          proxyState = 'unavailable';
          break; // network failure: try the next base
        }
        if (networkRetries < MAX_NETWORK_RETRIES) {
          networkRetries += 1;
          await sleep(retryDelayMs(null, networkRetries - 1), options.signal);
          attempt -= 1; // network retries don't consume the 429 retry budget
          continue;
        }
        break;
      }
      fetchPhase.done();
      releaseSlot();

      if (response.status === 429) {
        rateLimited = true;
        if (attempt < MAX_RATE_LIMIT_RETRIES) {
          const delay = retryDelayMs(response, attempt);
          if (minGapMs > 0) {
            cooldownUntilByBase[baseKey] = Math.max(cooldownUntilByBase[baseKey], Date.now() + delay);
          }
          await sleep(delay, options.signal);
          continue;
        }
        break;
      }
      if (response.status === 401 || response.status === 403) {
        locked = true;
        lockedStatus = response.status;
        break;
      }

      if (response.status === 404) {
        if (bodyRead && body !== undefined && body !== null && typeof body === 'object') {
          if (isProxy) proxyState = 'ok';
          return []; // OpenF1: {"detail": "No results found."}
        }
        if (isProxy) proxyState = 'unavailable'; // the proxy route itself does not exist
        break;
      }

      if (response.ok) {
        if (!bodyRead || body === undefined) {
          // 200 with HTML: an SPA fallback in place of a proxy.
          if (isProxy) proxyState = 'unavailable';
          break;
        }
        if (isProxy) proxyState = 'ok';
        return Array.isArray(body) ? (body as T[]) : [];
      }
      break; // other HTTP errors: try the next base
    }
  }

  if (rateLimited) {
    throw new OpenF1Error('rate_limited', 'OpenF1 rate limit reached. Please retry in a moment.', 429);
  }
  if (locked) {
    throw new OpenF1Error(
      'locked',
      'OpenF1 historical data is unavailable for this session (access restricted). Pick an older completed session or retry later.',
      lockedStatus,
    );
  }
  if (timedOut) {
    throw new OpenF1Error('timeout', 'OpenF1 request timed out. Please retry.');
  }
  throw new OpenF1Error('network', 'Could not reach OpenF1');
}
