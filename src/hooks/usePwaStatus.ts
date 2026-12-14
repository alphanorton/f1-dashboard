import { useCallback, useEffect, useRef, useState } from 'react';

export interface PwaStatus {
  isOnline: boolean;
  updateAvailable: boolean;
  applyUpdate: () => void;
}

export function usePwaStatus(): PwaStatus {
  const [isOnline, setIsOnline] = useState(
    () => typeof navigator === 'undefined' || navigator.onLine,
  );
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [registration, setRegistration] = useState<ServiceWorkerRegistration | null>(null);
  const shouldReloadAfterUpdate = useRef(false);

  useEffect(() => {
    const updateOnlineStatus = () => setIsOnline(navigator.onLine);
    window.addEventListener('online', updateOnlineStatus);
    window.addEventListener('offline', updateOnlineStatus);
    return () => {
      window.removeEventListener('online', updateOnlineStatus);
      window.removeEventListener('offline', updateOnlineStatus);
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
