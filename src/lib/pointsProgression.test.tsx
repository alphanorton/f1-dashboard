// @vitest-environment jsdom
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { usePointsProgression } from './pointsProgression';
import type { RaceResults } from '@/models/grandPrix';

vi.mock('@/lib/seasonData', () => ({
  useSeasonBundle: vi.fn(() => ({
    data: null,
    isLoading: false,
    error: new Error('bundle unavailable'),
  })),
}));

function wrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe('usePointsProgression', () => {
  it('computes cumulative GP + sprint series and preserves null for missed rounds', () => {
    const results: RaceResults = {
      season: 2026,
      asOfRound: 2,
      asOfDate: '2026-04-01',
      source: 'test',
      pointsSystem: '25-18-15',
      races: {
        1: {
          round: 1,
          name: 'Australian GP',
          date: '2026-03-08',
          circuit: 'Albert Park',
          results: [
            { pos: 1, driver: 'Max Verstappen', code: 'VER', team: 'Red Bull Racing', points: 25, status: 'Finished' },
            { pos: 2, driver: 'Lando Norris', code: 'NOR', team: 'McLaren', points: 18, status: 'Finished' },
          ],
        },
        2: {
          round: 2,
          name: 'Chinese GP',
          date: '2026-03-15',
          circuit: 'Shanghai',
          sprint: [
            { pos: 1, driver: 'Max Verstappen', code: 'VER', team: 'Red Bull Racing', points: 8, status: 'Finished' },
          ],
          results: [
            { pos: 1, driver: 'Max Verstappen', code: 'VER', team: 'Red Bull Racing', points: 25, status: 'Finished' },
          ],
        },
      },
    };

    const { result } = renderHook(
      () =>
        usePointsProgression(2, [
          { code: 'VER', driver: 'Max Verstappen', team: 'Red Bull Racing' },
          { code: 'NOR', driver: 'Lando Norris', team: 'McLaren' },
        ], 2026, results),
      { wrapper },
    );

    expect(result.current.loading).toBe(false);
    expect(result.current.rounds).toHaveLength(2);
    expect(result.current.series[0].points.map((p) => p.value)).toEqual([25, 58]);
    expect(result.current.series[1].points.map((p) => p.value)).toEqual([18, null]);
  });

  it('team-scoped series only accumulates points scored for that team (Lawson split)', () => {
    const results: RaceResults = {
      season: 2026, asOfRound: 3, asOfDate: '2026-04-01', source: 'test',
      pointsSystem: '25-18-15',
      races: {
        1: { round: 1, name: 'Australian GP', date: '2026-03-08', circuit: 'Albert Park',
          results: [{ pos: 5, driver: 'Liam Lawson', code: 'LAW', team: 'Red Bull Racing', points: 14, status: 'Finished' }] },
        2: { round: 2, name: 'Chinese GP', date: '2026-03-15', circuit: 'Shanghai',
          results: [{ pos: 4, driver: 'Liam Lawson', code: 'LAW', team: 'Racing Bulls', points: 40, status: 'Finished' }] },
        3: { round: 3, name: 'Japanese GP', date: '2026-03-29', circuit: 'Suzuka',
          sprint: [{ pos: 2, driver: 'Liam Lawson', code: 'LAW', team: 'Racing Bulls', points: 7, status: 'Finished' }],
          results: [{ pos: 6, driver: 'Liam Lawson', code: 'LAW', team: 'Racing Bulls', points: 30, status: 'Finished' }] },
      },
    };
    const order = [{ code: 'LAW', driver: 'Liam Lawson', team: 'Racing Bulls' }];

    const redBull = renderHook(() => usePointsProgression(1, order, 2026, results, 'Red Bull Racing'), { wrapper });
    // Ends on the 14 scored for Red Bull, then the line stops (null), never 91.
    expect(redBull.result.current.series[0].points.map((pt) => pt.value)).toEqual([14, null, null]);
    expect(redBull.result.current.series[0].team).toBe('Red Bull Racing');

    const racingBulls = renderHook(() => usePointsProgression(1, order, 2026, results, 'Racing Bulls'), { wrapper });
    expect(racingBulls.result.current.series[0].points.map((pt) => pt.value)).toEqual([null, 40, 77]);

    const unscoped = renderHook(() => usePointsProgression(1, order, 2026, results), { wrapper });
    expect(unscoped.result.current.series[0].points.map((pt) => pt.value)).toEqual([14, 54, 91]);
  });

  it('surfaces error state when externalResults is omitted and bundle query errors', () => {
    const { result } = renderHook(() => usePointsProgression(5), { wrapper });
    expect(result.current.error).toBe('bundle unavailable');
    expect(result.current.series).toEqual([]);
  });
});
