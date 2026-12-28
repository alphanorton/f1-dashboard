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
    for (const season of SEASONS) {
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

  it('uses real photographs for both 2026 entries, not graphics', () => {
    for (const kind of ['driver', 'constructor'] as const) {
      const image = championImages[2026][kind]!;
      expect(image.alt, `2026 ${kind}`).not.toMatch(/graphic|not a photograph/i);
      expect(image.credit, `2026 ${kind} credit`).toBeTruthy();
      expect(image.license, `2026 ${kind} licence`).toMatch(/^CC BY/);
      expect(image.sourceUrl, `2026 ${kind} source`).toMatch(
        /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/,
      );
    }
    expect(championImages[2026].driver!.alt).toMatch(/Antonelli.*Mercedes/);
    // The 2026 constructors' photo was taken in 2025 (no freely licensed
    // 2026 whole-team photo exists) and must say so, not pose as 2026.
    expect(championImages[2026].constructor!.alt).toMatch(/photographed in 2025/);
    expect(championImages[2026].constructor!.credit).toMatch(/photographed 2025/);
  });

  it('keeps only the 2023 constructors entry as a labelled graphic', () => {
    for (const season of SEASONS) {
      for (const kind of ['driver', 'constructor'] as const) {
        if ((season === 2022 || season === 2023) && kind === 'constructor') continue;
        expect(championImages[season][kind]!.alt, `${season} ${kind}`).not.toMatch(
          /graphic|not a photograph/i,
        );
      }
    }
    expect(championImages[2022].constructor!.alt).toMatch(/not a photograph/i);
    expect(championImages[2023].constructor!.alt).toMatch(/not a photograph/i);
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
    // The remaining graphics and the 2024 garage photo name both drivers.
    expect(championImages[2022].constructor!.alt).toMatch(/Verstappen.*Pérez/);
    expect(championImages[2023].constructor!.alt).toMatch(/Verstappen.*Pérez/);
    expect(championImages[2024].constructor!.alt).toMatch(/Norris.*Piastri/);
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

  it('anchors the 2026 Antonelli portrait near the top so banner crops keep his face', () => {
    const img = championImages[2026].driver!;
    expect(img.src).toBe('/champions/2026-driver.webp');
    expect(img.credit).toMatch(/Steffen Prößdorf/);
    const y = Number(img.objectPosition?.match(/(\d+)%\s*$/)?.[1]);
    expect(y).toBeLessThanOrEqual(15);
  });

  it('anchors constructors team photos so wide banner crops show team members, not signage', () => {
    // Crew sit low in the 2024 McLaren garage photo; the default
    // centre_35% crop showed only bay signage/shutter.
    const yOf = (season: number) =>
      Number(championImages[season].constructor!.objectPosition?.match(/(\d+)%\s*$/)?.[1]);
    expect(yOf(2024)).toBeGreaterThanOrEqual(75);
    expect(yOf(2021)).toBeGreaterThanOrEqual(40);
    expect(yOf(2025)).toBeGreaterThanOrEqual(40);
  });
});
