// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { useAppStore } from '@/hooks/useAppStore';

describe('Sidebar component', () => {
  beforeEach(() => {
    useAppStore.setState({ sidebarOpen: true, selectedSeason: 2026 });
  });

  it('renders vertical left sidebar navigation groups and settings footer', () => {
    render(<MemoryRouter initialEntries={['/standings']}><Sidebar /></MemoryRouter>);
    const nav = screen.getByRole('navigation', { name: /main navigation/i });
    expect(nav).toBeInTheDocument();
    expect(nav).toHaveClass('f1-sidebar');
    expect(nav).not.toHaveClass('f1-sidebar-compact');

    expect(screen.getByText('Season')).toBeInTheDocument();
    expect(screen.getByText('Analysis')).toBeInTheDocument();
    expect(screen.getByText('Reference')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /standings/i })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: /tyre strategy/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /track map/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Drivers' })).toHaveAttribute('href', '/drivers');
    expect(screen.getByRole('link', { name: 'Teams' })).toHaveAttribute('href', '/teams');
    expect(screen.getByRole('link', { name: /settings/i })).toBeInTheDocument();
    expect(screen.getByText(/race intelligence platform/i)).toBeInTheDocument();
  });

  it('toggles compact mode cleanly and keeps links accessible', () => {
    render(<MemoryRouter initialEntries={['/standings']}><Sidebar /></MemoryRouter>);

    const toggleBtn = screen.getByRole('button', { name: /collapse sidebar/i });
    fireEvent.click(toggleBtn);
    expect(useAppStore.getState().sidebarOpen).toBe(false);
    expect(screen.getByRole('navigation', { name: /main navigation/i })).toHaveClass('f1-sidebar-compact');
    expect(screen.getByRole('link', { name: 'Standings' })).toBeInTheDocument();
    expect(screen.getByText('Standings')).toHaveClass('sr-only');
  });
});
