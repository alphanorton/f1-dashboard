import React from 'react';
import { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  icon?: LucideIcon;
  /** Kicker context label, e.g. "Session status" for live/replay, "Driver identity" for profiles. */
  context?: string;
  actions?: React.ReactNode;
  className?: string;
}

export function PageHeader({ title, subtitle, icon: Icon, actions, className, context = 'Data workspace' }: PageHeaderProps) {
  return (
    <header className={cn('f1-page-header', className)}>
      <div className="f1-page-heading">
        <div className="f1-page-kicker">
          <span className="f1-page-kicker-line" />
          <span>F1 / Race intelligence</span>
          <span className="f1-page-kicker-divider">—</span>
          <span className="f1-page-kicker-context">{context}</span>
        </div>
        <div className="flex min-w-0 items-start gap-4">
          {Icon && (
            <span className="f1-page-icon shrink-0">
              <Icon className="h-6 w-6 sm:h-7 sm:w-7" aria-hidden="true" />
            </span>
          )}
          <div className="min-w-0">
            <h1 className="f1-page-title">{title}</h1>
            {subtitle && <p className="f1-page-subtitle">{subtitle}</p>}
          </div>
        </div>
      </div>
      {actions && <div className="f1-page-actions">{actions}</div>}
    </header>
  );
}
