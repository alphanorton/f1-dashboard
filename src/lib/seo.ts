import { useEffect } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useAppStore } from '@/hooks/useAppStore';
import { isSupportedSeason } from '@/lib/seasonData';

interface RouteSeoMeta {
  title: string;
  description: string;
}

const KNOWN_PATHS = new Set([
  '/',
  '/grand-prix',
  '/standings',
  '/track-map',
  '/tyres',
  '/fastest-laps',
  '/telemetry',
  '/live',
  '/settings',
]);

function buildCanonicalUrl(pathname: string, searchParams: URLSearchParams): string {
  const clean = new URLSearchParams();
  const seasonParam = searchParams.get('season');
  if (seasonParam && isSupportedSeason(Number.parseInt(seasonParam, 10)) && seasonParam !== '2026') {
    clean.set('season', seasonParam);
  }
  if (pathname === '/standings') {
    const tab = searchParams.get('tab');
    if (tab && ['constructors', 'teammates', 'comparison', 'constructor-comparison'].includes(tab)) {
      clean.set('tab', tab);
    }
    if (tab === 'comparison') {
      const d1 = searchParams.get('d1')?.toUpperCase();
      const d2 = searchParams.get('d2')?.toUpperCase();
      if (d1) clean.set('d1', d1);
      if (d2) clean.set('d2', d2);
    }
  }
  const qs = clean.toString();
  return `${window.location.origin}${pathname}${qs ? `?${qs}` : ''}`;
}

function getRouteSeo(pathname: string, season: number, searchParams: URLSearchParams): RouteSeoMeta & { isNotFound?: boolean; isNoIndex?: boolean } {
  if (!KNOWN_PATHS.has(pathname)) {
    return {
      title: 'Page Not Found | F1 Dashboard',
      description: 'The requested Formula 1 Dashboard page could not be found.',
      isNotFound: true,
    };
  }

  const tab = searchParams.get('tab');

  if (pathname === '/standings') {
    if (tab === 'comparison') {
      const d1 = searchParams.get('d1')?.toUpperCase();
      const d2 = searchParams.get('d2')?.toUpperCase();
      if (d1 && d2) {
        return {
          title: `${d1} vs ${d2} (${season}) Head-to-Head | F1 Dashboard`,
          description: `Head-to-head comparison of ${d1} and ${d2} in the ${season} Formula 1 season: points progression, qualifying H2H, race finishes, and podiums.`,
        };
      }
      return {
        title: `Driver Comparison (${season}) | F1 Dashboard`,
        description: `Compare any two Formula 1 drivers in the ${season} season across championship points, qualifying head-to-head, sprint form, and race finishes.`,
      };
    }
    if (tab === 'constructors') {
      return {
        title: `${season} F1 Constructors' Championship Standings | F1 Dashboard`,
        description: `Full ${season} Formula 1 Constructors' Championship standings, team points progression, podiums, and wins.`,
      };
    }
    return {
      title: `${season} F1 Championship Standings & Analytics | F1 Dashboard`,
      description: `Explore ${season} Formula 1 driver and constructor standings, points progression charts, teammate battles, and head-to-head comparisons.`,
    };
  }

  switch (pathname) {
    case '/grand-prix':
      return {
        title: `${season} Formula 1 Calendar & Race Results | F1 Dashboard`,
        description: `Complete ${season} Formula 1 race calendar, weekend schedules, Grand Prix classifications, and sprint results.`,
      };
    case '/track-map':
      return {
        title: `Formula 1 Circuit Maps & Track Guide | F1 Dashboard`,
        description: `Interactive Formula 1 circuit layouts, DRS zones, track length, lap records, and world tour locations.`,
      };
    case '/tyres': {
      const tyreSeason = Math.max(2023, season);
      return {
        title: `${tyreSeason} F1 Tyre Strategy & Stint Analysis | F1 Dashboard`,
        description: `Analyze ${tyreSeason} Formula 1 compound choices, pit stop windows, and stint lengths across Grand Prix weekends.`,
      };
    }
    case '/fastest-laps':
      return {
        title: `${season} F1 Fastest Laps & Speed Records | F1 Dashboard`,
        description: `Browse verified ${season} Formula 1 fastest laps, lap numbers, average speeds, and constructor benchmarks.`,
      };
    case '/telemetry': {
      const telemetrySeason = Math.max(2023, season);
      return {
        title: `${telemetrySeason} F1 Lap Telemetry & Corner Comparison | F1 Dashboard`,
        description: `Inspect ${telemetrySeason} Formula 1 lap time traces, sector splits, and corner speed telemetry powered by OpenF1.`,
      };
    }
    case '/live':
      return {
        title: `Formula 1 Live Timing, Sectors & Race Control | F1 Dashboard`,
        description: `Live Formula 1 timing tower with gaps, sector times, tyre stints, track status, weather and race control messages during every session.`,
      };
    case '/settings':
      return {
        title: `Dashboard Settings | F1 Dashboard`,
        description: `Configure motion preferences, cached season bundles, and data sources for F1 Dashboard.`,
        isNoIndex: true,
      };
    default:
      return {
        title: `F1 Dashboard ${season} | Multi-Season Standings, Telemetry & Driver Analytics`,
        description: `Interactive Formula 1 analytics dashboard covering 2021–2026 seasons with standings, Grand Prix results, head-to-head driver comparisons, tyre stints, and circuit telemetry.`,
      };
  }
}

function upsertMeta(selector: string, attrs: Record<string, string>, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(selector);
  if (!el) {
    el = document.createElement('meta');
    Object.entries(attrs).forEach(([k, v]) => el?.setAttribute(k, v));
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertLink(rel: string, href: string) {
  let el = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', rel);
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

export function SeoManager() {
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();
  const storeSeason = useAppStore((s) => s.selectedSeason);

  const paramSeason = Number.parseInt(searchParams.get('season') ?? '', 10);
  const activeSeason = isSupportedSeason(paramSeason) ? paramSeason : storeSeason;

  useEffect(() => {
    const meta = getRouteSeo(pathname, activeSeason, searchParams);
    const canonicalUrl = buildCanonicalUrl(pathname, searchParams);

    document.title = meta.title;
    if (meta.isNotFound) {
      // A 404 must not canonicalize anywhere (the static 404.html has none).
      document.head.querySelector('link[rel="canonical"]')?.remove();
      document.head.querySelector('meta[property="og:url"]')?.remove();
    } else {
      upsertLink('canonical', canonicalUrl);
      upsertMeta('meta[property="og:url"]', { property: 'og:url' }, canonicalUrl);
    }
    upsertMeta('meta[name="robots"]', { name: 'robots' }, meta.isNotFound || meta.isNoIndex ? 'noindex, nofollow' : 'index, follow');
    upsertMeta('meta[name="description"]', { name: 'description' }, meta.description);
    upsertMeta('meta[property="og:title"]', { property: 'og:title' }, meta.title);
    upsertMeta('meta[property="og:description"]', { property: 'og:description' }, meta.description);
    upsertMeta('meta[name="twitter:title"]', { name: 'twitter:title' }, meta.title);
    upsertMeta('meta[name="twitter:description"]', { name: 'twitter:description' }, meta.description);
  }, [pathname, activeSeason, searchParams]);

  return null;
}
