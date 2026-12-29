import { NavLink } from 'react-router-dom';
import {
  Map, Settings, Radio, Timer, PlayCircle, Gauge, Activity, Users, Shield,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  Dialog, DialogContent, DialogTitle, DialogDescription,
} from '@/components/ui/dialog';

/**
 * More sheet, grouped by what the page is for instead of one flat grid
 * where Live/Replay/Pit Stops sat at the same weight as Settings.
 * Live and replay lead as full-width rows; analysis and explore follow.
 * Split into its own chunk and lazy-loaded on first tap so the Radix
 * dialog code is not part of the initial bundle on every page.
 */
const moreGroups = [
  {
    label: 'Live & replay',
    items: [
      { name: 'Live Timing', href: '/live', icon: Radio, hint: 'Timing tower during a session' },
      { name: 'Session Replay', href: '/replay', icon: PlayCircle, hint: 'Rewatch a finished session' },
    ],
  },
  {
    label: 'Analysis',
    items: [
      { name: 'Pit Stops', href: '/pit-stops', icon: Timer, hint: 'Stop times & team pace' },
      { name: 'Fastest Laps', href: '/fastest-laps', icon: Gauge, hint: 'Best laps by driver & team' },
      { name: 'Telemetry', href: '/telemetry', icon: Activity, hint: 'Speed traces & sectors' },
    ],
  },
  {
    label: 'Explore',
    items: [
      { name: 'Drivers', href: '/drivers', icon: Users, hint: 'All drivers & profiles' },
      { name: 'Teams', href: '/teams', icon: Shield, hint: 'All teams & profiles' },
      { name: 'Track Map', href: '/track-map', icon: Map, hint: 'Circuits, corners & weather' },
      { name: 'Settings', href: '/settings', icon: Settings, hint: 'Preferences & about' },
    ],
  },
];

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
        className="fixed left-0 right-0 top-auto bottom-0 z-50 max-h-[86dvh] max-w-none overflow-y-auto rounded-b-none rounded-t-2xl translate-x-0 translate-y-0 border-t border-white/15 bg-[#0d0a11]/98 p-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] backdrop-blur-lg"
        aria-label="More pages"
      >
        <DialogTitle className="font-f1 text-base font-bold text-white">More pages</DialogTitle>
        <DialogDescription className="text-gray-300">
          Live sessions, analysis and profiles
        </DialogDescription>
        {moreGroups.map((group, groupIndex) => (
          <div key={group.label}>
            <h3 className="mb-2 mt-1 text-[11px] font-bold uppercase tracking-[0.16em] text-gray-400">
              {group.label}
            </h3>
            <div className={cn('grid gap-2.5', groupIndex === 0 ? 'grid-cols-1' : 'grid-cols-2')}>
              {group.items.map(({ name, href, icon: Icon, hint }) => (
                <NavLink
                  key={href}
                  to={href}
                  onClick={() => onOpenChange(false)}
                  className={({ isActive }) =>
                    cn(
                      'flex min-h-[52px] items-center gap-3 rounded-xl border px-3 py-2.5 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red',
                      isActive
                        ? 'border-f1-red/50 bg-f1-red/15 text-f1-redText'
                        : 'border-white/10 bg-white/[0.03] text-gray-200 hover:border-white/25 hover:bg-white/[0.06] hover:text-white'
                    )
                  }
                >
                  <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block leading-snug">{name}</span>
                    <span className="block text-xs font-medium leading-snug text-gray-400">
                      {hint}
                    </span>
                  </span>
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </DialogContent>
    </Dialog>
  );
}
