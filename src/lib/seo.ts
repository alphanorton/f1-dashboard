import { useEffect } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useAppStore } from '@/hooks/useAppStore';
import { isSupportedSeason } from '@/lib/seasonData';
import { formatTeamDisplayName, normalizeTeamId } from '@/lib/profiles';

interface RouteSeoMeta {
  title: string;
  description: string;
}

const KNOWN_PATHS = new Set([
  '/',
  '/grand-prix',
  '/standings',
  '/drivers',
  '/teams',
  '/teams/legends',
  '/track-map',
  '/tyres',
  '/pit-stops',
  '/fastest-laps',
  '/telemetry',
  '/live',
  '/replay',
  '/settings',
]);


/**
 * Current-season (2026) names so client-side head metadata matches the
 * prerendered static shells from tools/prerender-seo.mjs exactly (same
 * title/description templates). Derived from public/data/drivers.json and
 * calendar.json; seo.test.tsx cross-checks these maps against that data.
 */
export const CURRENT_SEASON_DRIVER_NAMES: Record<string, string> = {
  VER: 'Max Verstappen',
  LEC: 'Charles Leclerc',
  NOR: 'Lando Norris',
  SAI: 'Carlos Sainz',
  PER: 'Sergio Pérez',
  HAM: 'Lewis Hamilton',
  RUS: 'George Russell',
  ALO: 'Fernando Alonso',
  PIA: 'Oscar Piastri',
  STR: 'Lance Stroll',
  ANT: 'Kimi Antonelli',
  BEA: 'Oliver Bearman',
  LIN: 'Arvid Lindblad',
  BOR: 'Gabriel Bortoleto',
  GAS: 'Pierre Gasly',
  OCO: 'Esteban Ocon',
  ALB: 'Alexander Albon',
  LAW: 'Liam Lawson',
  COL: 'Franco Colapinto',
  HUL: 'Nico Hülkenberg',
  HAD: 'Isack Hadjar',
  BOT: 'Valtteri Bottas',
};

export const CURRENT_SEASON_RACE_NAMES: Record<number, string> = {
  1: 'Australian Grand Prix',
  2: 'Chinese Grand Prix',
  3: 'Japanese Grand Prix',
  4: 'Bahrain Grand Prix',
  5: 'Saudi Arabian Grand Prix',
  6: 'Miami Grand Prix',
  7: 'Canadian Grand Prix',
  8: 'Monaco Grand Prix',
  9: 'Barcelona-Catalunya Grand Prix',
  10: 'Austrian Grand Prix',
  11: 'British Grand Prix',
  12: 'Belgian Grand Prix',
  13: 'Hungarian Grand Prix',
  14: 'Dutch Grand Prix',
  15: 'Italian Grand Prix',
  16: 'Spanish Grand Prix',
  17: 'Azerbaijan Grand Prix',
  18: 'Bahrain Grand Prix in Malaysia',
  19: 'Singapore Grand Prix',
  20: 'United States Grand Prix',
  21: 'Mexico City Grand Prix',
  22: 'São Paulo Grand Prix',
  23: 'Las Vegas Grand Prix',
  24: 'Qatar Grand Prix',
  25: 'Abu Dhabi Grand Prix',
};

/** Scheduled rounds cancelled in the current season (held-race numbering skips them). */
export const CURRENT_SEASON_CANCELLED_ROUNDS: readonly number[] = [4, 5];
export const CURRENT_SEASON_HELD_RACE_TOTAL = 23;
const CURRENT_SEASON = 2026;

/**
 * Every driver/team/round identifier that resolves to real bundled data in
 * the supported 2021-2026 seasons, including historical-only entries
 * (RIC, VET, AlphaTauri, Alfa Romeo, Sauber, ...). Dynamic routes whose id
 * is not in these registries are soft-404s: the page itself renders a
 * "not found" state, and SeoManager must mark them noindex with no
 * canonical instead of presenting them as indexable profiles/hubs.
 *
 * Remaining limitation (documented, not hidden): Vercel serves the SPA
 * shell with HTTP 200 for unknown dynamic ids because vercel.json keeps
 * generic /drivers/:id, /teams/:id and /grand-prix/:round rewrites as the
 * fallback for valid historical ids and alias forms (surname slugs, team
 * name aliases, uppercase codes). A true HTTP 404 for unknown ids would
 * require enumerating every valid alias form in vercel.json or adding an
 * edge/server function; enumeration risks silently 404-ing a valid
 * historical alias, so the safe improvement here is client-side
 * noindex/no-canonical plus the existing not-found page content.
 * seo.test.tsx cross-checks these registries against the bundled
 * public/data season snapshots so they cannot drift silently.
 */
