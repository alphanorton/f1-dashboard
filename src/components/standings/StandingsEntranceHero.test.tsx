// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { StandingsEntranceHero, formatPoints } from './StandingsEntranceHero';

const topDrivers = [
  { code: 'NOR', name: 'Lando Norris', team: 'McLaren', points: 423 },
  { code: 'VER', name: 'Max Verstappen', team: 'Red Bull Racing', points: 421 },
  { code: 'PIA', name: 'Oscar Piastri', team: 'McLaren', points: 410 },
];

describe('StandingsEntranceHero', () => {
  it('fills the side panels with the champion, top three and constructors leader from real data', () => {
    render(
      <StandingsEntranceHero
        season={2025}
        leadDriver={{ ...topDrivers[0], wins: 7, podiums: 18 }}
        isChampion
        topDrivers={topDrivers}
        leadConstructor={{ name: 'McLaren', points: 833, gapToSecond: 364, isChampion: true }}
        rounds={{ completed: 24, total: 24 }}
        activeTab="drivers"
        onSelectTab={vi.fn()}
        replayTick={0}
      />,
    );

    expect(screen.getByRole('heading', { name: /2025 championship standings/i })).toBeInTheDocument();
    expect(screen.getByText('2025 World Champion')).toBeInTheDocument();
    expect(screen.getByText('2025 title decided')).toBeInTheDocument();
    expect(screen.getByText('All 24 rounds complete')).toBeInTheDocument();
    // Leader card: points, gap over P2, wins/podiums.
    // 423 appears in both the leader card and the P1 podium row.
    expect(screen.getAllByText('423')).toHaveLength(2);
    expect(screen.getByText('+2 pts')).toBeInTheDocument();
    expect(screen.getByText('Wins')).toBeInTheDocument();
    expect(screen.getByText('18')).toBeInTheDocument();
    // Mini podium + constructors' champion.
    expect(screen.getByText('Oscar Piastri')).toBeInTheDocument();
    expect(screen.getByText('2025 constructors’ champion')).toBeInTheDocument();
    expect(screen.getByText('833')).toBeInTheDocument();
    expect(screen.getByText('+364 pts')).toBeInTheDocument();
  });

  it('labels an undecided season as leader with rounds progress, and wires the CTA', () => {
    const onSelectTab = vi.fn();
    render(
      <StandingsEntranceHero
        season={2026}
        leadDriver={{ code: 'ANT', name: 'Kimi Antonelli', team: 'Mercedes', points: 100.5 }}
        topDrivers={[
          { code: 'ANT', name: 'Kimi Antonelli', team: 'Mercedes', points: 100.5 },
          { code: 'RUS', name: 'George Russell', team: 'Mercedes', points: 100.5 },
        ]}
        leadConstructor={{ name: 'Mercedes', points: 201, gapToSecond: null }}
        rounds={{ completed: 5, total: 24 }}
        activeTab="drivers"
        onSelectTab={onSelectTab}
        replayTick={0}
      />,
    );

    expect(screen.getByText('Championship leader')).toBeInTheDocument();
    expect(screen.getByText('5 of 24 rounds complete')).toBeInTheDocument();
    expect(screen.getByText('Level')).toBeInTheDocument();
    expect(screen.getByText('Constructors’ leader')).toBeInTheDocument();
    // No wins/podiums in the data: the stats are omitted, not invented.
    expect(screen.queryByText('Wins')).toBeNull();
    expect(screen.queryByText(/clear of P2/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /compare drivers/i }));
    expect(onSelectTab).toHaveBeenCalledWith('comparison');
  });

  it('explains held races vs scheduled rounds when rounds were cancelled', () => {
    render(
      <StandingsEntranceHero
        season={2026}
        leadDriver={{ code: 'ANT', name: 'Kimi Antonelli', team: 'Mercedes', points: 442 }}
        topDrivers={topDrivers}
        leadConstructor={{ name: 'Mercedes', points: 736, gapToSecond: 191 }}
        rounds={{ completed: 23, total: 23, scheduled: 25, cancelled: 2, finalRound: 25 }}
        activeTab="drivers"
        onSelectTab={vi.fn()}
        replayTick={0}
      />,
    );
    // Not "All 23 rounds complete", which contradicted R21-R25 labels.
    expect(screen.getByText('All 23 held races complete · scheduled rounds R1\u2013R25 (2 cancelled)')).toBeInTheDocument();
    expect(screen.queryByText('All 23 rounds complete')).toBeNull();
  });

  it('renders headline only when standings data is absent', () => {
    render(<StandingsEntranceHero season={2024} leadDriver={null} replayTick={0} />);
    expect(screen.getByRole('heading', { name: /2024 championship standings/i })).toBeInTheDocument();
    expect(screen.queryByText(/championship leader/i)).toBeNull();
    expect(screen.queryByText(/top three/i)).toBeNull();
  });

  it('formats points without inventing precision', () => {
    expect(formatPoints(423)).toBe('423');
    expect(formatPoints(395.5)).toBe('395.5');
    expect(formatPoints(395.5 - 388)).toBe('7.5');
    expect(formatPoints(0)).toBe('0');
  });
});
