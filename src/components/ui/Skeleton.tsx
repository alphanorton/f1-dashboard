import React from 'react';
import { cn } from '@/lib/utils';

type SkeletonProps = React.HTMLAttributes<HTMLDivElement>;

export function Skeleton({ className, ...props }: SkeletonProps) {
  return (
    <div
      role="status"
      className={cn(
        'animate-pulse rounded-lg bg-white/[0.06] motion-reduce:animate-none',
        className,
      )}
      {...props}
    >
      <span className="sr-only">Loading</span>
    </div>
  );
}

export function StandingsSkeleton({ message = 'Loading standings...' }: { message?: string }) {
  return (
    <div className="space-y-5" role="status" aria-label={message}>
      <span className="sr-only">{message}</span>
      <Skeleton className="h-44 w-full rounded-2xl sm:h-52" />
      <div className="flex flex-wrap gap-2">
        <Skeleton className="h-11 w-32 rounded-xl" />
        <Skeleton className="h-11 w-36 rounded-xl" />
        <Skeleton className="h-11 w-32 rounded-xl" />
        <Skeleton className="h-11 w-32 rounded-xl" />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Skeleton className="h-28 w-full rounded-2xl" />
        <Skeleton className="h-28 w-full rounded-2xl" />
        <Skeleton className="h-28 w-full rounded-2xl" />
      </div>
      <div className="space-y-2 rounded-2xl border border-white/10 bg-white/[0.02] p-4">
        <Skeleton className="h-10 w-full rounded-lg" />
        {Array.from({ length: 8 }).map((_, i) => (
          <Skeleton key={i} className="h-14 w-full rounded-lg" />
        ))}
      </div>
    </div>
  );
}

export function CalendarSkeleton({ message = 'Loading Grand Prix calendar...' }: { message?: string }) {
  return (
    <div className="space-y-5" role="status" aria-label={message}>
      <span className="sr-only">{message}</span>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(280px,1fr)]">
        <Skeleton className="h-64 w-full rounded-2xl" />
        <div className="grid grid-cols-2 gap-3">
          <Skeleton className="h-28 w-full rounded-2xl" />
          <Skeleton className="h-28 w-full rounded-2xl" />
          <Skeleton className="h-28 w-full rounded-2xl" />
          <Skeleton className="h-28 w-full rounded-2xl" />
        </div>
      </div>
      <Skeleton className="h-14 w-full rounded-xl" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-48 w-full rounded-2xl" />
        ))}
      </div>
    </div>
  );
}

export function TableSkeleton({
  rows = 6,
  message = 'Loading data...',
}: {
  rows?: number;
  message?: string;
}) {
  return (
    <div className="space-y-3" role="status" aria-label={message}>
      <span className="sr-only">{message}</span>
      <Skeleton className="h-10 w-full rounded-lg" />
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-12 w-full rounded-lg" />
      ))}
    </div>
  );
}

export function ProfileSkeleton({ message = 'Loading profile...' }: { message?: string }) {
  return (
    <div className="space-y-5" role="status" aria-label={message}>
      <span className="sr-only">{message}</span>
      <Skeleton className="h-10 w-40 rounded-lg" />
      <Skeleton className="h-36 w-full rounded-2xl sm:h-40" />
      <Skeleton className="h-12 w-full rounded-xl" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-24 w-full rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-64 w-full rounded-2xl" />
    </div>
  );
}

export function TrackMapSkeleton({ message = 'Loading circuits...' }: { message?: string }) {
  return (
    <div className="space-y-5" role="status" aria-label={message}>
      <span className="sr-only">{message}</span>
      <Skeleton className="h-20 w-full rounded-2xl" />
      <Skeleton className="h-24 w-full rounded-2xl" />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(280px,1fr)]">
        <Skeleton className="h-[420px] w-full rounded-2xl" />
        <Skeleton className="h-[420px] w-full rounded-2xl" />
      </div>
    </div>
  );
}

export function FastestLapsSkeleton({ message = 'Loading fastest laps...' }: { message?: string }) {
  return (
    <div className="space-y-5" role="status" aria-label={message}>
      <span className="sr-only">{message}</span>
      <Skeleton className="h-44 w-full rounded-2xl sm:h-52" />
      <div className="grid gap-3 sm:grid-cols-3">
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="h-24 w-full rounded-2xl" />
      </div>
      <div className="space-y-2 rounded-2xl border border-white/10 bg-white/[0.02] p-4">
        <Skeleton className="h-10 w-full rounded-lg" />
        {Array.from({ length: 7 }).map((_, i) => (
          <Skeleton key={i} className="h-14 w-full rounded-lg" />
        ))}
      </div>
    </div>
  );
}
