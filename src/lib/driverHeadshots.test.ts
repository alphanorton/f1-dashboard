import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  driverHeadshots,
  headshotCredits,
  headshotForSeason,
  headshotUrlsFor,
} from './driverHeadshots';

const entries = Object.entries(driverHeadshots).flatMap(([code, bySeason]) =>
  Object.entries(bySeason).map(([season, headshot]) => ({
    code,
    season: Number(season),
    headshot: headshot!,
  })),
);

describe('per-season driver headshots', () => {
  it('bundles a small WebP for every manifest entry, and no orphans', () => {
    expect(entries.length).toBeGreaterThanOrEqual(35);
    for (const { season, code, headshot } of entries) {
      expect(headshot.photoSeason).toBe(season);
      expect(headshot.src).toBe(`/headshots/seasons/${season}/${code.toLowerCase()}.webp`);
      const path = join('public', headshot.src);
      expect(existsSync(path), `missing ${path}`).toBe(true);
      expect(statSync(path).size).toBeLessThan(60_000);
      expect(headshot.credit.length).toBeGreaterThan(0);
      expect(headshot.license).toMatch(/^(CC BY|CC BY-SA|CC0|Public domain)/);
      expect(headshot.license).not.toMatch(/NC|ND/);
      expect(headshot.sourceUrl).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
    }
    const onDisk: string[] = [];
    for (const season of readdirSync('public/headshots/seasons')) {
      for (const file of readdirSync(join('public/headshots/seasons', season))) {
        onDisk.push(`/headshots/seasons/${season}/${file}`);
      }
    }
    expect(onDisk.sort()).toEqual(entries.map((e) => e.headshot.src).sort());
    expect(headshotCredits).toHaveLength(entries.length);
  });

  it('covers the champions of 2021-2024 exactly and labels nearest-season fallbacks', () => {
    expect(headshotForSeason('VER', 2021)?.exact).toBe(true);
    expect(headshotForSeason('VER', 2023)?.exact).toBe(true);
    expect(headshotForSeason('VER', 2024)?.exact).toBe(true);
    expect(headshotForSeason('NOR', 2024)?.exact).toBe(true);
    // No exact 2025 Norris photo was found: nearest is 2024, not exact.
    const nor2025 = headshotForSeason('NOR', 2025);
    expect(nor2025?.exact).toBe(false);
    expect(nor2025?.headshot.photoSeason).toBe(2024);
    // Ties prefer the earlier season (Hamilton 2024 -> 2023 Mercedes era,
    // never the 2025 Ferrari photo).
    expect(headshotForSeason('HAM', 2024)?.headshot.photoSeason).toBe(2023);
    expect(headshotForSeason('VET', 2021)).toBeNull();
  });

  it('never offers the 2026-kit portrait for a historical season', () => {
    for (const season of [2021, 2022, 2023, 2024, 2025]) {
      for (const code of ['VER', 'HAM', 'NOR', 'VET', 'HUL']) {
        for (const url of headshotUrlsFor(code, season)) {
          expect(url).toContain('/headshots/seasons/');
        }
      }
    }
    expect(headshotUrlsFor('VET', 2021)).toEqual([]);
    expect(headshotUrlsFor('VER', 2026)[0]).toBe('/headshots/ver.webp');
    expect(headshotUrlsFor('VER')[0]).toBe('/headshots/ver.webp');
  });
});
