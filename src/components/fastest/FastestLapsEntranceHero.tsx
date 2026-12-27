import { useEffect, useMemo, useState } from 'react';
import { isReducedMotionActive, subscribeReducedMotion } from '@/lib/motionPrefs';

interface FastestLapHeroLeader {
  code: string;
  name: string;
  team: string;
  count: number;
}

interface FastestLapsEntranceHeroProps {
  season: number;
  /** All drivers tied on the highest fastest-lap count (usually one). */
  leaders?: FastestLapHeroLeader[];
  /** Races with a recorded fastest lap (the coverage denominator). */
  totalRaces: number;
  replayTick: number;
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

interface WaveDot {
  x: number;
  y: number;
  r: number;
  opacity: number;
  accent: boolean;
}

function buildTopographicWaveDots(): { ribbonA: WaveDot[]; ribbonB: WaveDot[] } {
  const ribbonA: WaveDot[] = [];
  const ribbonB: WaveDot[] = [];

  const evalRibbonA = (u: number, v: number): number => {
    const baseY =
      276 -
      44 * Math.sin(u * 4.4 - 0.65) -
      26 * Math.cos(u * 6.9 + 0.35) -
      18 * u;
    const spread = 66 + 40 * Math.sin(u * 5.0 + 0.55);
    const fold = 25 * Math.sin((v - 0.5) * 3.1 + u * 5.6);
    return baseY + (v - 0.5) * spread + fold - v * 18;
  };

  const evalRibbonB = (u: number, v: number): number => {
    const baseY =
      328 -
      188 * Math.pow(Math.max(0, u), 1.38) +
      32 * Math.sin(u * 7.1 + 1.15);
    const spread = 50 + 36 * Math.cos(u * 4.7 - 0.45);
    const fold = 20 * Math.cos((v - 0.5) * 2.8 - u * 4.9);
    return baseY + (v - 0.5) * spread + fold - v * 14;
  };

  const linesA = 32;
  const colsA = 96;
  for (let i = 0; i < linesA; i += 1) {
    const v = i / (linesA - 1);
    const vNext = Math.min(1, v + 0.035);
    const vEdge = 0.5 + 0.5 * Math.sin(v * Math.PI);
    for (let j = 0; j < colsA; j += 1) {
      const u = j / (colsA - 1);
      const x = -16 + u * 1232 + (v - 0.5) * 18 * Math.cos(u * 4.1);
      const y = evalRibbonA(u, v);
      const dyDv = Math.abs(evalRibbonA(u, vNext) - y) / 0.035;
      const bunch = Math.max(0.22, Math.min(1, 1 - dyDv / 128));
      const uEdge = 0.48 + 0.52 * Math.sin(u * Math.PI * 0.94 + 0.08);
      const opacity = Number(
        Math.max(0.18, Math.min(0.92, (0.28 + 0.64 * bunch) * vEdge * uEdge)).toFixed(2),
      );
      const r = Number((0.52 + 0.36 * bunch).toFixed(2));
      const accent = bunch > 0.66 && (i + j) % 7 === 0;
      ribbonA.push({ x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), r, opacity, accent });
    }
  }

  const linesB = 26;
  const colsB = 84;
  for (let i = 0; i < linesB; i += 1) {
    const v = i / (linesB - 1);
    const vNext = Math.min(1, v + 0.04);
    const vEdge = 0.48 + 0.52 * Math.sin(v * Math.PI);
    for (let j = 0; j < colsB; j += 1) {
      const u = j / (colsB - 1);
      const x = -10 + u * 1226 - (v - 0.5) * 15 * Math.sin(u * 3.8);
      const y = evalRibbonB(u, v);
      const dyDv = Math.abs(evalRibbonB(u, vNext) - y) / 0.04;
      const bunch = Math.max(0.2, Math.min(1, 1 - dyDv / 120));
      const uEdge = 0.45 + 0.55 * Math.sin(u * Math.PI * 0.92 + 0.12);
      const opacity = Number(
        Math.max(0.16, Math.min(0.84, (0.24 + 0.58 * bunch) * vEdge * uEdge)).toFixed(2),
      );
      const r = Number((0.48 + 0.34 * bunch).toFixed(2));
      const accent = bunch > 0.64 && (i + j) % 6 === 0;
      ribbonB.push({ x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), r, opacity, accent });
    }
  }

  return { ribbonA, ribbonB };
}