export const KNOWN_DRIVER_NAMES: Record<string, string> = {
  ...CURRENT_SEASON_DRIVER_NAMES,
  RIC: 'Daniel Ricciardo',
  VET: 'Sebastian Vettel',
  TSU: 'Yuki Tsunoda',
  RAI: 'Kimi Räikkönen',
  LAT: 'Nicholas Latifi',
  GIO: 'Antonio Giovinazzi',
  MSC: 'Mick Schumacher',
  KUB: 'Robert Kubica',
  MAZ: 'Nikita Mazepin',
  MAG: 'Kevin Magnussen',
  ZHO: 'Guanyu Zhou',
  DEV: 'Nyck de Vries',
  SAR: 'Logan Sargeant',
  DOO: 'Jack Doohan',
};

/** Canonical team profile ids present in the 2021-2026 bundled data. */
export const KNOWN_TEAM_IDS: readonly string[] = [
  'red_bull',
  'mercedes',
  'ferrari',
  'mclaren',
  'racing_bulls',
  'alphatauri',
  'alpine',
  'haas',
  'audi',
  'sauber',
  'alfa_romeo',
  'williams',
  'aston_martin',
  'cadillac',
];

/** Scheduled rounds per supported season (2026 includes cancelled rounds). */
export const SEASON_ROUND_COUNTS: Record<number, number> = {
  2021: 22,
  2022: 22,
  2023: 22,
  2024: 24,
  2025: 24,
  2026: 25,
};

function slugifyName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/**
 * Resolves a /drivers/:id segment the same way profile resolution does:
 * 3-letter code (any case), full-name slug, or surname slug. Returns the
 * canonical code, or null for an unknown (soft-404) id.
 */
export function resolveKnownDriverCode(rawId: string): string | null {
  const cleaned = rawId.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '');
  if (!cleaned) return null;
  const upper = cleaned.toUpperCase();
  if (KNOWN_DRIVER_NAMES[upper]) return upper;
  for (const [code, name] of Object.entries(KNOWN_DRIVER_NAMES)) {
    const slug = slugifyName(name);
    if (slug === cleaned) return code;
    const parts = slug.split('_');
    if (parts[parts.length - 1] === cleaned) return code;
  }
  return null;
}

const NOT_FOUND_META = {
  title: 'Page Not Found | F1 Dashboard',
  description: 'The requested Formula 1 Dashboard page could not be found.',
  isNotFound: true,
} as const;

