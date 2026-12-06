import { useEffect, useRef, useState } from 'react';
import { countUpValue, decimalPlaces } from '@/lib/motion';

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
}

const subscribers = new Set<(now: number) => void>();
let sharedRaf = 0;

function tickShared(now: number) {
  sharedRaf = 0;
  if (subscribers.size === 0) return;
  for (const fn of Array.from(subscribers)) {
    fn(now);
  }
  if (subscribers.size > 0 && sharedRaf === 0) {
    sharedRaf = requestAnimationFrame(tickShared);
  }
}

function subscribeRaf(fn: (now: number) => void): () => void {
  subscribers.add(fn);
  if (sharedRaf === 0) {
    sharedRaf = requestAnimationFrame(tickShared);
  }
  return () => {
    subscribers.delete(fn);
    if (subscribers.size === 0 && sharedRaf !== 0) {
      cancelAnimationFrame(sharedRaf);
      sharedRaf = 0;
    }
  };
}

/**
 * Animates a number toward `target`. Starts at 0 on first mount, and on later changes animates
 * from whatever is currently shown (no jump back to 0). Reduced motion, durationMs <= 0, and
 * non-finite targets return the target immediately. The final value is always exactly `target`.
 */
export function useCountUp(target: number, durationMs = 900): number {
  const instant = !Number.isFinite(target) || durationMs <= 0 || prefersReducedMotion();
  const [value, setValue] = useState<number>(instant ? target : 0);
  const shown = useRef<number>(instant ? target : 0);
  const decimals = decimalPlaces(target);

  useEffect(() => {
    if (!Number.isFinite(target) || durationMs <= 0 || prefersReducedMotion()) {
      if (shown.current !== target) {
        shown.current = target;
        setValue(target);
      }
      return;
    }
    const from = shown.current;
    if (from === target) return;
    const start = performance.now();
    let unsubscribe = () => {};
    unsubscribe = subscribeRaf((now: number) => {
      const progress = Math.min(1, (now - start) / durationMs);
      const next = countUpValue(from, target, progress, decimals);
      if (next !== shown.current) {
        shown.current = next;
        setValue(next);
      }
      if (progress >= 1) {
        unsubscribe();
      }
    });
    return unsubscribe;
  }, [target, durationMs, decimals]);

  return value;
}
