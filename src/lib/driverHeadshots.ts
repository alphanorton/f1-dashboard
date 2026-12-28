import { assetUrl } from './teamAssets';

/**
 * Per-season driver headshots, self-hosted under
 * public/headshots/seasons/<season>/<code>.webp.
 *
 * Every entry is a freely licensed Wikimedia Commons photograph taken
 * during that season (licence/author verified against the Commons API
 * extmetadata before download; full attribution in CREDITS.md). The
 * bundled 2026-kit studio portraits in public/headshots/<code>.webp have
 * no recorded licence, so they are only ever used for the 2026 season
 * itself — never presented on a historical page as that season's photo.
 *
 * Fallback chain (see DriverAvatar):
 * - Historical season (2021–2025): exact-season Commons photo, else the
 *   nearest-season Commons photo (labelled with its real photo year in
 *   the avatar title/alt text), else the initials avatar. The 2026-kit
 *   portrait is never used here.
 * - 2026 / no season given: the bundled 2026 portrait, else the nearest
 *   Commons photo (labelled), else initials.
 */

export interface DriverHeadshot {
  /** Public path, e.g. /headshots/seasons/2023/ver.webp */
  src: string;
  /** Season the photograph was actually taken in. */
  photoSeason: number;
  credit: string;
  license: string;
  sourceUrl: string;
}

