export type MotionMode = 'auto' | 'full' | 'lite' | 'reduced';

export function detectHardwareLiteMode(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { deviceMemory?: number };
  const narrow = Boolean(window.matchMedia?.('(max-width: 720px)').matches);
  const coarse = Boolean(window.matchMedia?.('(pointer: coarse)').matches);
  const weak =
    Boolean(nav.hardwareConcurrency && nav.hardwareConcurrency <= 4) ||
    Boolean(nav.deviceMemory && nav.deviceMemory <= 4);
  return narrow || coarse || weak;
}

export function isOsReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function isReducedMotionActive(): boolean {
  if (typeof document !== 'undefined' && document.documentElement.dataset.reducedMotion === 'true') {
    return true;
  }
  return isOsReducedMotion();
}

export function resolveEffectiveBgMode(mode: MotionMode): 'full' | 'lite' {
  if (mode === 'full') return 'full';
  if (mode === 'lite' || mode === 'reduced') return 'lite';
  return detectHardwareLiteMode() ? 'lite' : 'full';
}

export function applyMotionAttributes(mode: MotionMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const bgMode = resolveEffectiveBgMode(mode);
  const reduced = mode === 'reduced' || (mode !== 'full' && isOsReducedMotion());

  root.dataset.racingBg = bgMode;
  if (reduced) {
    root.dataset.reducedMotion = 'true';
  } else {
    delete root.dataset.reducedMotion;
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('f1-motion-change', { detail: { mode, bgMode, reduced } }));
  }
}

export function subscribeReducedMotion(onChange: (reduced: boolean) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const notify = () => onChange(isReducedMotionActive());
  const media = typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;

  media?.addEventListener?.('change', notify);
  window.addEventListener('f1-motion-change', notify);

  return () => {
    media?.removeEventListener?.('change', notify);
    window.removeEventListener('f1-motion-change', notify);
  };
}
