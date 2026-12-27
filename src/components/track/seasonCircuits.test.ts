import { describe, expect, it } from 'vitest';
import {
  buildSeasonCircuitList,
  circuitIdForCalendarName,
  computeRaceDistanceKm,
  type SeasonCircuit,
} from './seasonCircuits';
import type { GrandPrixRace } from '@/models/grandPrix';

function archive(id: string, name: string): SeasonCircuit {
  return {
    id,
    name,
    country: 'X',
    city: 'Y',
    length: 5,
    laps: 60,
    turns: 15,
    capacity: 1000,
    lapRecord: '1:30.000 (A, 2020)',
    maxGForce: '5G',
    sectors: 3,
    corners: [],
  };
}

function race(round: number, name: string, circuit: string, status: GrandPrixRace['status'] = 'completed'): GrandPrixRace {
  return {
    round,
    name,
    circuit,
    locality: 'L',
    country: 'C',
    flag: '',
    date: '2025-01-01',
    weekendDates: '01 Jan',
    isSprint: false,
    status,
  };
}

describe('season circuit list', () => {
  it('derives the 2025 list from its calendar: Imola/Bahrain/Jeddah in, Madrid/Sepang out', () => {
    const archiveCircuits = [
      archive('albert_park', 'Albert Park Circuit'),
      archive('monza', 'Autodromo Nazionale Monza'),
      archive('madring', 'MADRING (Madrid)'),
      archive('sepang', 'Sepang International Circuit'),
      archive('lusail', 'Lusail International Circuit'),
    ];
    const calendar2025 = [
      race(1, 'Australian Grand Prix', 'Albert Park Circuit'),
      race(4, 'Bahrain Grand Prix', 'Bahrain International Circuit'),
      race(5, 'Saudi Arabian Grand Prix', 'Jeddah Corniche Circuit'),
      race(7, 'Emilia Romagna Grand Prix', 'Autodromo Enzo e Dino Ferrari'),
      race(16, 'Italian Grand Prix', 'Autodromo Nazionale Monza'),
      race(23, 'Qatar Grand Prix', 'Losail International Circuit'),
    ];
    const { circuits, unmatched } = buildSeasonCircuitList(archiveCircuits, calendar2025);
    expect(circuits.map((c) => c.id)).toEqual([
      'albert_park',
      'bahrain',
      'jeddah',
      'imola',
      'monza',
      'lusail',
    ]);
    expect(unmatched).toEqual([]);
    const imola = circuits.find((c) => c.id === 'imola');
    expect(imola?.length).toBe(4.909);
    expect(computeRaceDistanceKm(imola!)).toBeCloseTo(309.267, 3);
  });

  it('excludes cancelled races and reports unmatched circuits', () => {
    const { circuits, unmatched } = buildSeasonCircuitList(
      [archive('monza', 'Autodromo Nazionale Monza')],
      [
        race(1, 'Italian Grand Prix', 'Autodromo Nazionale Monza'),
        race(2, 'Bahrain Grand Prix', 'Bahrain International Circuit', 'cancelled'),
        race(3, 'Mystery Grand Prix', 'Nowhere Ring'),
      ],
    );
    expect(circuits.map((c) => c.id)).toEqual(['monza']);
    expect(unmatched.map((r) => r.name)).toEqual(['Mystery Grand Prix']);
  });

  it('maps calendar names to ids including aliases', () => {
    expect(circuitIdForCalendarName('Madring Circuit')).toBe('madring');
    expect(circuitIdForCalendarName('Losail International Circuit')).toBe('lusail');
    expect(circuitIdForCalendarName('Autódromo José Carlos Pace')).toBe('interlagos');
    expect(circuitIdForCalendarName('Nowhere')).toBeNull();
  });

  it('computes race distance from length x laps when the dataset omits it', () => {
    expect(computeRaceDistanceKm({ length: 5.793, laps: 53 })).toBeCloseTo(307.029, 3);
    expect(computeRaceDistanceKm({ length: 5.543, laps: 56, raceDistance: 310.398 })).toBe(310.398);
    expect(computeRaceDistanceKm({ length: 0, laps: 53 })).toBeNull();
    expect(computeRaceDistanceKm({})).toBeNull();
  });
});
