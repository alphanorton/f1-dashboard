export const STORE_KEY = 'f1-dashboard-store';
export const LEGACY_STORE_KEY = 'ehi-f1-store';

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function migrateAppStoreStorage(storage: StorageLike): boolean {
  try {
    const legacy = storage.getItem(LEGACY_STORE_KEY);
    if (legacy === null) return false;

    const current = storage.getItem(STORE_KEY);
    storage.removeItem(LEGACY_STORE_KEY);

    if (current === null) {
      storage.setItem(STORE_KEY, legacy);
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

export function clearAppStoreKeys(storage: Pick<Storage, 'removeItem'>): void {
  try {
    storage.removeItem(STORE_KEY);
    storage.removeItem(LEGACY_STORE_KEY);
  } catch {
    // ignore storage errors
  }
}
