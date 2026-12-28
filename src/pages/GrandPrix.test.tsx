// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { GrandPrix } from './GrandPrix';
import {
  buildRaceReportPath,
  formatClassificationEntry,
  summarizeCalendarCounts,
} from '@/models/grandPrix';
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

const results = {
  season: 2026,
  asOfRound: 1,
  asOfDate: '',
  source: '',
  pointsSystem: '',
  races: {
    '1': {
      round: 1,
      name: 'Australian Grand Prix',
      date: '2026-03-08',
      circuit: 'Albert Park Circuit',
      raceLaps: 58,
      results: [
        { pos: 1, driver: 'A. Driver', code: 'AAA', team: 'Team A', points: 25, status: 'Finished', gap: '1:30:00.000', laps: 58 },
        { pos: 2, driver: 'B. Driver', code: 'BBB', team: 'Team B', points: 18, status: 'Finished', gap: '+2.135', laps: 58 },
        { pos: 15, driver: 'Lapped Driver', code: 'LAP', team: 'Team C', points: 0, status: 'Finished', gap: '+4.714', laps: 57 },
        { pos: null, driver: 'Out Driver', code: 'OUT', team: 'Team D', points: 0, status: 'Collision', gap: null, laps: 31 },
        { pos: null, driver: 'No Start', code: 'DNS', team: 'Team E', points: 0, status: 'DNS', gap: null, laps: null },
      ],
    },
  },
};

vi.mock('@/services/f1DataService', () => ({
  getGrandPrixCalendar: vi.fn(async () => calendar),
  getRaceResults: vi.fn(async () => results),
}));
vi.mock('@/lib/jolpicaClient', () => ({
  fetchJolpicaJson: vi.fn(async () => ({ MRData: { RaceTable: { Races: [] } } })),
}));
vi.mock('@/lib/seasonData', async () => {
  const actual = await vi.importActual<typeof import('@/lib/seasonData')>('@/lib/seasonData');
  return {
    ...actual,
    getSeasonBundle: vi.fn(async () => ({
      season: 2026,
      fastestLaps: {
        season: 2026,
        source: 'test',
        asOfDate: '',
        needs_review: [],
        races: [
          {
            round: 1,
            grand_prix: 'Australian Grand Prix',
            circuit: 'albert_park',
            date: '2026-03-08',
            driver_name: 'B. Driver',
            driver_code: 'BBB',
            team: 'Team B',
            lap_number: 50,
            lap_time: 80.123,
            s1: null,
            s2: null,
            s3: null,
            source: 'test',
            verified: true,
          },
        ],
      },
    })),
  };
});
vi.mock('@/components/grandprix/WorldTourGlobe', () => ({ WorldTourGlobe: () => null }));
vi.mock('@/components/track/TrackLoop', () => ({ TrackLoop: () => null }));
vi.mock('@/components/track/TrackGhost', () => ({ TrackGhost: () => null }));
vi.mock('@/hooks/useTilt', () => ({ useTilt: () => undefined }));

async function renderPage(initialEntry = '/grand-prix') {
  render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <GrandPrix />
    </MemoryRouter>,
  );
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
    expect(screen.getByText(/showing 1 of 3 scheduled grand prix/i)).toBeTruthy();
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



