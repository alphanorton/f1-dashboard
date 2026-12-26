import { useId } from 'react';
import clsx from 'clsx';
import type { StintCompoundKey } from '@/lib/tyreStrategyApi';

export type PirelliTyreSize = 'xs' | 'sm' | 'md' | 'lg';

interface CompoundVisualTheme {
  hex: string;
  glow: string;
  short: string;
  label: string;
  topStripe: string;
  segmentBg: string;
  segmentText: string;
  isWetTread: boolean;
}

export const COMPOUND_THEMES: Record<StintCompoundKey, CompoundVisualTheme> = {
  SOFT: {
    hex: '#ef4444',
    glow: 'rgba(239, 68, 68, 0.24)',
    short: 'S',
    label: 'Soft',
    topStripe: 'bg-red-500',
    segmentBg: 'bg-red-500/20 border-red-500/55 hover:bg-red-500/30',
    segmentText: 'text-red-100',
    isWetTread: false,
  },
  MEDIUM: {
    hex: '#facc15',
    glow: 'rgba(250, 204, 21, 0.22)',
    short: 'M',
    label: 'Medium',
    topStripe: 'bg-yellow-400',
    segmentBg: 'bg-yellow-400/20 border-yellow-400/55 hover:bg-yellow-400/30',
    segmentText: 'text-yellow-100',
    isWetTread: false,
  },
  HARD: {
    hex: '#f8fafc',
    glow: 'rgba(248, 250, 252, 0.16)',
    short: 'H',
    label: 'Hard',
    topStripe: 'bg-slate-100',
    segmentBg: 'bg-slate-100/15 border-slate-200/45 hover:bg-slate-100/25',
    segmentText: 'text-slate-100',
    isWetTread: false,
  },
  INTERMEDIATE: {
    hex: '#34d399',
    glow: 'rgba(52, 211, 153, 0.22)',
    short: 'I',
    label: 'Intermediate',
    topStripe: 'bg-emerald-400',
    segmentBg: 'bg-emerald-400/20 border-emerald-400/55 hover:bg-emerald-400/30',
    segmentText: 'text-emerald-100',
    isWetTread: true,
  },
  WET: {
    hex: '#38bdf8',
    glow: 'rgba(56, 189, 248, 0.22)',
    short: 'W',
    label: 'Wet',
    topStripe: 'bg-sky-400',
    segmentBg: 'bg-sky-400/20 border-sky-400/55 hover:bg-sky-400/30',
    segmentText: 'text-sky-100',
    isWetTread: true,
  },
  UNKNOWN: {
    hex: '#94a3b8',
    glow: 'rgba(148, 163, 184, 0.12)',
    short: '?',
    label: 'Unconfirmed',
    topStripe: 'bg-slate-400',
    segmentBg: 'bg-slate-700/45 border-slate-500/50 border-dashed hover:bg-slate-700/65',
    segmentText: 'text-slate-200',
    isWetTread: false,
  },
};

const SIZE_MAP: Record<PirelliTyreSize, { px: number; fontSize: string; strokeSidewall: number }> = {
  xs: { px: 20, fontSize: 'text-[11px]', strokeSidewall: 3.1 },
  sm: { px: 28, fontSize: 'text-[11px]', strokeSidewall: 2.8 },
  md: { px: 40, fontSize: 'text-xs', strokeSidewall: 2.6 },
  lg: { px: 54, fontSize: 'text-sm', strokeSidewall: 2.4 },
};

export function PirelliTyreGraphic({
  compound,
  size = 'md',
  codeLabel,
  ageAtStart,
  className,
}: {
  compound: StintCompoundKey;
  size?: PirelliTyreSize;
  codeLabel?: string;
  ageAtStart?: number | null;
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const theme = COMPOUND_THEMES[compound];
  const dims = SIZE_MAP[size];
  const label = codeLabel ?? theme.short;
  const showDetailSpokes = size === 'md' || size === 'lg';
  const showWearRing = showDetailSpokes && ageAtStart != null && ageAtStart > 0;
  const rubberGradId = `tyre-rubber-${uid}`;
  const hubGradId = `tyre-hub-${uid}`;

  return (
    <span
      className={clsx('relative inline-flex shrink-0 select-none items-center justify-center', className)}
      style={{ width: dims.px, height: dims.px }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 48 48" className="h-full w-full overflow-visible">
        <defs>
          <radialGradient id={rubberGradId} cx="38%" cy="32%" r="68%">
            <stop offset="0%" stopColor="#262f3f" />
            <stop offset="68%" stopColor="#121822" />
            <stop offset="100%" stopColor="#090d14" />
          </radialGradient>
          <radialGradient id={hubGradId} cx="40%" cy="35%" r="65%">
            <stop offset="0%" stopColor="#1e2736" />
            <stop offset="100%" stopColor="#0b1018" />
          </radialGradient>
        </defs>

        {/* Outer sculpted rubber casing */}
        <circle
          cx="24"
          cy="24"
          r="21.5"
          fill={`url(#${rubberGradId})`}
          stroke={compound === 'UNKNOWN' ? '#475569' : '#2a3444'}
          strokeWidth="1.2"
          strokeDasharray={compound === 'UNKNOWN' ? '4 2.5' : undefined}
        />

        {/* Tread shoulder texture for Intermediate / Full Wet compounds */}
        {theme.isWetTread && (
          <circle
            cx="24"
            cy="24"
            r="19.6"
            fill="none"
            stroke="rgba(255,255,255,0.14)"
            strokeWidth="1.6"
            strokeDasharray={compound === 'WET' ? '2.2 2.4' : '1.4 3.2'}
          />
        )}

        {/* Pirelli twin curved sidewall branding arcs */}
        <circle
          cx="24"
          cy="24"
          r="15.8"
          fill="none"
          stroke={theme.hex}
          strokeWidth={dims.strokeSidewall}
          strokeDasharray={compound === 'UNKNOWN' ? '6 5' : '37 12.6'}
          strokeDashoffset="6.3"
          strokeLinecap={compound === 'UNKNOWN' ? 'butt' : 'round'}
          opacity={compound === 'UNKNOWN' ? 0.65 : 0.96}
        />

        {/* Subtle wear indicator arc if fitted on scrubbed/used tyres */}
        {showWearRing && (
          <circle
            cx="24"
            cy="24"
            r="22.8"
            fill="none"
            stroke="#f59e0b"
            strokeWidth="1.3"
            strokeDasharray="3 3.5"
            opacity="0.7"
          />
        )}

        {/* Wheel rim */}
        <circle
          cx="24"
          cy="24"
          r="11.4"
          fill={`url(#${hubGradId})`}
          stroke="rgba(186, 200, 220, 0.24)"
          strokeWidth="1"
        />

        {/* Wheel rim spoke accents on medium/large sizes */}
        {showDetailSpokes && (
          <g stroke="rgba(148, 163, 184, 0.18)" strokeWidth="1">
            <line x1="24" y1="13" x2="24" y2="15.2" />
            <line x1="24" y1="32.8" x2="24" y2="35" />
            <line x1="13" y1="24" x2="15.2" y2="24" />
            <line x1="32.8" y1="24" x2="35" y2="24" />
          </g>
        )}
      </svg>

      {/* Center compound code */}
      <span
        className={clsx(
          'absolute font-mono font-black tracking-tight tabular-nums leading-none',
          dims.fontSize,
          label.length > 2 ? 'scale-90' : '',
        )}
        style={{ color: compound === 'HARD' ? '#f8fafc' : theme.hex }}
      >
        {label}
      </span>
    </span>
  );
}
