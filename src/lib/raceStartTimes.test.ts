import { describe, expect, it } from 'vitest';
import { getRaceStartTime } from './raceStartTimes.ts';

describe('raceStartTimes', () => {
  it('returns the exact-season table entry as confirmed', () => {
    const start = getRaceStartTime(
      { name: 'British Grand Prix', circuit: 'Silverstone Circuit', locality: 'Silverstone' },
      2026,
    );
    expect(start).toMatchObject({ time: '15:00', timezone: 'BST', zone: 'Europe/London', tableSeason: 2026, provisional: false });
  });

  it('marks a future season as provisional, based on the latest table', () => {
    const start = getRaceStartTime(
      { name: 'British Grand Prix', circuit: 'Silverstone Circuit', locality: 'Silverstone' },
      2027,
    );
    expect(start).toMatchObject({ time: '15:00', tableSeason: 2026, provisional: true });
  });

  it('matches substitute circuits by locality before the GP name', () => {
    // 2026 Bahrain GP ran at Sepang, Malaysia: MYT, not Bahrain AST.
    const start = getRaceStartTime(
      { name: 'Bahrain Grand Prix in Malaysia', circuit: 'Sepang International Circuit', locality: 'Sepang, Selangor' },
      2026,
    );
    expect(start).toMatchObject({ timezone: 'MYT', zone: 'Asia/Kuala_Lumpur' });
  });

  it('returns undefined for an unknown circuit instead of guessing', () => {
    expect(getRaceStartTime({ name: 'Nowhere Grand Prix', circuit: 'Unknown Ring' }, 2026)).toBeUndefined();
  });
});
