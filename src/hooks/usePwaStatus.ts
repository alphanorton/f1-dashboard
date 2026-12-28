import { useCallback, useEffect, useRef, useState } from 'react';

export interface PwaStatus {
  isOnline: boolean;
  updateAvailable: boolean;
  applyUpdate: () => void;
}

/**
 * Connectivity is verified, never taken from `navigator.onLine` alone:
 * VPNs and Android WebViews report `onLine === false` (and fire `offline`)
 * while traffic flows fine, and the banner then stuck until a refresh.
 * Before showing "offline" we probe a tiny same-origin asset; while
 * offline we keep re-probing so the banner dismisses itself when the
 * connection returns. A HEAD request bypasses the service worker (it only
 * handles GET), and the cache-buster defeats HTTP caches, so a resolved
 * probe means the network really answered. Any HTTP response counts as
 * online — even an error status proves reachability; only a network-level
 * failure or timeout counts as offline.
 */
export const CONNECTIVITY_PROBE_URL = '/favicon.svg';
export const CONNECTIVITY_PROBE_TIMEOUT_MS = 4000;
export const CONNECTIVITY_RECHECK_MS = 15000;

type FetchImpl = (input: string, init?: RequestInit) => Promise<unknown>;

export async function probeConnectivity(
  fetchImpl: FetchImpl = (input, init) => fetch(input, init),
  timeoutMs: number = CONNECTIVITY_PROBE_TIMEOUT_MS,
): Promise<boolean> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    await fetchImpl(`${CONNECTIVITY_PROBE_URL}?__connectivity=${Date.now()}`, {
      method: 'HEAD',
      cache: 'no-store',
      credentials: 'same-origin',
      signal: controller?.signal,
    });
    return true;
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function usePwaStatus(): PwaStatus {
  // Optimistic until a probe proves otherwise: showing a false "offline"
  // banner is the bug being fixed, and a real outage is confirmed within
  // one probe round-trip.
  const [isOnline, setIsOnline] = useState(true);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [registration, setRegistration] = useState<ServiceWorkerRegistration | null>(null);
  const shouldReloadAfterUpdate = useRef(false);

  useEffect(() => {
    let disposed = false;
    let probeSeq = 0;
    let recheckTimer: ReturnType<typeof setInterval> | null = null;
    let onlineNow = true;

    const stopRechecking = () => {
      if (recheckTimer) {
        clearInterval(recheckTimer);
        recheckTimer = null;
      }
    };

    function applyResult(reachable: boolean) {
      if (disposed) return;
      onlineNow = reachable;
      setIsOnline(reachable);
      if (reachable) {
        stopRechecking();
      } else if (!recheckTimer) {
        // Keep verifying while offline so recovery dismisses the banner
        // without waiting for an `online` event that may never fire.
        recheckTimer = setInterval(() => {
          void verify(1);
        }, CONNECTIVITY_RECHECK_MS);
      }
    }

    // `attempts` > 1 before first declaring offline, so one transient
    // failure (VPN renegotiation, radio handover) cannot flash the banner.
    async function verify(attempts: number): Promise<void> {
      const seq = ++probeSeq;
      for (let attempt = 0; attempt < attempts; attempt += 1) {
        if (await probeConnectivity()) {
          if (!disposed && seq === probeSeq) applyResult(true);
          return;
        }
        if (disposed || seq !== probeSeq) return;
      }
      if (!disposed && seq === probeSeq) applyResult(false);
    }

    const onOffline = () => {
      // Do not trust the event: verify before showing the banner.
      void verify(2);
    };
    const onOnline = () => {
      void verify(1);
    };
    const onVisibilityChange = () => {
      if (!onlineNow && document.visibilityState === 'visible') void verify(1);
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisibilityChange);
    // Loaded while the browser already thinks it is offline: verify now
    // instead of trusting (or ignoring) that initial value.
    if (typeof navigator !== 'undefined' && !navigator.onLine) void verify(2);

    return () => {
      disposed = true;
      probeSeq += 1;
      stopRechecking();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const serviceWorker = navigator.serviceWorker;
    if (!serviceWorker) return;

    let disposed = false;
    let currentRegistration: ServiceWorkerRegistration | null = null;
    let installingWorker: ServiceWorker | null = null;
    let reloading = false;

    const checkWaitingWorker = () => {
      if (currentRegistration?.waiting && serviceWorker.controller) {
        setRegistration(currentRegistration);
        setUpdateAvailable(true);
      }
    };

    const onInstallingStateChange = () => {
      if (installingWorker?.state === 'installed') checkWaitingWorker();
    };

    const onUpdateFound = () => {
      installingWorker?.removeEventListener('statechange', onInstallingStateChange);
      installingWorker = currentRegistration?.installing ?? null;
      installingWorker?.addEventListener('statechange', onInstallingStateChange);
    };

    const onControllerChange = () => {
      if (!shouldReloadAfterUpdate.current || reloading) return;
      reloading = true;
      window.location.reload();
    };

    serviceWorker.addEventListener('controllerchange', onControllerChange);
    serviceWorker.getRegistration()
      .then((found) => {
        if (disposed || !found) return;
        currentRegistration = found;
        found.addEventListener('updatefound', onUpdateFound);
        if (found.installing) onUpdateFound();
        checkWaitingWorker();
      })
      .catch(() => {
        // PWA status is optional; browser restrictions must not affect the dashboard.
      });

    return () => {
      disposed = true;
      serviceWorker.removeEventListener('controllerchange', onControllerChange);
      currentRegistration?.removeEventListener('updatefound', onUpdateFound);
      installingWorker?.removeEventListener('statechange', onInstallingStateChange);
    };
  }, []);

  const applyUpdate = useCallback(() => {
    const waitingWorker = registration?.waiting;
    if (!waitingWorker) return;
    shouldReloadAfterUpdate.current = true;
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
  }, [registration]);

  return { isOnline, updateAvailable, applyUpdate };
}
