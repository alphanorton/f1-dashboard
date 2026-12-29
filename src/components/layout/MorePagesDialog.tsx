import { NavLink } from 'react-router-dom';
import {
  Map, Settings, Radio, Timer, PlayCircle, Gauge, Activity,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  Dialog, DialogContent, DialogTitle, DialogDescription,
} from '@/components/ui/dialog';

const moreItems = [
  { name: 'Live Timing', href: '/live', icon: Radio },
  { name: 'Session Replay', href: '/replay', icon: PlayCircle },
  { name: 'Telemetry', href: '/telemetry', icon: Activity },
  { name: 'Pit Stops', href: '/pit-stops', icon: Timer },
  { name: 'Fastest Laps', href: '/fastest-laps', icon: Gauge },
  { name: 'Track Map', href: '/track-map', icon: Map },
  { name: 'Settings', href: '/settings', icon: Settings },
];

/**
 * "More pages" sheet for the mobile tab bar. Split into its own chunk and
 * lazy-loaded on first tap so the Radix dialog code is not part of the
 * initial bundle on every page.
 */
export function MorePagesDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="fixed left-0 right-0 top-auto bottom-0 z-50 max-w-none rounded-b-none rounded-t-2xl translate-x-0 translate-y-0 border-t border-white/15 bg-[#0d0a11]/98 p-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] backdrop-blur-lg"
        aria-label="More pages"
      >
        <DialogTitle className="font-f1 text-base font-bold text-white">More pages</DialogTitle>
        <DialogDescription className="text-gray-300">
          All dashboard pages
        </DialogDescription>
        <div className="grid grid-cols-2 gap-2.5">
          {moreItems.map(({ name, href, icon: Icon }) => (
            <NavLink
              key={href}
              to={href}
              onClick={() => onOpenChange(false)}
              className={({ isActive }) =>
                cn(
                  'flex min-h-[46px] items-center gap-2.5 rounded-xl border px-3 py-2 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red',
                  isActive
                    ? 'border-f1-red/50 bg-f1-red/15 text-f1-redText'
                    : 'border-white/10 bg-white/[0.03] text-gray-200 hover:border-white/25 hover:bg-white/[0.06] hover:text-white'
                )
              }
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{name}</span>
            </NavLink>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