export function FastestLapsEntranceHero({
  season,
  leaders = [],
  totalRaces,
  replayTick,
}: FastestLapsEntranceHeroProps) {
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => isReducedMotionActive());

  useEffect(() => {
    setReducedMotion(isReducedMotionActive());
    return subscribeReducedMotion(setReducedMotion);
  }, []);

  const { ribbonA, ribbonB } = useMemo(() => buildTopographicWaveDots(), []);
  const animate = !reducedMotion;

  const topCount = leaders[0]?.count ?? 0;
  const subtitle =
    leaders.length > 1
      ? `${joinNames(leaders.map((d) => d.name))} are tied with ${topCount} fastest laps each across ${totalRaces} recorded fastest ${totalRaces === 1 ? 'lap' : 'laps'}`
      : leaders.length === 1
        ? `${leaders[0].name} leads ${leaders[0].team} with ${topCount} fastest ${topCount === 1 ? 'lap' : 'laps'} across ${totalRaces} recorded fastest ${totalRaces === 1 ? 'lap' : 'laps'}`
        : `One-lap pace telemetry across ${totalRaces} recorded fastest ${totalRaces === 1 ? 'lap' : 'laps'}`;

  return (
    <section
      key={animate ? `fastest-hero-${replayTick}` : 'fastest-hero-static'}
      aria-labelledby="fastest-laps-hero-heading"
      data-fl-animate={animate ? 'true' : 'false'}
      className="fl-wave-hero relative overflow-hidden rounded-[22px] border border-[rgba(214,112,122,0.22)]"
    >
      {/* Dense High-Count 3D Micro-Dot Topographic Wave Mesh */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <svg
          className="fl-wave-svg h-full w-full"
          viewBox="0 0 1200 380"
          preserveAspectRatio="xMidYMid slice"
        >
          <g className="fl-wave-ribbon-b">
            {ribbonB.map((dot, idx) => (
              <circle
                key={`b-${idx}`}
                cx={dot.x}
                cy={dot.y}
                r={dot.r}
                fill={dot.accent ? '#ff4f58' : '#d5dce8'}
                fillOpacity={dot.opacity}
              />
            ))}
          </g>
          <g className="fl-wave-ribbon-a">
            {ribbonA.map((dot, idx) => (
              <circle
                key={`a-${idx}`}
                cx={dot.x}
                cy={dot.y}
                r={dot.r}
                fill={dot.accent ? '#ff5f66' : '#eef2f9'}
                fillOpacity={dot.opacity}
              />
            ))}
          </g>
        </svg>
        <div className="fl-wave-hero-vignette absolute inset-0" />
      </div>

      {/* Compact Centered Typography & Stacked Pill Actions */}
      <div className="relative z-10 flex min-h-[250px] flex-col items-center justify-center px-5 py-7 text-center sm:min-h-[295px] sm:px-8 sm:py-9 lg:min-h-[325px]">
        <div className="mx-auto flex max-w-2xl flex-col items-center">
          <h1
            id="fastest-laps-hero-heading"
            className="fl-wave-title text-balance text-2xl font-light tracking-[-0.025em] text-white sm:text-3xl lg:text-[2.35rem] lg:leading-[1.14]"
          >
            {season} Fastest Laps
          </h1>

          <p className="fl-wave-subtitle mt-2.5 max-w-xl text-xs font-normal tracking-wide text-gray-300/85 sm:text-sm">
            {subtitle}
          </p>

        </div>
      </div>
    </section>
  );
}
