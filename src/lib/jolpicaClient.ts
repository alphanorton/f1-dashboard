/**
 * Shared rate-limited HTTP client for Jolpica (Ergast F1 mirror).
 *
 * Prevents 429 rate-limit bursts when loading historical seasons, Season Comparison
 * (two full seasons simultaneously), or paginated results/qualifying/sprint endpoints:
 * - Global concurrency cap (max 2 requests in flight, spaced by 220ms).
 * - In-flight deduplication for identical endpoint paths.
 * - Automatic retry with exponential backoff + shared cooldown on 429 / 5xx / network errors.
 * - Skips the Vite dev proxy `/api/jolpica` automatically in production builds (where no
 *   serverless proxy exists), eliminating redundant 404/HTML fallback roundtrips.
 */

export type JolpicaErrorKind = 'rate_limited' | 'timeout' | 'network' | 'invalid_response';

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
const DEFAULT_TIMEOUT_MS = 20_000;
const MAX_RETRIES = 3;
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
let timeoutMs = DEFAULT_TIMEOUT_MS;
let proxyState: 'unknown' | 'ok' | 'unavailable' = detectDevMode() ? 'unknown' : 'unavailable';
let active = 0;
let nextSlot = 0;
const cooldownUntilByBase = { proxy: 0, direct: 0 };
const recentRequests: number[] = [];
const waiting: Array<() => void> = [];
let paceChain: Promise<void> = Promise.resolve();
const inflightRequests = new Map<string, Promise<unknown>>();

export interface JolpicaClientConfig {
  maxConcurrent?: number;
  minGapMs?: number;
  timeoutMs?: number;
  tryProxy?: boolean;
}

/** Test/reset hook: adjusts scheduler parameters and resets proxy detection. */
export function configureJolpicaClient(config: JolpicaClientConfig = {}): void {
  maxConcurrent = config.maxConcurrent ?? 2;
  minGapMs = config.minGapMs ?? 220;
  timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const shouldTryProxy = config.tryProxy ?? detectDevMode();
  proxyState = shouldTryProxy ? 'unknown' : 'unavailable';
  active = 0;
  nextSlot = 0;
  cooldownUntilByBase.proxy = 0;
  cooldownUntilByBase.direct = 0;
  recentRequests.length = 0;
  waiting.length = 0;
  paceChain = Promise.resolve();
  inflightRequests.clear();
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function abortError(): Error {
  const err = new Error('Aborted');
  err.name = 'AbortError';
  return err;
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
    if (wait > 0) await sleep(wait);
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
    await new Promise<void>((resolve) => waiting.push(resolve));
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
  waiting.shift()?.();
}

function computeRetryDelayMs(response: Response | null, attempt: number): number {
  if (response) {
    const rawHeader = response.headers.get('retry-after');
    if (rawHeader) {
      const numeric = Number(rawHeader);
      if (Number.isFinite(numeric) && numeric > 0) {
        return Math.min(15_000, Math.max(100, Math.round(numeric * 1000)));
      }
      const dateMs = Date.parse(rawHeader);
      if (Number.isFinite(dateMs)) {
        const diff = dateMs - Date.now();
        if (diff > 0) return Math.min(15_000, diff);
      }
    }
  }
  const baseDelay = minGapMs > 0 ? 750 * 2 ** attempt : 20 * 2 ** attempt;
  return Math.min(10_000, baseDelay);
}

async function readJsonSafely(response: Response): Promise<unknown | undefined> {
  const type = (response.headers.get('content-type') ?? '').toLowerCase();
  if (type.includes('text/html')) return undefined;
  try {
    const text = await response.text();
    if (!text || text.trimStart().startsWith('<')) return undefined;
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 408 || status === 500 || status === 502 || status === 503 || status === 504;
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

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      if (options.signal?.aborted) throw abortError();

      const requestController = new AbortController();
      let timedOutAttempt = false;
      const onExternalAbort = () => requestController.abort();
      options.signal?.addEventListener('abort', onExternalAbort, { once: true });

      const timer =
        timeoutMs > 0
          ? setTimeout(() => {
              timedOutAttempt = true;
              requestController.abort();
            }, timeoutMs)
          : null;

      let response: Response;
      try {
        await acquireSlot(baseKey, options.signal);
        try {
          response = await doFetch(`${base}${normalizedPath}`, {
            signal: requestController.signal,
            headers: { Accept: 'application/json' },
          });
        } finally {
          releaseSlot();
        }
      } catch (err) {
        if (timer) clearTimeout(timer);
        options.signal?.removeEventListener('abort', onExternalAbort);

        if (options.signal?.aborted) throw abortError();
        if (timedOutAttempt) timedOut = true;

        // If the proxy fails at network level, fall back immediately to direct API
        if (isProxy) {
          proxyState = 'unavailable';
          break;
        }
        if (attempt < MAX_RETRIES) {
          const delay = computeRetryDelayMs(null, attempt);
          await sleep(delay);
          continue;
        }
        break;
      }

      if (timer) clearTimeout(timer);
      options.signal?.removeEventListener('abort', onExternalAbort);

      lastStatus = response.status;

      if (response.status === 429) {
        rateLimited = true;
        if (attempt < MAX_RETRIES) {
          const delay = computeRetryDelayMs(response, attempt);
          if (minGapMs > 0) {
            cooldownUntilByBase[baseKey] = Math.max(cooldownUntilByBase[baseKey], Date.now() + delay);
          }
          await sleep(delay);
          continue;
        }
        break;
      }

      if (isRetryableStatus(response.status)) {
        if (isProxy && response.status >= 500) {
          // Proxy itself may be misconfigured in some envs; retry once or drop to direct
          if (attempt >= 1) {
            proxyState = 'unavailable';
            break;
          }
        }
        if (attempt < MAX_RETRIES) {
          await sleep(computeRetryDelayMs(response, attempt));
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
          'network',
          `Jolpica API returned HTTP ${response.status} for ${normalizedPath}`,
          response.status,
        );
      }

      const payload = await readJsonSafely(response);
      if (payload === undefined || payload === null || typeof payload !== 'object') {
        invalidResponse = true;
        if (isProxy) {
          proxyState = 'unavailable';
          break;
        }
        if (attempt < MAX_RETRIES) {
          await sleep(computeRetryDelayMs(null, attempt));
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
    throw new JolpicaClientError('timeout', 'Jolpica F1 API request timed out.');
  }
  if (invalidResponse) {
    throw new JolpicaClientError('invalid_response', 'Jolpica F1 API returned an unexpected response.', lastStatus);
  }
  throw new JolpicaClientError('network', 'Could not reach Jolpica F1 API.', lastStatus);
}

/**
 * Fetches a Jolpica Ergast endpoint with concurrency throttling, in-flight deduplication,
 * proxy auto-skip in production, and 429/5xx retry backoff.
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
