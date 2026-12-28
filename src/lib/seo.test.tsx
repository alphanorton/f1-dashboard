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
});
