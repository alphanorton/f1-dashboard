import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE_URL = 'https://f1-dashboard-taupe.vercel.app';

export const SEO_ROUTES = [
  { path: '/', title: 'F1 Dashboard | 2026 Formula 1 Standings, Calendar & Analytics', description: 'Follow the 2026 Formula 1 season with live championship standings, Grand Prix calendar, race results, circuit maps, fastest laps, and tyre strategy.' },
  { path: '/grand-prix', title: '2026 Formula 1 Calendar & Race Results | F1 Dashboard', description: 'Explore the 2026 Formula 1 race calendar, Grand Prix weekend schedules, race classifications, and sprint results.' },
  { path: '/standings', title: '2026 F1 Championship Standings & Analytics | F1 Dashboard', description: 'Explore 2026 Formula 1 driver and constructor standings, points progression, teammate battles, and head-to-head comparisons.' },
  { path: '/drivers', title: '2026 Formula 1 Drivers | F1 Dashboard', description: 'Browse every driver in the 2026 Formula 1 season with teams, championship points, wins, podiums, and links to every driver profile.' },
  { path: '/teams', title: '2026 Formula 1 Teams | F1 Dashboard', description: 'Browse every constructor in the 2026 Formula 1 season with line-ups, championship points, wins, podiums, and links to every team profile.' },
  { path: '/teams/legends', title: 'Formula 1 Team Legends Archive | F1 Dashboard', description: "Defining drivers, verified team-era records, and explicit predecessor lineages across all 11 Formula 1 constructors — from Ayrton Senna and Lewis Hamilton to Cadillac's debut season." },
  { path: '/track-map', title: 'Formula 1 Circuit Maps & Track Guide | F1 Dashboard', description: 'Explore interactive Formula 1 circuit layouts, DRS zones, track lengths, lap records, and Grand Prix locations.' },
  { path: '/tyres', title: '2026 F1 Tyre Strategy & Stint Analysis | F1 Dashboard', description: 'Analyze 2026 Formula 1 tyre compounds, pit stop windows, and stint lengths across Grand Prix weekends.' },
  { path: '/fastest-laps', title: '2026 F1 Fastest Laps & Speed Records | F1 Dashboard', description: 'Browse 2026 Formula 1 fastest laps, lap numbers, average speeds, and constructor benchmarks.' },
  { path: '/telemetry', title: '2026 F1 Lap Telemetry & Corner Comparison | F1 Dashboard', description: 'Inspect 2026 Formula 1 lap traces, sector splits, and corner-speed telemetry powered by OpenF1.' },
  { path: '/live', title: 'Formula 1 Live Timing, Sectors & Race Control | F1 Dashboard', description: 'Live Formula 1 timing tower with gaps, sector times, tyre stints, track status, weather and race control messages during every session.' },
  { path: '/pit-stops', title: 'Formula 1 Pit Stop Analysis & Fastest Stops | F1 Dashboard', description: 'Analyze Formula 1 pit lane transit times, fastest stops, team pit crew pace, and time lost in the pits across every Grand Prix.' },
  { path: '/replay', title: 'Formula 1 Session Replay & Timing Tower | F1 Dashboard', description: 'Replay finished Formula 1 races and sessions like live, with an updating timing tower, gaps, tyres, race control messages, and adjustable playback speed.' },
  { path: '/settings', title: 'Dashboard Settings | F1 Dashboard', description: 'Configure motion preferences, cached season bundles, and live data synchronization for F1 Dashboard.', indexable: false },
];

// Served by Vercel (with a real 404 status) for unknown paths, now that the
// SPA catch-all rewrite is gone. It must not canonicalize to the homepage.
export const NOT_FOUND_ROUTE = {
  path: '/404',
  title: 'Page Not Found | F1 Dashboard',
  description: 'The requested Formula 1 Dashboard page could not be found.',
  indexable: false,
  omitCanonical: true,
  summary: {
    heading: 'Page not found',
    paragraphs: ['The requested Formula 1 Dashboard page could not be found.'],
    items: [
      { label: 'F1 Dashboard home', href: '/' },
      { label: '2026 drivers', href: '/drivers' },
      { label: '2026 teams', href: '/teams' },
      { label: 'Championship standings', href: '/standings' },
      { label: 'Grand Prix calendar', href: '/grand-prix' },
    ],
  },
};


