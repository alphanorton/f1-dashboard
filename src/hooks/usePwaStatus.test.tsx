// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { probeConnectivity, usePwaStatus, CONNECTIVITY_RECHECK_MS } from './usePwaStatus';

const originalOnline = Object.getOwnPropertyDescriptor(navigator, 'onLine');
const originalServiceWorker = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  if (originalOnline) Object.defineProperty(navigator, 'onLine', originalOnline);
  else Reflect.deleteProperty(navigator, 'onLine');
  if (originalServiceWorker) Object.defineProperty(navigator, 'serviceWorker', originalServiceWorker);
  else Reflect.deleteProperty(navigator, 'serviceWorker');
});

describe('usePwaStatus', () => {
  it('ignores a false offline report when the probe reaches the network', async () => {
    // VPN / Android WebView case: navigator.onLine flips false and an
    // `offline` event fires while traffic still flows.
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    const { result } = renderHook(() => usePwaStatus());
    expect(result.current.isOnline).toBe(true);

    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    await act(async () => {
      window.dispatchEvent(new Event('offline'));
    });

    expect(result.current.isOnline).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/^\/favicon\.svg\?__connectivity=\d+$/),
      expect.objectContaining({ method: 'HEAD', cache: 'no-store' }),
    );
  });

  it('shows offline only after verified probe failures, then auto-dismisses on recovery', async () => {
    vi.useFakeTimers();
    let reachable = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        if (!reachable) throw new TypeError('Failed to fetch');
        return { ok: true, status: 200 };
      }),
    );
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    const { result } = renderHook(() => usePwaStatus());

    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    await act(async () => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(result.current.isOnline).toBe(false);

    // No `online` event ever fires (the stuck-banner case): the periodic
    // recheck while offline must dismiss the banner by itself.
    reachable = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(CONNECTIVITY_RECHECK_MS);
    });
    expect(result.current.isOnline).toBe(true);
  });

  it('rechecks on the online event and dismisses the banner', async () => {
    let reachable = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        if (!reachable) throw new TypeError('Failed to fetch');
        return { ok: true, status: 200 };
      }),
    );
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    const { result } = renderHook(() => usePwaStatus());
    // Mounted while the browser already reported offline: verified, shown.
    await act(async () => undefined);
    expect(result.current.isOnline).toBe(false);

    reachable = true;
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });
    expect(result.current.isOnline).toBe(true);
  });

  it('probeConnectivity treats any HTTP response as reachable, failures as offline', async () => {
    await expect(probeConnectivity(async () => ({ status: 503 }))).resolves.toBe(true);
    await expect(
      probeConnectivity(async () => {
        throw new TypeError('Failed to fetch');
      }),
    ).resolves.toBe(false);
    // Timeout: a fetch that only settles when aborted.
    await expect(
      probeConnectivity(
        (_input, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
          }),
        10,
      ),
    ).resolves.toBe(false);
  });

  it('offers a waiting service-worker update without applying it automatically', async () => {
    const postMessage = vi.fn();
    const waitingWorker = { postMessage } as unknown as ServiceWorker;
    const registration = Object.assign(new EventTarget(), {
      waiting: waitingWorker,
      installing: null,
    }) as unknown as ServiceWorkerRegistration;
    const serviceWorker = Object.assign(new EventTarget(), {
      controller: {} as ServiceWorker,
      getRegistration: vi.fn().mockResolvedValue(registration),
    }) as unknown as ServiceWorkerContainer;

    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: serviceWorker,
    });

    const { result } = renderHook(() => usePwaStatus());
    await waitFor(() => expect(result.current.updateAvailable).toBe(true));
    expect(postMessage).not.toHaveBeenCalled();

    act(() => result.current.applyUpdate());
    expect(postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
  });


  it('ignores service-worker registration errors without breaking the app', async () => {
    const serviceWorker = Object.assign(new EventTarget(), {
      controller: null,
      getRegistration: vi.fn().mockRejectedValue(new Error('registration unavailable')),
    }) as unknown as ServiceWorkerContainer;

    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: serviceWorker,
    });

    const { result } = renderHook(() => usePwaStatus());
    await waitFor(() => expect(serviceWorker.getRegistration).toHaveBeenCalled());
    expect(result.current.updateAvailable).toBe(false);
    expect(result.current.isOnline).toBe(true);
  });

  it('remains usable when service workers are unavailable', () => {
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: undefined,
    });
    const { result } = renderHook(() => usePwaStatus());
    expect(result.current.updateAvailable).toBe(false);
    expect(() => result.current.applyUpdate()).not.toThrow();
  });
});
