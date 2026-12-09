import { useEffect, useState } from 'react';

export const TELEMETRY_INTRO_DURATION_MS = 1500;
const INTRO_SEEN_KEY = 'f1dash.telemetryIntroSeen';

function hasSeenIntro(): boolean {
  try {
    return typeof window !== 'undefined' && window.sessionStorage.getItem(INTRO_SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

function markIntroSeen(): void {
  try {
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(INTRO_SEEN_KEY, '1');
    }
  } catch {
    /* private mode */
  }
}

interface TelemetryIntroProps {
  reducedMotion: boolean;
  replayNonce?: number;
}

const WAVE_PATH =
  'M 12 90 L 62 90 L 74 84 L 84 96 L 94 74 L 106 108 L 118 66 L 130 115 L 142 52 L 154 128 L 166 36 L 180 144 L 194 36 L 206 128 L 218 52 L 230 115 L 242 66 L 254 108 L 266 74 L 276 96 L 286 84 L 298 90 L 348 90';

const PILLAR_X = [44, 96, 148, 212, 264, 316];

/**
 * 1.5s non-blocking telemetry intro inspired by concentric calibration rings,
 * vertical pillar sweeps, a center spark, and a symmetric waveform pulse.
 * Auto-plays at most once per session unless replayed manually.
 */
export function TelemetryIntro({ reducedMotion, replayNonce = 0 }: TelemetryIntroProps) {
  const [visible, setVisible] = useState<boolean>(() => !reducedMotion && !hasSeenIntro());
  const [runId, setRunId] = useState(0);

  useEffect(() => {
    if (visible && replayNonce === 0) {
      markIntroSeen();
    }
  }, [visible, replayNonce]);

  useEffect(() => {
    if (replayNonce > 0) {
      setVisible(true);
      setRunId((n) => n + 1);
    }
  }, [replayNonce]);

  useEffect(() => {
    if (reducedMotion && replayNonce === 0) {
      setVisible(false);
      return;
    }
    if (!visible) return;
    const timer = window.setTimeout(() => {
      setVisible(false);
    }, TELEMETRY_INTRO_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [visible, runId, reducedMotion, replayNonce]);

  if (!visible) return null;

  return (
    <div
      key={runId}
      aria-hidden="true"
      data-testid="telemetry-intro"
      className="ti-stage pointer-events-none fixed inset-0 z-30 flex items-center justify-center p-4"
    >
      <div className="relative w-full max-w-md overflow-hidden rounded-2xl border border-f1-red/35 bg-surface/95 shadow-[0_0_50px_rgba(225,6,0,0.22)]">
        <svg viewBox="0 0 360 180" className="relative block h-auto w-full">
          <defs>
            <radialGradient id="ti-bg-radial" cx="50%" cy="50%" r="55%">
              <stop offset="0%" stopColor="rgba(225,6,0,0.24)" />
              <stop offset="100%" stopColor="rgba(9,12,18,0.92)" />
            </radialGradient>
            <linearGradient id="ti-wave-grad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="rgba(225,6,0,0.2)" />
              <stop offset="28%" stopColor="#E10600" />
              <stop offset="50%" stopColor="#FFFFFF" />
              <stop offset="72%" stopColor="#E10600" />
              <stop offset="100%" stopColor="rgba(225,6,0,0.2)" />
            </linearGradient>
          </defs>
          <rect width="360" height="180" fill="url(#ti-bg-radial)" />

          {/* Vertical pillar sweep */}
          <g className="ti-pillars">
            {PILLAR_X.map((x) => (
              <line
                key={x}
                x1={x}
                y1={14}
                x2={x}
                y2={166}
                stroke="rgba(225,6,0,0.28)"
                strokeWidth="1"
              />
            ))}
          </g>

          {/* Concentric astrolabe calibration rings */}
          <g className="ti-ring-outer">
            <circle
              cx="180"
              cy="90"
              r="64"
              fill="none"
              stroke="rgba(255,255,255,0.22)"
              strokeWidth="1"
              strokeDasharray="6 6"
            />
            <circle
              cx="180"
              cy="90"
              r="72"
              fill="none"
              stroke="rgba(225,6,0,0.4)"
              strokeWidth="1"
              strokeDasharray="24 12 4 12"
            />
          </g>

          <g className="ti-ring-inner">
            <circle
              cx="180"
              cy="90"
              r="42"
              fill="none"
              stroke="rgba(255,255,255,0.3)"
              strokeWidth="1"
              strokeDasharray="10 6"
            />
            <line x1="180" y1="36" x2="180" y2="52" stroke="rgba(255,255,255,0.45)" strokeWidth="1" />
            <line x1="180" y1="128" x2="180" y2="144" stroke="rgba(255,255,255,0.45)" strokeWidth="1" />
            <line x1="126" y1="90" x2="142" y2="90" stroke="rgba(255,255,255,0.45)" strokeWidth="1" />
            <line x1="218" y1="90" x2="234" y2="90" stroke="rgba(255,255,255,0.45)" strokeWidth="1" />
          </g>

          {/* Center 4-point ignition spark */}
          <path
            className="ti-spark"
            d="M 180 70 L 184 86 L 200 90 L 184 94 L 180 110 L 176 94 L 160 90 L 176 86 Z"
            fill="rgba(255,255,255,0.85)"
          />

          {/* Horizontal symmetric telemetry waveform */}
          <path
            className="ti-wave-glow"
            d={WAVE_PATH}
            fill="none"
            stroke="rgba(225,6,0,0.45)"
            strokeWidth="4.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            className="ti-wave-core"
            d={WAVE_PATH}
            fill="none"
            stroke="url(#ti-wave-grad)"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>

        <div className="ti-label absolute inset-x-0 bottom-3 text-center">
          <span className="font-f1 text-[11px] font-bold uppercase tracking-[0.28em] text-white/90">
            Lap Telemetry
          </span>
        </div>
      </div>
    </div>
  );
}
