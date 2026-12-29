// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LapTelemetry } from './LapTelemetry';
import { useAppStore } from '@/hooks/useAppStore';
import { clearOpenF1SnapshotCaches } from '@/lib/openf1Snapshots';

const mockFetchOpenF1 = vi.fn();
const mockFetchStaticJson = vi.fn();

vi.mock('@/hooks/useCachedData', () => ({
  fetchStaticJson: (...args: unknown[]) => mockFetchStaticJson(...args),
}));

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
    clearOpenF1SnapshotCaches();
    // No bundled snapshot by default: these tests exercise the API fallback.
    mockFetchStaticJson.mockRejectedValue(new Error('404'));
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


  it('serves a bundled snapshot without calling the OpenF1 API', async () => {
    const lapStartMs = Date.parse('2025-03-01T14:20:00.000Z');
    const samples = Array.from({ length: 61 }, (_, i) => [
      i * 1500,
      i % 15 === 0 ? 120 : 295 + (i % 5),
      i % 15 === 0 ? 20 : 100,
      i % 15 === 0 ? 90 : 0,
      i % 15 === 0 ? 3 : 8,
      i % 15 === 0 ? 8200 : 11900,
      i % 10 < 3 ? 12 : 0,
    ]);
    mockFetchStaticJson.mockImplementation(async (path: string) => {
      if (path === '/data/openf1/2025/index.json') {
        return {
          snapshotVersion: 1,
          season: 2025,
          generatedAt: new Date().toISOString(),
          meetings: [
            {
              meeting_key: 1200,
              meeting_name: 'Bahrain Grand Prix',
              meeting_official_name: 'Bahrain Grand Prix',
              location: 'Sakhir',
              country_name: 'Bahrain',
              country_code: 'BHR',
              circuit_short_name: 'Sakhir',
              date_start: '2025-03-01T00:00:00Z',
              date_end: '2025-03-02T00:00:00Z',
              is_cancelled: false,
              sessions: [
                {
                  session_key: 9200,
                  meeting_key: 1200,
                  session_name: 'Qualifying',
                  session_type: 'Qualifying',
                  date_start: '2025-03-01T14:00:00Z',
                  date_end: '2025-03-01T15:00:00Z',
                  is_cancelled: false,
                  bundled: { drivers: true, stints: false, classification: false, laps: true, raceControl: false, telemetryPresets: [1, 4] },
                },
              ],
            },
          ],
        };
      }
      if (path === '/data/openf1/2025/1200.json') {
        return {
          snapshotVersion: 1,
          season: 2025,
          meeting_key: 1200,
          sessions: {
            '9200': {
              drivers: [
                [1, 'VER', 'M VERSTAPPEN', 'Max VERSTAPPEN', 'Max', 'Verstappen', 'Red Bull Racing', '3671C6', 'NED'],
                [4, 'NOR', 'L NORRIS', 'Lando NORRIS', 'Lando', 'Norris', 'McLaren', 'FF8000', 'GBR'],
              ],
              lapsBaseMs: lapStartMs - 1200000,
              laps: [
                [1, 12, 89450, 28500, 37200, 23750, 0, 1200000],
                [4, 12, 90100, 28800, 37400, 23900, 0, 1205000],
              ],
              telemetryPresets: {
                '1': { lapNumber: 12, samples },
                '4': { lapNumber: 12, samples },
              },
            },
          },
        };
      }
      throw new Error('404');
    });
    mockFetchOpenF1.mockRejectedValue(new Error('API must not be called for bundled data'));

    renderTelemetry();

    expect(await screen.findByRole('heading', { name: /speed trace \(km\/h\)/i })).toBeInTheDocument();
    expect(mockFetchOpenF1).not.toHaveBeenCalled();
  });

  it('renders error state when OpenF1 meetings fail', async () => {
    mockFetchOpenF1.mockRejectedValue(new Error('OpenF1 unreachable'));
    renderTelemetry();
    expect(await screen.findByText(/could not reach openf1/i)).toBeInTheDocument();
  });
});
