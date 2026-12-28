// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { clearStaticJsonCache, fetchStaticJson, useCachedData } from './useCachedData';

describe('useCachedData & fetchStaticJson', () => {
  beforeEach(() => {
    clearStaticJsonCache();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('fetches JSON, deduplicates inflight requests, and serves cached copy', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const [a, b] = await Promise.all([
      fetchStaticJson<{ ok: boolean }>('/data/test.json'),
      fetchStaticJson<{ ok: boolean }>('/data/test.json'),
    ]);
    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const c = await fetchStaticJson<{ ok: boolean }>('/data/test.json');
    expect(c.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries once on transient failure and rejects HTML fallback responses', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('network blip'))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ retried: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const data = await fetchStaticJson<{ retried: boolean }>('/data/retry.json');
    expect(data.retried).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    clearStaticJsonCache();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<!doctype html><html></html>', { status: 200, headers: { 'content-type': 'text/html' } })),
    );
    await expect(fetchStaticJson('/data/html.json')).rejects.toThrow(/Unexpected HTML response/);
  });

  it('useCachedData handles loading, success, error, and refetch', async () => {
    const fetchMock = vi
      .fn()
      // 404 is not retryable: exactly one attempt, error surfaces immediately.
      .mockResolvedValueOnce(new Response('not found', { status: 404 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ value: 42 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useCachedData<{ value: number }>('key', '/data/hook.json'));
    expect(result.current.loading).toBe(true);

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toContain('404');
    expect(result.current.errorKind).toBe('http');
    expect(result.current.data).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    act(() => {
      result.current.refetch();
    });

    await waitFor(() => expect(result.current.data?.value).toBe(42));
    expect(result.current.error).toBeNull();
    expect(result.current.errorKind).toBeNull();
  });

  it('does not retry HTML fallback responses', async () => {
    const fetchMock = vi.fn(
      async () => new Response('<!doctype html><html></html>', { status: 200, headers: { 'content-type': 'text/html' } }),
    );
    vi.stubGlobal('fetch', fetchMock);
    await expect(fetchStaticJson('/data/spa.json')).rejects.toThrow(/Unexpected HTML response/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
