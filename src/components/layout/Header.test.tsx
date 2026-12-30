// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Header } from './Header';
import { useAppStore } from '@/hooks/useAppStore';

const mockUseSeasonBundle = vi.fn();

vi.mock('@/lib/seasonData', async () => {
  const actual = await vi.importActual<typeof import('@/lib/seasonData')>('@/lib/seasonData');
  return {
    ...actual,
    useSeasonBundle: (...args: unknown[]) => mockUseSeasonBundle(...args),
  };
});

describe('Header component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({ selectedSeason: 2026 });
  });

  it('renders active page label, race weekend badge, and changes season', () => {
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    mockUseSeasonBundle.mockReturnValue({
      data: {
        calendar: {
          season: 2026,
          source: 'test',
          asOfDate: '2026-04-01',
          totalRounds: 1,
          races: [
            {
              round: 1,
              name: 'Japanese Grand Prix',
              circuit: 'Suzuka',
              country: 'Japan',
              flag: '',
              date: tomorrow,
              weekendDates: 'Weekend',
              isSprint: false,
              status: 'next',
            },
          ],
        },
      },
    });

    const { container } = render(
      <MemoryRouter initialEntries={['/standings']}>
        <Header />
      </MemoryRouter>,
    );

    expect(container.querySelector('.f1-topbar .font-f1')?.textContent).toContain('F1 / 2026');
    expect(screen.getByText(/^Standings$/i)).toBeInTheDocument();
    expect(screen.getByText(/Race Weekend/i)).toBeInTheDocument();

    const select = screen.getByLabelText(/select formula 1 season/i);
    fireEvent.change(select, { target: { value: '2024' } });
    expect(useAppStore.getState().selectedSeason).toBe(2024);
  });

  it.each([
    ['/drivers', 'Drivers'],
    ['/teams', 'Teams'],
    ['/teams/legends', 'Team Legends'],
    ['/drivers/ver', 'Driver Profile'],
    ['/teams/red-bull', 'Team Profile'],
  ])('shows the right header label on %s', (path, label) => {
    mockUseSeasonBundle.mockReturnValue({ data: null });
    render(
      <MemoryRouter initialEntries={[path]}>
        <Header />
      </MemoryRouter>,
    );
    expect(screen.getByText(label)).toBeInTheDocument();
    expect(screen.queryByText(/season overview/i)).toBeNull();
  });

  it('syncs ?season= query parameter into store on mount', () => {
    mockUseSeasonBundle.mockReturnValue({ data: null });

    render(
      <MemoryRouter initialEntries={['/?season=2023']}>
        <Header />
      </MemoryRouter>,
    );

    expect(useAppStore.getState().selectedSeason).toBe(2023);
  });
});
