/**
 * Small OpenF1 client used by the telemetry page.
 *
 * - Every failure is thrown as an OpenF1Error, so react-query never caches a failed request
 *   as if it were an empty answer (the old code cached "rate limited" for 10 minutes).
 * - Requests go through a tiny scheduler (2 in flight, spaced out) to stay under OpenF1's
 *   free-tier limit of about 3 requests per second.
 * - 429 answers are retried with back-off, honouring Retry-After.
 * - "/api/openf1" (dev proxy) is tried first, then the public API. If the proxy turns out not
 *   to exist (production) it is skipped for the rest of the session instead of costing an
 *   extra failed request every time.
 */

export type OpenF1ErrorKind = 'locked' | 'rate_limited' | 'network';

export class OpenF1Error extends Error {
  readonly kind: OpenF1ErrorKind;
  constructor(kind: OpenF1ErrorKind, message: string) {
    super(message);
    this.name = 'OpenF1Error';
    this.kind = kind;
  }
}

const PROXY_BASE = '/api/openf1';
const DIRECT_BASE = 'https://api.openf1.org/v1';
const MAX_RATE_LIMIT_RETRIES = 2;
const WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 26;

let maxConcurrent = 2;
let minGapMs = 350;
let proxyState: 'unknown' | 'ok' | 'unavailable' = 'unknown';
let active = 0;
let nextSlot = 0;
const cooldownUntilByBase = { proxy: 0, direct: 0 };
const recentRequests: number[] = [];
const waiting: Array<() => void> = [];
let paceChain: Promise<void> = Promise.resolve();

export interface OpenF1ClientConfig {
  maxConcurrent?: number;
  minGapMs?: number;
}

/** Test hook: adjust the scheduler and forget what was learned about the proxy. */
export function configureOpenF1Client(config: OpenF1ClientConfig = {}): void {
  maxConcurrent = config.maxConcurrent ?? 2;
  minGapMs = config.minGapMs ?? 350;
  proxyState = 'unknown';
  nextSlot = 0;
  cooldownUntilByBase.proxy = 0;
  cooldownUntilByBase.direct = 0;
  recentRequests.length = 0;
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
  active -= 1;
  waiting.shift()?.();
}

function retryDelayMs(response: Response, attempt: number): number {
  const header = Number(response.headers.get('retry-after'));
  const fromHeader = Number.isFinite(header) && header > 0 ? header * 1000 : 0;
  if (fromHeader > 0) return Math.min(15_000, fromHeader);
  return minGapMs > 0 ? Math.min(10_000, 2000 * 2 ** attempt) : Math.min(5000, 1000 * 2 ** attempt);
}

async function readJson(response: Response): Promise<unknown | undefined> {
  const type = response.headers.get('content-type') ?? '';
  if (!type.toLowerCase().includes('json')) return undefined;
  try {
    return await response.json();
  } catch {
    return undefined;
  }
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
  let rateLimited = false;

  for (const base of bases) {
    const isProxy = base === PROXY_BASE;
    const baseKey: 'proxy' | 'direct' = isProxy ? 'proxy' : 'direct';
    for (let attempt = 0; attempt <= MAX_RATE_LIMIT_RETRIES; attempt++) {
      let response: Response;
      await acquireSlot(baseKey, options.signal);
      try {
        response = await doFetch(`${base}${pathAndQuery}`, { signal: options.signal });
      } catch (err) {
        if (options.signal?.aborted || (err instanceof Error && err.name === 'AbortError')) throw err;
        break; // network failure: try the next base
      } finally {
        releaseSlot();
      }

      if (response.status === 429) {
        rateLimited = true;
        if (attempt < MAX_RATE_LIMIT_RETRIES) {
          const delay = retryDelayMs(response, attempt);
          if (minGapMs > 0) {
            cooldownUntilByBase[baseKey] = Math.max(cooldownUntilByBase[baseKey], Date.now() + delay);
          }
          await sleep(delay);
          continue;
        }
        break;
      }
      if (response.status === 401 || response.status === 403) {
        locked = true;
        break;
      }

      if (response.status === 404) {
        const body = await readJson(response);
        if (body !== undefined && body !== null && typeof body === 'object') {
          if (isProxy) proxyState = 'ok';
          return []; // OpenF1: {"detail": "No results found."}
        }
        if (isProxy) proxyState = 'unavailable'; // the proxy route itself does not exist
        break;
      }

      if (response.ok) {
        const body = await readJson(response);
        if (body === undefined) {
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
    throw new OpenF1Error('rate_limited', 'OpenF1 rate limit reached');
  }
  if (locked) {
    throw new OpenF1Error('locked', 'OpenF1 restricts access while a live session is running');
  }
  throw new OpenF1Error('network', 'Could not reach OpenF1');
}
