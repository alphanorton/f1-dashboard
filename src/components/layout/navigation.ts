import {
  Activity,
  Calendar,
  Car,
  CircleDot,
  Gauge,
  LayoutDashboard,
  Map as MapIcon,
  PlayCircle,
  Radio,
  Settings,
  Timer,
  Trophy,
  User,
  Users,
  type LucideIcon,
} from 'lucide-react';

/**
 * The one shared navigation config: every destination's canonical label
 * and icon live here, so the header, sidebar, mobile tab bar and More
 * sheet can never drift into naming the same page differently
 * (Grand Prix / Races / Race calendar, Telemetry / Lap Telemetry, …).
 * Destinations and their order are unchanged from the hand-made lists
 * this replaced; the mobile tab bar keeps its short labels via
 * `shortLabel` because the full names do not fit a tab.
 */
export interface NavDestination {
  href: string;
  label: string;
  /** Compact label for the mobile tab bar only. */
  shortLabel?: string;
  icon: LucideIcon;
  /** One-line description shown in the More sheet. */
  hint?: string;
}

export const NAV_DESTINATIONS: NavDestination[] = [
  { href: '/', label: 'Dashboard', shortLabel: 'Home', icon: LayoutDashboard },
  { href: '/grand-prix', label: 'Grand Prix', shortLabel: 'Races', icon: Calendar },
  { href: '/standings', label: 'Standings', icon: Trophy },
  { href: '/live', label: 'Live Timing', icon: Radio, hint: 'Timing tower during a session' },
  { href: '/replay', label: 'Session Replay', icon: PlayCircle, hint: 'Rewatch a finished session' },
  { href: '/telemetry', label: 'Telemetry', icon: Activity, hint: 'Speed traces & sectors' },
  { href: '/tyres', label: 'Tyre Strategy', shortLabel: 'Tyres', icon: CircleDot },
  { href: '/pit-stops', label: 'Pit Stops', icon: Timer, hint: 'Stop times & team pace' },
  { href: '/fastest-laps', label: 'Fastest Laps', icon: Gauge, hint: 'Best laps by driver & team' },
  { href: '/drivers', label: 'Drivers', icon: Users, hint: 'All drivers & profiles' },
  { href: '/teams', label: 'Teams', icon: Car, hint: 'All teams & profiles' },
  { href: '/track-map', label: 'Track Map', icon: MapIcon, hint: 'Circuits, corners & weather' },
  { href: '/settings', label: 'Settings', icon: Settings, hint: 'Preferences & about' },
];

const byHref = new Map(NAV_DESTINATIONS.map((d) => [d.href, d]));

export function navDestination(href: string): NavDestination {
  const destination = byHref.get(href);
  if (!destination) throw new Error(`Unknown navigation destination: ${href}`);
  return destination;
}

function destinations(hrefs: string[]): NavDestination[] {
  return hrefs.map(navDestination);
}

/** Sidebar groups, in the order the sidebar has always shown them. */
export const SIDEBAR_SECTIONS: Array<{ label: string; items: NavDestination[] }> = [
  { label: 'Season', items: destinations(['/', '/grand-prix', '/standings', '/live', '/replay']) },
  { label: 'Analysis', items: destinations(['/telemetry', '/tyres', '/pit-stops', '/fastest-laps']) },
  { label: 'Reference', items: destinations(['/drivers', '/teams', '/track-map']) },
];

/** The four primary mobile tabs (the fifth is the More sheet). */
export const MOBILE_PRIMARY_ITEMS: NavDestination[] = destinations([
  '/',
  '/grand-prix',
  '/standings',
  '/tyres',
]);

/** More-sheet groups, in the order the sheet has always shown them. */
export const MORE_GROUPS: Array<{ label: string; items: NavDestination[] }> = [
  { label: 'Live & replay', items: destinations(['/live', '/replay']) },
  { label: 'Analysis', items: destinations(['/pit-stops', '/fastest-laps', '/telemetry']) },
  { label: 'Explore', items: destinations(['/drivers', '/teams', '/track-map', '/settings']) },
];

/** Destinations that live behind the mobile More tab. */
export const MORE_HREFS: string[] = MORE_GROUPS.flatMap((group) => group.items.map((item) => item.href));

export interface PageMeta {
  label: string;
  icon: LucideIcon;
}

/**
 * Header label/icon for a pathname. Exact destinations come from the
 * shared config (so /drivers and /teams no longer fall through to the
 * home label); nested profile/hub/legends routes get their own labels.
 */
export function resolvePageMeta(pathname: string): PageMeta {
  const exact = byHref.get(pathname);
  if (exact) return { label: exact.label, icon: exact.icon };
  if (pathname === '/teams/legends') return { label: 'Team Legends', icon: Trophy };
  if (pathname.startsWith('/grand-prix/')) return { label: 'Race Weekend Hub', icon: Calendar };
  if (pathname.startsWith('/drivers/')) return { label: 'Driver Profile', icon: User };
  if (pathname.startsWith('/teams/')) return { label: 'Team Profile', icon: Car };
  const home = navDestination('/');
  return { label: home.label, icon: home.icon };
}
