// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { MobileTabBar } from './MobileTabBar';

describe('MobileTabBar More sheet', () => {
  it('groups live/replay first, then analysis and explore with profile entry', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <MobileTabBar />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: /more pages/i }));

    expect(screen.getByRole('heading', { name: /live & replay/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /analysis/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /explore/i })).toBeInTheDocument();

    expect(screen.getByRole('link', { name: /live timing/i })).toHaveAttribute('href', '/live');
    expect(screen.getByRole('link', { name: /session replay/i })).toHaveAttribute('href', '/replay');
    expect(screen.getByRole('link', { name: /pit stops/i })).toHaveAttribute('href', '/pit-stops');
    expect(
      screen.getByRole('link', { name: /driver & team profiles/i }),
    ).toHaveAttribute('href', '/standings');
    expect(screen.getByRole('link', { name: /settings/i })).toHaveAttribute('href', '/settings');
  });
});
