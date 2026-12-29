// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ChampionHero } from './ChampionHero';
import type { ResultsFile } from '@/lib/teammates';

const drivers = [
  { code: 'ANT', name: 'Kimi Antonelli', team: 'Mercedes', points: 442, driverNumber: 12, nationality: 'IT', sprintPoints: 31 },
  { code: 'VER', name: 'Max Verstappen', team: 'Red Bull Racing', points: 341, driverNumber: 3, nationality: 'NL', sprintPoints: 20 },
];

const races = [
  { round: 1, status: 'completed' },
  { round: 2, status: 'completed' },
];

const results: ResultsFile = {
  races: {
    '1': {
      round: 1,
      name: 'Australian Grand Prix',
      results: [
        { pos: 1, code: 'ANT', driver: 'Kimi Antonelli', team: 'Mercedes', status: 'Finished', points: 25 },
        { pos: 2, code: 'VER', driver: 'Max Verstappen', team: 'Red Bull Racing', status: 'Finished', points: 18 },
      ],
    },
    '2': {
      round: 2,
      name: 'Chinese Grand Prix',
      results: [
        { pos: 2, code: 'ANT', driver: 'Kimi Antonelli', team: 'Mercedes', status: 'Finished', points: 18 },
        { pos: 1, code: 'VER', driver: 'Max Verstappen', team: 'Red Bull Racing', status: 'Finished', points: 25 },
      ],
    },
  },
};

describe('ChampionHero component', () => {
  it('renders nothing when the championship is not yet clinched', () => {
    const openRaces = [
      { round: 1, status: 'completed' },
      { round: 2, status: 'upcoming' },
      { round: 3, status: 'upcoming' },
      { round: 4, status: 'upcoming' },
      { round: 5, status: 'upcoming' },
      { round: 6, status: 'upcoming' },
    ];
    const { container } = render(<ChampionHero drivers={drivers} races={openRaces} results={results} season={2026} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders champion identity, stats, sprint note, and opens share dialog on click', async () => {
    render(<ChampionHero drivers={drivers} races={races} results={results} season={2026} />);

    expect(screen.getByRole('region', { name: 'Kimi Antonelli, 2026 World Champion' })).toBeInTheDocument();
    expect(screen.getByText('Kimi Antonelli')).toBeInTheDocument();
    expect(screen.getByText('Includes 31 sprint points.')).toBeInTheDocument();
    expect(screen.getByText('GP wins')).toBeInTheDocument();
    expect(screen.getByText('Podiums')).toBeInTheDocument();

    const shareButton = screen.getByRole('button', { name: /share champion card/i });
    fireEvent.click(shareButton);
    expect(await screen.findByRole('dialog', {}, { timeout: 5000 })).toBeInTheDocument();
  });
});
