import { useEffect, useMemo, useState } from 'react';
import { cn } from '@/lib/utils';
import { getTeamColor2026, contrastText } from '@/lib/teamColors';
import { assetUrl } from '@/lib/teamAssets';
import { headshotForSeason } from '@/lib/driverHeadshots';

interface DriverAvatarProps {
  code: string;
  name: string;
  team: string;
  size?: number;
  className?: string;
  /**
   * Season being displayed. Historical seasons use the per-season
   * Commons headshot manifest (exact season, else nearest season
   * labelled with its real photo year, else initials) and never the
   * bundled 2026-kit portrait. Omit for the current (2026) season.
   */
  season?: number;
}

interface Candidate {
  src: string;
  /** Real year of the photograph, when it is a Commons season photo. */
  photoSeason?: number;
  credit?: string;
  license?: string;
}

export function DriverAvatar({ code, name, team, size = 36, className, season }: DriverAvatarProps) {
  const candidates = useMemo<Candidate[]>(() => {
    const lower = code.toLowerCase();
    const legacy: Candidate[] = ['webp', 'png', 'jpg'].map((ext) => ({
      src: assetUrl(`headshots/${lower}.${ext}`),
    }));
    if (season == null || season >= 2026) {
      const nearest = headshotForSeason(code, season ?? 2026);
      return nearest
        ? [
            ...legacy,
            {
              src: assetUrl(nearest.headshot.src),
              photoSeason: nearest.headshot.photoSeason,
              credit: nearest.headshot.credit,
              license: nearest.headshot.license,
            },
          ]
        : legacy;
    }
    const lookup = headshotForSeason(code, season);
    return lookup
      ? [
          {
            src: assetUrl(lookup.headshot.src),
            photoSeason: lookup.headshot.photoSeason,
            credit: lookup.headshot.credit,
            license: lookup.headshot.license,
          },
        ]
      : [];
  }, [code, season]);

  const [index, setIndex] = useState(0);
  useEffect(() => setIndex(0), [candidates]);

  const color = getTeamColor2026(team);
  const candidate = candidates[index];
  const photoLabel =
    candidate?.photoSeason != null
      ? season != null && candidate.photoSeason !== season
        ? `${name} (photo from ${candidate.photoSeason})`
        : `${name} (${candidate.photoSeason} photo)`
      : name;
  const title =
    candidate?.photoSeason != null
      ? `Photo from ${candidate.photoSeason}${candidate.credit ? ` · ${candidate.credit}` : ''}${candidate.license ? `, ${candidate.license}` : ''}, via Wikimedia Commons`
      : undefined;

  return (
    <span
      className={cn('relative inline-flex shrink-0 overflow-hidden rounded-full', className)}
      style={{
        width: size,
        height: size,
        background: color,
        boxShadow: `0 0 0 2px ${color}`,
      }}
      title={title}
    >
      {!candidate ? (
        <span
          role="img"
          aria-label={name}
          className="flex h-full w-full items-center justify-center font-black leading-none"
          style={{ color: contrastText(color), fontSize: size / 3.1 }}
        >
          {code}
        </span>
      ) : (
        <img
          src={candidate.src}
          alt={photoLabel}
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          onError={() => setIndex((i) => i + 1)}
          className="h-full w-full object-cover object-top"
        />
      )}
    </span>
  );
}