// Short display names, mirroring TEAM_DISPLAY_NAMES in src/lib/profiles.ts so
// the prerendered <title> matches what SeoManager sets after JS runs.
const TEAM_DISPLAY_NAMES = {
  red_bull: 'Red Bull Racing',
  mercedes: 'Mercedes',
  ferrari: 'Ferrari',
  mclaren: 'McLaren',
  racing_bulls: 'Racing Bulls',
  alphatauri: 'AlphaTauri',
  alpine: 'Alpine',
  haas: 'Haas',
  audi: 'Audi',
  sauber: 'Sauber',
  alfa_romeo: 'Alfa Romeo',
  williams: 'Williams',
  aston_martin: 'Aston Martin',
  cadillac: 'Cadillac',
  renault: 'Renault',
  racing_point: 'Racing Point',
};

export function teamDisplayName(constructorId, fallbackName) {
  return TEAM_DISPLAY_NAMES[constructorId] ?? fallbackName ?? constructorId;
}


// ---------------------------------------------------------------------------
// Prerendered summary content (S5)
//
// Every prerendered shell used to ship an empty <div id="root">, so a
// crawler (or a reader with JS disabled / still loading) saw only head
// metadata. Each route now also carries a real, route-specific summary
// built from the same bundled data the SPA renders: a heading, a short
// paragraph, and a list of facts with internal links. The summary is
// injected inside #root; React's createRoot().render() replaces it when
// the app mounts, so the SPA, its animations and its routing are
// unchanged. Content is plain visible HTML (no hidden-text tricks),
// escaped like the head metadata, and styled inline to match the dark
// shell so the pre-JS paint does not flash white.
// ---------------------------------------------------------------------------

function driverStandingsByCode(standingsData) {
  return new Map((standingsData?.drivers ?? []).map((d) => [d.code.toUpperCase(), d]));
}

function constructorStandingsByShortName(standingsData) {
  return new Map((standingsData?.constructors ?? []).map((c) => [c.shortName, c]));
}

// Current-season team display name -> canonical profile id, mirroring
// normalizeTeamId in src/lib/profiles.ts for the names standings.json uses.
const TEAM_NAME_TO_ID = {
  'Red Bull Racing': 'red_bull',
  Mercedes: 'mercedes',
  Ferrari: 'ferrari',
  McLaren: 'mclaren',
  'Racing Bulls': 'racing_bulls',
  Alpine: 'alpine',
  Haas: 'haas',
  Audi: 'audi',
  Williams: 'williams',
  'Aston Martin': 'aston_martin',
  Cadillac: 'cadillac',
};

export function teamIdForDisplayName(name) {
  return (
    TEAM_NAME_TO_ID[name] ??
    String(name).trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
  );
}

function pointsLabel(points) {
  return `${points} point${points === 1 ? '' : 's'}`;
}

function winsPodiumsLabel(entry) {
  const wins = entry?.wins ?? 0;
  const podiums = entry?.podiums ?? 0;
  return `${wins} win${wins === 1 ? '' : 's'}, ${podiums} podium${podiums === 1 ? '' : 's'}`;
}

function formatLapTime(seconds) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return null;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  return `${minutes}:${rest.toFixed(3).padStart(6, '0')}`;
}

const SECTION_LINKS = [
  { label: 'Championship standings', href: '/standings' },
  { label: '2026 drivers', href: '/drivers' },
  { label: '2026 teams', href: '/teams' },
  { label: 'Grand Prix calendar', href: '/grand-prix' },
  { label: 'Live timing', href: '/live' },
];

