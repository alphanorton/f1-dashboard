/**
 * Shared rate-limited HTTP client for Jolpica (Ergast F1 mirror, historical data only).
 *
 * Prevents 429 rate-limit bursts when loading historical seasons, Season Comparison
 * (two full seasons simultaneously), or paginated results/qualifying/sprint endpoints:
 * - Global concurrency cap (max 2 requests in flight, spaced by 220ms).
 * - In-flight deduplication for identical endpoint paths.
 * - Bounded retry with exponential backoff + shared cooldown on 429 / 5xx / network errors.
 * - Every phase is time-bounded: waiting for a concurrency slot, the fetch itself, and
 *   reading the response body each get their own timeout, and queue/backoff sleeps are
 *   abortable. A stalled request therefore always settles (success or typed error)
 *   instead of leaving a page on its loading skeleton indefinitely.
 * - Skips the Vite dev proxy `/api/jolpica` automatically in production builds (where no
 *   serverless proxy exists), eliminating redundant 404/HTML fallback roundtrips.
 */

export type JolpicaErrorKind = 'rate_limited' | 'timeout' | 'network' | 'invalid_response' | 'http';

export class JolpicaClientError extends Error {
  readonly kind: JolpicaErrorKind;
  readonly status?: number;

  constructor(kind: JolpicaErrorKind, message: string, status?: number) {
    super(message);
    this.name = 'JolpicaClientError';
    this.kind = kind;
    this.status = status;
  }
}

const PROXY_BASE = '/api/jolpica';
const DIRECT_BASE = 'https://api.jolpi.ca/ergast/f1';
/** Per-phase timeout (queue wait, then fetch+body). Was 20s, which stacked with retries. */
export const JOLPICA_REQUEST_TIMEOUT_MS = 8_000;
const DEFAULT_MAX_RETRIES = 2;
const MAX_RETRY_AFTER_MS = 6_000;
const WINDOW_MS = 10_000;
const MAX_REQUESTS_PER_WINDOW = 22;

function detectDevMode(): boolean {
  try {
    const meta = import.meta as unknown as { env?: { DEV?: boolean } };
    return Boolean(meta?.env?.DEV);
  } catch {
    return false;
  }
}

let maxConcurrent = 2;
let minGapMs = 220;
let timeoutMs = JOLPICA_REQUEST_TIMEOUT_MS;
let maxRetries = DEFAULT_MAX_RETRIES;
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
const inflightRequests = new Map<string, Promise<unknown>>();

export interface JolpicaClientConfig {
  maxConcurrent?: number;
  minGapMs?: number;
  timeoutMs?: number;
  maxRetries?: number;
  tryProxy?: boolean;
}

