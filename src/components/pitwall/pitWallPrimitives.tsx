import { cn } from '@/lib/utils';

export type PitWallSectorTone = 'purple' | 'green' | 'yellow' | 'none';

/**
 * Fixed pit-wall sector colour meaning across all pages:
 * - purple = fastest of session
 * - green  = personal best
 * - yellow = slower
 */
export const PIT_WALL_SECTOR_TEXT: Record<PitWallSectorTone, string> = {
  purple: 'text-purple-300 font-semibold',
  green: 'text-emerald-300 font-semibold',
  yellow: 'text-yellow-300',
  none: 'text-gray-500',
};

export const PIT_WALL_SECTOR_BG: Record<PitWallSectorTone, string> = {
  purple: 'bg-purple-500/20 border-purple-400/40',
  green: 'bg-emerald-500/15 border-emerald-400/35',
  yellow: 'bg-yellow-400/10 border-yellow-400/25',
  none: 'bg-transparent border-transparent',
};

export const PIT_WALL_MINI_SEGMENT_BG: Record<PitWallSectorTone, string> = {
  purple: 'bg-purple-400',
  green: 'bg-emerald-400',
  yellow: 'bg-yellow-400',
  none: 'bg-gray-700',
};

export type TyreCompoundLetter = 'S' | 'M' | 'H' | 'I' | 'W';

export const TYRE_BADGE_MAP: Record<
  string,
  { letter: TyreCompoundLetter; label: string; badgeClass: string; barClass: string }
> = {
  SOFT: {
    letter: 'S',
    label: 'Soft',
    badgeClass: 'bg-red-600 text-white border border-red-400/60',
    barClass: 'bg-red-500 text-white border-red-400/70',
  },
  MEDIUM: {
    letter: 'M',
    label: 'Medium',
    badgeClass: 'bg-yellow-400 text-gray-950 border border-yellow-200/70',
    barClass: 'bg-yellow-400 text-gray-950 border-yellow-300/70',
  },
  HARD: {
    letter: 'H',
    label: 'Hard',
    badgeClass: 'bg-white text-gray-950 border border-gray-300',
    barClass: 'bg-gray-100 text-gray-950 border-white/80',
  },
  INTERMEDIATE: {
    letter: 'I',
    label: 'Intermediate',
    badgeClass: 'bg-emerald-500 text-white border border-emerald-300/60',
    barClass: 'bg-emerald-500 text-white border-emerald-300/70',
  },
  WET: {
    letter: 'W',
    label: 'Wet',
    badgeClass: 'bg-blue-500 text-white border border-blue-300/60',
    barClass: 'bg-blue-500 text-white border-blue-300/70',
  },
};

export function resolveTyreStyle(compound: string | null | undefined) {
  if (!compound) return null;
  const key = compound.trim().toUpperCase();
  if (key === 'S') return TYRE_BADGE_MAP.SOFT;
  if (key === 'M') return TYRE_BADGE_MAP.MEDIUM;
  if (key === 'H') return TYRE_BADGE_MAP.HARD;
  if (key === 'I' || key === 'INTER') return TYRE_BADGE_MAP.INTERMEDIATE;
  if (key === 'W') return TYRE_BADGE_MAP.WET;
  return TYRE_BADGE_MAP[key] ?? null;
}

export function PitWallTyreBadge({
  compound,
  age,
  isNew,
  className,
}: {
  compound: string | null | undefined;
  age?: number | null;
  isNew?: boolean;
  className?: string;
}) {
  const style = resolveTyreStyle(compound);
  if (!style) {
    return <span className="font-mono text-xs text-gray-500">—</span>;
  }
  const title = `${style.label}${isNew === true ? ' (new)' : isNew === false ? ' (used)' : ''}`;
  return (
    <span className={cn('inline-flex items-center gap-1.5', className)}>
      <span
        className={cn(
          'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[10px] font-black leading-none',
          style.badgeClass,
        )}
        title={title}
        aria-label={title}
      >
        {style.letter}
      </span>
      {age != null && (
        <span className="font-mono text-[11px] tabular-nums text-gray-300">{age}L</span>
      )}
    </span>
  );
}

/** Map SignalR segment status code (2048/2049/2051/2052/2064) to visual class. */
export function miniSegmentBarClass(status: number | undefined): string {
  switch (status) {
    case 2051:
      return 'bg-purple-400';
    case 2049:
      return 'bg-emerald-400';
    case 2048:
      return 'bg-yellow-400';
    case 2052:
    case 2064:
      return 'bg-sky-400/70';
    default:
      return 'bg-gray-700/80';
  }
}

export type RaceControlSeverity = 'red' | 'sc' | 'yellow' | 'green' | 'chequered' | 'info';

export function classifyRaceControlMessage(msg: {
  flag?: string | null;
  category?: string | null;
  message?: string | null;
}): RaceControlSeverity {
  const flag = (msg.flag ?? '').trim().toUpperCase();
  const cat = (msg.category ?? '').trim().toUpperCase();
  const text = (msg.message ?? '').trim().toUpperCase();

  if (flag === 'RED' || text.includes('RED FLAG')) return 'red';
  if (
    cat.includes('SAFETYCAR') ||
    text.includes('SAFETY CAR') ||
    text.includes('VIRTUAL SAFETY CAR') ||
    text.includes('VSC')
  ) {
    return 'sc';
  }
  if (flag === 'YELLOW' || flag === 'DOUBLE YELLOW' || text.includes('YELLOW')) return 'yellow';
  if (flag === 'GREEN' || flag === 'CLEAR' || text.includes('TRACK CLEAR') || text.includes('GREEN LIGHT')) {
    return 'green';
  }
  if (flag === 'CHEQUERED' || text.includes('CHEQUERED')) return 'chequered';
  return 'info';
}

export const RACE_CONTROL_ROW_STYLE: Record<
  RaceControlSeverity,
  { row: string; badge: string; label: string }
> = {
  red: {
    row: 'border-red-500/40 bg-red-950/30 text-red-100',
    badge: 'bg-red-600 text-white',
    label: 'RED FLAG',
  },
  sc: {
    row: 'border-amber-400/40 bg-amber-950/30 text-amber-100',
    badge: 'bg-amber-400 text-gray-950',
    label: 'SC / VSC',
  },
  yellow: {
    row: 'border-yellow-400/35 bg-yellow-950/20 text-yellow-100',
    badge: 'bg-yellow-400 text-gray-950',
    label: 'YELLOW',
  },
  green: {
    row: 'border-emerald-500/30 bg-emerald-950/20 text-emerald-100',
    badge: 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/40',
    label: 'CLEAR',
  },
  chequered: {
    row: 'border-white/30 bg-white/10 text-white',
    badge: 'bg-white text-gray-950',
    label: 'CHEQUERED',
  },
  info: {
    row: 'border-white/10 bg-white/[0.025] text-gray-200',
    badge: 'bg-gray-800 text-gray-300 border border-gray-700',
    label: 'INFO',
  },
};
