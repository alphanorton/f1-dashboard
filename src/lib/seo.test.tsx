// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { readFileSync } from 'node:fs';
import {
  CURRENT_SEASON_CANCELLED_ROUNDS,
  CURRENT_SEASON_DRIVER_NAMES,
  CURRENT_SEASON_HELD_RACE_TOTAL,
  CURRENT_SEASON_RACE_NAMES,
  KNOWN_DRIVER_NAMES,
  KNOWN_TEAM_IDS,
  resolveKnownDriverCode,
  SEASON_ROUND_COUNTS,
  SeoManager,
} from './seo';

describe('SeoManager', () => {
  it('updates title, description, and canonical link for known routes and driver comparison', () => {
    document.head.innerHTML = `
      <title>Default</title>
      <meta name="description" content="Default" />
      <meta property="og:title" content="" />
      <meta property="og:description" content="" />
      <meta property="og:url" content="" />
      <meta name="twitter:title" content="" />
      <meta name="twitter:description" content="" />
      <meta name="robots" content="index, follow" />
      <link rel="canonical" href="https://example.com/" />
    `;

    render(
      <MemoryRouter initialEntries={['/standings?tab=comparison&d1=ver&d2=nor']}>
        <SeoManager />
      </MemoryRouter>,
    );

    expect(document.title).toContain('VER vs NOR');
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('index, follow');
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toContain('d1=VER&d2=NOR');
  });

  it('sets noindex, nofollow for unknown routes', () => {
    document.head.innerHTML = `
      <title>Default</title>
      <meta name="robots" content="index, follow" />
      <meta property="og:url" content="https://f1-dashboard-taupe.vercel.app/" />
      <link rel="canonical" href="https://f1-dashboard-taupe.vercel.app/" />
    `;

    render(
      <MemoryRouter initialEntries={['/does-not-exist']}>
        <SeoManager />
      </MemoryRouter>,
    );

    expect(document.title).toContain('Page Not Found');
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, nofollow');
    expect(document.querySelector('link[rel="canonical"]')).toBeNull();
    expect(document.querySelector('meta[property="og:url"]')).toBeNull();
  });

  it('keeps /settings noindex, nofollow after JS runs', () => {
    document.head.innerHTML = `
      <title>Default</title>
      <meta name="robots" content="noindex, nofollow" />
      <link rel="canonical" href="https://f1-dashboard-taupe.vercel.app/settings" />
    `;

    render(
      <MemoryRouter initialEntries={['/settings']}>
        <SeoManager />
      </MemoryRouter>,
    );

    expect(document.title).toContain('Dashboard Settings');
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, nofollow');
  });

  it('sets indexable SEO metadata for driver and team profile routes', () => {
    document.head.innerHTML = `
      <title>Default</title>
      <meta name="robots" content="noindex, nofollow" />
    `;

    const { unmount } = render(
      <MemoryRouter initialEntries={['/drivers/ver?season=2024']}>
        <SeoManager />
      </MemoryRouter>,
    );

    expect(document.title).toBe('Max Verstappen (2024) Driver Profile | F1 Dashboard');
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('index, follow');
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toContain('/drivers/ver?season=2024');
    unmount();

    render(
      <MemoryRouter initialEntries={['/teams/red_bull']}>
        <SeoManager />
      </MemoryRouter>,
    );

    expect(document.title).toContain('Red Bull Racing (2026) Team Profile');
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('index, follow');
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toContain('/teams/red_bull');
  });

  it('matches prerendered titles for race weekend hubs, incl. cancelled rounds', () => {
    document.head.innerHTML = '<title>Default</title><meta name="robots" content="noindex, nofollow" />';
    const { unmount } = render(
      <MemoryRouter initialEntries={['/grand-prix/25']}>
        <SeoManager />
      </MemoryRouter>,
    );
    expect(document.title).toBe('Abu Dhabi Grand Prix \u2014 Round 25 (2026) Race Weekend Hub | F1 Dashboard');
    expect(document.querySelector('meta[name="description"]')?.getAttribute('content')).toContain(
      'scheduled Round 25 (held race 23 of 23; 2 rounds cancelled)',
    );
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toContain('/grand-prix/25');
    unmount();

    render(
      <MemoryRouter initialEntries={['/grand-prix/4']}>
        <SeoManager />
      </MemoryRouter>,
    );
    expect(document.title).toBe('Bahrain Grand Prix \u2014 Round 4 (2026) Race Weekend Hub | F1 Dashboard');
    expect(document.querySelector('meta[name="description"]')?.getAttribute('content')).toContain(
      'was cancelled, so no race was held',
    );
  });

  it('current-season SEO name maps match the bundled public data', () => {
    const read = (file: string) => JSON.parse(readFileSync(`public/data/${file}`, 'utf8'));
    const drivers = read('drivers.json').MRData.DriverTable.Drivers;
    for (const d of drivers) {
      expect(CURRENT_SEASON_DRIVER_NAMES[d.code]).toBe(`${d.givenName} ${d.familyName}`);
    }
    expect(Object.keys(CURRENT_SEASON_DRIVER_NAMES)).toHaveLength(drivers.length);

    const calendar = read('calendar.json');
    for (const race of calendar.races) {
      expect(CURRENT_SEASON_RACE_NAMES[race.round]).toBe(race.name);
    }
    expect(Object.keys(CURRENT_SEASON_RACE_NAMES)).toHaveLength(calendar.races.length);
    expect([...CURRENT_SEASON_CANCELLED_ROUNDS]).toEqual(
      calendar.races.filter((r: { status: string }) => r.status === 'cancelled').map((r: { round: number }) => r.round),
    );
    expect(CURRENT_SEASON_HELD_RACE_TOTAL).toBe(calendar.races.length - CURRENT_SEASON_CANCELLED_ROUNDS.length);
  });

  it('sets indexable SEO metadata for /pit-stops', () => {
    document.head.innerHTML = `
      <title>Default</title>
      <meta name="robots" content="noindex, nofollow" />
    `;

    render(
      <MemoryRouter initialEntries={['/pit-stops?season=2025']}>
        <SeoManager />
      </MemoryRouter>,
    );

    expect(document.title).toContain('2025 F1 Pit-Stop Analysis');
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('index, follow');
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toContain('/pit-stops?season=2025');
  });

  it('sets indexable SEO metadata for /replay', () => {
    document.head.innerHTML = `
      <title>Default</title>
      <meta name="robots" content="noindex, nofollow" />
    `;

    render(
      <MemoryRouter initialEntries={['/replay?season=2024']}>
        <SeoManager />
      </MemoryRouter>,
    );

    expect(document.title).toContain('2024 F1 Session Replay');
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('index, follow');
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toContain('/replay?season=2024');
  });
  it('sets indexable SEO metadata for /drivers and /teams index pages', () => {
    document.head.innerHTML = '<title>Default</title><meta name="robots" content="noindex, nofollow" />';
    const { unmount } = render(
      <MemoryRouter initialEntries={['/drivers']}>
        <SeoManager />
      </MemoryRouter>,
    );
    expect(document.title).toBe('2026 Formula 1 Drivers | F1 Dashboard');
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('index, follow');
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toContain('/drivers');
    unmount();

    // Index pages are current-season only: ?season= must not mint a
    // duplicate canonical or a historical title for the 2026 listing.
    render(
      <MemoryRouter initialEntries={['/teams?season=2024']}>
        <SeoManager />
      </MemoryRouter>,
    );
    expect(document.title).toBe('2026 Formula 1 Teams | F1 Dashboard');
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('index, follow');
    const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? '';
    expect(canonical).toContain('/teams');
    expect(canonical).not.toContain('season=');
  });

  it('sets indexable SEO metadata and clean canonical for /teams/legends', () => {
    document.head.innerHTML = '<title>Default</title><meta name="robots" content="noindex, nofollow" />';
    render(
      <MemoryRouter initialEntries={['/teams/legends?season=2024']}>
        <SeoManager />
      </MemoryRouter>,
    );
    expect(document.title).toBe('Formula 1 Team Legends Archive | F1 Dashboard');
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('index, follow');
    const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? '';
    expect(canonical).toContain('/teams/legends');
    expect(canonical).not.toContain('season=');
  });

  it('marks unknown dynamic ids as noindex soft-404s with no canonical', () => {
    for (const path of ['/drivers/xxx', '/drivers/not_a_driver', '/teams/not_a_team', '/teams/renault', '/grand-prix/999', '/grand-prix/0', '/grand-prix/26']) {
      document.head.innerHTML = `
        <title>Default</title>
        <meta name="robots" content="index, follow" />
        <meta property="og:url" content="https://f1-dashboard-taupe.vercel.app/" />
        <link rel="canonical" href="https://f1-dashboard-taupe.vercel.app/" />
      `;
      const { unmount } = render(
        <MemoryRouter initialEntries={[path]}>
          <SeoManager />
        </MemoryRouter>,
      );
      expect(document.title, path).toContain('Page Not Found');
      expect(document.querySelector('meta[name="robots"]')?.getAttribute('content'), path).toBe('noindex, nofollow');
      expect(document.querySelector('link[rel="canonical"]'), path).toBeNull();
      expect(document.querySelector('meta[property="og:url"]'), path).toBeNull();
      unmount();
    }
  });

  it('keeps valid historical ids indexable (drivers, surname slugs, teams, rounds)', () => {
    const cases: Array<[string, string]> = [
      ['/drivers/ric?season=2023', 'Daniel Ricciardo (2023) Driver Profile'],
      ['/drivers/ricciardo?season=2023', 'Daniel Ricciardo (2023) Driver Profile'],
      ['/drivers/vet?season=2022', 'Sebastian Vettel (2022) Driver Profile'],
      ['/drivers/VER', 'Max Verstappen'],
      ['/teams/alphatauri?season=2023', 'AlphaTauri (2023) Team Profile'],
      ['/teams/alfa_romeo?season=2023', 'Alfa Romeo (2023) Team Profile'],
      ['/teams/sauber?season=2025', 'Sauber (2025) Team Profile'],
      ['/grand-prix/24?season=2024', 'Round 24'],
    ];
    for (const [path, titlePart] of cases) {
      document.head.innerHTML = '<title>Default</title><meta name="robots" content="noindex, nofollow" />';
      const { unmount } = render(
        <MemoryRouter initialEntries={[path]}>
          <SeoManager />
        </MemoryRouter>,
      );
      expect(document.title, path).toContain(titlePart);
      expect(document.querySelector('meta[name="robots"]')?.getAttribute('content'), path).toBe('index, follow');
      expect(document.querySelector('link[rel="canonical"]'), path).not.toBeNull();
      unmount();
    }

    // Round 25 exists in 2026 but not in the 24-round 2024 season.
    document.head.innerHTML = '<title>Default</title><meta name="robots" content="index, follow" />';
    render(
      <MemoryRouter initialEntries={['/grand-prix/25?season=2024']}>
        <SeoManager />
      </MemoryRouter>,
    );
    expect(document.title).toContain('Page Not Found');
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, nofollow');
  });

  it('known-id registries match the bundled 2021-2026 season snapshots', () => {
    const shortNameToId: Record<string, string> = {
      Mercedes: 'mercedes',
      'Red Bull Racing': 'red_bull',
      Ferrari: 'ferrari',
      McLaren: 'mclaren',
      Alpine: 'alpine',
      AlphaTauri: 'alphatauri',
      'Aston Martin': 'aston_martin',
      Williams: 'williams',
      'Alfa Romeo': 'alfa_romeo',
      Haas: 'haas',
      'Racing Bulls': 'racing_bulls',
      Sauber: 'sauber',
    };
    const seenDrivers = new Set<string>();
    const seenTeams = new Set<string>();
    for (const season of [2021, 2022, 2023, 2024, 2025]) {
      const bundle = JSON.parse(readFileSync(`public/data/seasons/${season}.json`, 'utf8'));
      for (const d of bundle.standings.drivers) {
        seenDrivers.add(d.code);
        // 2025 snapshot lists ANT by his full name; the dashboard's
        // canonical display name (and 2026 data) is "Kimi Antonelli".
        const expectedName = d.code === 'ANT' ? 'Kimi Antonelli' : d.name;
        expect(KNOWN_DRIVER_NAMES[d.code], `${season} ${d.code}`).toBe(expectedName);
      }
      for (const race of Object.values(bundle.results.races) as Array<{ results: Array<{ code: string; driver: string }> }>) {
        for (const row of race.results) {
          seenDrivers.add(row.code);
          expect(KNOWN_DRIVER_NAMES[row.code], `${season} result ${row.code}`).toBeDefined();
        }
      }
      for (const c of bundle.standings.constructors) {
        const id = shortNameToId[c.shortName];
        expect(id, `${season} constructor ${c.shortName}`).toBeDefined();
        seenTeams.add(id);
        expect(KNOWN_TEAM_IDS).toContain(id);
      }
      expect(SEASON_ROUND_COUNTS[season]).toBe(
        Math.max(...bundle.calendar.races.map((r: { round: number }) => r.round)),
      );
    }
    const currentDrivers = JSON.parse(readFileSync('public/data/drivers.json', 'utf8'))
      .MRData.DriverTable.Drivers;
    for (const d of currentDrivers) seenDrivers.add(d.code);
    expect(new Set(Object.keys(KNOWN_DRIVER_NAMES))).toEqual(seenDrivers);

    const currentConstructors = JSON.parse(readFileSync('public/data/constructors.json', 'utf8'))
      .MRData.ConstructorTable.Constructors;
    for (const c of currentConstructors) seenTeams.add(c.constructorId);
    expect(new Set(KNOWN_TEAM_IDS)).toEqual(seenTeams);

    const calendar = JSON.parse(readFileSync('public/data/calendar.json', 'utf8'));
    expect(SEASON_ROUND_COUNTS[2026]).toBe(Math.max(...calendar.races.map((r: { round: number }) => r.round)));

    expect(resolveKnownDriverCode('ver')).toBe('VER');
    expect(resolveKnownDriverCode('Verstappen')).toBe('VER');
    expect(resolveKnownDriverCode('max_verstappen')).toBe('VER');
    expect(resolveKnownDriverCode('raikkonen')).toBe('RAI');
    expect(resolveKnownDriverCode('xxx')).toBeNull();
    expect(resolveKnownDriverCode('')).toBeNull();
  });

});
