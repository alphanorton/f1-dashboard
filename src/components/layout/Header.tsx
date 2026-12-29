import { lazy, Suspense, useEffect, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { Trophy, LayoutDashboard, Calendar, MapPin, CircleDot, Gauge, Activity, Settings, ChevronDown, Radio, PlayCircle, Timer, User, Car, Search } from 'lucide-react';

const GlobalSearchDialog = lazy(() =>
  import('./GlobalSearchDialog').then((m) => ({ default: m.GlobalSearchDialog }))
);
import type { GrandPrixCalendar } from '@/models/grandPrix';
import { useAppStore } from '@/hooks/useAppStore';
import { AppStatusBar } from '@/components/layout/AppStatusBar';
import { DEFAULT_SEASON, SUPPORTED_SEASONS, isSupportedSeason, useSeasonBundle } from '@/lib/seasonData';

const pageMeta: Record<string, { label: string; icon: typeof Trophy }> = {
  '/': { label: 'Season Overview', icon: LayoutDashboard },
  '/grand-prix': { label: 'Grand Prix', icon: Calendar },
  '/standings': { label: 'Championship Standings', icon: Trophy },
  '/live': { label: 'Live Timing', icon: Radio },
  '/replay': { label: 'Session Replay', icon: PlayCircle },
  '/tyres': { label: 'Tyre Strategy', icon: CircleDot },
  '/pit-stops': { label: 'Pit Stops', icon: Timer },
  '/fastest-laps': { label: 'Fastest Laps', icon: Gauge },
  '/telemetry': { label: 'Lap Telemetry', icon: Activity },
  '/track-map': { label: 'Track Map', icon: MapPin },
  '/settings': { label: 'Settings', icon: Settings },
};

function resolvePageMeta(pathname: string): { label: string; icon: typeof Trophy } {
  if (pageMeta[pathname]) return pageMeta[pathname];
  if (pathname.startsWith('/grand-prix/')) return { label: 'Race Weekend Hub', icon: Calendar };
  if (pathname.startsWith('/drivers/')) return { label: 'Driver Profile', icon: User };
  if (pathname.startsWith('/teams/')) return { label: 'Team Profile', icon: Car };
  return pageMeta['/'];
}

function isRaceWeekend(calendar: GrandPrixCalendar | null): boolean {
  if (!calendar?.races) return false;
  const nextRace = calendar.races.find((r) => r.status === 'next') || calendar.races.find((r) => r.status === 'upcoming');
  if (!nextRace?.date) return false;
  const raceDate = new Date(`${nextRace.date}T12:00:00`).getTime();
  if (Number.isNaN(raceDate)) return false;
  const now = Date.now();
  const diffDays = (raceDate - now) / (1000 * 60 * 60 * 24);
  return diffDays >= -0.5 && diffDays <= 3.5;
}

export function Header() {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedSeason = useAppStore((s) => s.selectedSeason);
  const setSelectedSeason = useAppStore((s) => s.setSelectedSeason);
  const meta = resolvePageMeta(location.pathname);
  const Icon = meta.icon;
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchMounted, setSearchMounted] = useState(false);

  const openSearch = () => {
    setSearchMounted(true);
    setSearchOpen(true);
  };

  // Ctrl/Cmd+K opens global search from anywhere.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchMounted(true);
        setSearchOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Sync ?season=YYYY from deep links into global store
  useEffect(() => {
    const raw = searchParams.get('season');
    if (!raw) return;
    const parsed = Number.parseInt(raw, 10);
    if (isSupportedSeason(parsed) && parsed !== selectedSeason) {
      setSelectedSeason(parsed);
    }
  }, [searchParams, selectedSeason, setSelectedSeason]);

  const handleSeasonChange = (nextSeason: number) => {
    setSelectedSeason(nextSeason);
    const next = new URLSearchParams(searchParams);
    if (nextSeason === DEFAULT_SEASON) {
      next.delete('season');
    } else {
      next.set('season', String(nextSeason));
    }
    setSearchParams(next, { replace: true });
  };

  const defaultSeasonBundle = useSeasonBundle(DEFAULT_SEASON);
  const calendar = defaultSeasonBundle.data?.calendar ?? null;
  const isWeekend = selectedSeason === DEFAULT_SEASON && isRaceWeekend(calendar);

  return (
    <header className="f1-topbar lg-bar lg-bar-top sticky top-0 z-30 flex min-h-[76px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
      <div className="flex min-w-0 items-center gap-3 sm:gap-4">
        <div className="f1-brand-mark flex h-10 w-10 shrink-0 items-center justify-center rounded-xl">
          <Trophy className="h-5 w-5 text-white" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <p className="font-f1 truncate whitespace-nowrap text-sm font-black uppercase tracking-[0.08em] text-white sm:text-base">
              F1 <span className="text-f1-redText">/</span> {selectedSeason}
            </p>
            <span className="hidden rounded-full border border-white/15 bg-white/[0.05] px-2 py-0.5 text-[11px] font-bold uppercase tracking-[0.16em] text-gray-300 sm:inline-flex">Analytics</span>
          </div>
          <p className="mt-1 hidden items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-gray-300 sm:flex">
            <Icon className="h-3 w-3 shrink-0 text-f1-redText" aria-hidden="true" />
            <span>{meta.label}</span>
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        <button
          type="button"
          onClick={openSearch}
          aria-label="Search drivers, teams, races and sections"
          className="flex min-h-[44px] items-center gap-2 rounded-xl border border-white/15 bg-white/[0.05] px-3 text-xs font-semibold text-gray-300 transition-colors hover:border-rose-300/45 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
        >
          <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="hidden md:inline">Search</span>
          <kbd className="hidden rounded border border-white/15 bg-black/30 px-1.5 py-0.5 text-[11px] font-bold text-gray-400 lg:inline">
            Ctrl K
          </kbd>
        </button>
        <AppStatusBar />
        {isWeekend && (
          <span className="f1-weekend-pill hidden md:inline-flex items-center gap-2 whitespace-nowrap text-[11px] font-bold uppercase tracking-[0.12em] text-emerald-300">
            <span className="inline-flex h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
            Race Weekend
          </span>
        )}
        <div className="relative flex items-center gap-2">
          <label
            htmlFor="global-season-select"
            className="hidden text-[11px] font-semibold uppercase tracking-[0.14em] text-gray-400 md:inline"
          >
            Season
          </label>
          <div className="relative flex items-center">
            <select
              id="global-season-select"
              value={selectedSeason}
              onChange={(e) => handleSeasonChange(Number(e.target.value))}
              aria-label="Select Formula 1 season"
              className="f1-season-select min-h-[42px] cursor-pointer appearance-none rounded-xl border border-white/15 bg-[#161018]/95 pl-3.5 pr-9 text-xs font-bold tabular-nums text-white transition-colors hover:border-rose-300/45 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
            >
              {SUPPORTED_SEASONS.map((year) => (
                <option key={year} value={year} className="bg-[#110d14] text-white">
                  {year === DEFAULT_SEASON ? `${year} Season` : `${year} Archive`}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-gray-300" aria-hidden="true" />
          </div>
        </div>
      </div>
      {searchMounted && (
        <Suspense fallback={null}>
          <GlobalSearchDialog open={searchOpen} onOpenChange={setSearchOpen} />
        </Suspense>
      )}
    </header>
  );
}