function buildCanonicalUrl(pathname: string, searchParams: URLSearchParams): string {
  const clean = new URLSearchParams();
  const seasonParam = searchParams.get('season');
  // /drivers, /teams and /teams/legends do not vary by ?season=; a stray
  // ?season= must not mint duplicate canonicals for the same listing.
  const isCurrentSeasonIndex = pathname === '/drivers' || pathname === '/teams' || pathname === '/teams/legends';
  if (!isCurrentSeasonIndex && seasonParam && isSupportedSeason(Number.parseInt(seasonParam, 10)) && seasonParam !== '2026') {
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
  const weekendMatch = pathname.match(/^\/grand-prix\/(\d+)$/);
  if (weekendMatch) {
    const round = Number.parseInt(weekendMatch[1], 10);
    const maxRound = SEASON_ROUND_COUNTS[season];
    if (maxRound == null || round < 1 || round > maxRound) {
      return { ...NOT_FOUND_META };
    }
    const raceName = season === CURRENT_SEASON ? CURRENT_SEASON_RACE_NAMES[round] : undefined;
    if (raceName) {
      // Primary label is the scheduled round; held-race number is explained
      // when cancellations make the two differ. Mirrors prerender-seo.mjs.
      const cancelledBefore = CURRENT_SEASON_CANCELLED_ROUNDS.filter((r) => r < round).length;
      const isCancelled = CURRENT_SEASON_CANCELLED_ROUNDS.includes(round);
      const held = round - cancelledBefore;
      return {
        title: `${raceName} \u2014 Round ${round} (${season}) Race Weekend Hub | F1 Dashboard`,
        description: isCancelled
          ? `The ${season} ${raceName} was scheduled as Round ${round} of the Formula 1 season but was cancelled, so no race was held.`
          : held !== round
            ? `Session schedule, weather forecast, circuit details, and weekend results for the ${season} ${raceName} \u2014 scheduled Round ${round} (held race ${held} of ${CURRENT_SEASON_HELD_RACE_TOTAL}; ${CURRENT_SEASON_CANCELLED_ROUNDS.length} rounds cancelled).`
            : `Session schedule, weather forecast, circuit details, and weekend results for the ${season} ${raceName} \u2014 Round ${round} of the Formula 1 season.`,
      };
    }
    return {
      title: `Round ${round} Race Weekend Hub (${season}) | F1 Dashboard`,
      description: `Session schedule, weather forecast, circuit details, and weekend results for Round ${round} of the ${season} Formula 1 season.`,
    };
  }

  const driverMatch = pathname.match(/^\/drivers\/([^/]+)$/);
  if (driverMatch) {
    const code = resolveKnownDriverCode(decodeURIComponent(driverMatch[1]));
    if (!code) return { ...NOT_FOUND_META };
    const driverName = KNOWN_DRIVER_NAMES[code];
    return {
      title: `${driverName} (${season}) Driver Profile | F1 Dashboard`,
      description: `Season stats, 2021\u20132026 dashboard career totals, points progression, and recent race results for ${driverName} (${code}) in Formula 1.`,
    };
  }

  if (pathname === '/teams/legends') {
    return {
      title: `Formula 1 Team Legends Archive | F1 Dashboard`,
      description: `Defining drivers, verified team-era records, and explicit predecessor lineages across all 11 Formula 1 constructors — from Ayrton Senna and Lewis Hamilton to Cadillac's debut season.`,
    };
  }

  const teamMatch = pathname.match(/^\/teams\/([^/]+)$/);
  if (teamMatch) {
    const rawId = decodeURIComponent(teamMatch[1]);
    if (!KNOWN_TEAM_IDS.includes(normalizeTeamId(rawId))) {
      return { ...NOT_FOUND_META };
    }
    const teamName = formatTeamDisplayName(rawId);
    return {
      title: `${teamName} (${season}) Team Profile | F1 Dashboard`,
      description: `Line-up, season stats, 2021–2026 dashboard history, and recent race results for ${teamName} in Formula 1.`,
    };
  }

  if (!KNOWN_PATHS.has(pathname)) {
    return { ...NOT_FOUND_META };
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
    case '/drivers':
      return {
        title: `${CURRENT_SEASON} Formula 1 Drivers | F1 Dashboard`,
        description: `Browse every driver in the ${CURRENT_SEASON} Formula 1 season with teams, championship points, wins, podiums, and links to every driver profile.`,
      };
    case '/teams':
      return {
        title: `${CURRENT_SEASON} Formula 1 Teams | F1 Dashboard`,
        description: `Browse every constructor in the ${CURRENT_SEASON} Formula 1 season with line-ups, championship points, wins, podiums, and links to every team profile.`,
      };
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
    case '/pit-stops':
      return {
        title: `${season} F1 Pit-Stop Analysis & Rankings | F1 Dashboard`,
        description: `Compare ${season} Formula 1 fastest pit stops, team averages and medians, duration distributions, and cumulative pit-lane time lost.`,
      };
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
    case '/replay':
      return {
        title: `${season} F1 Session Replay | F1 Dashboard`,
        description: `Replay finished ${season} Formula 1 sessions with timing tower playback, gaps, laps, tyres, race control messages, and weather when available.`,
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
