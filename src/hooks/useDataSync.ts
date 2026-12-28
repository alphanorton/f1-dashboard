import { useCallback, useEffect, useRef, useState } from 'react';
import { syncAllData, getLastSyncStatus, setLastSyncStatus, isCacheExpired } from '@/api/dataSync';
import type { SyncStatus } from '@/api/dataSync';

export interface SyncState {
  isSyncing: boolean;
  lastSync: SyncStatus | null;
  syncError: string | null;
}

/**
 * Background core-data sync. Contract: `isSyncing` always settles (the sync is
 * a handful of bounded, rate-limited requests and concurrent calls are deduped
 * in `syncAllData`); failures land in `syncError`, and `retry`/`syncNow`
 * re-runs the sync on demand for error UI.
 */
export function useDataSync(season: number = 2026) {
  const [state, setState] = useState<SyncState>({
    isSyncing: false,
    lastSync: getLastSyncStatus(),
    syncError: null,
  });
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const syncNow = useCallback(() => {
    setState((s) => ({ ...s, isSyncing: true, syncError: null }));
    syncAllData(season)
      .then((status) => {
        setLastSyncStatus(status);
        if (mountedRef.current) {
          setState({ isSyncing: false, lastSync: status, syncError: null });
        }
      })
      .catch((err: unknown) => {
        if (mountedRef.current) {
          setState((s) => ({
            ...s,
            isSyncing: false,
            syncError: err instanceof Error ? err.message : 'Sync failed',
          }));
        }
      });
  }, [season]);

  useEffect(() => {
    if (isCacheExpired('seasons')) {
      syncNow();
    }
  }, [season, syncNow]);

  return { ...state, syncNow, retry: syncNow };
}
