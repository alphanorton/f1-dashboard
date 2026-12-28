import { useState, useEffect, useCallback } from 'react';

interface CacheEntry {
  data?: unknown;
  request?: Promise<unknown>;
  expiresAt: number;
}

const CACHE_TTL_MS = 60_000;
const STATIC_FETCH_TIMEOUT_MS = 6_000;
const staticJsonCache = new Map<string, CacheEntry>();

export type StaticJsonErrorKind = 'http' | 'timeout' | 'network' | 'invalid_response';

/** Typed failure for static JSON loads; `retryable` marks transient failures. */
export class StaticJsonError extends Error {
  readonly kind: StaticJsonErrorKind;
  readonly status?: number;
  readonly retryable: boolean;
  constructor(kind: StaticJsonErrorKind, message: string, options: { status?: number; retryable?: boolean } = {}) {
    super(message);
    this.name = 'StaticJsonError';
    this.kind = kind;
    this.status = options.status;
    this.retryable = options.retryable ?? false;
  }
}

export function clearStaticJsonCache(): void {
  staticJsonCache.clear();
}

async function fetchJsonAttempt<T>(path: string): Promise<T> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timedOut = false;
  const timer = controller
    ? setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, STATIC_FETCH_TIMEOUT_MS)
    : null;
  try {
    const work = (async (): Promise<T> => {
      const res = await fetch(path, {
        headers: { Accept: 'application/json' },
        signal: controller?.signal,
      });
      if (!res.ok) {
        throw new StaticJsonError('http', `Failed to fetch ${path} (${res.status})`, {
          status: res.status,
          retryable: res.status === 429 || res.status >= 500,
        });
      }
      const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
      if (contentType.includes('text/html')) {
        throw new StaticJsonError('invalid_response', `Unexpected HTML response for ${path}`);
      }
      const text = await res.text();
      if (!text || text.trimStart().startsWith('<')) {
        throw new StaticJsonError('invalid_response', `Invalid JSON payload for ${path}`);
      }
      try {
        return JSON.parse(text) as T;
      } catch {
        throw new StaticJsonError('invalid_response', `Invalid JSON payload for ${path}`);
      }
    })();
    // Race against the abort signal so a stalled fetch/body cannot hang forever
    // even if the underlying fetch implementation ignores the signal.
    if (!controller) return await work;
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        if (controller.signal.aborted) reject(new Error('Aborted'));
        else {
          controller.signal.addEventListener('abort', () => reject(new Error('Aborted')), { once: true });
        }
      }),
    ]);
  } catch (err) {
    if (err instanceof StaticJsonError) throw err;
    if (timedOut) {
      throw new StaticJsonError('timeout', `Timed out fetching ${path}`, { retryable: true });
    }
    throw new StaticJsonError(
      'network',
      err instanceof Error ? err.message : `Failed to fetch ${path}`,
      { retryable: true },
    );
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function fetchStaticJson<T>(path: string): Promise<T> {
  const cached = staticJsonCache.get(path);
  if (cached?.data !== undefined && cached.expiresAt > Date.now()) return cached.data as T;
  if (cached?.request) return cached.request as Promise<T>;

  const request = (async () => {
    try {
      return await fetchJsonAttempt<T>(path);
    } catch (err) {
      // Only transient failures (network/timeout/429/5xx) get one retry.
      // Retrying a 404 or an HTML SPA-fallback just doubles the skeleton time.
      if (!(err instanceof StaticJsonError) || !err.retryable) throw err;
      await new Promise((resolve) => setTimeout(resolve, 250));
      return await fetchJsonAttempt<T>(path);
    }
  })()
    .then((data) => {
      staticJsonCache.set(path, { data, expiresAt: Date.now() + CACHE_TTL_MS });
      return data;
    })
    .catch((error: unknown) => {
      if (staticJsonCache.get(path)?.request === request) staticJsonCache.delete(path);
      throw error;
    });

  staticJsonCache.set(path, { request, expiresAt: 0 });
  return request;
}

/**
 * Static JSON hook. Contract: `loading` always settles (bounded timeout +
 * at most one transient retry); on failure `error` holds the message and
 * `errorKind` the typed kind, and `refetch`/`retry` re-runs the load.
 */
export function useCachedData<T>(
  cacheKey: string,
  staticPath: string
): {
  data: T | null;
  loading: boolean;
  error: string | null;
  errorKind: StaticJsonErrorKind | null;
  refetch: () => void;
  retry: () => void;
} {
  const [reloadTick, setReloadTick] = useState(0);
  const [state, setState] = useState<{
    data: T | null;
    loading: boolean;
    error: string | null;
    errorKind: StaticJsonErrorKind | null;
  }>(() => {
    const entry = staticJsonCache.get(staticPath);
    const fresh = entry?.data !== undefined && entry.expiresAt > Date.now();
    return {
      data: fresh ? (entry.data as T) : null,
      loading: !fresh,
      error: null,
      errorKind: null,
    };
  });

  const refetch = useCallback(() => {
    staticJsonCache.delete(staticPath);
    setReloadTick((t) => t + 1);
  }, [staticPath]);

  useEffect(() => {
    let cancelled = false;
    const entry = staticJsonCache.get(staticPath);
    if (entry?.data !== undefined && entry.expiresAt > Date.now()) {
      setState({ data: entry.data as T, loading: false, error: null, errorKind: null });
      return () => { cancelled = true; };
    }

    setState((current) => ({ ...current, loading: current.data === null, error: null, errorKind: null }));
    fetchStaticJson<T>(staticPath)
      .then((data) => {
        if (!cancelled) setState({ data, loading: false, error: null, errorKind: null });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setState((current) => ({
            ...current,
            loading: false,
            error: err instanceof Error ? err.message : 'Load failed',
            errorKind: err instanceof StaticJsonError ? err.kind : 'network',
          }));
        }
      });
    return () => { cancelled = true; };
  }, [cacheKey, staticPath, reloadTick]);

  return { ...state, refetch, retry: refetch };
}
