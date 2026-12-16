import { useEffect, useRef, useState } from 'react';
import { countUpValue, decimalPlaces } from '@/lib/motion';
import { isReducedMotionActive } from '@/lib/motionPrefs';

function prefersReducedMotion(): boolean {
  return isReducedMotionActive();
}

interface CountUpJob {
  from: number;
  to: number;
  start: number;
  durationMs: number;
  decimals: number;
  onFrame: (next: number) => void;
}

const activeJobs = new Set<CountUpJob>();
let sharedRaf = 0;

function stepSharedRaf(now: number) {
  sharedRaf = 0;
  for (const job of Array.from(activeJobs)) {
    if (now < job.start) {
      continue;
    }
    const progress = job.durationMs <= 0 ? 1 : Math.min(1, (now - job.start) / job.durationMs);
    const next = countUpValue(job.from, job.to, progress, job.decimals);
    job.onFrame(next);
    if (progress >= 1) activeJobs.delete(job);
  }
  if (activeJobs.size > 0) {
    sharedRaf = requestAnimationFrame(stepSharedRaf);
  }
}

function scheduleJob(job: CountUpJob) {
  activeJobs.add(job);
  if (!sharedRaf) {
    sharedRaf = requestAnimationFrame(stepSharedRaf);
  }
}

/**
 * Animates a number toward `target`. Starts at 0 on first mount, and on later changes animates
 * from whatever is currently shown (no jump back to 0). Reduced motion and non-finite targets
 * return the target immediately. The final value is always exactly `target`.
 */
export function useCountUp(target: number, durationMs = 900, delayMs = 0): number {
  const instant = !Number.isFinite(target) || durationMs <= 0 || prefersReducedMotion();
  const [value, setValue] = useState<number>(instant ? target : 0);
  const shown = useRef<number>(instant ? target : 0);
  const decimals = decimalPlaces(target);

  useEffect(() => {
    if (!Number.isFinite(target) || durationMs <= 0 || prefersReducedMotion()) {
      shown.current = target;
      setValue((prev) => (Object.is(prev, target) ? prev : target));
      return;
    }
    const from = shown.current;
    if (from === target) return;

    const job: CountUpJob = {
      from,
      to: target,
      start: performance.now() + Math.max(0, delayMs),
      durationMs,
      decimals,
      onFrame: (next) => {
        if (Object.is(shown.current, next)) return;
        shown.current = next;
        setValue(next);
      },
    };
    scheduleJob(job);

    return () => {
      activeJobs.delete(job);
      if (activeJobs.size === 0 && sharedRaf) {
        cancelAnimationFrame(sharedRaf);
        sharedRaf = 0;
      }
    };
  }, [target, durationMs, delayMs, decimals]);

  return value;
}
