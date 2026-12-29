import { useState } from 'react';
import { useLocation, NavLink } from 'react-router-dom';
import {
  LayoutDashboard, Calendar, Trophy, CircleDot, Gauge, Activity,
  Map, Settings, MoreHorizontal, Radio, Timer, PlayCircle, Users,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  Dialog, DialogContent, DialogTitle, DialogDescription,
} from '@/components/ui/dialog';

interface MobileItem {
  name: string;
  href: string;
  icon: typeof LayoutDashboard;
  /** Short plain-language hint shown under the name in the More sheet. */
  hint?: string;
  /**
   * True when href is also a primary tab (profiles are reached through
   * Standings until dedicated index pages land), so the More button
   * should not light up for that route.
   */
  sharedRoute?: boolean;
}

const primaryItems: MobileItem[] = [
  { name: 'Home', href: '/', icon: LayoutDashboard },
  { name: 'Races', href: '/grand-prix', icon: Calendar },
  { name: 'Standings', href: '/standings', icon: Trophy },
  { name: 'Tyres', href: '/tyres', icon: CircleDot },
];

/**
 * More sheet, grouped by what the page is for instead of one flat grid
 * where Live/Replay/Pit Stops sat at the same weight as Settings.
 * Live and replay lead as full-width rows; analysis and explore follow.
 */
const moreGroups: Array<{ label: string; items: MobileItem[] }> = [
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
      {
        name: 'Driver & Team Profiles',
        href: '/standings',
        icon: Users,
        hint: 'Tap a driver or team in the standings',
        sharedRoute: true,
      },
      { name: 'Track Map', href: '/track-map', icon: Map, hint: 'Circuits, corners & weather' },
      { name: 'Settings', href: '/settings', icon: Settings, hint: 'Preferences & about' },
    ],
  },
];

const moreItems = moreGroups.flatMap((group) => group.items);

export function MobileTabBar() {
  const location = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);
  const inMore = moreItems.some((i) => !i.sharedRoute && i.href === location.pathname);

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
                {group.items.map(({ name, href, icon: Icon, hint, sharedRoute }) => (
                  <NavLink
                    key={`${href}-${name}`}
                    to={href}
                    onClick={() => setMoreOpen(false)}
                    className={({ isActive }) =>
                      cn(
                        'flex min-h-[52px] items-center gap-3 rounded-xl border px-3 py-2.5 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red',
                        isActive && !sharedRoute
                          ? 'border-f1-red/50 bg-f1-red/15 text-f1-redText'
                          : 'border-white/10 bg-white/[0.03] text-gray-200 hover:border-white/25 hover:bg-white/[0.06] hover:text-white'
                      )
                    }
                  >
                    <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                    <span className="min-w-0">
                      <span className="block leading-snug">{name}</span>
                      {hint && (
                        <span className="block text-xs font-medium leading-snug text-gray-400">
                          {hint}
                        </span>
                      )}
                    </span>
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </DialogContent>
      </Dialog>
    </>
  );
}
