import React from 'react';
import { cn } from '@/lib/utils';

export interface CircuitImageProps {
  circuitId: string;
  name: string;
  /** @deprecated Downloaded map images are no longer used; kept for API compatibility and ignored. */
  trackMapUrl?: string;
  className?: string;
  badge?: React.ReactNode;
}

/**
 * Honest no-outline panel. The previous fallback rendered downloaded
 * Formula1.com track-map images (no licence recorded); schematics are now
 * original SVG from repo centre-line data, and circuits without an outline
 * in the repo say so instead of showing someone else's map.
 */
export function CircuitImage({ name, className, badge }: CircuitImageProps) {
  return (
    <div className={cn('relative flex aspect-[16/10] w-full items-center justify-center bg-[#0b0d10]', className)}>
      {badge && <div className="absolute left-3 top-3 z-10">{badge}</div>}
      <div className="max-w-md p-6 text-center">
        <p className="font-f1 text-lg font-bold text-white">{name}</p>
        <p className="mt-2 text-sm text-gray-300">No circuit outline is available in the free data used here.</p>
        <p className="mt-1 text-xs leading-relaxed text-gray-400">
          Rather than reproduce an official or media track map, this circuit is shown with its
          specifications and corner guide only. Sector, DRS and braking overlays are likewise
          omitted where no source data exists.
        </p>
      </div>
    </div>
  );
}
