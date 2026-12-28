// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LapTelemetry } from './LapTelemetry';
import { useAppStore } from '@/hooks/useAppStore';

const mockFetchOpenF1 = vi.fn();

vi.mock('@/lib/openf1Client', async () => {
  const actual = await vi.importActual<typeof import('@/lib/openf1Client')>('@/lib/openf1Client');
  return {
    ...actual,
    fetchOpenF1: (...args: unknown[]) => mockFetchOpenF1(...args),
  };
});

function renderTelemetry() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <LapTelemetry />
    </QueryClientProvider>,
  );
}

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

describe('LapTelemetry page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    useAppStore.setState({ selectedSeason: 2025 });
  });

  it('loads meetings, sessions, drivers, laps, and telemetry comparison cards', async () => {
    mockFetchOpenF1.mockImplementation(async (path: string) => {
      if (path.startsWith('/meetings')) {
        return [
          {
            meeting_key: 1200,
            meeting_name: 'Bahrain Grand Prix',
            country_name: 'Bahrain',
            location: 'Sakhir',
            date_start: '2025-03-01T00:00:00Z',
          },
        ];
      }
      if (path.startsWith('/sessions')) {
        return [
          {
            session_key: 9200,
            meeting_key: 1200,
            session_name: 'Qualifying',
            session_type: 'Qualifying',
            date_start: '2025-03-01T14:00:00Z',
          },
        ];
      }
      if (path.startsWith('/drivers')) {
        return [
          { driver_number: 1, name_acronym: 'VER', full_name: 'Max Verstappen', team_name: 'Red Bull Racing', team_colour: '3671C6' },
          { driver_number: 4, name_acronym: 'NOR', full_name: 'Lando Norris', team_name: 'McLaren', team_colour: 'FF8000' },
        ];
      }
      if (path.startsWith('/laps')) {
        return [
          {
            lap_number: 12,
            lap_duration: 89.45,
            duration_sector_1: 28.5,
            duration_sector_2: 37.2,
            duration_sector_3: 23.75,
            is_pit_out_lap: false,
            date_start: '2025-03-01T14:20:00.000Z',
          },
        ];
      }
      if (path.startsWith('/car_data')) {
        const start = Date.parse('2025-03-01T14:20:00.000Z');
        return Array.from({ length: 61 }, (_, i) => ({
          date: new Date(start + i * 1500).toISOString(),
          speed: i % 15 === 0 ? 120 : 295 + (i % 5),
          throttle: i % 15 === 0 ? 20 : 100,
          brake: i % 15 === 0 ? 90 : 0,
          n_gear: i % 15 === 0 ? 3 : 8,
          rpm: i % 15 === 0 ? 8200 : 11900,
          drs: i % 10 < 3 ? 12 : 0,
        }));
      }
      return [];
    });

    renderTelemetry();

    expect(await screen.findByRole('heading', { name: /lap telemetry/i })).toBeInTheDocument();
    // Wait for the actual chart heading, not the "speed traces" phrase in the page subtitle.
    expect(await screen.findByRole('heading', { name: /speed trace \(km\/h\)/i })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: /time delta/i })).toBeInTheDocument();
    expect(screen.getByText(/peak speed trap/i)).toBeInTheDocument();
    expect(screen.getByText(/Why 2023 onwards here/i)).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: /where time was lost/i })).toBeInTheDocument();
    expect(screen.getByText(/channel fidelity/i)).toBeInTheDocument();

    const replayBtn = screen.queryByRole('button', { name: /replay reveal/i });
    if (replayBtn) {
      fireEvent.click(replayBtn);
      expect(await screen.findByRole('heading', { name: /speed trace \(km\/h\)/i })).toBeInTheDocument();
    }
  });

  it('renders error state when OpenF1 meetings fail', async () => {
    mockFetchOpenF1.mockRejectedValue(new Error('OpenF1 unreachable'));
    renderTelemetry();
    expect(await screen.findByText(/could not reach openf1/i)).toBeInTheDocument();
  });
});
