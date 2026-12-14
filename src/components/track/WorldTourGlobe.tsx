import { useMemo, useState } from 'react';
import { Compass, RotateCcw, RotateCw, Globe2 } from 'lucide-react';

export interface WorldTourCircuit {
  id: string;
  name: string;
  country: string;
  city: string;
}

export interface WorldTourLocation {
  calendarCircuit: string;
  trackMapId: string | null;
  latitude: number;
  longitude: number;
}

interface WorldTourGlobeProps {
  circuits: WorldTourCircuit[];
  locations: WorldTourLocation[];
  selectedCircuitId?: string;
  onSelectCircuit: (circuit: WorldTourCircuit) => void;
}

const WIDTH = 620;
const HEIGHT = 390;
const CX = WIDTH / 2;
const CY = HEIGHT / 2;
const RADIUS = 158;
const DEG = Math.PI / 180;

function project(latitude: number, longitude: number, rotation: number) {
  const lat = latitude * DEG;
  const delta = (longitude - rotation) * DEG;
  const cosLat = Math.cos(lat);
  const depth = cosLat * Math.cos(delta);
  if (depth < -0.015) return null;

  return {
    x: CX + RADIUS * cosLat * Math.sin(delta),
    y: CY - RADIUS * Math.sin(lat),
    depth,
  };
}

function longitudePath(longitude: number, rotation: number) {
  const points: string[] = [];
  for (let latitude = -88; latitude <= 88; latitude += 4) {
    const point = project(latitude, longitude, rotation);
    if (point) points.push(`${points.length ? 'L' : 'M'} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`);
  }
  return points.join(' ');
}

function latitudePath(latitude: number, rotation: number) {
  const points: string[] = [];
  for (let longitude = rotation - 90; longitude <= rotation + 90; longitude += 3) {
    const point = project(latitude, longitude, rotation);
    if (point) points.push(`${points.length ? 'L' : 'M'} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`);
  }
  return points.join(' ');
}

