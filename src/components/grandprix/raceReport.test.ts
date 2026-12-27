import { describe, expect, it } from 'vitest';
import { buildRaceInsights, findFastestLapForRace, formatReportLapTime } from './raceReport';
import type { GrandPrixRace } from '@/models/grandPrix';

const race: GrandPrixRace = {
  round: 16,
  name: 'Italian Grand Prix',
  circuit: 'Autodromo Nazionale Monza',
  locality: 'Monza',
  country: 'Italy',
  flag: '',
  date: '2025-09-07',
  weekendDates: '05 - 07 Sep',
  isSprint: false,
  status: 'completed',
};

const result = {
  round: 16,
  name: 'Italian Grand Prix',
  date: '2025-09-07',
  circuit: 'Autodromo Nazionale Monza',
  raceLaps: 53,
  results: [
    { pos: 1, driver: 'Max Verstappen', code: 'VER', team: 'Red Bull Racing', points: 25, status: 'Finished', gap: '1:13:24.325', laps: 53 },
    { pos: 2, driver: 'Lando Norris', code: 'NOR', team: 'McLaren', points: 18, status: 'Finished', gap: '+19.207', laps: 53 },
    { pos: 3, driver: 'Oscar Piastri', code: 'PIA', team: 'McLaren', points: 15, status: 'Finished', gap: '+21.351', laps: 53 },
    { pos: 15, driver: 'Oliver Bearman', code: 'BEA', team: 'Haas', points: 0, status: 'Finished', gap: '+2.135', laps: 52 },
    { pos: null, driver: 'Fernando Alonso', code: 'ALO', team: 'Aston Martin', points: 0, status: 'Suspension', gap: null, laps: 24 },
  ],
};

describe('race report insights', () => {
  it('generates three insights from real classification data', () => {
    const insights = buildRaceInsights(race, result, {
      driver_name: 'Lando Norris',
      driver_code: 'NOR',
      team: 'McLaren',
      lap_number: 53,
      lap_time: 81.993,
      grand_prix: 'Italian Grand Prix',
    });
    expect(insights).toHaveLength(3);
    expect(insights[0]).toContain('won by 19.207s');
    expect(insights[1]).toContain('Fastest lap went to Norris');
    expect(insights[1]).toContain('finished P2');
    expect(insights[2]).toContain('McLaren put two cars on the podium');
  });

  it('returns no insights without a classification', () => {
    expect(buildRaceInsights(race, undefined)).toEqual([]);
  });

  it('matches fastest laps by Grand Prix name, not held-round number', () => {
    const laps = [
      { driver_name: 'A', driver_code: 'AAA', team: 'T', lap_number: 1, lap_time: 90, grand_prix: 'Dutch Grand Prix', date: '2025-08-31' },
      { driver_name: 'B', driver_code: 'BBB', team: 'T', lap_number: 2, lap_time: 82, grand_prix: 'Italian Grand Prix', date: '2025-09-07' },
    ];
    expect(findFastestLapForRace(laps, race)?.driver_code).toBe('BBB');
    expect(findFastestLapForRace(laps, { name: 'Spanish Grand Prix', date: '2025-06-01' })).toBeNull();
  });

  it('formats lap times', () => {
    expect(formatReportLapTime(81.993)).toBe('1:21.993');
    expect(formatReportLapTime(null)).toBe('—');
  });
});
