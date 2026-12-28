// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useDataSync } from './useDataSync';

const mockSyncAllData = vi.fn();
const mockGetLastSyncStatus = vi.fn();
const mockSetLastSyncStatus = vi.fn();
const mockIsCacheExpired = vi.fn();

vi.mock('@/api/dataSync', () => ({
  syncAllData: (...args: unknown[]) => mockSyncAllData(...args),
  getLastSyncStatus: () => mockGetLastSyncStatus(),
  setLastSyncStatus: (...args: unknown[]) => mockSetLastSyncStatus(...args),
  isCacheExpired: (...args: unknown[]) => mockIsCacheExpired(...args),
}));

describe('useDataSync hook', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetLastSyncStatus.mockReturnValue(null);
  });

  it('syncs data when cache is expired and updates lastSync', async () => {
    const status = { lastSync: '2026-04-01T10:00:00Z', nextSync: '2026-04-02T10:00:00Z', status: 'success' as const, itemsUpdated: 5 };
    mockIsCacheExpired.mockReturnValue(true);
    mockSyncAllData.mockResolvedValue(status);

    const { result } = renderHook(() => useDataSync(2026));

    await waitFor(() => expect(result.current.isSyncing).toBe(false));
    expect(mockSetLastSyncStatus).toHaveBeenCalledWith(status);
    expect(result.current.lastSync).toEqual(status);
    expect(result.current.syncError).toBeNull();
  });

  it('records syncError when background sync fails', async () => {
    mockIsCacheExpired.mockReturnValue(true);
    mockSyncAllData.mockRejectedValue(new Error('Network offline'));

    const { result } = renderHook(() => useDataSync(2025));

    await waitFor(() => expect(result.current.syncError).toBe('Network offline'));
    expect(result.current.isSyncing).toBe(false);
  });
  it('exposes retry that re-runs a failed sync', async () => {
    mockIsCacheExpired.mockReturnValue(true);
    mockSyncAllData.mockRejectedValueOnce(new Error('Network offline'));
    const { result } = renderHook(() => useDataSync(2026));
    await waitFor(() => expect(result.current.syncError).toBe('Network offline'));

    const status = { success: true, updatedKeys: ['seasons'], failedKeys: [], timestamp: '2026-04-01T10:00:00Z' };
    mockSyncAllData.mockResolvedValueOnce(status);
    act(() => {
      result.current.retry();
    });
    await waitFor(() => expect(result.current.lastSync).toEqual(status));
    expect(result.current.syncError).toBeNull();
    expect(result.current.isSyncing).toBe(false);
  });
});
