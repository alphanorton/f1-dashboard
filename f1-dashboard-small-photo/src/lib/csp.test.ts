import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const config = JSON.parse(readFileSync('vercel.json', 'utf8'));
const csp: string = config.headers[0].headers.find(
  (h: { key: string }) => h.key === 'Content-Security-Policy',
).value;
const directive = (name: string) =>
  csp.split(';').map((d) => d.trim().split(/\s+/)).find((d) => d[0] === name) ?? [];

describe('production Content-Security-Policy', () => {
  it('allows the champion banner photo host', () => {
    const source = readFileSync('src/components/standings/ConstructorChampionBanner.tsx', 'utf8');
    for (const [, origin] of source.matchAll(/src="(https:\/\/[^/"]+)/g)) {
      expect(directive('img-src')).toContain(origin);
    }
  });

  it('lets the service worker fetch the web fonts', () => {
    for (const origin of ['https://fonts.googleapis.com', 'https://fonts.gstatic.com']) {
      expect(directive('connect-src')).toContain(origin);
    }
  });
});
