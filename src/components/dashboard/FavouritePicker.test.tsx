// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { FavouritePicker } from './FavouritePicker';
import { useAppStore } from '@/hooks/useAppStore';
import { championImageFor } from '@/hooks/useChampion';

const drivers = [
  { code: 'NOR', name: 'Lando Norris', team: 'McLaren' },
  { code: 'VER', name: 'Max Verstappen', team: 'Red Bull Racing' },
];

describe('favourite driver/team storage', () => {
  beforeEach(() => {
    localStorage.clear();
    useAppStore.setState({ favouriteDriver: null, favouriteTeam: null });
  });

  it('stores the choice in localStorage and can clear it', () => {
    render(<FavouritePicker drivers={drivers} teams={['McLaren', 'Red Bull Racing']} />);

    fireEvent.change(screen.getByLabelText(/favourite driver/i), { target: { value: 'NOR' } });
    fireEvent.change(screen.getByLabelText(/favourite team/i), { target: { value: 'McLaren' } });

    expect(useAppStore.getState().favouriteDriver).toBe('NOR');
    expect(useAppStore.getState().favouriteTeam).toBe('McLaren');
    const stored = JSON.parse(localStorage.getItem('f1-dashboard-store') ?? '{}');
    expect(stored.state.favouriteDriver).toBe('NOR');
    expect(stored.state.favouriteTeam).toBe('McLaren');

    fireEvent.click(screen.getByRole('button', { name: /clear favourites/i }));
    expect(useAppStore.getState().favouriteDriver).toBeNull();
    expect(useAppStore.getState().favouriteTeam).toBeNull();
  });
});

describe('champion image season isolation', () => {
  const manifest = {
    2026: {
      driver: { src: '/champions/2026-driver.webp', alt: '2026 champion' },
      constructor: { src: '/champions/2026-constructor.webp', alt: 'Mercedes celebrating 2026', credit: 'Mercedes' },
    },
  };

  it('only returns the exact season entry, never another season photo', () => {
    expect(championImageFor(2026, 'constructor', manifest)?.alt).toContain('Mercedes');
    // 2025 (McLaren) must not fall back to the 2026 Mercedes celebration.
    expect(championImageFor(2025, 'constructor', manifest)).toBeNull();
    expect(championImageFor(2025, 'driver', manifest)).toBeNull();
    expect(championImageFor(2024, 'driver', {})).toBeNull();
  });
});
