interface OrbitalDot {
  cx: number;
  cy: number;
  r: number;
  o: number;
  crimson?: boolean;
}

const BAND_COUNT = 6;

/**
 * Video-2 style fine orthogonal dot-matrix masked into left & right orbital wings
 * around a clear circular center lens, partitioned into radial wave bands for staggered entrance.
 */
function buildOrbitalDotBands(): OrbitalDot[][] {
  const bands: OrbitalDot[][] = Array.from({ length: BAND_COUNT }, () => []);
  const cx0 = 600;
  const cy0 = 260;
  const stepX = 17;
  const stepY = 16;

  for (let x = 18; x <= 1182; x += stepX) {
    for (let y = 14; y <= 506; y += stepY) {
      const dx = x - cx0;
      const dy = y - cy0;
      const norm = Math.hypot(dx / 230, dy / 192);
      if (norm < 0.94 || norm > 2.58) continue;

      const horiz = Math.abs(dx / 230) / norm;
      if (horiz < 0.36 && norm < 1.56) continue;

      const innerGlow = Math.exp(-Math.pow(norm - 1.12, 2) / 0.38);
      const outerFade = Math.max(0, 1 - Math.max(0, norm - 1.44) / 1.14);
      const sideBias = Math.min(1, 0.24 + horiz * 0.88);
      const o = Number(Math.min(0.72, (0.14 + 0.52 * innerGlow) * outerFade * sideBias).toFixed(2));
      if (o < 0.06) continue;

      const band = Math.min(BAND_COUNT - 1, Math.floor(((norm - 0.94) / 1.64) * BAND_COUNT));
      const gridHash = Math.abs(Math.round(x / stepX) * 7 + Math.round(y / stepY) * 13);
      const crimson = band <= 2 && gridHash % 9 === 0;
      const r = Number((0.95 + innerGlow * 0.48).toFixed(2));

      bands[band].push({
        cx: Number(x.toFixed(1)),
        cy: Number(y.toFixed(1)),
        r,
        o,
        crimson,
      });
    }
  }

  return bands;
}

const ORBITAL_DOT_BANDS = buildOrbitalDotBands();

export function OrbitalHeroBackdrop() {
  return (
    <>
      {/* Atmospheric soft-blurred crimson & obsidian bokeh field */}
      <div aria-hidden="true" className="standings-hero-backdrop pointer-events-none absolute inset-0">
        <div className="standings-hero-aura" />
        <div className="standings-hero-bokeh-left" />
        <div className="standings-hero-bokeh-right" />
        <div className="standings-hero-iris" />
      </div>

      {/* Animated fine orbital dot matrix & sweeping partial circular arcs */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1200 520"
        preserveAspectRatio="xMidYMid slice"
        className="standings-orbital-svg pointer-events-none absolute inset-0 h-full w-full"
      >
        <g className="standings-orbital-arcs">
          <circle
            cx="600"
            cy="260"
            r="418"
            fill="none"
            stroke="rgba(255, 255, 255, 0.16)"
            strokeWidth="1.05"
            strokeDasharray="920 1720"
            strokeDashoffset="-140"
            className="standings-arc-outer"
          />
          <circle
            cx="600"
            cy="260"
            r="342"
            fill="none"
            stroke="rgba(255, 118, 122, 0.34)"
            strokeWidth="1.15"
            strokeDasharray="2 9"
            className="standings-arc-mid"
          />
          <circle
            cx="600"
            cy="260"
            r="264"
            fill="none"
            stroke="rgba(255, 255, 255, 0.14)"
            strokeWidth="1"
            strokeDasharray="580 1100"
            strokeDashoffset="320"
            className="standings-arc-inner"
          />
          <circle
            cx="600"
            cy="260"
            r="214"
            fill="none"
            stroke="rgba(255, 92, 96, 0.22)"
            strokeWidth="1"
            strokeDasharray="1.5 11"
            className="standings-arc-core"
          />
        </g>

        {ORBITAL_DOT_BANDS.map((bandDots, bandIdx) => (
          <g
            key={bandIdx}
            className={`standings-dot-band standings-dot-band-${bandIdx}`}
          >
            {bandDots.map((d, i) => (
              <circle
                key={i}
                cx={d.cx}
                cy={d.cy}
                r={d.r}
                fill={
                  d.crimson
                    ? `rgba(255, 86, 92, ${Math.min(0.86, d.o + 0.18)})`
                    : `rgba(238, 241, 248, ${d.o})`
                }
              />
            ))}
          </g>
        ))}
      </svg>

      {/* Subtle radial edge vignette so center text always reads crisply */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_52%,rgba(10,12,19,0.14)_0%,rgba(8,10,16,0.72)_100%)]"
      />
    </>
  );
}
