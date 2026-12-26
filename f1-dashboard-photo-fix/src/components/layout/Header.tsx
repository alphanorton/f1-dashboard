import { useEffect } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { Trophy, LayoutDashboard, Calendar, MapPin, CircleDot, Gauge, Activity, Settings, ChevronDown } from 'lucide-react';
import type { GrandPrixCalendar } from '@/models/grandPrix';
import { useAppStore } from '@/hooks/useAppStore';
import { AppStatusBar } from '@/components/layout/AppStatusBar';
import { DEFAULT_SEASON, SUPPORTED_SEASONS, isSupportedSeason, useSeasonBundle } from '@/lib/seasonData';

const pageMeta: Record<string, { label: string; icon: typeof Trophy }> = {
  '/': { label: 'Season Overview', icon: LayoutDashboard },
  '/grand-prix': { label: 'Grand Prix', icon: Calendar },
  '/standings': { label: 'Championship Standings', icon: Trophy },
  '/tyres': { label: 'Tyre Strategy', icon: CircleDot },
  '/fastest-laps': { label: 'Fastest Laps', icon: Gauge },
  '/telemetry': { label: 'Lap Telemetry', icon: Activity },
  '/track-map': { label: 'Track Map', icon: MapPin },
  '/settings': { label: 'Settings', icon: Settings },
};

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
  const meta = pageMeta[location.pathname] ?? pageMeta['/'];
  const Icon = meta.icon;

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
              F1 <span className="text-f1-red">/</span> {selectedSeason}
            </p>
            <span className="hidden rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[11px] font-bold uppercase tracking-[0.18em] text-gray-400 sm:inline-flex">Analytics</span>
          </div>
          <p className="mt-1 hidden items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.19em] text-gray-400 sm:flex">
            <Icon className="h-3 w-3 shrink-0 text-f1-red" aria-hidden="true" />
            <span>{meta.label}</span>
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        <AppStatusBar />
        {isWeekend && (
          <span className="f1-weekend-pill hidden md:inline-flex items-center gap-2 whitespace-nowrap text-[11px] font-bold uppercase tracking-[0.12em] text-emerald-300">
            <span className="inline-flex h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
            Race Weekend
          </span>
        )}
        <div className="relative flex items-center">
          <label htmlFor="global-season-select" className="sr-only">
            Select Formula 1 season
          </label>
          <select
            id="global-season-select"
            value={selectedSeason}
            onChange={(e) => handleSeasonChange(Number(e.target.value))}
            aria-label="Select Formula 1 season"
            className="f1-season-select min-h-[42px] cursor-pointer appearance-none rounded-xl border border-gray-700/70 bg-gray-900/80 pl-3 pr-9 text-xs font-bold tabular-nums text-white transition-colors hover:border-gray-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
          >
            {SUPPORTED_SEASONS.map((year) => (
              <option key={year} value={year} className="bg-gray-900 text-white">
                {year === DEFAULT_SEASON ? `${year} Season` : `${year} Archive`}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-gray-400" aria-hidden="true" />
        </div>
      </div>
    </header>
  );
}
