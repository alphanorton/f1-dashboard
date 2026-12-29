// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { existsSync } from 'node:fs';
import { TEAM_LEGENDS, getTeamLegendByTeamId } from '@/lib/teamLegends';
import { TeamLegends } from './TeamLegends';

describe('TeamLegends archive and dataset', () => {
  it('contains exactly 11 entries with bundled WebP images and CC BY / CC BY-SA credits', () => {
    expect(TEAM_LEGENDS).toHaveLength(11);
    const ids = new Set(TEAM_LEGENDS.map((entry) => entry.teamId));
    expect(ids.size).toBe(11);

    for (const entry of TEAM_LEGENDS) {
      expect(entry.team).toBeTruthy();
      expect(entry.years).toBeTruthy();
      expect(entry.rationale).toBeTruthy();
      expect(entry.imagePath.startsWith('/legends/')).toBe(true);
      expect(entry.imagePath.endsWith('.webp')).toBe(true);
      expect(existsSync(`public${entry.imagePath}`)).toBe(true);
      expect(entry.imageAuthor).toBeTruthy();
      expect(entry.imageLicense).toMatch(/^CC BY(-SA)? \d+\.\d+$/);
      expect(entry.imageLicenseUrl).toMatch(/^https:\/\/creativecommons\.org\/licenses\/by(-sa)?\//);
      expect(entry.imageSourceUrl).toContain('commons.wikimedia.org');
    }
  });

  it('resolves legends by canonical id, display name, and predecessor aliases', () => {
    expect(getTeamLegendByTeamId('mclaren')?.legend).toBe('Ayrton Senna');
    expect(getTeamLegendByTeamId('Red Bull Racing')?.legend).toBe('Max Verstappen');
    expect(getTeamLegendByTeamId('alphatauri')?.legend).toBe('Pierre Gasly');
    expect(getTeamLegendByTeamId('sauber')?.legend).toBe('Robert Kubica');
    expect(getTeamLegendByTeamId('cadillac')?.isFirstSeason).toBe(true);
    expect(getTeamLegendByTeamId('cadillac')?.legend).toBeNull();
    expect(getTeamLegendByTeamId('nonexistent')).toBeNull();
  });

  it('renders all 11 legend cards with profile links, lazy images, credits, and honest Cadillac entry', () => {
    render(
      <MemoryRouter initialEntries={['/teams/legends']}>
        <TeamLegends />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Team Legends Archive' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Ayrton Senna' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Lewis Hamilton' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Michael Schumacher' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Max Verstappen' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Nigel Mansell' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Romain Grosjean' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Pierre Gasly' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Robert Kubica' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'No legend yet' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { name: 'Fernando Alonso' })).toHaveLength(2);

    expect(screen.getByText(/Renault era lineage/i)).toBeInTheDocument();
    expect(screen.getByText(/AlphaTauri era lineage/i)).toBeInTheDocument();
    expect(screen.getByText(/Sauber era lineage/i)).toBeInTheDocument();
    expect(screen.getByText(/Sergio Pérez and Valtteri Bottas/i)).toBeInTheDocument();

    for (const entry of TEAM_LEGENDS) {
      expect(screen.getByRole('link', { name: `View ${entry.team} team profile` })).toHaveAttribute(
        'href',
        `/teams/${entry.teamId}`,
      );
    }

    const images = screen.getAllByRole('img');
    expect(images.length).toBeGreaterThanOrEqual(11);
    for (const img of images.filter((el) => el.getAttribute('src')?.startsWith('/legends/'))) {
      expect(img).toHaveAttribute('loading', 'lazy');
    }
  });
});
