import { useCountUp } from '@/hooks/useCountUp';
import { decimalPlaces, formatCount } from '@/lib/motion';

interface AnimatedNumberProps {
  value: number;
  suffix?: string;
  durationMs?: number;
  delayMs?: number;
  className?: string;
}

/** Counting number. Screen readers get the final value once; the ticking digits are hidden. */
export function AnimatedNumber({ value, suffix = '', durationMs, delayMs, className }: AnimatedNumberProps) {
  const current = useCountUp(value, durationMs, delayMs);
  const decimals = decimalPlaces(value);
  return (
    <span className={`mo-num${className ? ` ${className}` : ''}`}>
      <span aria-hidden="true" className="tabular-nums">
        {formatCount(current, decimals)}
        {suffix}
      </span>
      <span className="sr-only">
        {formatCount(value, decimals)}
        {suffix}
      </span>
    </span>
  );
}
