interface OrbitalDot {
  cx: number;
  cy: number;
  r: number;
  o: number;
  crimson?: boolean;
}

const BAND_COUNT = 6;

/**
 * Fine orthogonal dot-matrix masked into left & right orbital wings around a clear
 * circular center aperture, partitioned into radial wave bands for staggered entrance.
 */
function buildOrbitalDotBands(): OrbitalDot[][] {
  const bands: OrbitalDot[][] = Array.from({ length: BAND_COUNT }, () => []);
  const cx0 = 600;
  const cy0 = 260;
  const stepX = 16;
  const stepY = 15;

  for (let x = 16; x <= 1184; x += stepX) {
    for (let y = 14; y <= 506; y += stepY) {
      const dx = x - cx0;
      const dy = y - cy0;
      const norm = Math.hypot(dx / 238, dy / 196);
      if (norm < 0.92 || norm > 2.6) continue;

      const horiz = Math.abs(dx / 238) / norm;
      if (horiz < 0.34 && norm < 1.54) continue;

      const innerGlow = Math.exp(-Math.pow(norm - 1.12, 2) / 0.4);
      const outerFade = Math.max(0, 1 - Math.max(0, norm - 1.48) / 1.12);
      const sideBias = Math.min(1, 0.28 + horiz * 0.86);
      const o = Number(Math.min(0.76, (0.16 + 0.56 * innerGlow) * outerFade * sideBias).toFixed(2));
      if (o < 0.06) continue;

      const band = Math.min(BAND_COUNT - 1, Math.floor(((norm - 0.92) / 1.68) * BAND_COUNT));
      const gridHash = Math.abs(Math.round(x / stepX) * 7 + Math.round(y / stepY) * 13);
      const crimson = band <= 2 && gridHash % 7 === 0;
      const r = Number((0.95 + innerGlow * 0.52).toFixed(2));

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
      {/* Video-inspired atmospheric aperture flanked by soft-blurred dark architectural silhouettes in crimson-obsidian */}
      <div aria-hidden="true" className="standings-hero-backdrop pointer-events-none absolute inset-0 overflow-hidden">
        <div className="standings-hero-sky" />
        <div className="standings-hero-aura" />
        <div className="standings-hero-silhouette-left" />
        <div className="standings-hero-silhouette-right" />
        <div className="standings-hero-warm-wash" />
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
            r="436"
            fill="none"
            stroke="rgba(255, 255, 255, 0.2)"
            strokeWidth="1.05"
            strokeDasharray="980 1760"
            strokeDashoffset="-120"
            className="standings-arc-outer"
          />
          <circle
            cx="600"
            cy="260"
            r="356"
            fill="none"
            stroke="rgba(255, 118, 128, 0.36)"
            strokeWidth="1.2"
            strokeDasharray="2 9"
            className="standings-arc-mid"
          />
          <circle
            cx="600"
            cy="260"
            r="272"
            fill="none"
            stroke="rgba(255, 255, 255, 0.18)"
            strokeWidth="1"
            strokeDasharray="620 1120"
            strokeDashoffset="310"
            className="standings-arc-inner"
          />
          <circle
            cx="600"
            cy="260"
            r="218"
            fill="none"
            stroke="rgba(255, 96, 108, 0.28)"
            strokeWidth="1"
            strokeDasharray="1.5 10"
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
                    ? `rgba(255, 104, 114, ${Math.min(0.88, d.o + 0.18)})`
                    : `rgba(250, 244, 245, ${d.o})`
                }
              />
            ))}
          </g>
        ))}
      </svg>

      {/* Measured contrast scrim so white display typography stays razor-sharp */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_56%_52%_at_50%_54%,rgba(12,6,10,0.22)_0%,rgba(10,5,9,0.58)_100%)]"
      />
    </>
  );
}
