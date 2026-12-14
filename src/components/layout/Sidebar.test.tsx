// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { useAppStore } from '@/hooks/useAppStore';

describe('Sidebar component', () => {
  beforeEach(() => {
    useAppStore.setState({ sidebarOpen: true });
  });

  it('renders grouped horizontal race-control navigation', () => {
    render(<MemoryRouter initialEntries={['/standings']}><Sidebar /></MemoryRouter>);
    expect(screen.getByRole('navigation', { name: /main navigation/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /standings/i })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: /tyre strategy/i })).toBeInTheDocument();
    expect(screen.getByText(/race intelligence platform/i)).toBeInTheDocument();
  });

  it('keeps navigation accessible when compact mode hides visible labels', () => {
    useAppStore.setState({ sidebarOpen: false });
    render(<MemoryRouter initialEntries={['/standings']}><Sidebar /></MemoryRouter>);

    expect(screen.getByRole('navigation', { name: /main navigation/i })).toHaveClass('f1-sidebar-compact');
    expect(screen.getByRole('link', { name: 'Standings' })).toBeInTheDocument();
    expect(screen.getByText('Standings')).toHaveClass('sr-only');
  });
});
