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
        if (/graphic/i.test(image.alt)) {
          // Original team graphic: labelled as such, no Commons photo credit.
          expect(image.alt, `${season} ${kind} graphic label`).toMatch(/not a photograph/i);
          expect(image.license, `${season} ${kind} licence`).toMatch(/Original F1 Dashboard artwork/);
          continue;
        }
        expect(image.credit, `${season} ${kind} credit`).toBeTruthy();
        expect(image.license, `${season} ${kind} licence`).toMatch(/^(CC BY|CC0)/);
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

  it('shows the whole team for constructors, never a single driver or car', () => {
    const teams: Record<number, RegExp> = {
      2021: /Mercedes/,
      2022: /Red Bull/,
      2023: /Red Bull/,
      2024: /McLaren/,
      2025: /McLaren/,
      2026: /Mercedes/,
    };
    for (const season of SEASONS) {
      const alt = championImages[season].constructor!.alt;
      expect(alt, `${season} constructor team`).toMatch(teams[season]);
      // Garage/crew photograph or a labelled team graphic naming both drivers.
      expect(alt, `${season} constructor whole-team subject`).toMatch(
        /mechanics|garage|graphic/i,
      );
      expect(alt, `${season} constructor not a lone driver`).not.toMatch(
        /^(Lewis Hamilton|Sergio Pérez|Max Verstappen|Lando Norris|Oscar Piastri) driving/,
      );
    }
    // Graphics name both of the team's drivers.
    expect(championImages[2023].constructor!.alt).toMatch(/Verstappen.*Pérez/);
    expect(championImages[2024].constructor!.alt).toMatch(/Norris.*Piastri/);
    expect(championImages[2026].constructor!.alt).toMatch(/Antonelli.*Russell/);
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
