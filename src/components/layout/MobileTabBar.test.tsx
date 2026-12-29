// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { MobileTabBar } from './MobileTabBar';

describe('MobileTabBar More sheet', () => {
  it('groups live/replay first, then analysis and explore with profile entry', async () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <MobileTabBar />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: /more pages/i }));

    expect(await screen.findByRole('heading', { name: /live & replay/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /analysis/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /explore/i })).toBeInTheDocument();

    expect(screen.getByRole('link', { name: /live timing/i })).toHaveAttribute('href', '/live');
    expect(screen.getByRole('link', { name: /session replay/i })).toHaveAttribute('href', '/replay');
    expect(screen.getByRole('link', { name: /pit stops/i })).toHaveAttribute('href', '/pit-stops');
    expect(screen.getByRole('link', { name: /drivers/i })).toHaveAttribute('href', '/drivers');
    expect(screen.getByRole('link', { name: /teams/i })).toHaveAttribute('href', '/teams');
    expect(screen.getByRole('link', { name: /settings/i })).toHaveAttribute('href', '/settings');
  });

  it('marks More active on driver/team profile pages', () => {
    render(
      <MemoryRouter initialEntries={['/drivers/ver']}>
        <MobileTabBar />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: /more pages/i })).toHaveAttribute('aria-expanded', 'true');
  });
});