/** Test/reset hook: adjusts scheduler parameters and resets proxy detection. */
export function configureJolpicaClient(config: JolpicaClientConfig = {}): void {
  maxConcurrent = config.maxConcurrent ?? 2;
  minGapMs = config.minGapMs ?? 220;
  timeoutMs = config.timeoutMs ?? JOLPICA_REQUEST_TIMEOUT_MS;
  maxRetries = config.maxRetries ?? DEFAULT_MAX_RETRIES;
  const shouldTryProxy = config.tryProxy ?? detectDevMode();
  proxyState = shouldTryProxy ? 'unknown' : 'unavailable';
  active = 0;
  nextSlot = 0;
  cooldownUntilByBase.proxy = 0;
  cooldownUntilByBase.direct = 0;
  recentRequests.length = 0;
  waiting.clear();
  paceChain = Promise.resolve();
  inflightRequests.clear();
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

/**
 * Races `promise` against `signal` aborting, so even a fetch implementation that
 * ignores its AbortSignal cannot hang the caller (or hold a concurrency slot) forever.
 */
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
    let waitUntil = Math.max(now, nextSlot, cooldownUntilByBase[baseKey]);

    while (recentRequests.length > 0 && recentRequests[0] <= waitUntil - WINDOW_MS) {
      recentRequests.shift();
    }
    if (recentRequests.length >= MAX_REQUESTS_PER_WINDOW) {
      waitUntil = Math.max(waitUntil, recentRequests[0] + WINDOW_MS + 120);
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
        // Remove ourselves so a later releaseSlot() wakes a waiting caller, not us.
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

function computeRetryDelayMs(response: Response | null, attempt: number): number {
  if (response) {
    const rawHeader = response.headers.get('retry-after');
    if (rawHeader) {
      const numeric = Number(rawHeader);
      if (Number.isFinite(numeric) && numeric > 0) {
        return Math.min(MAX_RETRY_AFTER_MS, Math.max(100, Math.round(numeric * 1000)));
      }
      const dateMs = Date.parse(rawHeader);
      if (Number.isFinite(dateMs)) {
        const diff = dateMs - Date.now();
        if (diff > 0) return Math.min(MAX_RETRY_AFTER_MS, diff);
      }
    }
  }
  const baseDelay = minGapMs > 0 ? 500 * 2 ** attempt : 20 * 2 ** attempt;
  return Math.min(4_000, baseDelay);
}

async function readJsonSafely(response: Response, signal: AbortSignal): Promise<unknown | undefined> {
  const type = (response.headers.get('content-type') ?? '').toLowerCase();
  if (type.includes('text/html')) return undefined;
  try {
    const text = await raceAbort(response.text(), signal);
    if (!text || text.trimStart().startsWith('<')) return undefined;
    return JSON.parse(text) as unknown;
  } catch (err) {
    if (isAbortError(err) || signal.aborted) throw abortError();
    return undefined;
  }
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 408 || status === 500 || status === 502 || status === 503 || status === 504;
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

async function performJolpicaRequest<T>(
  normalizedPath: string,
  options: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {},
): Promise<T> {
  const doFetch = options.fetchImpl ?? fetch;
  const bases = proxyState === 'unavailable' ? [DIRECT_BASE] : [PROXY_BASE, DIRECT_BASE];
  let rateLimited = false;
  let timedOut = false;
  let invalidResponse = false;
  let lastStatus: number | undefined;

  for (const base of bases) {
    const isProxy = base === PROXY_BASE;
    const baseKey: 'proxy' | 'direct' = isProxy ? 'proxy' : 'direct';

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (options.signal?.aborted) throw abortError();

      // Phase 1: wait for a concurrency/pace slot, bounded so a saturated queue
      // (e.g. a bulk sync stampede) cannot park this request forever.
      const queuePhase = phaseController(options.signal, timeoutMs);
      try {
        await acquireSlot(baseKey, queuePhase.signal);
      } catch (err) {
        queuePhase.done();
        if (options.signal?.aborted) throw abortError();
        if (queuePhase.timedOut || isAbortError(err)) {
          timedOut = true;
          if (isProxy) {
            proxyState = 'unavailable';
            break;
          }
          if (attempt < maxRetries) {
            await sleep(computeRetryDelayMs(null, attempt), options.signal);
            continue;
          }
          break;
        }
        throw err;
      }
      queuePhase.done();

      // Phase 2: fetch + body read under one timeout, slot held until the body
      // is consumed so a stalled body cannot leak the slot or hang the caller.
      const fetchPhase = phaseController(options.signal, timeoutMs);
      let response: Response;
      let payload: unknown;
      let payloadRead = false;
      try {
        response = await raceAbort(
          doFetch(`${base}${normalizedPath}`, {
            signal: fetchPhase.signal,
            headers: { Accept: 'application/json' },
          }),
          fetchPhase.signal,
        );
        if (response.ok) {
          payload = await readJsonSafely(response, fetchPhase.signal);
          payloadRead = true;
        } else {
          // Best effort: free the connection instead of leaving an unread body.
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

        // If the proxy fails at network level, fall back immediately to direct API
        if (isProxy) {
          proxyState = 'unavailable';
          break;
        }
        if (attempt < maxRetries) {
          await sleep(computeRetryDelayMs(null, attempt), options.signal);
          continue;
        }
        break;
      }
      fetchPhase.done();
      releaseSlot();

      lastStatus = response.status;

      if (response.status === 429) {
        rateLimited = true;
        if (attempt < maxRetries) {
          const delay = computeRetryDelayMs(response, attempt);
          if (minGapMs > 0) {
            cooldownUntilByBase[baseKey] = Math.max(cooldownUntilByBase[baseKey], Date.now() + delay);
          }
          await sleep(delay, options.signal);
          continue;
        }
        break;
      }

      if (isRetryableStatus(response.status)) {
        if (isProxy && response.status >= 500 && attempt >= 1) {
          // Proxy itself may be misconfigured in some envs; drop to direct.
          proxyState = 'unavailable';
          break;
        }
        if (attempt < maxRetries) {
          await sleep(computeRetryDelayMs(response, attempt), options.signal);
          continue;
        }
        break;
      }

      if (!response.ok) {
        if (isProxy) {
          proxyState = 'unavailable';
          break;
        }
        throw new JolpicaClientError(
          'http',
          `Jolpica API returned HTTP ${response.status} for ${normalizedPath}`,
          response.status,
        );
      }

      if (!payloadRead || payload === undefined || payload === null || typeof payload !== 'object') {
        invalidResponse = true;
        if (isProxy) {
          proxyState = 'unavailable';
          break;
        }
        if (attempt < maxRetries) {
          await sleep(computeRetryDelayMs(null, attempt), options.signal);
          continue;
        }
        break;
      }

      if (isProxy) proxyState = 'ok';
      return payload as T;
    }
  }

  if (rateLimited) {
    throw new JolpicaClientError(
      'rate_limited',
      'Jolpica F1 API is temporarily rate-limiting requests. Please retry in a moment.',
      429,
    );
  }
  if (timedOut) {
    throw new JolpicaClientError('timeout', 'Jolpica F1 API request timed out. Please retry.');
  }
  if (invalidResponse) {
    throw new JolpicaClientError('invalid_response', 'Jolpica F1 API returned an unexpected response.', lastStatus);
  }
  throw new JolpicaClientError('network', 'Could not reach Jolpica F1 API.', lastStatus);
}

/**
 * Fetches a Jolpica Ergast endpoint with concurrency throttling, in-flight deduplication,
 * proxy auto-skip in production, bounded timeouts, and 429/5xx retry backoff.
 * Failures throw `JolpicaClientError` with a `kind` callers can branch on.
 */
export async function fetchJolpicaJson<T>(
  pathAndQuery: string,
  options: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {},
): Promise<T> {
  const normalizedPath = pathAndQuery.startsWith('/') ? pathAndQuery : `/${pathAndQuery}`;

  // Skip shared dedup map when a custom fetchImpl or AbortSignal is provided (e.g. tests or cancellable calls)
  if (options.fetchImpl || options.signal) {
    return performJolpicaRequest<T>(normalizedPath, options);
  }

  const existing = inflightRequests.get(normalizedPath);
  if (existing) return existing as Promise<T>;

  const request = performJolpicaRequest<T>(normalizedPath).finally(() => {
    inflightRequests.delete(normalizedPath);
  });
  inflightRequests.set(normalizedPath, request);
  return request;
}
