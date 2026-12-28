import { useEffect, useState } from 'react';
import { getFlagEmoji, getFlagUrl } from '@/lib/flags';

interface FlagImageProps {
  country: string | null | undefined;
  className?: string;
  /** Decorative flags next to a visible country name should pass `decorative`. */
  decorative?: boolean;
}

/**
 * Country flag that never shows a broken-image icon.
 * Flags are self-hosted SVGs (public/flags/); if one fails to load it falls back to the flag emoji.
 */
export function FlagImage({ country, className, decorative = false }: FlagImageProps) {
  const url = country ? getFlagUrl(country) : null;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [url]);

  if (!country) return null;

  if (!url || failed) {
    return (
      <span
        className={`inline-flex items-center justify-center leading-none ${className ?? ''}`}
        role={decorative ? undefined : 'img'}
        aria-label={decorative ? undefined : `${country} flag`}
        aria-hidden={decorative ? true : undefined}
      >
        <span className="text-[1.15em]">{getFlagEmoji(country)}</span>
      </span>
    );
  }

  return (
    <img
      src={url}
      alt={decorative ? '' : `${country} flag`}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