export function WorldTourGlobe({
  circuits,
  locations,
  selectedCircuitId,
  onSelectCircuit,
}: WorldTourGlobeProps) {
  const [rotation, setRotation] = useState(10);

  const plotted = useMemo(() => {
    return locations.flatMap((location) => {
      const circuit = circuits.find(
        (item) => item.id === location.trackMapId || item.name === location.calendarCircuit,
      );
      if (!circuit) return [];
      const point = project(location.latitude, location.longitude, rotation);
      return point ? [{ circuit, location, point }] : [];
    });
  }, [circuits, locations, rotation]);

  const selectedLocation = locations.find((location) =>
    location.trackMapId === selectedCircuitId ||
    circuits.some((circuit) => circuit.id === selectedCircuitId && circuit.name === location.calendarCircuit),
  );

  const centerSelected = () => {
    if (selectedLocation) setRotation(selectedLocation.longitude);
  };

  return (
    <section className="world-tour-panel overflow-hidden rounded-2xl border border-white/10 bg-[#0b1420]/90" aria-label="Global circuit map">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-4 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-red-500/25 bg-red-500/10 text-red-300">
            <Globe2 className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-red-300">Season geography</p>
            <h2 className="text-base font-extrabold tracking-tight text-white sm:text-lg">F1 World Tour</h2>
            <p className="text-xs text-slate-400">Explore verified 2026 circuit coordinates</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setRotation((value) => value - 45)} aria-label="Rotate globe west" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.09] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500">
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> West
          </button>
          <button type="button" onClick={() => setRotation((value) => value + 45)} aria-label="Rotate globe east" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.09] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500">
            East <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button type="button" onClick={centerSelected} disabled={!selectedLocation} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 text-xs font-semibold text-red-200 transition hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500">
            <Compass className="h-3.5 w-3.5" aria-hidden="true" /> Center selection
          </button>
        </div>
      </div>

      <div className="grid min-w-0 items-center gap-2 p-3 sm:p-5 lg:grid-cols-[minmax(0,1fr)_220px]">
        <div className="relative mx-auto w-full max-w-[620px]">
          <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="group" aria-label={`Interactive globe showing ${plotted.length} visible Formula 1 circuits`} className="h-auto w-full overflow-visible">
            <defs>
              <radialGradient id="f1-globe-fill" cx="38%" cy="32%" r="72%">
                <stop offset="0%" stopColor="#19344a" />
                <stop offset="68%" stopColor="#0c1b2b" />
                <stop offset="100%" stopColor="#07111d" />
              </radialGradient>
              <clipPath id="f1-globe-clip"><circle cx={CX} cy={CY} r={RADIUS} /></clipPath>
            </defs>
            <circle cx={CX} cy={CY} r={RADIUS + 1} fill="url(#f1-globe-fill)" stroke="rgba(104,180,214,.38)" strokeWidth="1.5" />
            <g clipPath="url(#f1-globe-clip)" fill="none" stroke="rgba(148,190,215,.18)" strokeWidth="1">
              {[-60, -30, 0, 30, 60].map((latitude) => <path key={`lat-${latitude}`} d={latitudePath(latitude, rotation)} />)}
              {[-90, -60, -30, 0, 30, 60, 90].map((longitude) => <path key={`lon-${longitude}`} d={longitudePath(longitude, rotation)} />)}
              <ellipse cx={CX} cy={CY} rx={RADIUS} ry={RADIUS * 0.34} stroke="rgba(148,190,215,.24)" />
            </g>
            <circle cx={CX} cy={CY} r={RADIUS} fill="none" stroke="rgba(129,196,226,.35)" />
            <g clipPath="url(#f1-globe-clip)">
              {plotted.map(({ circuit, point }) => {
                const active = circuit.id === selectedCircuitId;
                const radius = active ? 6.5 : 4.2;
                return (
                  <g
                    key={circuit.id}
                    role="button"
                    tabIndex={0}
                    aria-label={`${circuit.name}, ${circuit.country}`}
                    aria-pressed={active}
                    onClick={() => onSelectCircuit(circuit)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        onSelectCircuit(circuit);
                      }
                    }}
                    className="cursor-pointer outline-none"
                  >
                    {active && <circle cx={point.x} cy={point.y} r="11" fill="rgba(225,6,0,.2)" stroke="#ff716b" strokeWidth="1.5" />}
                    <circle cx={point.x} cy={point.y} r={radius} fill={active ? '#ffffff' : '#e10600'} stroke={active ? '#e10600' : '#ffd0ce'} strokeWidth="1.6" />
                    <circle cx={point.x} cy={point.y} r="13" fill="transparent" />
                    <title>{circuit.name} · {circuit.city}, {circuit.country}</title>
                  </g>
                );
              })}
            </g>
          </svg>
          <div className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border border-white/10 bg-[#07111d]/85 px-3 py-1 text-[10px] font-semibold tracking-wide text-slate-400">
            ROTATE TO EXPLORE THE FAR SIDE · ORTHOGRAPHIC VIEW
          </div>
        </div>

        <aside className="flex flex-col gap-3 lg:border-l lg:border-white/[0.08] lg:pl-5">
          <div className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-3">
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">Visible hemisphere</p>
            <p data-testid="visible-circuit-count" className="mt-1 font-mono text-2xl font-black tabular-nums text-white">{plotted.length}<span className="ml-1 text-xs font-semibold text-slate-500">/ {circuits.length}</span></p>
            <p className="mt-1 text-xs text-slate-400">Circuits currently in view</p>
          </div>
          <div className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-3">
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">Selected circuit</p>
            {selectedCircuitId && circuits.find((c) => c.id === selectedCircuitId) ? (
              <>
                <p className="mt-1 text-sm font-bold text-white">{circuits.find((c) => c.id === selectedCircuitId)?.name}</p>
                <p className="mt-1 text-xs text-slate-400">{circuits.find((c) => c.id === selectedCircuitId)?.city}, {circuits.find((c) => c.id === selectedCircuitId)?.country}</p>
              </>
            ) : <p className="mt-1 text-xs text-slate-400">Choose a circuit marker</p>}
          </div>
          <p className="text-[11px] leading-relaxed text-slate-500">Select a red marker to open its circuit profile. Rotate the globe to explore locations on the far side.</p>
        </aside>
      </div>
    </section>
  );
}
