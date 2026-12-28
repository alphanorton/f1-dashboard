import { isValidTrackPath, type TrackPath } from './trackPaths';

/**
 * Season-specific circuit layout variants (e.g. Albert Park pre-2022).
 *
 * The bundled data (`/public/data/track-layout-variants.json`) records, per
 * circuit, the layouts that changed inside the 2021-2026 window with their
 * published specs. A variant carries an outline `path` only when a free
 * centre-line source for that historical layout has actually been sourced
 * and verified; until then `path` is null with the reason, and the UI
 * shows the current layout explicitly labelled as a reference — never
 * presented as that season's circuit.
 */

export interface TrackLayoutVariant {
  id: string;
  label: string;
  /** Seasons (inclusive) that used this layout. */
  seasons: { from: number; to: number };
  lengthKm: number;
  turns: number;
  laps: number;
  /** Outline for this layout, or null when not yet sourced from free data. */
  path: TrackPath | null;
  source: string;
  unavailableReason?: string;
}

export interface TrackLayoutVariantsFile {
  generatedAt: string;
  source: string;
  circuits: Record<string, { variants: TrackLayoutVariant[]; note?: string }>;
}

/** The variant in use for a season, or null when the current layout applies. */
export function selectLayoutVariant(
  file: TrackLayoutVariantsFile | null | undefined,
  circuitId: string,
  season: number,
): TrackLayoutVariant | null {
  const variants = file?.circuits?.[circuitId]?.variants;
  if (!Array.isArray(variants)) return null;
  const found = variants.find(
    (v) => v && v.seasons && season >= v.seasons.from && season <= v.seasons.to,
  );
  if (!found) return null;
  return { ...found, path: isValidTrackPath(found.path) ? found.path : null };
}

/**
 * Honest banner for a season whose layout differs from the bundled current
 * outline: states the old specs, the current specs, and that the schematic
 * is a current-layout reference (or, when a variant outline exists, that
 * the season-correct outline is being shown).
 */
export function layoutReferenceNote(
  variant: TrackLayoutVariant,
  season: number,
  current: { lengthKm: number; turns: number },
): string {
  const oldSpecs = `${variant.lengthKm.toFixed(3)} km, ${variant.turns} turns, ${variant.laps} laps`;
  if (variant.path) {
    return `Showing the ${variant.label.toLowerCase()} outline used in ${season} (${oldSpecs}), derived from ${variant.source}. Sector/DRS and braking overlays from the current layout are not drawn on it.`;
  }
  return `The ${season} circuit used the ${variant.label.toLowerCase()} (${oldSpecs}); the current layout is ${current.lengthKm.toFixed(3)} km with ${current.turns} turns. No free outline of the old layout is bundled yet${variant.unavailableReason ? ` (${variant.unavailableReason})` : ''}, so the schematic and specs below are the current layout shown as a reference — not the ${season} circuit.`;
}
