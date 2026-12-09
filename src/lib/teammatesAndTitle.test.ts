import { describe, expect, it } from 'vitest';
import { computeTeammatePairs } from './teammates';
import { computeConstructorTitle } from './constructorTitle';

describe('teammates & constructorTitle', () => {
  it('computes teammate head-to-head skipping DNS and double-DNF rounds', () => {
    const pairs = computeTeammatePairs({
      races: {
        1: {
          round: 1,
          name: 'R1',
          results: [
            { pos: 1, code: 'VER', driver: 'Max Verstappen', team: 'Red Bull Racing', status: 'Finished' },
            { pos: 4, code: 'PER', driver: 'Sergio Perez', team: 'Red Bull Racing', status: 'Finished' },
          ],
        },
        2: {
          round: 2,
          name: 'R2',
          results: [
            { pos: null, code: 'VER', driver: 'Max Verstappen', team: 'Red Bull Racing', status: 'DNF' },
            { pos: null, code: 'PER', driver: 'Sergio Perez', team: 'Red Bull Racing', status: 'DNF' },
          ],
        },
        3: {
          round: 3,
          name: 'R3',
          results: [
            { pos: 2, code: 'VER', driver: 'Max Verstappen', team: 'Red Bull Racing', status: 'Finished' },
            { pos: null, code: 'PER', driver: 'Sergio Perez', team: 'Red Bull Racing', status: 'DNS' },
          ],
        },
      },
    });

    expect(pairs).toHaveLength(1);
    expect(pairs[0].compared).toBe(1);
    expect(pairs[0].bothFinished).toBe(1);
    expect(pairs[0].a.code).toBe('PER');
    expect(pairs[0].b.code).toBe('VER');
    expect(pairs[0].bAhead).toBe(1);
    expect(pairs[0].aAvg).toBe(4);
    expect(pairs[0].bAvg).toBe(1);
  });

  it('computes constructor title clinch math across regular and sprint rounds', () => {
    expect(computeConstructorTitle([], [])).toBeNull();
    const res = computeConstructorTitle(
      [
        { name: 'McLaren', shortName: 'McLaren', points: 600 },
        { name: 'Ferrari', shortName: 'Ferrari', points: 500 },
      ],
      [
        { status: 'completed', isSprint: false },
        { status: 'upcoming', isSprint: true },
      ],
    );
    expect(res).toMatchObject({ gap: 100, maxLeft: 58, remainingCount: 1, clinched: true });
  });
});
