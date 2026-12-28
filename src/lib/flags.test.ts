import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUNDLED_FLAG_CODES, COUNTRY_CODES, getFlagEmoji, getFlagUrl } from './flags';

function* walk(dir: string): Generator<string> {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) yield* walk(path);
    else yield path;
  }
}

/** Every country/nationality string present in the bundled data files. */
function dataCountryStrings(): Set<string> {
  const found = new Set<string>();
  const visit = (value: unknown) => {
    if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) {
        if ((key === 'country' || key === 'nationality') && typeof child === 'string') {
          found.add(child);
        }
        visit(child);
      }
    }
  };
  for (const file of walk('public/data')) {
    if (file.endsWith('.json')) visit(JSON.parse(readFileSync(file, 'utf8')));
  }
  return found;
}

describe('self-hosted flags', () => {
  it('maps every country/nationality used in bundled data to a local flag', () => {
    const used = dataCountryStrings();
    expect(used.size).toBeGreaterThan(20);
    for (const country of used) {
      expect(COUNTRY_CODES[country], `no flag mapping for "${country}"`).toBeTruthy();
      expect(getFlagUrl(country)).toMatch(/^\/flags\/[a-z]{2}\.svg$/);
    }
  });

  it('bundles an SVG file for every mapped code, and no orphan files', () => {
    for (const code of BUNDLED_FLAG_CODES) {
      const path = join('public/flags', `${code}.svg`);
      expect(existsSync(path), `missing ${path}`).toBe(true);
      expect(readFileSync(path, 'utf8')).toContain('<svg');
    }
    const onDisk = readdirSync('public/flags').sort();
    expect(onDisk).toEqual(BUNDLED_FLAG_CODES.map((code) => `${code}.svg`));
  });

  it('never returns an external flag URL', () => {
    for (const country of Object.keys(COUNTRY_CODES)) {
      expect(getFlagUrl(country)).not.toMatch(/^https?:/);
    }
    expect(getFlagUrl('Atlantis')).toBeNull();
    expect(getFlagEmoji('Portugal')).toBe('🇵🇹');
    expect(getFlagEmoji('Argentine')).toBe('🇦🇷');
  });

  it('leaves no external flag host referenced in src or the CSP', () => {
    for (const file of walk('src')) {
      if (!/\.(ts|tsx|css)$/.test(file) || file.endsWith('flags.test.ts')) continue;
      expect(readFileSync(file, 'utf8'), file).not.toContain('flagcdn');
    }
    expect(readFileSync('vercel.json', 'utf8')).not.toContain('flagcdn');
  });
});
