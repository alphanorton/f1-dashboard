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

  it('renders navigation sections and toggles collapsed mode', () => {
    render(
      <MemoryRouter initialEntries={['/standings']}>
        <Sidebar />
      </MemoryRouter>,
    );

    expect(screen.getByText('F1 / 2026')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /standings/i })).toHaveAttribute('aria-current', 'page');

    const toggle = screen.getByRole('button', { name: /collapse sidebar/i });
    fireEvent.click(toggle);

    expect(useAppStore.getState().sidebarOpen).toBe(false);
    expect(screen.getByRole('button', { name: /expand sidebar/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /settings/i })).toBeInTheDocument();
  });
});
