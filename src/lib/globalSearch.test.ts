import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  normalizeSearchText, searchEntries, type SearchEntry,
} from './globalSearch';

const index = JSON.parse(
  readFileSync(new URL('../../public/data/search-index.json', import.meta.url), 'utf8'),
) as { entries: SearchEntry[] };
const entries = index.entries;

function top(query: string) {
  return searchEntries(entries, query)[0]?.entry;
}

describe('global search index', () => {
  it('covers sections, drivers, teams, races and circuits across 2021-2026', () => {
    const kinds = new Set(entries.map((entry) => entry.k));
    expect(kinds).toEqual(new Set(['section', 'driver', 'team', 'race', 'circuit']));
    expect(entries.length).toBeGreaterThan(200);
    expect(entries.some((entry) => entry.t === 'Monaco Grand Prix 2021')).toBe(true);
    expect(entries.some((entry) => entry.t.includes('2026'))).toBe(true);
    for (const entry of entries) {
      expect(entry.p.startsWith('/')).toBe(true);
      expect(entry.t.length).toBeGreaterThan(0);
    }
  });
});

describe('searchEntries', () => {
  it('ranks the exact driver code first', () => {
    expect(top('VER')?.p).toBe('/drivers/ver');
    expect(top('ham')?.t).toBe('Lewis Hamilton');
  });

  it('finds drivers and teams by name', () => {
    expect(top('verstappen')?.p).toBe('/drivers/ver');
    expect(top('ferrari')?.p).toBe('/teams/ferrari');
    expect(top('red bull')?.p).toBe('/teams/red_bull');
  });

  it('uses the year in the query to pick the right race', () => {
    const result = top('Monaco 2023');
    expect(result?.t).toBe('Monaco Grand Prix 2023');
    expect(result?.p).toContain('season=2023');
    expect(searchEntries(entries, 'Monaco 2023').every(
      ({ entry }) => entry.t.includes('2023') || entry.w.includes('2023'),
    )).toBe(true);
  });

  it('tolerates typos', () => {
    expect(top('verstapen')?.p).toBe('/drivers/ver');
    expect(top('leclerc')?.t).toContain('Leclerc');
    expect(top('monco')?.t).toContain('Monaco');
  });

  it('matches Persian aliases', () => {
    expect(top('ورشتپن')?.p).toBe('/drivers/ver');
    expect(top('فراری')?.p).toBe('/teams/ferrari');
    expect(top('موناکو')?.t).toContain('Monaco');
    expect(top('همیلتون')?.p).toBe('/drivers/ham');
    // Arabic-script variants fold to Persian.
    expect(top('ورشتپن'.replace(/ی/g, 'ي'))?.p).toBe('/drivers/ver');
  });

  it('finds sections and circuits', () => {
    expect(top('telemetry')?.p).toBe('/telemetry');
    expect(top('pit stops')?.p).toBe('/pit-stops');
    expect(top('suzuka')?.p).toContain('/track-map?circuit=');
    expect(top('driver comparison')?.p).toBe('/standings?tab=comparison');
  });

  it('returns nothing for empty or unmatched queries', () => {
    expect(searchEntries(entries, '')).toEqual([]);
    expect(searchEntries(entries, 'zzzzqqqq')).toEqual([]);
  });
});

describe('normalizeSearchText', () => {
  it('folds case, diacritics, Arabic letters and ZWNJ', () => {
    expect(normalizeSearchText('  McLaren ')).toBe('mclaren');
    expect(normalizeSearchText('مک‌لارن')).toBe('مکلارن');
    expect(normalizeSearchText('يوسف كريم')).toBe('یوسف کریم');
  });
});
