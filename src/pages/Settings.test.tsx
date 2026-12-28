// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Settings } from './Settings';
import { useAppStore } from '@/hooks/useAppStore';

describe('Settings page', () => {
  beforeEach(() => {
    localStorage.clear();
    useAppStore.setState({ sidebarOpen: true, motionMode: 'auto', selectedSeason: 2026 });
  });

  it('toggles navigation density, switches motion modes, and clears caches', () => {
    const queryClient = new QueryClient();
    const clearSpy = vi.spyOn(queryClient, 'clear');

    render(
      <QueryClientProvider client={queryClient}>
        <Settings />
      </QueryClientProvider>,
    );

    expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument();

    const navigationSwitch = screen.getByRole('switch', { name: /expanded navigation/i });
    fireEvent.click(navigationSwitch);
    expect(useAppStore.getState().sidebarOpen).toBe(false);

    const minimalRadio = screen.getByRole('radio', { name: 'Minimal' });
    fireEvent.click(minimalRadio);
    expect(useAppStore.getState().motionMode).toBe('reduced');

    localStorage.setItem('f1_gp_cache_test', '1');
    const clearBtn = screen.getByRole('button', { name: /clear cache/i });
    fireEvent.click(clearBtn);

    expect(clearSpy).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().motionMode).toBe('auto');
    expect(screen.getByRole('button', { name: /cleared/i })).toBeInTheDocument();
  });

  it('explains data sources, methodology, credits, and has no live-timing claim', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Settings />
      </QueryClientProvider>,
    );
    expect(screen.getByText(/Historical telemetry \(post-session\)/i)).toBeInTheDocument();
    expect(screen.queryByText(/^Live timing/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Data sources & methodology/i)).toBeInTheDocument();
    expect(screen.getByText(/unofficial fan project, not affiliated/i)).toBeInTheDocument();
    expect(screen.getByText(/Jolpica F1 API/i)).toBeInTheDocument();
    expect(screen.getAllByText(/restricted while a session is running/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/forecast at the circuit/i)).toBeInTheDocument();
    expect(screen.getByText(/Last updated:/i)).toBeInTheDocument();
    expect(screen.getAllByText(/image credits/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/Wikimedia Commons/i)).toBeInTheDocument();
    expect(screen.getByText(/CREDITS\.md/i)).toBeInTheDocument();
  });
});
