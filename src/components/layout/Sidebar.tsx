import { NavLink } from 'react-router-dom';
import { LayoutDashboard, Trophy, Calendar, Map, CircleDot, Gauge, Activity, Settings } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/hooks/useAppStore';

const sections = [
  { label: 'Season', items: [
    { name: 'Overview', href: '/', icon: LayoutDashboard },
    { name: 'Grand Prix', href: '/grand-prix', icon: Calendar },
    { name: 'Standings', href: '/standings', icon: Trophy },
  ]},
  { label: 'Analysis', items: [
    { name: 'Tyre Strategy', href: '/tyres', icon: CircleDot },
    { name: 'Fastest Laps', href: '/fastest-laps', icon: Gauge },
    { name: 'Telemetry', href: '/telemetry', icon: Activity },
    { name: 'Track Map', href: '/track-map', icon: Map },
  ]},
  { label: 'System', items: [{ name: 'Settings', href: '/settings', icon: Settings }]},
];

export function Sidebar() {
  const navigationExpanded = useAppStore((state) => state.sidebarOpen);

  return (
    <nav
      aria-label="Main navigation"
      className={cn('f1-sidebar', !navigationExpanded && 'f1-sidebar-compact')}
    >
      <div className="f1-nav-inner">
        {sections.map((section) => (
          <div className="f1-nav-group" key={section.label}>
            <span className={cn('f1-nav-group-label', !navigationExpanded && 'sr-only')}>
              {section.label}
            </span>
            <div className="f1-nav-items">
              {section.items.map(({ name, href, icon: Icon }) => (
                <NavLink
                  key={href}
                  to={href}
                  end={href === '/'}
                  title={name}
                  aria-label={name}
                  className={({ isActive }) =>
                    cn('f1-nav-link', !navigationExpanded && '!justify-center !px-3', isActive && 'is-active')
                  }
                >
                  <Icon aria-hidden="true" className="h-[17px] w-[17px] shrink-0" />
                  <span className={!navigationExpanded ? 'sr-only' : undefined}>{name}</span>
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="f1-nav-season" aria-label="Dashboard platform">
        <span className="f1-nav-season-dot" />
        <span className={!navigationExpanded ? 'sr-only' : undefined}>Race intelligence platform</span>
      </div>
    </nav>
  );
}