/**
 * Static routes with summary content derived from bundled data.
 * Falls back to the plain SEO_ROUTES metadata when data is missing, so
 * renderRouteHtml stays usable (and testable) without the data files.
 */
export function buildStaticSeoRoutes({ calendarData, standingsData, fastestLapsData, teamLegendsData } = {}) {
  if (!calendarData || !standingsData) return SEO_ROUTES.map((route) => ({ ...route }));
  const season = calendarData.season;
  const races = [...calendarData.races].sort((a, b) => a.round - b.round);
  const completed = races.filter((r) => r.status === 'completed');
  const cancelled = races.filter((r) => r.status === 'cancelled');
  const drivers = [...(standingsData.drivers ?? [])].sort((a, b) => a.position - b.position);
  const constructors = [...(standingsData.constructors ?? [])].sort((a, b) => a.position - b.position);
  const champion = drivers[0];
  const constructorChampion = constructors[0];
  const seasonDone = standingsData.remainingRaces === 0;

  const driverItems = drivers.map((d) => ({
    label: `P${d.position} ${d.name} (${d.code})`,
    href: `/drivers/${d.code.toLowerCase()}`,
    detail: `${d.team} — ${pointsLabel(d.points)}, ${winsPodiumsLabel(d)}`,
  }));
  const teamItems = constructors.map((c) => ({
    label: `P${c.position} ${c.shortName}`,
    href: `/teams/${teamIdForDisplayName(c.shortName)}`,
    detail: `${pointsLabel(c.points)}, ${winsPodiumsLabel(c)}${c.drivers?.length ? ` — ${c.drivers.join(', ')}` : ''}`,
  }));
  const raceItems = races.map((r) => ({
    label: `Round ${r.round}: ${r.name}`,
    href: `/grand-prix/${r.round}`,
    detail:
      r.status === 'cancelled'
        ? `${r.circuit}, ${r.locality} — cancelled, no race held`
        : `${r.circuit}, ${r.locality}, ${r.country} — ${r.date}${r.winner ? ` — winner: ${r.winner}` : ''}`,
  }));

  const summaries = {
    '/': {
      heading: `F1 Dashboard — ${season} Formula 1 season`,
      paragraphs: [
        seasonDone && champion && constructorChampion
          ? `The ${season} Formula 1 season is complete after ${completed.length} held races (${cancelled.length} scheduled rounds cancelled). ${champion.name} (${champion.team}) won the Drivers' Championship with ${pointsLabel(champion.points)} and ${winsPodiumsLabel(champion)}; ${constructorChampion.shortName} won the Constructors' Championship with ${pointsLabel(constructorChampion.points)}.`
          : `Follow the ${season} Formula 1 season: championship standings, Grand Prix calendar and results, driver and team profiles, circuit maps, fastest laps, tyre strategy and live timing.`,
        `Browse all ${drivers.length} drivers and ${constructors.length} teams, or open a section below.`,
      ],
      items: [...SECTION_LINKS, ...driverItems.slice(0, 3), ...teamItems.slice(0, 3)],
    },
    '/grand-prix': {
      heading: `${season} Formula 1 calendar and race results`,
      paragraphs: [
        `${races.length} scheduled rounds, ${completed.length} held races and ${cancelled.length} cancelled rounds in the ${season} season. Open a race weekend hub for its schedule, circuit, weather and classification.`,
      ],
      items: raceItems,
    },
    '/standings': {
      heading: `${season} Formula 1 championship standings`,
      paragraphs: [
        champion
          ? `${champion.name} (${champion.team}) leads the Drivers' Championship with ${pointsLabel(champion.points)}; ${constructorChampion?.shortName ?? ''} leads the Constructors' Championship with ${pointsLabel(constructorChampion?.points ?? 0)}. Full points progression, teammate battles and head-to-head comparisons are in the interactive standings.`
          : `${season} driver and constructor championship standings.`,
      ],
      items: [...driverItems, ...teamItems],
    },
    '/drivers': {
      heading: `${season} Formula 1 drivers`,
      paragraphs: [
        `All ${drivers.length} drivers in the ${season} championship, in championship order, with team, points, wins and podiums. Each name links to that driver's profile.`,
      ],
      items: driverItems,
    },
    '/teams': {
      heading: `${season} Formula 1 teams`,
      paragraphs: [
        `All ${constructors.length} constructors in the ${season} championship, in championship order, with line-ups, points, wins and podiums. Each name links to that team's profile.`,
      ],
      items: [
        { label: 'Team Legends Archive (all 11 constructors)', href: '/teams/legends' },
        ...teamItems,
      ],
    },
    '/teams/legends': {
      heading: 'Formula 1 Team Legends Archive',
      paragraphs: [
        `The defining driver for each of the ${Array.isArray(teamLegendsData) ? teamLegendsData.length : 11} Formula 1 constructors, with verified team-era statistics, explicit lineage notes for rebranded teams (Renault era for Alpine, AlphaTauri era for Racing Bulls, BMW Sauber era for Audi), and an honest first-season entry for Cadillac.`,
      ],
      items: (Array.isArray(teamLegendsData) ? teamLegendsData : []).map((entry) => {
        const name = entry.legend ?? `No legend yet (founding drivers: ${(entry.foundingDrivers ?? []).join(', ')})`;
        const era = entry.eraLabel ? ` [${entry.eraLabel}]` : '';
        const stats = (entry.stats ?? []).map((s) => `${s.label}: ${s.value}`).join(', ');
        return {
          label: `${entry.team}${era}: ${name} (${entry.years})`,
          href: `/teams/${entry.teamId}`,
          detail: [stats, entry.rationale].filter(Boolean).join(' — '),
        };
      }),
    },
    '/track-map': {
      heading: 'Formula 1 circuit maps and track guide',
      paragraphs: [
        `Interactive layouts, DRS zones, track lengths and lap records for the ${season} circuits, from ${races[0]?.circuit ?? ''} to ${races[races.length - 1]?.circuit ?? ''}.`,
      ],
      items: races.map((r) => ({
        label: r.circuit,
        href: `/grand-prix/${r.round}`,
        detail: `${r.name} — ${r.locality}, ${r.country}`,
      })),
    },
    '/tyres': {
      heading: `${season} F1 tyre strategy and stint analysis`,
      paragraphs: [
        `Compound choices, pit stop windows and stint lengths across the ${completed.length} held ${season} Grand Prix weekends.`,
      ],
      items: completed.map((r) => ({
        label: r.name,
        href: `/grand-prix/${r.round}`,
        detail: r.winner ? `Winner: ${r.winner}` : r.date,
      })),
    },
    '/fastest-laps': {
      heading: `${season} F1 fastest laps and speed records`,
      paragraphs: [
        `Verified fastest race lap for each held ${season} Grand Prix, with lap number and constructor.`,
      ],
      items: (fastestLapsData?.races ?? []).map((fl) => ({
        label: `${fl.grand_prix}: ${fl.driver_code}`,
        href: `/drivers/${String(fl.driver_code).toLowerCase()}`,
        detail: `${formatLapTime(fl.lap_time) ?? ''} on lap ${fl.lap_number} (${fl.team})`.trim(),
      })),
    },
    '/telemetry': {
      heading: `${season} F1 lap telemetry and corner comparison`,
      paragraphs: [
        `Lap traces, sector splits and corner-speed telemetry for the ${season} season, powered by OpenF1 session data.`,
      ],
      items: SECTION_LINKS,
    },
    '/live': {
      heading: 'Formula 1 live timing, sectors and race control',
      paragraphs: [
        seasonDone
          ? `Live timing tower with gaps, sector times, tyre stints, track status, weather and race control messages during every session. The ${season} season concluded at the ${standingsData.asOfRace ?? 'final round'}; session replay remains available for finished races.`
          : 'Live timing tower with gaps, sector times, tyre stints, track status, weather and race control messages during every session.',
      ],
      items: [
        { label: 'Session replay', href: '/replay' },
        ...SECTION_LINKS,
      ],
    },
    '/pit-stops': {
      heading: 'Formula 1 pit stop analysis and fastest stops',
      paragraphs: [
        `Pit lane transit times, fastest stops, team pit crew pace and time lost in the pits across the ${completed.length} held ${season} races and the 2021-2025 archive.`,
      ],
      items: completed.map((r) => ({
        label: r.name,
        href: `/grand-prix/${r.round}`,
        detail: r.date,
      })),
    },
    '/replay': {
      heading: 'Formula 1 session replay and timing tower',
      paragraphs: [
        `Replay finished ${season} races and sessions like live, with an updating timing tower, gaps, tyres, race control messages and adjustable playback speed.`,
      ],
      items: completed.map((r) => ({
        label: r.name,
        href: `/grand-prix/${r.round}`,
        detail: r.winner ? `Winner: ${r.winner}` : r.date,
      })),
    },
    '/settings': {
      heading: 'Dashboard settings',
      paragraphs: ['Configure motion preferences, cached season bundles, and live data synchronization for F1 Dashboard.'],
      items: SECTION_LINKS,
    },
  };

  return SEO_ROUTES.map((route) => ({ ...route, summary: summaries[route.path] }));
}

