import { lazy, Suspense, useState } from 'react';
import { useLocation, NavLink } from 'react-router-dom';
import {
  LayoutDashboard, Calendar, Trophy, CircleDot, MoreHorizontal,
} from 'lucide-react';
import { cn } from '@/lib/utils';

// Loaded on first "More" tap only; keeps the dialog code out of the
// initial bundle. Stays mounted afterwards so the close animation works.
const MorePagesDialog = lazy(() =>
  import('./MorePagesDialog').then((m) => ({ default: m.MorePagesDialog }))
);

const primaryItems = [
  { name: 'Home', href: '/', icon: LayoutDashboard },
  { name: 'Races', href: '/grand-prix', icon: Calendar },
  { name: 'Standings', href: '/standings', icon: Trophy },
  { name: 'Tyres', href: '/tyres', icon: CircleDot },
];

const moreHrefs = [
  '/live', '/replay', '/pit-stops', '/fastest-laps', '/telemetry',
  '/drivers', '/teams', '/track-map', '/settings',
];

export function MobileTabBar() {
  const location = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);
  const [moreMounted, setMoreMounted] = useState(false);
  const inMore =
    moreHrefs.includes(location.pathname) ||
    location.pathname.startsWith('/drivers/') ||
    location.pathname.startsWith('/teams/');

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
          onClick={() => { setMoreMounted(true); setMoreOpen(true); }}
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

      {moreMounted && (
        <Suspense fallback={null}>
          <MorePagesDialog open={moreOpen} onOpenChange={setMoreOpen} />
        </Suspense>
      )}
    </>
  );
}