// BEGIN GENERATED MANIFEST (38 exact-season Commons photos; see CREDITS.md)
export const driverHeadshots: Record<string, Partial<Record<number, DriverHeadshot>>> = {
  ALO: {
    2022: { src: '/headshots/seasons/2022/alo.webp', photoSeason: 2022, credit: "Lukas Raich", license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:FIA_F1_Austria_2022_Fernando_Alonso_cropped).jpg' },
    2023: { src: '/headshots/seasons/2023/alo.webp', photoSeason: 2023, credit: "Lukas Raich", license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:FIA_F1_Austria_2023_Fernando_Alonso.jpg' },
    2025: { src: '/headshots/seasons/2025/alo.webp', photoSeason: 2025, credit: "Liauzh", license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:2025_Japan_GP_-_Aston_Martin_-_Fernando_Alonso_-_Fanzone_Stage_(cropped).jpg' },
  },
  ANT: {
    2025: { src: '/headshots/seasons/2025/ant.webp', photoSeason: 2025, credit: "Kuyper", license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Kimi_Antonelli_at_the_2025_US_Grand_Prix_in_Austin,_TX_(cropped).jpg' },
  },
  BOR: {
    2025: { src: '/headshots/seasons/2025/bor.webp', photoSeason: 2025, credit: "GingerTom14", license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Gabriel_Bortoleto.jpg' },
  },
  BOT: {
    2022: { src: '/headshots/seasons/2022/bot.webp', photoSeason: 2022, credit: "Dorian Schuster (XaviYuahanda)", license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Valtteri_Bottas_at_the_2022_Austrian_Grand_Prix.jpg' },
  },
  GAS: {
    2023: { src: '/headshots/seasons/2023/gas.webp', photoSeason: 2023, credit: "Lukas Raich", license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:FIA_F1_Austria_2023_Ocon_Gasly.jpg' },
  },
  HAD: {
    2025: { src: '/headshots/seasons/2025/had.webp', photoSeason: 2025, credit: "ZACK", license: 'CC BY 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Isack_Hadjar_2025.png' },
  },
  HAM: {
    2021: { src: '/headshots/seasons/2021/ham.webp', photoSeason: 2021, credit: "Jen Ross", license: 'CC BY 2.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Lewis_Hamilton,_Silverstone_2021_(51350312955).jpg' },
    2022: { src: '/headshots/seasons/2022/ham.webp', photoSeason: 2022, credit: "Lukas Raich", license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:FIA_F1_Austria_2022_Lewis_Hamilton_(cropped).jpg' },
    2023: { src: '/headshots/seasons/2023/ham.webp', photoSeason: 2023, credit: "Lukas Raich", license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:FIA_F1_Austria_2023_Lewis_Hamilton.jpg' },
    2025: { src: '/headshots/seasons/2025/ham.webp', photoSeason: 2025, credit: "Liauzh", license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:2025_Japan_GP_-_Ferrari_-_Lewis_Hamilton_-_Fanzone_Stage_(cropped).jpg' },
  },
  LEC: {
    2021: { src: '/headshots/seasons/2021/lec.webp', photoSeason: 2021, credit: "Jostector21", license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Tommy_Foster_Charles_LeClerc_Monaco.jpg' },
    2022: { src: '/headshots/seasons/2022/lec.webp', photoSeason: 2022, credit: "nabtifal", license: 'CC BY 2.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:2022_French_Grand_Prix_(52279070553).png' },
    2023: { src: '/headshots/seasons/2023/lec.webp', photoSeason: 2023, credit: "Lukas Raich", license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:FIA_F1_Austria_2023_Charles_Leclerc.jpg' },
    2024: { src: '/headshots/seasons/2024/lec.webp', photoSeason: 2024, credit: "Steffen Prößdorf", license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:2024-08-25_Motorsport,_Formel_1,_Gro%C3%9Fer_Preis_der_Niederlande_2024_STP_3978_by_Stepro_(cropped).jpg' },
  },
  NOR: {
    2021: { src: '/headshots/seasons/2021/nor.webp', photoSeason: 2021, credit: "Lukas Raich", license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:FIA_F1_Austria_2021_Post_Qualifying_Scene_Lando_Norris_2_(cropped).jpg' },
    2022: { src: '/headshots/seasons/2022/nor.webp', photoSeason: 2022, credit: "Jen Ross", license: 'CC BY 2.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Lando_Norris,_British_GP_2022_(52382611003)_(cropped).jpg' },
    2023: { src: '/headshots/seasons/2023/nor.webp', photoSeason: 2023, credit: "Lukas Raich", license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:FIA_F1_Austria_2023_Norris_Piastri.jpg' },
    2024: { src: '/headshots/seasons/2024/nor.webp', photoSeason: 2024, credit: "Steffen Prößdorf", license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:2024-08-25_Motorsport,_Formel_1,_Gro%C3%9Fer_Preis_der_Niederlande_2024_STP_3968_by_Stepro_(Lando_Norris).jpg' },
  },
  OCO: {
    2022: { src: '/headshots/seasons/2022/oco.webp', photoSeason: 2022, credit: "Flickr user 162711824@N04", license: 'CC BY 2.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:2022_French_Grand_Prix_(52279313779)_(cropped).png' },
    2023: { src: '/headshots/seasons/2023/oco.webp', photoSeason: 2023, credit: "Lukas Raich", license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:FIA_F1_Austria_2023_Ocon_Gasly.jpg' },
  },
  PER: {
    2021: { src: '/headshots/seasons/2021/per.webp', photoSeason: 2021, credit: "Lukas Raich", license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:FIA_F1_Austria_2021_Post_Qualifying_Scene_Red_Bull_Drivers_3.jpg' },
    2022: { src: '/headshots/seasons/2022/per.webp', photoSeason: 2022, credit: "nabtifal", license: 'CC BY 2.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:2022_French_Grand_Prix_(52279533320).png' },
    2023: { src: '/headshots/seasons/2023/per.webp', photoSeason: 2023, credit: "Danyyy1211", license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Antonio_i_Checo_P%C3%A9rez.jpg' },
    2024: { src: '/headshots/seasons/2024/per.webp', photoSeason: 2024, credit: "Steffen Prößdorf", license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:2024-08-25_Motorsport,_Formel_1,_Gro%C3%9Fer_Preis_der_Niederlande_2024_STP_3758_by_Stepro_(cropped).jpg' },
  },
  PIA: {
    2023: { src: '/headshots/seasons/2023/pia.webp', photoSeason: 2023, credit: "Lukas Raich", license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:FIA_F1_Austria_2023_Norris_Piastri.jpg' },
    2025: { src: '/headshots/seasons/2025/pia.webp', photoSeason: 2025, credit: "Parkasity", license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Oscar_Piastri_2025.jpg' },
  },
  RIC: {
    2022: { src: '/headshots/seasons/2022/ric.webp', photoSeason: 2022, credit: "Lukas Raich", license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:FIA_F1_Austria_2022_Daniel_Ricciardo_(cropped).jpg' },
  },
  RUS: {
    2022: { src: '/headshots/seasons/2022/rus.webp', photoSeason: 2022, credit: "Jen Ross", license: 'CC BY 2.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:George_Russell,_British_GP_2022_(52381430692)_(cropped)_(cropped).jpg' },
    2023: { src: '/headshots/seasons/2023/rus.webp', photoSeason: 2023, credit: "Lukas Raich", license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:FIA_F1_Austria_2023_George_Russell.jpg' },
    2024: { src: '/headshots/seasons/2024/rus.webp', photoSeason: 2024, credit: "Raph_PH", license: 'CC BY 2.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:KingsLeonSilverstne040724_(28_of_112)_(53838006028)_(cropped).jpg' },
  },
  SAI: {
    2023: { src: '/headshots/seasons/2023/sai.webp', photoSeason: 2023, credit: "Lukas Raich", license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:FIA_F1_Austria_2023_Carlos_Sainz.jpg' },
  },
  STR: {
    2023: { src: '/headshots/seasons/2023/str.webp', photoSeason: 2023, credit: "Lukas Raich", license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:FIA_F1_Austria_2023_Lance_Stroll.jpg' },
    2025: { src: '/headshots/seasons/2025/str.webp', photoSeason: 2025, credit: "Liauzh", license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:2025_Japan_GP_-_Aston_Martin_-_Lance_Stroll_-_Fanzone_Stage_(cropped).jpg' },
  },
  VER: {
    2021: { src: '/headshots/seasons/2021/ver.webp', photoSeason: 2021, credit: "Jen Ross", license: 'CC BY 2.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Max_Verstappen_%26_Sergio_Perez,_Silverstone_2021_(51349516878).jpg' },
    2023: { src: '/headshots/seasons/2023/ver.webp', photoSeason: 2023, credit: "Lukas Raich", license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:FIA_F1_Austria_2023_Max_Verstappen.jpg' },
    2024: { src: '/headshots/seasons/2024/ver.webp', photoSeason: 2024, credit: "Steffen Prößdorf", license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:2024-08-25_Motorsport,_Formel_1,_Gro%C3%9Fer_Preis_der_Niederlande_2024_STP_3973_by_Stepro_(cropped).jpg' },
  },
};
// END GENERATED MANIFEST

export interface HeadshotLookup {
  headshot: DriverHeadshot;
  /** True when the photo is from the requested season itself. */
  exact: boolean;
}

/**
 * Exact-season photo if one exists, otherwise the nearest-season photo.
 * Ties prefer the earlier season, so a photo is never pulled forward
 * across a team change when an equally near earlier one exists
 * (e.g. Hamilton 2024 prefers a Mercedes-era photo over Ferrari 2025).
 */
export function headshotForSeason(
  code: string,
  season: number,
): HeadshotLookup | null {
  const bySeason = driverHeadshots[code.toUpperCase()];
  if (!bySeason) return null;
  const years = Object.keys(bySeason).map(Number).sort((a, b) => a - b);
  if (years.length === 0) return null;
  let best = years[0];
  for (const year of years) {
    const dist = Math.abs(year - season);
    const bestDist = Math.abs(best - season);
    if (dist < bestDist || (dist === bestDist && year < best)) best = year;
  }
  const headshot = bySeason[best];
  return headshot ? { headshot, exact: best === season } : null;
}

/**
 * Ordered image URLs for canvas share cards, following the same
 * fallback chain as DriverAvatar.
 */
export function headshotUrlsFor(code: string, season?: number): string[] {
  const lower = code.toLowerCase();
  const legacy = [
    assetUrl(`headshots/${lower}.webp`),
    assetUrl(`headshots/${lower}.png`),
    assetUrl(`headshots/${lower}.jpg`),
  ];
  if (season == null || season >= 2026) {
    const nearest = headshotForSeason(code, season ?? 2026);
    return nearest ? [...legacy, assetUrl(nearest.headshot.src)] : legacy;
  }
  const lookup = headshotForSeason(code, season);
  return lookup ? [assetUrl(lookup.headshot.src)] : [];
}

export const headshotCredits: Array<{
  title: string;
  author: string;
  license: string;
  sourceUrl: string;
  usedFor: string;
}> = Object.entries(driverHeadshots).flatMap(([code, bySeason]) =>
  Object.values(bySeason)
    .filter((h): h is DriverHeadshot => Boolean(h))
    .map((h) => ({
      title: `${code} ${h.photoSeason} headshot`,
      author: h.credit,
      license: h.license,
      sourceUrl: h.sourceUrl,
      usedFor: `${code} driver avatar, ${h.photoSeason} season`,
    })),
);
