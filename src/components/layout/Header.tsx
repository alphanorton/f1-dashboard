import { useEffect } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { Trophy, LayoutDashboard, Calendar, MapPin, CircleDot, Gauge, Activity, Settings, ChevronDown } from 'lucide-react';
import { useCachedData } from '@/hooks/useCachedData';
import type { GrandPrixCalendar } from '@/models/grandPrix';
import { useAppStore } from '@/hooks/useAppStore';
import { DEFAULT_SEASON, SUPPORTED_SEASONS, isSupportedSeason } from '@/lib/seasonData';

const pageMeta: Record<string, { label: string; icon: typeof Trophy }> = {
  '/': { label: 'Season Overview', icon: LayoutDashboard },
  '/grand-prix': { label: 'Grand Prix', icon: Calendar },
  '/standings': { label: 'Championship Standings', icon: Trophy },
  '/tyres': { label: 'Tyre Strategy', icon: CircleDot },
  '/fastest-laps': { label: 'Fastest Laps', icon: Gauge },
  '/telemetry': { label: 'Lap Telemetry', icon: Activity },
  '/track-map': { label: 'Track Map', icon: MapPin },
  '/singapore-2026': { label: 'Singapore 2026', icon: Calendar },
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

  const { data: calendar } = useCachedData<GrandPrixCalendar>('calendar', '/data/calendar.json');
  const isWeekend = selectedSeason === DEFAULT_SEASON && isRaceWeekend(calendar);

  return (
    <header className="lg-bar lg-bar-top sticky top-0 z-10 h-16 flex items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-f1-red shadow-lg shadow-f1-red/20">
          <Trophy className="h-5 w-5 text-white" />
        </div>
        <div className="min-w-0">
          <h1 className="font-f1 text-base font-black uppercase tracking-tight text-white truncate whitespace-nowrap sm:text-xl">
            F1 Dashboard {selectedSeason}
          </h1>
          <p className="hidden sm:flex items-center gap-1.5 text-xs uppercase tracking-[0.25em] text-gray-400 whitespace-nowrap">
            <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>{meta.label}</span>
          </p>
        </div>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        {isWeekend && (
          <span className="hidden md:inline-flex items-center gap-2 text-xs font-semibold text-emerald-400 whitespace-nowrap">
            <span className="relative flex h-2 w-2" aria-hidden="true">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
            </span>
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
            className="min-h-[40px] appearance-none rounded-lg border border-gray-700 bg-gray-800/90 pl-3 pr-8 text-xs font-bold tabular-nums text-white transition-colors hover:border-gray-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red cursor-pointer"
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
