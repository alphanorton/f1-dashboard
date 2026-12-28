import { useEffect, useState } from 'react';

// Circuit centre-line coordinates bundled in /public/data/track-paths.json.
// The schematic is rendered as original SVG from these coordinates; no
// official/media track-map image is loaded, hotlinked or reproduced.
export interface TrackPath {
  w: number;
  h: number;
  d: string;
  bbox: [number, number, number, number];
  /**
   * Provenance when the outline was generated from data:
   * 'openf1-location' (tools/build-track-geometry.mjs) or
   * 'openstreetmap' (tools/build-osm-outlines.mjs). Both start at
   * start/finish and run in the direction of travel.
   */
  source?: string;
  sourceSeason?: number;
  sessionKey?: number;
  /** Data attribution that must be shown with the outline, if any. */
  attribution?: string;
}

type TrackPathMap = Record<string, TrackPath>;

let cache: Promise<TrackPathMap> | null = null;

function loadTrackPaths(): Promise<TrackPathMap> {
  if (!cache) {
    cache = fetch('/data/track-paths.json')
      .then((res) => {
        if (!res.ok) throw new Error('track paths unavailable');
        return res.json() as Promise<TrackPathMap>;
      })
      .catch(() => {
        cache = null;
        return {} as TrackPathMap;
      });
  }
  return cache;
}

const CIRCUIT_SLUGS: Array<[RegExp, string]> = [
  [/albert park/i, 'albert_park'],
  [/shanghai/i, 'shanghai'],
  [/suzuka/i, 'suzuka'],
  [/miami/i, 'miami'],
  [/villeneuve|montreal/i, 'montreal'],
  [/monaco/i, 'monaco'],
  [/barcelona|catalunya/i, 'barcelona'],
  [/red bull ring|spielberg/i, 'red_bull_ring'],
  [/silverstone/i, 'silverstone'],
  [/francorchamps/i, 'spa'],
  [/hungaroring/i, 'hungaroring'],
  [/zandvoort/i, 'zandvoort'],
  [/monza|nazionale/i, 'monza'],
  [/madring|madrid/i, 'madrid'],
  [/baku/i, 'baku'],
  [/sepang/i, 'sepang'],
  [/marina bay|singapore/i, 'singapore'],
  [/americas|cota/i, 'cota'],
  [/rodr[ií]guez|mexico/i, 'mexico'],
  [/interlagos|jos[eé] carlos pace/i, 'interlagos'],
  [/las vegas/i, 'las_vegas'],
  [/lusail|losail/i, 'losail'],
  [/yas marina/i, 'yas_marina'],
  [/bahrain|sakhir/i, 'bahrain'],
  [/jeddah/i, 'jeddah'],
  [/imola|enzo e dino ferrari/i, 'imola'],
  [/portim[aã]o|algarve/i, 'portimao'],
  [/paul ricard/i, 'paul_ricard'],
  [/istanbul/i, 'istanbul'],
  [/sochi/i, 'sochi'],
  [/mugello/i, 'mugello'],
  [/n[uü]rburgring/i, 'nurburgring'],
];

/** Archive circuit id -> centre-line slug in track-paths.json. */
export const TRACK_PATH_SLUG_BY_CIRCUIT_ID: Record<string, string> = {
  albert_park: 'albert_park',
  shanghai: 'shanghai',
  suzuka: 'suzuka',
  miami: 'miami',
  gilles_villeneuve: 'montreal',
  monaco: 'monaco',
  catalunya: 'barcelona',
  red_bull_ring: 'red_bull_ring',
  silverstone: 'silverstone',
  spa: 'spa',
  hungaroring: 'hungaroring',
  zandvoort: 'zandvoort',
  monza: 'monza',
  madring: 'madrid',
  baku: 'baku',
  sepang: 'sepang',
  marina_bay: 'singapore',
  cota: 'cota',
  rodriguez: 'mexico',
  interlagos: 'interlagos',
  las_vegas: 'las_vegas',
  lusail: 'losail',
  yas_marina: 'yas_marina',
  // Outlines generated from OpenF1 location traces (tools/build-track-geometry.mjs).
  bahrain: 'bahrain',
  jeddah: 'jeddah',
  imola: 'imola',
  // Outlines derived from OpenStreetMap centre-line geometry
  // (tools/build-osm-outlines.mjs); last GPs predate OpenF1.
  paul_ricard: 'paul_ricard',
  portimao: 'portimao',
  sochi: 'sochi',
  istanbul_park: 'istanbul',
};

export function trackPathSlugForCircuitId(circuitId: string): string | null {
  return TRACK_PATH_SLUG_BY_CIRCUIT_ID[circuitId] ?? null;
}

/** Shape guard so a malformed outline falls back to "no outline" UI. */
export function isValidTrackPath(value: unknown): value is TrackPath {
  if (!value || typeof value !== 'object') return false;
  const t = value as Partial<TrackPath>;
  return (
    typeof t.d === 'string' &&
    t.d.startsWith('M') &&
    typeof t.w === 'number' && t.w > 0 &&
    typeof t.h === 'number' && t.h > 0 &&
    Array.isArray(t.bbox) && t.bbox.length === 4 &&
    t.bbox.every((n) => typeof n === 'number' && Number.isFinite(n)) &&
    t.bbox[2] > t.bbox[0] && t.bbox[3] > t.bbox[1]
  );
}

export function circuitSlug(circuitName: string): string | null {
  for (const [pattern, slug] of CIRCUIT_SLUGS) {
    if (pattern.test(circuitName)) return slug;
  }
  return null;
}

/** Resolves the traced layout for a circuit name, or null when none was traced. */
export async function getTrackPath(circuitName?: string): Promise<TrackPath | null> {
  const slug = circuitName ? circuitSlug(circuitName) : null;
  if (!slug) return null;
  const all = await loadTrackPaths();
  const found = all[slug];
  return isValidTrackPath(found) ? found : null;
}

/** Id-first lookup (stable across name variants), name as fallback. */
export async function getTrackPathForCircuit(
  circuitId?: string,
  circuitName?: string,
): Promise<TrackPath | null> {
  const slug =
    (circuitId ? trackPathSlugForCircuitId(circuitId) : null) ??
    (circuitName ? circuitSlug(circuitName) : null);
  if (!slug) return null;
  const all = await loadTrackPaths();
  const found = all[slug];
  return isValidTrackPath(found) ? found : null;
}

/** Returns the traced layout for a circuit, or null while loading / when none was traced. */
export function useTrackPath(circuitName?: string): TrackPath | null {
  const [track, setTrack] = useState<TrackPath | null>(null);

  useEffect(() => {
    let cancelled = false;
    const slug = circuitName ? circuitSlug(circuitName) : null;
    if (!slug) {
      setTrack(null);
      return;
    }
    loadTrackPaths().then((all) => {
      if (!cancelled) setTrack(isValidTrackPath(all[slug]) ? all[slug] : null);
    });
    return () => {
      cancelled = true;
    };
  }, [circuitName]);

  return track;
}
