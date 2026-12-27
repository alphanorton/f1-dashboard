// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ConstructorChampionBanner } from './ConstructorChampionBanner';

const constructors = [
  { name: 'McLaren', shortName: 'McLaren', points: 833, drivers: ['Lando Norris', 'Oscar Piastri'] },
  { name: 'Mercedes', shortName: 'Mercedes', points: 469, drivers: ['George Russell', 'Kimi Antonelli'] },
];
const races = [{ status: 'completed' }, { status: 'completed' }];

describe('ConstructorChampionBanner season isolation', () => {
  it('never shows another season celebration photo under the 2025 McLaren banner', () => {
    const { container } = render(
      <ConstructorChampionBanner
        constructors={constructors}
        races={races}
        season={2025}
        showChampionPhoto
        onlyWhenDecided
      />,
    );

    expect(screen.getByRole('region', { name: /McLaren, 2025 Constructors' Champion/ })).toBeInTheDocument();
    // No 2026 Mercedes celebration image, alt text or credit may leak in.
    expect(screen.queryByAltText(/Mercedes.*celebrat/i)).toBeNull();
    expect(container.innerHTML).not.toContain('ctfassets');
    expect(container.innerHTML).not.toContain('mercedesamgf1');
    // If a photo is shown it is the 2025 McLaren entry with its own credit.
    const img = container.querySelector('img[src*="champions"]');
    if (img) {
      expect(img.getAttribute('src')).toContain('2025');
      expect(img.getAttribute('alt')).toMatch(/McLaren/);
    }
  });
});