/**
 * Dynamic profile/hub routes derived from the bundled current-season data
 * (public/data/drivers.json, constructors.json, calendar.json). Without a
 * static shell per route, Vercel's rewrite serves the homepage HTML — with
 * the homepage title/canonical — for every /drivers/:id, /teams/:id and
 * /grand-prix/:round URL, so Google treats them as homepage duplicates.
 * Title/description templates mirror src/lib/seo.ts; tests pin both sides.
 */
export function buildDynamicSeoRoutes({ driversData, constructorsData, calendarData, standingsData }) {
  const season = calendarData.season;
  const routes = [];
  const driverStandings = driverStandingsByCode(standingsData);
  const constructorStandings = constructorStandingsByShortName(standingsData);
  const codeByDriverName = new Map(
    (standingsData?.drivers ?? []).map((d) => [d.name, d.code]),
  );

  for (const driver of driversData.MRData.DriverTable.Drivers) {
    const name = `${driver.givenName} ${driver.familyName}`;
    const standing = driverStandings.get(driver.code.toUpperCase());
    routes.push({
      path: `/drivers/${driver.code.toLowerCase()}`,
      title: `${name} (${season}) Driver Profile | F1 Dashboard`,
      description: `Season stats, 2021\u20132026 dashboard career totals, points progression, and recent race results for ${name} (${driver.code}) in Formula 1.`,
      changefreq: 'weekly',
      priority: '0.7',
      summary: {
        heading: `${name} — ${season} driver profile`,
        paragraphs: [
          standing
            ? `${name} (${driver.code}, #${driver.permanentNumber}, ${driver.nationality}) races for ${standing.team} in ${season} and finished P${standing.position} in the championship with ${pointsLabel(standing.points)}, ${winsPodiumsLabel(standing)}.`
            : `${name} (${driver.code}, #${driver.permanentNumber}, ${driver.nationality}) — ${season} Formula 1 driver profile with season stats and recent race results.`,
        ],
        items: [
          ...(standing
            ? [{ label: `${standing.team} team profile`, href: `/teams/${teamIdForDisplayName(standing.team)}` }]
            : []),
          { label: `All ${season} drivers`, href: '/drivers' },
          { label: 'Championship standings', href: '/standings' },
          { label: 'Grand Prix calendar', href: '/grand-prix' },
        ],
      },
    });
  }

  for (const constructor of constructorsData.MRData.ConstructorTable.Constructors) {
    const name = teamDisplayName(constructor.constructorId, constructor.name);
    const standing = constructorStandings.get(name);
    routes.push({
      path: `/teams/${constructor.constructorId}`,
      title: `${name} (${season}) Team Profile | F1 Dashboard`,
      description: `Line-up, season stats, 2021\u20132026 dashboard history, and recent race results for ${name} in Formula 1.`,
      changefreq: 'weekly',
      priority: '0.7',
      summary: {
        heading: `${name} — ${season} team profile`,
        paragraphs: [
          standing
            ? `${constructor.name} (${constructor.nationality}) finished P${standing.position} in the ${season} Constructors' Championship with ${pointsLabel(standing.points)}, ${winsPodiumsLabel(standing)}${standing.carName ? `, racing the ${standing.carName}` : ''}. Line-up: ${(standing.drivers ?? []).join(', ')}.`
            : `${constructor.name} (${constructor.nationality}) — ${season} Formula 1 team profile with line-up, season stats and recent race results.`,
        ],
        items: [
          ...(standing?.drivers ?? []).map((driverName) => {
            const code = codeByDriverName.get(driverName);
            return code
              ? { label: `${driverName} driver profile`, href: `/drivers/${code.toLowerCase()}` }
              : { label: driverName };
          }),
          { label: `All ${season} teams`, href: '/teams' },
          { label: "Constructors' standings", href: '/standings?tab=constructors' },
          { label: 'Grand Prix calendar', href: '/grand-prix' },
        ],
      },
    });
  }

  const races = [...calendarData.races].sort((a, b) => a.round - b.round);
  const cancelled = races.filter((r) => r.status === 'cancelled');
  const heldTotal = races.length - cancelled.length;
  let heldSoFar = 0;
  for (const race of races) {
    const isCancelled = race.status === 'cancelled';
    if (!isCancelled) heldSoFar += 1;
    const held = isCancelled ? null : heldSoFar;
    let description;
    if (isCancelled) {
      description = `The ${season} ${race.name} was scheduled as Round ${race.round} of the Formula 1 season but was cancelled, so no race was held.`;
    } else if (held !== race.round) {
      description = `Session schedule, weather forecast, circuit details, and weekend results for the ${season} ${race.name} \u2014 scheduled Round ${race.round} (held race ${held} of ${heldTotal}; ${cancelled.length} rounds cancelled).`;
    } else {
      description = `Session schedule, weather forecast, circuit details, and weekend results for the ${season} ${race.name} \u2014 Round ${race.round} of the Formula 1 season.`;
    }
    routes.push({
      path: `/grand-prix/${race.round}`,
      title: `${race.name} \u2014 Round ${race.round} (${season}) Race Weekend Hub | F1 Dashboard`,
      description,
      changefreq: 'weekly',
      priority: '0.7',
      summary: {
        heading: `${race.name} — Round ${race.round} (${season})`,
        paragraphs: [
          isCancelled
            ? `The ${season} ${race.name} at ${race.circuit}, ${race.locality}, ${race.country} was scheduled for ${race.date} as Round ${race.round} but was cancelled, so no race was held.`
            : `${race.name} at ${race.circuit}, ${race.locality}, ${race.country} on ${race.date} (scheduled Round ${race.round}${held !== race.round ? `, held race ${held} of ${heldTotal}` : ''}).${race.winner ? ` Winner: ${race.winner}.` : ''}${race.podium?.length ? ` Podium: ${race.podium.join(', ')}.` : ''}`,
        ],
        items: [
          { label: `${season} Grand Prix calendar`, href: '/grand-prix' },
          { label: 'Championship standings', href: '/standings' },
          { label: `All ${season} drivers`, href: '/drivers' },
          { label: `All ${season} teams`, href: '/teams' },
        ],
      },
    });
  }

  return routes;
}

