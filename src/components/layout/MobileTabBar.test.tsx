// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { MobileTabBar } from './MobileTabBar';

describe('MobileTabBar', () => {
  it('exposes Drivers and Teams in the More sheet', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <MobileTabBar />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: /more pages/i }));
    expect(screen.getByRole('link', { name: /drivers/i })).toHaveAttribute('href', '/drivers');
    expect(screen.getByRole('link', { name: /teams/i })).toHaveAttribute('href', '/teams');
    expect(screen.getByRole('link', { name: /track map/i })).toHaveAttribute('href', '/track-map');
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
