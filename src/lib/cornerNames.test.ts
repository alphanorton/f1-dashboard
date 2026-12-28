import { describe, expect, it } from 'vitest';
import { CORNER_NAMES, cornerNamesFor, mappedOfficialCorner } from './cornerNames';

describe('curated corner names', () => {
  it('covers every circuit in the 2021-2026 window with a source', () => {
    expect(Object.keys(CORNER_NAMES)).toHaveLength(30);
    for (const [id, entry] of Object.entries(CORNER_NAMES)) {
      expect(entry.source, id).toMatch(/Wikipedia/);
      expect(entry.turns, id).toBeGreaterThan(0);
      for (const corner of entry.corners) {
        expect(corner.number, id).toBeGreaterThanOrEqual(1);
        expect(corner.number, id).toBeLessThanOrEqual(entry.turns);
        expect(corner.name.length, id).toBeGreaterThan(2);
      }
      const numbers = entry.corners.map((c) => c.number);
      expect(new Set(numbers).size, id).toBe(numbers.length);
    }
  });

  it('named coverage is substantial but unnamed circuits stay empty', () => {
    const named = Object.values(CORNER_NAMES).reduce((n, e) => n + e.corners.length, 0);
    expect(named).toBeGreaterThanOrEqual(90);
    for (const id of ['jeddah', 'miami', 'las_vegas', 'sochi', 'istanbul_park', 'madring']) {
      expect(cornerNamesFor(id)?.corners, id).toEqual([]);
      expect(cornerNamesFor(id)?.note, id).toBeTruthy();
    }
  });

  it('mapping to markers only when counts match official turns', () => {
    // Spa measured zones (19) match official turns: names attach.
    expect(mappedOfficialCorner('spa', 1, 19)?.name).toBe('La Source');
    expect(mappedOfficialCorner('spa', 3, 19)?.name).toBe('Eau Rouge');
    // Suzuka measured zones (21) do not match 18 turns: no attachment.
    expect(mappedOfficialCorner('suzuka', 15, 21)).toBeNull();
    expect(mappedOfficialCorner('suzuka', 15, 18)?.name).toBe('130R');
    // Unnamed turn in a matching circuit stays unnamed.
    expect(mappedOfficialCorner('spa', 2, 19)).toBeNull();
    expect(mappedOfficialCorner('nowhere', 1, 10)).toBeNull();
  });
});
