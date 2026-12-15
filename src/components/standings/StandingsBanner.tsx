import type { CSSProperties } from 'react';

interface StandingsBannerProps {
  season: number;
  asOfRound: number;
  asOfRace: string;
  championName?: string | null;
  driverLeader?: {
    code: string;
    points: number;
  } | null;
  constructorLeader?: {
    shortName: string;
    points: number;
  } | null;
}

function renderSideWords(words: string[], startDelayMs: number, stepMs: number) {
  return words.map((word, idx) => (
    <span key={`${word}-${idx}`} className="stx-word-mask">
      <span
        className="stx-word-slide"
        style={{ '--word-delay': `${startDelayMs + idx * stepMs}ms` } as CSSProperties}
      >
        {word}
      </span>
    </span>
  ));
}

/**
 * Trackside liquid-glass banner for Standings: texts glide in smoothly from
 * the dashboard edge on the left while keeping the circuit photo open on the
 * right, paired with continuous subtle glass light and track motion.
 */
export function StandingsBanner({
  season,
  asOfRound,
  asOfRace,
  championName,
  driverLeader,
  constructorLeader,
}: StandingsBannerProps) {
  const headlineWords = championName ? ['TITLE', 'DECIDED'] : ['THE', 'TITLE', 'FIGHT'];
  const ruleDelay = 120 + headlineWords.length * 90 + 40;
  const metaDelay = ruleDelay + 90;
  const detailText = championName
    ? `${championName} has secured the championship`
    : `Round ${asOfRound} classification · ${asOfRace}`;
  const animKey = `${season}-${asOfRound}`;

  return (
    <section className="stx-banner" aria-label="Championship leaders">
      <img
        src="/assets/aistudio/1_1d413261.jpg"
        alt=""
        aria-hidden="true"
        referrerPolicy="no-referrer"
        loading="eager"
        decoding="async"
        className="stx-banner-photo"
      />
      <div className="stx-banner-scrim" aria-hidden="true" />
      <span className="stx-banner-sheen" aria-hidden="true" />
      <span key={`trace-${animKey}`} className="stx-banner-trace" aria-hidden="true" />
      <span className="stx-banner-pulse" aria-hidden="true" />

      <div key={animKey} className="stx-banner-inner">
        <p className="stx-banner-kicker">
          <span className="stx-word-mask">
            <span className="stx-kicker-slide">{season} Championship desk</span>
          </span>
        </p>

        <h2 className="stx-banner-title">
          {renderSideWords(headlineWords, 120, 90)}
        </h2>

        <span
          className="stx-banner-rule"
          style={{ '--rule-delay': `${ruleDelay}ms` } as CSSProperties}
          aria-hidden="true"
        />

        <p
          className="stx-banner-detail"
          style={{ '--meta-delay': `${metaDelay}ms` } as CSSProperties}
        >
          {detailText}
        </p>

        <div
          className="stx-glass-strip"
          style={{ '--meta-delay': `${metaDelay + 70}ms` } as CSSProperties}
        >
          {driverLeader && (
            <div className="stx-glass-cell" style={{ '--cell-delay': `${metaDelay + 120}ms` } as CSSProperties}>
              <span>Driver</span>
              <strong>{driverLeader.code}</strong>
              <small className="tabular-nums">{driverLeader.points} pts</small>
            </div>
          )}
          {constructorLeader && (
            <div className="stx-glass-cell" style={{ '--cell-delay': `${metaDelay + 190}ms` } as CSSProperties}>
              <span>Team</span>
              <strong>{constructorLeader.shortName}</strong>
              <small className="tabular-nums">{constructorLeader.points} pts</small>
            </div>
          )}
          <div className="stx-glass-cell" style={{ '--cell-delay': `${metaDelay + 260}ms` } as CSSProperties}>
            <span>Round</span>
            <strong className="tabular-nums">{String(asOfRound).padStart(2, '0')}</strong>
            <small>{asOfRace}</small>
          </div>
        </div>
      </div>
    </section>
  );
}
