// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DriverAvatar } from './DriverAvatar';

describe('DriverAvatar season handling', () => {
  it('uses the exact-season Commons photo on historical pages', () => {
    render(<DriverAvatar code="VER" name="Max Verstappen" team="Red Bull Racing" season={2021} />);
    const img = screen.getByRole('img', { name: /Max Verstappen/ });
    expect(img).toHaveAttribute('src', '/headshots/seasons/2021/ver.webp');
    expect(img).toHaveAttribute('alt', 'Max Verstappen (2021 photo)');
  });

  it('labels a nearest-season fallback with its real photo year', () => {
    render(<DriverAvatar code="NOR" name="Lando Norris" team="McLaren" season={2025} />);
    const img = screen.getByRole('img', { name: /Lando Norris/ });
    expect(img).toHaveAttribute('src', '/headshots/seasons/2024/nor.webp');
    expect(img).toHaveAttribute('alt', 'Lando Norris (photo from 2024)');
  });

  it('shows initials, never the 2026-kit portrait, for uncovered historical drivers', () => {
    render(<DriverAvatar code="VET" name="Sebastian Vettel" team="Aston Martin" season={2021} />);
    expect(screen.getByRole('img', { name: 'Sebastian Vettel' })).toHaveTextContent('VET');
    expect(document.querySelector('img')).toBeNull();
  });

  it('keeps the bundled portrait for 2026', () => {
    render(<DriverAvatar code="VER" name="Max Verstappen" team="Red Bull Racing" season={2026} />);
    expect(screen.getByRole('img', { name: 'Max Verstappen' })).toHaveAttribute(
      'src',
      '/headshots/ver.webp',
    );
  });
});
