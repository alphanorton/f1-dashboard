export const STORE_KEY = 'f1-dashboard-store';
export const LEGACY_STORE_KEY = 'f1-test-2026-store';

export interface StorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * One-time migration from the legacy `'f1-test-2026-store'` localStorage key
 * to `'f1-dashboard-store'`. Returns `true` when legacy state was migrated.
 */
export function migrateAppStoreStorage(storage: StorageAdapter | null | undefined): boolean {
  if (!storage) return false;
  try {
    const existing = storage.getItem(STORE_KEY);
    const legacy = storage.getItem(LEGACY_STORE_KEY);
    if (existing == null && legacy != null) {
      storage.setItem(STORE_KEY, legacy);
      storage.removeItem(LEGACY_STORE_KEY);
      return true;
    }
    if (existing != null && legacy != null) {
      storage.removeItem(LEGACY_STORE_KEY);
    }
  } catch {
    // Ignore storage quota or private-browsing errors
  }
  return false;
}

export function clearAppStoreKeys(storage: Pick<StorageAdapter, 'removeItem'> | null | undefined): void {
  if (!storage) return;
  try {
    storage.removeItem(STORE_KEY);
    storage.removeItem(LEGACY_STORE_KEY);
  } catch {
    // Ignore storage access errors
  }
}
