import { useState } from 'react';
import { useLocation, NavLink } from 'react-router-dom';
import {
  LayoutDashboard, Calendar, Trophy, CircleDot, Gauge, Activity,
  Map, Settings, MoreHorizontal, Radio, Timer, PlayCircle, Users, Car,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  Dialog, DialogContent, DialogTitle, DialogDescription,
} from '@/components/ui/dialog';

interface MobileItem {
  name: string;
  href: string;
  icon: typeof LayoutDashboard;
}

const primaryItems: MobileItem[] = [
  { name: 'Home', href: '/', icon: LayoutDashboard },
  { name: 'Races', href: '/grand-prix', icon: Calendar },
  { name: 'Standings', href: '/standings', icon: Trophy },
  { name: 'Tyres', href: '/tyres', icon: CircleDot },
];

const moreItems: MobileItem[] = [
  { name: 'Live Timing', href: '/live', icon: Radio },
  { name: 'Session Replay', href: '/replay', icon: PlayCircle },
  { name: 'Telemetry', href: '/telemetry', icon: Activity },
  { name: 'Pit Stops', href: '/pit-stops', icon: Timer },
  { name: 'Fastest Laps', href: '/fastest-laps', icon: Gauge },
  { name: 'Drivers', href: '/drivers', icon: Users },
  { name: 'Teams', href: '/teams', icon: Car },
  { name: 'Track Map', href: '/track-map', icon: Map },
  { name: 'Settings', href: '/settings', icon: Settings },
];

export function MobileTabBar() {
  const location = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);
  const inMore = moreItems.some(
    (i) => i.href === location.pathname || location.pathname.startsWith(`${i.href}/`),
  );

  const linkClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      'flex min-h-[56px] min-w-[44px] flex-1 flex-col items-center justify-center gap-1 px-1.5 py-2 text-[11px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red focus-visible:ring-inset',
      isActive ? 'text-f1-redText' : 'text-gray-300 hover:text-white'
    );

  return (
    <>
      <nav
        aria-label="Mobile navigation"
        className="f1-mobile-tabbar fixed inset-x-0 bottom-0 z-50 grid grid-cols-5 lg-bar lg-bar-bottom lg:hidden"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        {primaryItems.map(({ name, href, icon: Icon }) => (
          <NavLink key={href} to={href} end={href === '/'} className={linkClass}>
            <Icon className="h-5 w-5" aria-hidden="true" />
            <span>{name}</span>
          </NavLink>
        ))}

        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          aria-label="More pages"
          aria-expanded={moreOpen || inMore}
          className={cn(
            'flex min-h-[56px] min-w-[44px] flex-col items-center justify-center gap-1 px-1.5 py-2 text-[11px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red focus-visible:ring-inset',
            inMore ? 'text-f1-redText' : 'text-gray-300 hover:text-white'
          )}
        >
          <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
          <span>More</span>
        </button>
      </nav>

      <Dialog open={moreOpen} onOpenChange={setMoreOpen}>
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
                onClick={() => setMoreOpen(false)}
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
    </>
  );
}
