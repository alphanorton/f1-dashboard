import React from 'react';
import { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  message?: string;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({ icon: Icon, title, message, action, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-white/10 bg-[#120e14]/75 px-5 py-6 text-center sm:px-6 sm:py-8',
        className
      )}
    >
      {Icon && (
        <span className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-white/[0.04] text-gray-300 sm:h-12 sm:w-12">
          <Icon className="h-6 w-6" aria-hidden="true" />
        </span>
      )}
      <p className="font-f1 text-sm font-bold uppercase tracking-wide text-white">{title}</p>
      {message && <p className="max-w-sm text-sm leading-relaxed text-gray-300">{message}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
