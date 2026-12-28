import { describe, expect, it } from 'vitest';
import { championImages, imageCredits } from './championImages.ts';

const SEASONS = [2021, 2022, 2023, 2024, 2025, 2026];

describe('championImages manifest', () => {
  it('has a driver and a constructor entry for every season 2021–2026', () => {
    for (const season of SEASONS) {
      expect(championImages[season]?.driver, `${season} driver`).toBeDefined();
      expect(championImages[season]?.constructor, `${season} constructor`).toBeDefined();
    }
  });

  it('self-hosts every image under /champions/ with a season-named file', () => {
    for (const season of SEASONS) {
      for (const kind of ['driver', 'constructor'] as const) {
        const image = championImages[season][kind]!;
        expect(image.src).toBe(`/champions/${season}-${kind}.webp`);
        expect(image.src).not.toMatch(/^https?:\/\//);
      }
    }
  });

  it('mentions the season in every alt text', () => {
    for (const season of SEASONS) {
      for (const kind of ['driver', 'constructor'] as const) {
        expect(championImages[season][kind]!.alt).toContain(String(season));
      }
    }
  });

  it('credits every photograph with a licence and a Commons source page', () => {
    for (const season of SEASONS.slice(0, -1)) {
      for (const kind of ['driver', 'constructor'] as const) {
        const image = championImages[season][kind]!;
        expect(image.credit, `${season} ${kind} credit`).toBeTruthy();
        expect(image.license, `${season} ${kind} licence`).toMatch(/^CC BY/);
        expect(image.sourceUrl, `${season} ${kind} source`).toMatch(
          /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/,
        );
      }
    }
  });

  it('labels the 2026 entries as graphics, not photographs', () => {
    expect(championImages[2026].driver!.alt).toMatch(/graphic/i);
    expect(championImages[2026].constructor!.alt).toMatch(/graphic/i);
  });

  it('lists a credit with licence and source URL for every image', () => {
    expect(imageCredits.length).toBeGreaterThanOrEqual(SEASONS.length * 2);
    for (const credit of imageCredits) {
      expect(credit.title).toBeTruthy();
      expect(credit.license).toBeTruthy();
      expect(credit.sourceUrl).toMatch(/^https:\/\//);
      expect(credit.usedFor).toBeTruthy();
    }
  });
});
