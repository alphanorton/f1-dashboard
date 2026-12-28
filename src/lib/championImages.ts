/**
 * Season-correct champion imagery, self-hosted under public/champions/.
 *
 * Driver entries are freely licensed Wikimedia Commons photographs of that
 * season's champion, verified against the Commons API licence metadata
 * before download. Constructors' entries show the whole team — garage/pit
 * crew photographs, never a single driver or car: season-correct for
 * Mercedes 2021, Red Bull 2022, McLaren 2024 and McLaren 2025. No freely
 * licensed 2026 Mercedes whole-team photograph exists on Commons (all 741
 * files in the seventeen 2026 Grand Prix categories were checked; only
 * single-car/driver shots), so the 2026 constructors' entry uses a
 * whole-team Mercedes garage photograph taken at the 2025 Japanese Grand
 * Prix, labelled with its actual year in the alt text and credits — never
 * presented as a 2026 photograph. For Red Bull 2023 no suitable free
 * whole-team photograph exists at all (927 files across the 2023 Grand
 * Prix categories checked), so that entry remains an original typographic
 * team graphic naming both drivers, clearly labelled as not a photograph.
 *
 * Full attribution, source URLs and modifications: see CREDITS.md.
 * Only ever look up the exact season being displayed; a missing entry must
 * fall back to a gradient/logo, never to a different season's image.
 */

export interface ChampionImage {
  src: string;
  alt: string;
  credit?: string;
  license?: string;
  sourceUrl?: string;
  /** CSS object-position focal point for wide banner crops, when the
   *  default centre crop would cut the subject (e.g. a portrait photo). */
  objectPosition?: string;
}

