import { describe, expect, it } from 'vitest';
import {
  layoutReferenceNote,
  selectLayoutVariant,
  type TrackLayoutVariantsFile,
} from './trackLayoutVariants';
import variantsFile from '../../public/data/track-layout-variants.json';

const file = variantsFile as unknown as TrackLayoutVariantsFile;

describe('layout variants', () => {
  it('selects the variant for pre-change seasons only', () => {
    expect(selectLayoutVariant(file, 'albert_park', 2021)?.id).toBe('pre-2022');
    expect(selectLayoutVariant(file, 'albert_park', 2022)).toBeNull();
    expect(selectLayoutVariant(file, 'catalunya', 2022)?.lengthKm).toBeCloseTo(4.675);
    expect(selectLayoutVariant(file, 'catalunya', 2023)).toBeNull();
    expect(selectLayoutVariant(file, 'marina_bay', 2021)?.turns).toBe(23);
    expect(selectLayoutVariant(file, 'marina_bay', 2025)).toBeNull();
    // Red Bull Ring F1 layout did not change (chicane is motorcycle-only).
    expect(selectLayoutVariant(file, 'red_bull_ring', 2021)).toBeNull();
    expect(selectLayoutVariant(file, 'monza', 2021)).toBeNull();
    expect(selectLayoutVariant(null, 'albert_park', 2021)).toBeNull();
  });

  it('bundled variants carry OSM outlines except Marina Bay', () => {
    // Albert Park pre-2022 and Catalunya final-chicane outlines are
    // derived from OpenStreetMap centre-line geometry (ODbL).
    for (const id of ['albert_park', 'catalunya']) {
      const variant = file.circuits[id].variants[0];
      expect(variant.path).not.toBeNull();
      expect(variant.path?.source).toBe('openstreetmap');
      expect(variant.path?.attribution).toMatch(/OpenStreetMap/);
      expect(variant.unavailableReason).toBeUndefined();
    }
    // Marina Bay pre-2023 cannot be derived from current OSM data; it
    // stays an honest specs/reference entry with the reason recorded.
    const marina = file.circuits.marina_bay.variants[0];
    expect(marina.path).toBeNull();
    expect(marina.unavailableReason).toMatch(/OpenStreetMap/);
  });

  it('reference note states old and current specs', () => {
    // Marina Bay still has no historical outline: reference wording.
    const marina = selectLayoutVariant(file, 'marina_bay', 2022)!;
    const marinaNote = layoutReferenceNote(marina, 2022, { lengthKm: 4.94, turns: 19 });
    expect(marinaNote).toMatch(/5\.063 km, 23 turns, 61 laps/);
    expect(marinaNote).toMatch(/current layout shown as a reference/);
    expect(marinaNote).toMatch(/not the 2022 circuit/);
    // Catalunya now shows its season-correct chicane outline.
    const catalunya = selectLayoutVariant(file, 'catalunya', 2022)!;
    const note = layoutReferenceNote(catalunya, 2022, { lengthKm: 4.657, turns: 14 });
    expect(note).toMatch(/4\.675 km, 16 turns, 66 laps/);
    expect(note).toMatch(/Showing the final-chicane layout outline used in 2022/);
  });

  it('variant with a sourced outline is used and labelled season-correct', () => {
    const withPath: TrackLayoutVariantsFile = {
      generatedAt: '',
      source: 'test',
      circuits: {
        albert_park: {
          variants: [
            {
              id: 'pre-2022',
              label: 'Pre-2022 layout',
              seasons: { from: 2021, to: 2021 },
              lengthKm: 5.303,
              turns: 16,
              laps: 58,
              path: { w: 960, h: 720, d: 'M1,2C3,4 5,6 7,8Z', bbox: [0, 0, 10, 10] },
              source: 'test source',
            },
          ],
        },
      },
    };
    const variant = selectLayoutVariant(withPath, 'albert_park', 2021)!;
    expect(variant.path).not.toBeNull();
    expect(layoutReferenceNote(variant, 2021, { lengthKm: 5.278, turns: 14 })).toMatch(
      /Showing the pre-2022 layout outline used in 2021/,
    );
    // Malformed outline falls back to no-outline reference mode.
    const broken = structuredClone(withPath);
    (broken.circuits.albert_park.variants[0].path as { d: string }).d = '';
    expect(selectLayoutVariant(broken, 'albert_park', 2021)?.path).toBeNull();
  });
});