describe('classification formatting', () => {
  it('shows +1 LAP for a lapped finisher whose published gap is only seconds', () => {
    const display = formatClassificationEntry(
      { pos: 15, driver: 'X', code: 'XXX', team: 'T', points: 0, status: 'Finished', gap: '+2.135', laps: 52 },
      53,
    );
    expect(display.primary).toBe('+1 LAP');
    expect(display.detail).toBe('+2.135');
    expect(display.lapsDown).toBe(1);
  });

  it('shows +2 LAPS from a published lap gap and keeps normal gaps untouched', () => {
    expect(
      formatClassificationEntry(
        { pos: 18, driver: 'X', code: 'XXX', team: 'T', points: 0, status: '+2 Laps', gap: '+2 laps', laps: 51 },
        53,
      ).primary,
    ).toBe('+2 LAPS');
    expect(
      formatClassificationEntry(
        { pos: 2, driver: 'X', code: 'XXX', team: 'T', points: 18, status: 'Finished', gap: '+7.335', laps: 53 },
        53,
      ).primary,
    ).toBe('+7.335');
  });

  it('labels retirements with badge, reason and laps instead of a dash', () => {
    const dnf = formatClassificationEntry(
      { pos: null, driver: 'X', code: 'XXX', team: 'T', points: 0, status: 'Collision', gap: null, laps: 31 },
      58,
    );
    expect(dnf.badge).toBe('DNF');
    expect(dnf.primary).toBe('Retired');
    expect(dnf.detail).toContain('Collision');
    expect(dnf.detail).toContain('31 laps completed');

    const bare = formatClassificationEntry(
      { pos: null, driver: 'X', code: 'XXX', team: 'T', points: 0, status: 'DNF', gap: 'DNF (59 laps)', laps: 59 },
      62,
    );
    expect(bare.badge).toBe('DNF');
    expect(bare.detail).toBe('59 laps completed');

    expect(
      formatClassificationEntry(
        { pos: null, driver: 'X', code: 'XXX', team: 'T', points: 0, status: 'DNS', gap: null, laps: null },
        58,
      ).primary,
    ).toBe('Did not start');
  });

  it('summarizes scheduled vs held vs cancelled counts consistently', () => {
    expect(summarizeCalendarCounts(calendar.races)).toEqual({
      scheduled: 3,
      held: 1,
      remaining: 1,
      cancelled: 1,
      finalCalendar: 2,
      sprintWeekends: 0,
    });
    expect(buildRaceReportPath(2025, 16)).toBe('/grand-prix?season=2025&race=16&report=1');
  });
});

describe('GrandPrix race report deep link', () => {
  it('renders podium, fastest lap, insights, lapped/DNF labels and a share button', async () => {
    await renderPage('/grand-prix?season=2026&race=1&report=1');

    expect(await screen.findByRole('heading', { name: /australian grand prix/i })).toBeTruthy();
    expect(screen.getByText(/race report · round 1/i)).toBeTruthy();
    expect(screen.getByText('+1 LAP')).toBeTruthy();
    expect(screen.getByText('DNF')).toBeTruthy();
    expect(screen.getByText(/collision · 31 laps completed/i)).toBeTruthy();
    expect(screen.getByText(/did not start/i)).toBeTruthy();
    expect(await screen.findByText('1:20.123')).toBeTruthy();
    expect(screen.getByRole('button', { name: /copy share link/i })).toBeTruthy();
    expect(screen.getByText(/insights/i)).toBeTruthy();
  });

  it('shows a not-found empty state for an unknown round', async () => {
    await renderPage('/grand-prix?season=2026&race=99&report=1');
    expect(await screen.findByText(/race not found/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /view the 2026 calendar/i })).toBeTruthy();
  });

  it('labels event counts as held / remaining / cancelled in the subtitle', async () => {
    await renderPage();
    expect(screen.getByText(/1 held · 1 remaining · 1 cancelled \(3 scheduled\)/i)).toBeTruthy();
  });
});

describe('GrandPrix calendar export', () => {
  it('opens the Add to calendar dialog with .ics download and per-race Google Calendar links', async () => {
    await renderPage();
    const trigger = screen.getByRole('button', { name: /add 2026 formula 1 race calendar/i });
    fireEvent.click(trigger);

    const dialog = await screen.findByRole('dialog');
    expect(dialog.getAttribute('aria-labelledby')).toBe('cal-subscribe-title');
    expect(screen.getByRole('button', { name: /download 2026 formula 1 calendar as \.ics/i })).toBeTruthy();
    // Active races have Google Calendar links; cancelled race (Chinese GP) is excluded.
    expect(screen.getByRole('link', { name: /add australian grand prix to google calendar/i })).toBeTruthy();
    expect(screen.getByRole('link', { name: /add japanese grand prix to google calendar/i })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /add chinese grand prix to google calendar/i })).toBeNull();

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('shows per-race calendar actions in RaceDetailDialog only for non-cancelled races', async () => {
    await renderPage();
    fireEvent.click(screen.getByRole('button', { name: /open australian grand prix details/i }));
    expect(screen.getByRole('link', { name: /add australian grand prix to google calendar/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /download australian grand prix weekend sessions/i })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: /open chinese grand prix details/i }));
    expect(screen.queryByRole('link', { name: /add chinese grand prix to google calendar/i })).toBeNull();
  });
});
