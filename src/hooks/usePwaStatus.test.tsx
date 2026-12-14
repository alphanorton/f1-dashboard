// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { usePwaStatus } from './usePwaStatus';

const originalOnline = Object.getOwnPropertyDescriptor(navigator, 'onLine');
const originalServiceWorker = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');

afterEach(() => {
  if (originalOnline) Object.defineProperty(navigator, 'onLine', originalOnline);
  else Reflect.deleteProperty(navigator, 'onLine');
  if (originalServiceWorker) Object.defineProperty(navigator, 'serviceWorker', originalServiceWorker);
  else Reflect.deleteProperty(navigator, 'serviceWorker');
});

describe('usePwaStatus', () => {
  it('tracks browser connectivity changes', () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    const { result } = renderHook(() => usePwaStatus());
    expect(result.current.isOnline).toBe(true);

    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    act(() => window.dispatchEvent(new Event('offline')));
    expect(result.current.isOnline).toBe(false);

    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    act(() => window.dispatchEvent(new Event('online')));
    expect(result.current.isOnline).toBe(true);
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
