import { AlertTriangle, RotateCcw } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ErrorStateProps {
  title?: string;
  message?: string;
  onRetry?: () => void;
  className?: string;
}

export function ErrorState({
  title = 'Could not load data',
  message,
  onRetry,
  className,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col items-center justify-center gap-3 rounded-2xl border border-red-500/30 bg-red-950/25 px-5 py-6 text-center sm:px-6 sm:py-8',
        className
      )}
    >
      <span className="flex h-10 w-10 items-center justify-center rounded-full border border-red-400/40 bg-red-500/15 text-red-300 sm:h-12 sm:w-12">
        <AlertTriangle className="h-6 w-6" aria-hidden="true" />
      </span>
      <p className="font-f1 text-sm font-bold uppercase tracking-wide text-white">{title}</p>
      {message && <p className="max-w-md text-sm leading-relaxed text-gray-300">{message}</p>}
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-1 inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-f1-red/50 bg-f1-red/10 px-4 py-2 text-sm font-semibold text-f1-redText transition-colors hover:border-f1-red/80 hover:bg-f1-red/20 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red focus-visible:ring-offset-2 focus-visible:ring-offset-[#090b11]"
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          Retry
        </button>
      )}
    </div>
  );
}
