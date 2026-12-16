// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { GrandPrix } from './GrandPrix';
import type { GrandPrixCalendar } from '@/models/grandPrix';

const calendar: GrandPrixCalendar = {
  season: 2026,
  source: 'test',
  asOfDate: '2026-01-01',
  totalRounds: 3,
  races: [
    { round: 1, name: 'Australian Grand Prix', circuit: 'Albert Park Circuit', locality: 'Melbourne', country: 'Australia', flag: '', date: '2026-03-08', weekendDates: '6-8 Mar', isSprint: false, status: 'completed', winner: 'A. Driver', podium: ['A. Driver', 'B. Driver', 'C. Driver'] },
    { round: 2, name: 'Chinese Grand Prix', circuit: 'Shanghai International Circuit', locality: 'Shanghai', country: 'China', flag: '', date: '2026-03-15', weekendDates: '13-15 Mar', isSprint: true, status: 'cancelled', notes: 'Cancelled for test' },
    { round: 3, name: 'Japanese Grand Prix', circuit: 'Suzuka International Racing Course', locality: 'Suzuka', country: 'Japan', flag: '', date: '2099-03-29', weekendDates: '27-29 Mar', isSprint: false, status: 'next' },
  ],
};

vi.mock('@/services/f1DataService', () => ({
  getGrandPrixCalendar: vi.fn(async () => calendar),
  getRaceResults: vi.fn(async () => ({ season: 2026, asOfRound: 1, asOfDate: '', source: '', pointsSystem: '', races: {} })),
}));
vi.mock('@/components/grandprix/WorldTourGlobe', () => ({ WorldTourGlobe: () => null }));
vi.mock('@/components/track/TrackLoop', () => ({ TrackLoop: () => null }));
vi.mock('@/components/track/TrackGhost', () => ({ TrackGhost: () => null }));
vi.mock('@/hooks/useTilt', () => ({ useTilt: () => undefined }));

async function renderPage() {
  render(<GrandPrix />);
  await screen.findByRole('heading', { name: /2026 Grand Prix Calendar/i });
}

describe('GrandPrix page', () => {
  it('shows an empty state with a working reset when nothing matches', async () => {
    await renderPage();
    const search = screen.getByLabelText(/search grand prix/i);
    fireEvent.change(search, { target: { value: 'zzzz' } });

    expect(screen.getByText(/no grand prix match your search/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /clear filters/i }));

    expect((search as HTMLInputElement).value).toBe('');
    expect(screen.queryByText(/no grand prix match your search/i)).toBeNull();
  });

  it('ignores surrounding spaces in the search box', async () => {
    await renderPage();
    fireEvent.change(screen.getByLabelText(/search grand prix/i), { target: { value: '  japan  ' } });
    expect(screen.getByText(/showing 1 of 3 grand prix/i)).toBeTruthy();
  });

  it('keeps the Cancelled badge and round number on cancelled cards that have a photo', async () => {
    await renderPage();
    const card = screen.getByRole('button', { name: /open chinese grand prix details/i });
    expect(card.textContent).toContain('Cancelled');
    expect(card.textContent).toContain('R02');
  });

  it('filter tabs keep tab semantics and move with the arrow keys', async () => {
    await renderPage();
    const all = screen.getByRole('tab', { name: /^All /i });
    expect(all.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(all.parentElement as HTMLElement, { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: /^Upcoming /i }).getAttribute('aria-selected')).toBe('true');
  });

  it('opens the detail dialog, focuses it and closes it with Escape', async () => {
    await renderPage();
    const card = screen.getByRole('button', { name: /open australian grand prix details/i });
    card.focus();
    fireEvent.click(card);

    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-labelledby')).toBe('gp-dialog-title');
    expect(document.activeElement).toBe(dialog);

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(card);
  });

  it('renders the close button inside the sticky pin wrapper and closes on click', async () => {
    await renderPage();
    const card = screen.getByRole('button', { name: /open australian grand prix details/i });
    fireEvent.click(card);

    const dialog = screen.getByRole('dialog');
    const pin = dialog.querySelector('.rd-close-pin');
    expect(pin).not.toBeNull();
    const closeButtons = screen.getAllByRole('button', { name: /^Close$/i });
    expect(pin?.contains(closeButtons[0])).toBe(true);

    fireEvent.click(closeButtons[0]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('uses document.startViewTransition when available and keeps gp-hero-photo unique', async () => {
    const startViewTransition = vi.fn((cb: () => void) => {
      cb();
      return { finished: Promise.resolve() };
    });
    Object.defineProperty(document, 'startViewTransition', {
      configurable: true,
      writable: true,
      value: startViewTransition,
    });

    try {
      await renderPage();
      const card = screen.getByRole('button', { name: /open australian grand prix details/i });
      fireEvent.click(card);

      expect(startViewTransition).toHaveBeenCalledTimes(1);
      const dialog = screen.getByRole('dialog');
      const heroPhoto = dialog.querySelector<HTMLElement>('.rd-hero-photo');
      expect(heroPhoto?.style.viewTransitionName).toBe('gp-hero-photo');

      // Only the open dialog photo should own the transition name while open
      const namedElements = Array.from(document.querySelectorAll<HTMLElement>('[style*="view-transition-name"]'));
      expect(namedElements).toHaveLength(1);

      fireEvent.keyDown(document, { key: 'Escape' });
      expect(startViewTransition).toHaveBeenCalledTimes(2);
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    } finally {
      delete (document as Document & { startViewTransition?: unknown }).startViewTransition;
    }
  });
});

