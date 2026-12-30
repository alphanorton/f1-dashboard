import { describe, expect, it } from 'vitest';
import {
  MOBILE_PRIMARY_ITEMS,
  MORE_GROUPS,
  MORE_HREFS,
  NAV_DESTINATIONS,
  SIDEBAR_SECTIONS,
  resolvePageMeta,
} from './navigation';

describe('shared navigation config', () => {
  it('has 13 unique destinations with unique labels', () => {
    expect(NAV_DESTINATIONS).toHaveLength(13);
    expect(new Set(NAV_DESTINATIONS.map((d) => d.href)).size).toBe(13);
    expect(new Set(NAV_DESTINATIONS.map((d) => d.label)).size).toBe(13);
  });

  it('keeps sidebar destinations and order unchanged', () => {
    expect(SIDEBAR_SECTIONS.map((s) => s.label)).toEqual(['Season', 'Analysis', 'Reference']);
    expect(SIDEBAR_SECTIONS.flatMap((s) => s.items.map((i) => i.href))).toEqual([
      '/',
      '/grand-prix',
      '/standings',
      '/live',
      '/replay',
      '/telemetry',
      '/tyres',
      '/pit-stops',
      '/fastest-laps',
      '/drivers',
      '/teams',
      '/track-map',
    ]);
  });

  it('keeps mobile primary tabs and More destinations unchanged', () => {
    expect(MOBILE_PRIMARY_ITEMS.map((i) => i.href)).toEqual(['/', '/grand-prix', '/standings', '/tyres']);
    expect(MOBILE_PRIMARY_ITEMS.map((i) => i.shortLabel ?? i.label)).toEqual([
      'Home',
      'Races',
      'Standings',
      'Tyres',
    ]);
    expect(MORE_GROUPS.map((g) => g.label)).toEqual(['Live & replay', 'Analysis', 'Explore']);
    expect(MORE_HREFS).toEqual([
      '/live',
      '/replay',
      '/pit-stops',
      '/fastest-laps',
      '/telemetry',
      '/drivers',
      '/teams',
      '/track-map',
      '/settings',
    ]);
  });

  it('resolves header labels for indexes, legends, profiles and the hub', () => {
    expect(resolvePageMeta('/drivers').label).toBe('Drivers');
    expect(resolvePageMeta('/teams').label).toBe('Teams');
    expect(resolvePageMeta('/teams/legends').label).toBe('Team Legends');
    expect(resolvePageMeta('/drivers/ver').label).toBe('Driver Profile');
    expect(resolvePageMeta('/teams/red-bull').label).toBe('Team Profile');
    expect(resolvePageMeta('/grand-prix/16').label).toBe('Race Weekend Hub');
    expect(resolvePageMeta('/').label).toBe('Dashboard');
    expect(resolvePageMeta('/standings').label).toBe('Standings');
    expect(resolvePageMeta('/telemetry').label).toBe('Telemetry');
  });

  it('uses one label per destination across sidebar, mobile and More', () => {
    const seen = new Map<string, string>();
    for (const item of [
      ...SIDEBAR_SECTIONS.flatMap((s) => s.items),
      ...MOBILE_PRIMARY_ITEMS,
      ...MORE_GROUPS.flatMap((g) => g.items),
    ]) {
      if (seen.has(item.href)) expect(seen.get(item.href)).toBe(item.label);
      seen.set(item.href, item.label);
    }
  });
});