export const championImages: Record<number, { driver?: ChampionImage; constructor?: ChampionImage }> = {
  2021: {
    driver: {
      src: '/champions/2021-driver.webp',
      alt: 'Max Verstappen driving the Red Bull RB16B at the 2021 United States Grand Prix in Austin',
      credit: 'Grahampurse, CC BY-SA 4.0, via Wikimedia Commons',
      license: 'CC BY-SA 4.0',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Max_Verstappen_(Austin_2021).jpg',
    },
    constructor: {
      src: '/champions/2021-constructor.webp',
      alt: "Mercedes team mechanics working on a car in the team garage at the 2021 British Grand Prix at Silverstone — Mercedes won the 2021 Constructors' Championship",
      credit: 'Jen Ross, CC BY 2.0, via Wikimedia Commons',
      license: 'CC BY 2.0',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Mercedes_F1_Team_Garage,_British_GP,_Silverstone_2021_(51348557562).jpg',
      // Mechanics' heads/torsos sit mid-frame; anchor slightly below centre.
      objectPosition: '50% 45%',
    },
  },
  2022: {
    driver: {
      src: '/champions/2022-driver.webp',
      alt: 'Max Verstappen driving the Red Bull RB18 at the 2022 Emilia Romagna Grand Prix in Imola',
      credit: 'Wastrick, CC BY-SA 4.0, via Wikimedia Commons',
      license: 'CC BY-SA 4.0',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Max_Verstappen_2022.jpg',
    },
    constructor: {
      src: '/champions/2022-constructor.webp',
      alt: "Red Bull Racing's pit garage at the 2022 Monaco Grand Prix, with Sergio Pérez and Max Verstappen signage above the bays — Red Bull won the 2022 Constructors' Championship",
      credit: 'crash71100, CC0, via Wikimedia Commons',
      license: 'CC0',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Circuit_de_Monaco_-_Redbull_box_(54799616884).jpg',
      // Crew are in the lower half below the bay signage; the default
      // centre_35% banner crop showed signage only, no team members.
      objectPosition: '50% 65%',
    },
  },
  2023: {
    driver: {
      src: '/champions/2023-driver.webp',
      alt: "Max Verstappen's Red Bull RB19 sparking through a corner at the 2023 Austrian Grand Prix",
      credit: 'Lukas Raich, CC BY-SA 4.0, via Wikimedia Commons',
      license: 'CC BY-SA 4.0',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:FIA_F1_Austria_2023_Nr._1_(3).jpg',
    },
    constructor: {
      src: '/champions/2023-constructor.webp',
      alt: "Graphic celebrating Red Bull Racing, 2023 Constructors' Champion, with Max Verstappen and Sergio Pérez (original artwork, not a photograph)",
      license: 'Original F1 Dashboard artwork — see CREDITS.md',
    },
  },
  2024: {
    driver: {
      src: '/champions/2024-driver.webp',
      alt: 'Max Verstappen driving the Red Bull RB20 at the 2024 British Grand Prix',
      credit: 'Jen Ross, CC BY 2.0, via Wikimedia Commons',
      license: 'CC BY 2.0',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:2024_British_Grand_Prix,_Verstappen_(2).jpg',
    },
    constructor: {
      src: '/champions/2024-constructor.webp',
      alt: "McLaren team mechanics working in the team garage beneath the Lando Norris and Oscar Piastri bay signage at the 2024 Singapore Grand Prix — McLaren won the 2024 Constructors' Championship",
      credit: 'Asalover2004, CC BY 4.0, via Wikimedia Commons',
      license: 'CC BY 4.0',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:2024_Singapore_Grand_Prix_-_Mclaren_Pit_Garage.jpg',
      // Mechanics work in the bottom ~40% beneath the bay signage; anchor
      // low or wide banner crops show only signage and the closed shutter.
      objectPosition: '50% 82%',
    },
  },
  2025: {
    driver: {
      src: '/champions/2025-driver.webp',
      alt: 'Lando Norris driving the McLaren MCL39 at the 2025 Austrian Grand Prix',
      credit: 'Lukas Raich, CC BY-SA 4.0, via Wikimedia Commons',
      license: 'CC BY-SA 4.0',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:FIA_F1_Austria_2025_Nr._4_Norris.jpg',
    },
    constructor: {
      src: '/champions/2025-constructor.webp',
      alt: "McLaren team mechanics assembling a McLaren MCL39 in the team garage at the 2025 Japanese Grand Prix at Suzuka — McLaren won the 2025 Constructors' Championship",
      credit: 'Liauzh, CC BY-SA 4.0, via Wikimedia Commons',
      license: 'CC BY-SA 4.0',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:2025_Japan_GP_-_McLaren_-_MCL39_-_Thursday.jpg',
      objectPosition: '50% 45%',
    },
  },
  2026: {
    driver: {
      src: '/champions/2026-driver.webp',
      alt: 'Andrea Kimi Antonelli in his Mercedes race suit and team cap at the 2026 Dutch Grand Prix, where he qualified third — Antonelli is the 2026 World Champion in this dashboard’s bundled season snapshot',
      credit: 'Steffen Prößdorf, CC BY-SA 4.0, via Wikimedia Commons',
      license: 'CC BY-SA 4.0',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:2026-08-22_Motorsport,_Formel_1,_Gro%C3%9Fer_Preis_der_Niederlande_2026_STP_2547.jpg',
      // Portrait-style photo: face/cap sit in the top ~40% of the frame, so
      // wide banner crops must anchor near the top or the face is cut off.
      objectPosition: '50% 10%',
    },
    constructor: {
      src: '/champions/2026-constructor.webp',
      // No freely licensed 2026 Mercedes whole-team photo exists on Commons;
      // this garage-crew photograph was taken in 2025 and is labelled as such.
      alt: "Mercedes team mechanics working on a car in the team garage at the 2025 Japanese Grand Prix at Suzuka (photographed in 2025; no freely licensed 2026 whole-team photo exists) — Mercedes won the 2026 Constructors' Championship in this dashboard's bundled season snapshot",
      credit: 'Liauzh, CC BY-SA 4.0, via Wikimedia Commons (photographed 2025)',
      license: 'CC BY-SA 4.0',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:2025_Japan_GP_-_Mercedes_-_W16_-_Thursday.jpg',
    },
  },
};

