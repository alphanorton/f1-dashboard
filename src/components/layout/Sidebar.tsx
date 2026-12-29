import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Trophy,
  Calendar,
  Map,
  CircleDot,
  Gauge,
  Activity,
  Settings,
  Radio,
  ChevronLeft,
  ChevronRight,
  Timer,
  PlayCircle,
  Users,
  Car,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/hooks/useAppStore';
import { isReducedMotionActive, subscribeReducedMotion } from '@/lib/motionPrefs';

const sections = [
  {
    label: 'Season',
    items: [
      { name: 'Dashboard', href: '/', icon: LayoutDashboard },
      { name: 'Grand Prix', href: '/grand-prix', icon: Calendar },
      { name: 'Standings', href: '/standings', icon: Trophy },
      { name: 'Live Timing', href: '/live', icon: Radio },
      { name: 'Session Replay', href: '/replay', icon: PlayCircle },
    ],
  },
  {
    label: 'Analysis',
    items: [
      { name: 'Telemetry', href: '/telemetry', icon: Activity },
      { name: 'Tyre Strategy', href: '/tyres', icon: CircleDot },
      { name: 'Pit Stops', href: '/pit-stops', icon: Timer },
      { name: 'Fastest Laps', href: '/fastest-laps', icon: Gauge },
    ],
  },
  {
    label: 'Reference',
    items: [
      { name: 'Drivers', href: '/drivers', icon: Users },
      { name: 'Teams', href: '/teams', icon: Car },
      { name: 'Track Map', href: '/track-map', icon: Map },
    ],
  },
];

export function Sidebar() {
  const navigationExpanded = useAppStore((state) => state.sidebarOpen);
  const toggleSidebar = useAppStore((state) => state.toggleSidebar);
  const selectedSeason = useAppStore((state) => state.selectedSeason);
  const introReplayTick = useAppStore((state) => state.introReplayTick);
  const { pathname } = useLocation();
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => isReducedMotionActive());

  useEffect(() => {
    setReducedMotion(isReducedMotionActive());
    return subscribeReducedMotion(setReducedMotion);
  }, []);

  const isHomeEntrance = pathname === '/' && !reducedMotion;
  let navIndex = 0;

  return (
    <nav
      key={`${introReplayTick}-${pathname === '/' ? 'home' : 'sub'}`}
      aria-label="Main navigation"
      data-home-entrance={isHomeEntrance ? 'true' : 'false'}
      className={cn(
        'f1-sidebar f1-sidebar-cascade hidden lg:flex lg:flex-col',
        !navigationExpanded && 'f1-sidebar-compact',
      )}
    >
      <div className="f1-sidebar-brand">
        <NavLink
          to="/"
          end
          className={cn(
            'font-f1 flex min-w-0 items-center gap-2 text-base font-black tracking-[0.08em] text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded-lg',
            !navigationExpanded && 'sr-only',
          )}
        >
          <span className="h-4 w-1 shrink-0 rounded-full bg-gradient-to-b from-[#ff5a5a] to-[#e10600]" aria-hidden="true" />
          <span className="flex items-center gap-1.5">
            <span>F1</span>
            <span className="text-[#FF5A5A]">/</span>
            <span className="tabular-nums text-gray-100">{selectedSeason}</span>
          </span>
        </NavLink>

        <button
          type="button"
          onClick={toggleSidebar}
          aria-label={navigationExpanded ? 'Collapse sidebar' : 'Expand sidebar'}
          aria-expanded={navigationExpanded}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-gray-300 transition-colors hover:border-rose-300/40 hover:bg-rose-950/35 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
        >
          {navigationExpanded ? (
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>

      <div className="f1-nav-inner">
        {sections.map((section) => (
          <div className="f1-nav-group" key={section.label}>
            <p className={cn('f1-nav-group-label', !navigationExpanded && 'sr-only')}>
              <span>{section.label}</span>
            </p>
            <div className="f1-nav-items">
              {section.items.map(({ name, href, icon: Icon }) => {
                const idx = navIndex++;
                return (
                  <NavLink
                    key={href}
                    to={href}
                    end={href === '/'}
                    title={name}
                    aria-label={name}
                    style={{ '--nav-idx': idx } as React.CSSProperties}
                    className={({ isActive }) =>
                      cn(
                        'f1-nav-link f1-sidebar-item-cascade',
                        !navigationExpanded && '!justify-center !px-0',
                        isActive && 'is-active',
                      )
                    }
                  >
                    <Icon aria-hidden="true" className="h-[18px] w-[18px] shrink-0" />
                    <span className={!navigationExpanded ? 'sr-only' : undefined}>{name}</span>
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="f1-sidebar-footer">
        <NavLink
          to="/settings"
          title="Settings"
          aria-label="Settings"
          style={{ '--nav-idx': navIndex } as React.CSSProperties}
          className={({ isActive }) =>
            cn(
              'f1-nav-link f1-sidebar-item-cascade',
              !navigationExpanded && '!justify-center !px-0',
              isActive && 'is-active',
            )
          }
        >
          <Settings aria-hidden="true" className="h-[18px] w-[18px] shrink-0" />
          <span className={!navigationExpanded ? 'sr-only' : undefined}>Settings</span>
        </NavLink>

        <div
          className={cn('f1-nav-season', !navigationExpanded && 'justify-center px-0')}
          aria-label="Dashboard platform"
        >
          <span className="f1-nav-season-bar shrink-0" aria-hidden="true" />
          <span className={!navigationExpanded ? 'sr-only' : undefined}>
            Race intelligence platform
          </span>
        </div>
      </div>
    </nav>
  );
}
