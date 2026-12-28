import { RefreshCw, WifiOff } from 'lucide-react';
import { usePwaStatus } from '@/hooks/usePwaStatus';

export function AppStatusBar() {
  const { isOnline, updateAvailable, applyUpdate } = usePwaStatus();

  if (isOnline && !updateAvailable) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-w-0 items-center gap-2 rounded-xl border border-white/15 bg-[#150f18]/95 px-2.5 py-1.5 text-[11px] font-semibold text-gray-200 shadow-lg sm:px-3 sm:py-2"
    >
      {!isOnline && (
        <span className="inline-flex min-w-0 items-center gap-1.5 text-amber-200">
          <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="hidden sm:inline">Offline · cached data</span>
          <span className="sr-only">Offline. Cached data may be stale.</span>
        </span>
      )}
      {!isOnline && updateAvailable && <span className="text-gray-500" aria-hidden="true">·</span>}
      {updateAvailable && (
        <button
          type="button"
          aria-label="Reload to install the latest dashboard update"
          onClick={applyUpdate}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-f1-red px-3 text-white transition hover:bg-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <RefreshCw className="h-3 w-3" aria-hidden="true" />
          <span className="hidden sm:inline">Update ready · Reload</span>
          <span className="sr-only">Update ready. Reload to install.</span>
        </button>
      )}
    </div>
  );
}