const SITEMAP_DEFAULTS = {
  '/': { changefreq: 'weekly', priority: '1.0' },
  '/standings': { changefreq: 'weekly', priority: '0.9' },
  '/grand-prix': { changefreq: 'weekly', priority: '0.9' },
  '/live': { changefreq: 'daily', priority: '0.9' },
  '/drivers': { changefreq: 'weekly', priority: '0.9' },
  '/teams': { changefreq: 'weekly', priority: '0.9' },
  '/teams/legends': { changefreq: 'monthly', priority: '0.8' },
};

/** Sitemap for every indexable route (static + dynamic); /settings stays out. */
export function buildSitemapXml(routes) {
  const entries = routes
    .filter((route) => route.indexable !== false)
    .map((route) => {
      const defaults = SITEMAP_DEFAULTS[route.path] ?? { changefreq: 'weekly', priority: '0.8' };
      const loc = new URL(route.path, SITE_URL).toString();
      return [
        '  <url>',
        `    <loc>${loc}</loc>`,
        `    <changefreq>${route.changefreq ?? defaults.changefreq}</changefreq>`,
        `    <priority>${route.priority ?? defaults.priority}</priority>`,
        '  </url>',
      ].join('\n');
    });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>\n`;
}

function escapeHtml(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function replaceOrInsert(html, matcher, replacement) {
  if (matcher.test(html)) return html.replace(matcher, replacement);
  return html.replace('</head>', `  ${replacement}\n  </head>`);
}

function setMeta(html, attribute, key, content) {
  const matcher = new RegExp(
    `<meta\\b(?=[^>]*\\b${attribute}\\s*=\\s*["']${escapeRegExp(key)}["'])[^>]*>`,
    'i',
  );
  return replaceOrInsert(html, matcher, `<meta ${attribute}="${escapeHtml(key)}" content="${escapeHtml(content)}" />`);
}

function setCanonical(html, canonicalUrl) {
  const matcher = /<link\b(?=[^>]*\brel\s*=\s*["']canonical["'])[^>]*>/i;
  return replaceOrInsert(html, matcher, `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`);
}

function removeTag(html, matcher) {
  return html.replace(matcher, '');
}


export function renderSummaryHtml(summary) {
  if (!summary?.heading) return '';
  const paragraphs = (summary.paragraphs ?? [])
    .map((text) => `      <p style="margin:0 0 12px;line-height:1.6;color:#d1d5db">${escapeHtml(text)}</p>`)
    .join('\n');
  const items = (summary.items ?? [])
    .map((item) => {
      const label = item.href
        ? `<a href="${escapeHtml(item.href)}" style="color:#fca5a5;text-decoration:underline;text-underline-offset:3px">${escapeHtml(item.label)}</a>`
        : escapeHtml(item.label);
      const detail = item.detail ? ` — ${escapeHtml(item.detail)}` : '';
      return `        <li style="margin:0 0 6px;line-height:1.5;color:#d1d5db">${label}${detail}</li>`;
    })
    .join('\n');
  return [
    '    <main data-prerender-summary style="max-width:880px;margin:0 auto;padding:32px 20px;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#f9fafb">',
    `      <h1 style="margin:0 0 14px;font-size:30px;line-height:1.2">${escapeHtml(summary.heading)}</h1>`,
    paragraphs,
    items ? `      <ul style="margin:0;padding-left:20px">\n${items}\n      </ul>` : '',
    '    </main>',
  ]
    .filter(Boolean)
    .join('\n');
}

export function renderRouteHtml(template, route) {
  const canonicalUrl = new URL(route.path, SITE_URL).toString();
  const robots = route.indexable === false ? 'noindex, nofollow' : 'index, follow';
  let html = template.replace(/<title>[^<]*<\/title>/i, `<title>${escapeHtml(route.title)}</title>`);

  if (route.omitCanonical) {
    html = removeTag(html, /<link\b(?=[^>]*\brel\s*=\s*["']canonical["'])[^>]*>\s*/i);
    html = removeTag(html, /<meta\b(?=[^>]*\bproperty\s*=\s*["']og:url["'])[^>]*>\s*/i);
  } else {
    html = setCanonical(html, canonicalUrl);
    html = setMeta(html, 'property', 'og:url', canonicalUrl);
  }
  html = setMeta(html, 'name', 'robots', robots);
  html = setMeta(html, 'name', 'description', route.description);
  html = setMeta(html, 'property', 'og:title', route.title);
  html = setMeta(html, 'property', 'og:description', route.description);
  html = setMeta(html, 'name', 'twitter:title', route.title);
  html = setMeta(html, 'name', 'twitter:description', route.description);
  if (!route.omitCanonical) {
    // Point the WebApplication JSON-LD at this route, not always the homepage.
    html = html.replace(
      /("url"\s*:\s*")https:\/\/f1-dashboard-taupe\.vercel\.app\/?(")/,
      `$1${canonicalUrl}$2`,
    );
  }
  // Real summary content inside #root (see buildStaticSeoRoutes note):
  // visible before JS runs, replaced by React on mount. Only the empty
  // shell root is replaced; a template without one is left untouched.
  const summaryHtml = renderSummaryHtml(route.summary);
  if (summaryHtml) {
    html = html.replace(/<div id="root">\s*<\/div>/, `<div id="root">\n${summaryHtml}\n  </div>`);
  }
  return html;
}

// Flat files (dist/standings.html, dist/drivers/ver.html, ...) so Vercel's
// cleanUrls serves each route at its extensionless canonical URL
// (/standings, /drivers/ver) and 308-redirects the .html and trailing-slash
// forms to it. The filesystem takes precedence over rewrites on Vercel, so
// these files win; the dynamic rewrites in vercel.json remain only as the
// SPA fallback for ids/seasons without a prerendered shell (valid
// historical profiles/hubs), and unknown non-dynamic paths still return
// the real 404.html. Unknown dynamic ids therefore still get HTTP 200
// with the SPA shell (a documented static-hosting limitation); the app
// renders its not-found state and SeoManager marks those URLs
// noindex with no canonical — see KNOWN_DRIVER_NAMES in src/lib/seo.ts.
export function routeOutputFile(route) {
  return route.path === '/' ? 'index.html' : `${route.path.slice(1)}.html`;
}

async function main() {
  const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
  const distDirectory = path.resolve(scriptDirectory, '../dist');
  const dataDirectory = path.resolve(scriptDirectory, '../public/data');
  const template = await readFile(path.join(distDirectory, 'index.html'), 'utf8');

  const [driversData, constructorsData, calendarData, standingsData, fastestLapsData, teamLegendsData] =
    await Promise.all(
      ['drivers.json', 'constructors.json', 'calendar.json', 'standings.json', 'fastest_laps_2026.json', 'team-legends.json'].map(
        async (file) => JSON.parse(await readFile(path.join(dataDirectory, file), 'utf8')),
      ),
    );
  const data = { driversData, constructorsData, calendarData, standingsData, fastestLapsData, teamLegendsData };
  const staticRoutes = buildStaticSeoRoutes(data);
  const dynamicRoutes = buildDynamicSeoRoutes(data);
  const allRoutes = [...staticRoutes, ...dynamicRoutes];

  for (const route of allRoutes) {
    const outputFile = path.join(distDirectory, routeOutputFile(route));
    await mkdir(path.dirname(outputFile), { recursive: true });
    await writeFile(outputFile, renderRouteHtml(template, route));
  }
  await writeFile(
    path.join(distDirectory, '404.html'),
    renderRouteHtml(template, NOT_FOUND_ROUTE),
  );
  // Regenerate the sitemap from the same route list so profile/hub URLs
  // can never drift from the prerendered shells.
  await writeFile(path.join(distDirectory, 'sitemap.xml'), buildSitemapXml(allRoutes));
  console.log(
    `Generated route-specific SEO HTML for ${staticRoutes.length} static + ${dynamicRoutes.length} dynamic routes plus 404.html and sitemap.xml.`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error('Failed to generate route-specific SEO HTML:', error);
    process.exitCode = 1;
  });
}
