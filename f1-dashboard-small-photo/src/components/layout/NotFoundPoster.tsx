import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { isReducedMotionActive, subscribeReducedMotion } from '@/lib/motionPrefs';

function formatTelemetryClock(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export function NotFoundPoster() {
  const [clock, setClock] = useState<string>(() => formatTelemetryClock(new Date()));
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => isReducedMotionActive());

  useEffect(() => {
    setReducedMotion(isReducedMotionActive());
    return subscribeReducedMotion(setReducedMotion);
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      setClock(formatTelemetryClock(new Date()));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <section
      aria-labelledby="not-found-heading"
      data-nf-animate={reducedMotion ? 'false' : 'true'}
      className="nf-stage mx-auto my-2 flex w-full max-w-5xl items-center justify-center sm:my-4"
    >
      {/* Matte deep crimson-obsidian outer passe-partout frame inspired by editorial poster */}
      <div className="nf-mat w-full rounded-[26px] border border-[rgba(226,128,136,0.24)] p-3.5 sm:p-6 lg:p-9">
        <div className="nf-poster relative flex min-h-[430px] flex-col justify-between overflow-hidden rounded-xl border border-white/10 p-5 sm:min-h-[540px] sm:p-8 lg:min-h-[600px] lg:p-10">
          {/* Subtle ambient dashboard crimson & obsidian glow */}
          <div aria-hidden="true" className="nf-poster-glow pointer-events-none absolute inset-0" />

          {/* Top editorial bar */}
          <div className="relative z-10 flex items-center justify-between gap-4 text-[11px] font-bold uppercase tracking-[0.2em] text-[#f2bfc4] sm:text-[11px]">
            <span>F1 RACE CONTROL</span>
            <span className="tabular-nums">404</span>
          </div>

          {/* Monumental stacked 3-line display + centered subcopy */}
          <div className="relative z-10 my-auto flex flex-col items-center py-6 text-center sm:py-8">
            <div className="nf-display-wrap relative inline-flex flex-col items-center select-none">
              <h1 id="not-found-heading" className="nf-display-stack relative z-10 m-0 flex flex-col items-center">
                <span className="nf-line-sorry block">SORRY,</span>
                <span className="nf-line-bold block">PAGE NOT</span>
                <span className="nf-line-bold block">FOUND</span>
              </h1>

              {/* Center optical smear & radial distortion overlay matching the reference poster */}
              <div aria-hidden="true" className="nf-warp-core pointer-events-none absolute inset-0 z-20 flex flex-col items-center">
                <span className="nf-line-sorry block">SORRY,</span>
                <span className="nf-line-bold block">PAGE NOT</span>
                <span className="nf-line-bold block">FOUND</span>
              </div>

              <div aria-hidden="true" className="nf-warp-streak pointer-events-none absolute inset-0 z-30 flex flex-col items-center">
                <span className="nf-line-sorry block">SORRY,</span>
                <span className="nf-line-bold block">PAGE NOT</span>
                <span className="nf-line-bold block">FOUND</span>
              </div>

              <div aria-hidden="true" className="nf-warp-vignette pointer-events-none absolute inset-0 z-20" />
            </div>

            <p className="mt-7 max-w-[260px] text-[11px] font-bold uppercase leading-relaxed tracking-[0.14em] text-[#f2bfc4]/85 sm:mt-9 sm:max-w-[310px] sm:text-[11px]">
              THIS PAGE ISN&apos;T AVAILABLE ANYMORE OR AN ERROR OCCURRED.
            </p>
          </div>

          {/* Bottom 3-part footer bar */}
          <div className="relative z-10 grid grid-cols-1 items-center gap-3 text-[11px] font-bold uppercase tracking-[0.18em] text-[#f2bfc4] sm:grid-cols-3 sm:text-[11px]">
            <span className="text-center font-mono tabular-nums sm:text-left">
              PIT_WALL_404_{clock}
            </span>

            <div className="flex justify-center">
              <Link
                to="/"
                className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-transparent px-5 text-[11px] font-bold uppercase tracking-[0.2em] text-[#f7d5d8] transition-colors hover:border-[#e10600]/45 hover:bg-[#e10600]/15 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red sm:text-[11px]"
              >
                TAKE ME BACK
              </Link>
            </div>

            <span className="text-center tabular-nums sm:text-right">©2026</span>
          </div>
        </div>
      </div>
    </section>
  );
}
