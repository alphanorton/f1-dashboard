import { Download } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ExportCsvButtonProps {
  onClick: () => void;
  disabled?: boolean;
  label?: string;
  ariaLabel: string;
  className?: string;
}

/** Accessible, compact CSV export action button styled to match dashboard controls. */
export function ExportCsvButton({
  onClick,
  disabled = false,
  label = 'Export CSV',
  ariaLabel,
  className,
}: ExportCsvButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      title="Download currently displayed rows as CSV (UTF-8 for Excel). Data from Jolpica/OpenF1 under non-commercial terms."
      className={cn(
        'inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.04] px-3.5 text-xs font-semibold text-gray-200 transition-colors hover:border-rose-300/45 hover:bg-white/[0.08] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
    >
      <Download className="h-3.5 w-3.5 shrink-0 text-f1-redText" aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}

/** Subtle disclosure note placed near CSV export controls. */
export function CsvAttributionNote({ className }: { className?: string }) {
  return (
    <p className={cn('text-[11px] text-gray-400', className)}>
      CSV exports include data from Jolpica/OpenF1 under their non-commercial use terms.
    </p>
  );
}
