import { useState, useEffect, useCallback } from 'react';

interface CacheEntry {
  data?: unknown;
  request?: Promise<unknown>;
  expiresAt: number;
}

const CACHE_TTL_MS = 60_000;
const STATIC_FETCH_TIMEOUT_MS = 12_000;
const staticJsonCache = new Map<string, CacheEntry>();

export function clearStaticJsonCache(): void {
  staticJsonCache.clear();
}

async function fetchJsonAttempt<T>(path: string): Promise<T> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), STATIC_FETCH_TIMEOUT_MS) : null;
  try {
    const res = await fetch(path, {
      headers: { Accept: 'application/json' },
      signal: controller?.signal,
    });
    if (!res.ok) throw new Error(`Failed to fetch ${path} (${res.status})`);
    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
    if (contentType.includes('text/html')) {
      throw new Error(`Unexpected HTML response for ${path}`);
    }
    const text = await res.text();
    if (!text || text.trimStart().startsWith('<')) {
      throw new Error(`Invalid JSON payload for ${path}`);
    }
    return JSON.parse(text) as T;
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
    } catch {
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

export function useCachedData<T>(
  cacheKey: string,
  staticPath: string
): { data: T | null; loading: boolean; error: string | null; refetch: () => void } {
  const [reloadTick, setReloadTick] = useState(0);
  const [state, setState] = useState<{ data: T | null; loading: boolean; error: string | null }>(() => {
    const entry = staticJsonCache.get(staticPath);
    const fresh = entry?.data !== undefined && entry.expiresAt > Date.now();
    return {
      data: fresh ? (entry.data as T) : null,
      loading: !fresh,
      error: null,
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
      setState({ data: entry.data as T, loading: false, error: null });
      return () => { cancelled = true; };
    }

    setState((current) => ({ ...current, loading: current.data === null, error: null }));
    fetchStaticJson<T>(staticPath)
      .then((data) => {
        if (!cancelled) setState({ data, loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setState((current) => ({
            ...current,
            loading: false,
            error: err instanceof Error ? err.message : 'Load failed',
          }));
        }
      });
    return () => { cancelled = true; };
  }, [cacheKey, staticPath, reloadTick]);

  return { ...state, refetch };
}
