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
const teams = ['McLaren', 'Red Bull Racing'];

describe('favourite driver/team picker', () => {
  beforeEach(() => {
    localStorage.clear();
    useAppStore.setState({ favouriteDriver: null, favouriteTeam: null });
  });

  it('starts open when nothing is chosen, stores chip picks in localStorage and can clear them', () => {
    render(<FavouritePicker drivers={drivers} teams={teams} />);

    const toggle = screen.getByRole('button', { name: /your favourites/i });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveTextContent(/none chosen yet/i);

    fireEvent.click(screen.getByRole('button', { name: /lando norris \(mclaren\)/i }));
    fireEvent.click(screen.getByRole('button', { name: /^mclaren$/i }));

    expect(useAppStore.getState().favouriteDriver).toBe('NOR');
    expect(useAppStore.getState().favouriteTeam).toBe('McLaren');
    const stored = JSON.parse(localStorage.getItem('f1-dashboard-store') ?? '{}');
    expect(stored.state.favouriteDriver).toBe('NOR');
    expect(stored.state.favouriteTeam).toBe('McLaren');

    // Selected state is explicit and the header summary names both picks.
    expect(screen.getByRole('button', { name: /lando norris.*favourite driver/i })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /max verstappen/i })).toHaveAttribute('aria-pressed', 'false');
    expect(toggle).toHaveTextContent('Lando Norris · McLaren');

    fireEvent.click(screen.getByRole('button', { name: /clear favourites/i }));
    expect(useAppStore.getState().favouriteDriver).toBeNull();
    expect(useAppStore.getState().favouriteTeam).toBeNull();
  });

  it('tapping the selected chip again removes that favourite only', () => {
    useAppStore.setState({ favouriteDriver: 'VER', favouriteTeam: 'McLaren' });
    render(<FavouritePicker drivers={drivers} teams={teams} />);

    // Both favourites set: starts collapsed, summary still visible.
    const toggle = screen.getByRole('button', { name: /your favourites/i });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveTextContent('Max Verstappen · McLaren');
    expect(screen.queryByRole('button', { name: /max verstappen \(red bull racing\)/i })).toBeNull();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByRole('button', { name: /max verstappen.*favourite driver/i }));
    expect(useAppStore.getState().favouriteDriver).toBeNull();
    expect(useAppStore.getState().favouriteTeam).toBe('McLaren');

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('renders nothing when standings data is absent', () => {
    const { container } = render(<FavouritePicker drivers={[]} teams={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it('degrades gracefully when only one list is available', () => {
    render(<FavouritePicker drivers={[]} teams={teams} />);
    expect(screen.getByText(/driver list unavailable/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^mclaren$/i }));
    expect(useAppStore.getState().favouriteTeam).toBe('McLaren');
  });

  it('keeps a stored favourite that is not in this season\'s list in the summary', () => {
    useAppStore.setState({ favouriteDriver: 'HAM', favouriteTeam: null });
    render(<FavouritePicker drivers={drivers} teams={teams} />);
    expect(screen.getByRole('button', { name: /your favourites/i })).toHaveTextContent('HAM');
    expect(screen.getByRole('button', { name: /lando norris/i })).toHaveAttribute('aria-pressed', 'false');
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