export const imageCredits: Array<{ title: string; author?: string; license: string; sourceUrl: string; usedFor: string }> = [
  {
    title: 'Max Verstappen (Austin 2021)',
    author: 'Grahampurse',
    license: 'CC BY-SA 4.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Max_Verstappen_(Austin_2021).jpg',
    usedFor: '2021 drivers’ champion image (public/champions/2021-driver.webp)',
  },
  {
    title: 'Mercedes F1 Team Garage, British GP, Silverstone 2021 (51348557562)',
    author: 'Jen Ross',
    license: 'CC BY 2.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Mercedes_F1_Team_Garage,_British_GP,_Silverstone_2021_(51348557562).jpg',
    usedFor: '2021 constructors’ champion image, Mercedes (public/champions/2021-constructor.webp)',
  },
  {
    title: 'Max Verstappen 2022',
    author: 'Wastrick',
    license: 'CC BY-SA 4.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Max_Verstappen_2022.jpg',
    usedFor: '2022 drivers’ champion image (public/champions/2022-driver.webp)',
  },
  {
    title: 'Circuit de Monaco - Redbull box (54799616884)',
    author: 'crash71100',
    license: 'CC0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Circuit_de_Monaco_-_Redbull_box_(54799616884).jpg',
    usedFor: '2022 constructors’ champion image, Red Bull (public/champions/2022-constructor.webp)',
  },
  {
    title: 'FIA F1 Austria 2023 Nr. 1 (3)',
    author: 'Lukas Raich',
    license: 'CC BY-SA 4.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:FIA_F1_Austria_2023_Nr._1_(3).jpg',
    usedFor: '2023 drivers’ champion image (public/champions/2023-driver.webp)',
  },
  {
    title: '2023 Constructors’ Champion graphic — Red Bull Racing, Verstappen · Pérez (original artwork, not a photograph)',
    license: 'Original F1 Dashboard artwork',
    sourceUrl: 'https://github.com/alphanorton/f1-dashboard/blob/main/CREDITS.md',
    usedFor: '2023 constructors’ champion image, Red Bull (public/champions/2023-constructor.webp)',
  },
  {
    title: '2024 British Grand Prix, Verstappen (2)',
    author: 'Jen Ross',
    license: 'CC BY 2.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:2024_British_Grand_Prix,_Verstappen_(2).jpg',
    usedFor: '2024 drivers’ champion image (public/champions/2024-driver.webp)',
  },
  {
    title: '2024 Singapore Grand Prix - Mclaren Pit Garage',
    author: 'Asalover2004',
    license: 'CC BY 4.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:2024_Singapore_Grand_Prix_-_Mclaren_Pit_Garage.jpg',
    usedFor: '2024 constructors’ champion image, McLaren (public/champions/2024-constructor.webp)',
  },
  {
    title: 'FIA F1 Austria 2025 Nr. 4 Norris',
    author: 'Lukas Raich',
    license: 'CC BY-SA 4.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:FIA_F1_Austria_2025_Nr._4_Norris.jpg',
    usedFor: '2025 drivers’ champion image (public/champions/2025-driver.webp) and background photo of public/og-image.png',
  },
  {
    title: '2025 Japan GP - McLaren - MCL39 - Thursday',
    author: 'Liauzh',
    license: 'CC BY-SA 4.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:2025_Japan_GP_-_McLaren_-_MCL39_-_Thursday.jpg',
    usedFor: '2025 constructors’ champion image, McLaren (public/champions/2025-constructor.webp)',
  },
  {
    title: '2026-08-22 Motorsport, Formel 1, Großer Preis der Niederlande 2026 STP 2547',
    author: 'Steffen Prößdorf',
    license: 'CC BY-SA 4.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:2026-08-22_Motorsport,_Formel_1,_Gro%C3%9Fer_Preis_der_Niederlande_2026_STP_2547.jpg',
    usedFor: '2026 drivers’ champion image, Andrea Kimi Antonelli (public/champions/2026-driver.webp)',
  },
  {
    title: '2025 Japan GP - Mercedes - W16 - Thursday (photographed 2025; no freely licensed 2026 Mercedes whole-team photo exists)',
    author: 'Liauzh',
    license: 'CC BY-SA 4.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:2025_Japan_GP_-_Mercedes_-_W16_-_Thursday.jpg',
    usedFor: '2026 constructors’ champion image, Mercedes (public/champions/2026-constructor.webp)',
  },
];
