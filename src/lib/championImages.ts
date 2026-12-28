/**
 * Season-correct champion imagery, self-hosted under public/champions/.
 *
 * Every 2021–2025 entry is a freely licensed Wikimedia Commons photograph of
 * that season's champion (driver) or of the constructors' champion's car,
 * verified against the Commons API licence metadata before download.
 * 2026 is this dashboard's bundled snapshot season: no freely licensed
 * photograph of a 2026 title celebration exists, so those two entries are
 * original typographic graphics, clearly labelled as not photographs —
 * never another season's picture presented as 2026.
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
      alt: "Lewis Hamilton driving the Mercedes W12 at the 2021 Austrian Grand Prix — Mercedes won the 2021 Constructors' Championship",
      credit: 'Lukas Raich, CC BY-SA 4.0, via Wikimedia Commons',
      license: 'CC BY-SA 4.0',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:FIA_F1_Austria_2021_Nr._44_Hamilton_(side).jpg',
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
      alt: "Sergio Pérez driving the Red Bull RB18 at the 2022 Miami Grand Prix — Red Bull won the 2022 Constructors' Championship",
      credit: 'Dcmaradiaga, CC BY-SA 4.0, via Wikimedia Commons',
      license: 'CC BY-SA 4.0',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:2022_Miami_GP_-_Red_Bull_RB18_of_Sergio_P%C3%A9rez.jpg',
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
      alt: "Max Verstappen driving the Red Bull RB19 at the 2023 Austrian Grand Prix — Red Bull won the 2023 Constructors' Championship",
      credit: 'Lukas Raich, CC BY-SA 4.0, via Wikimedia Commons',
      license: 'CC BY-SA 4.0',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:FIA_F1_Austria_2023_Nr._1_(2).jpg',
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
      alt: "Lando Norris driving the McLaren MCL38 at the 2024 Austrian Grand Prix — McLaren won the 2024 Constructors' Championship",
      credit: 'Lukas Raich, CC BY-SA 4.0, via Wikimedia Commons',
      license: 'CC BY-SA 4.0',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:FIA_F1_Austria_2024_Nr._4_Norris_(side).jpg',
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
      alt: "Oscar Piastri driving the McLaren MCL39 at the 2025 Singapore Grand Prix — McLaren won the 2025 Constructors' Championship",
      credit: 'Liauzh, CC BY-SA 4.0, via Wikimedia Commons',
      license: 'CC BY-SA 4.0',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:2025_Singapore_GP_-_McLaren_-_Oscar_Piastri_-_FP2.jpg',
    },
  },
  2026: {
    driver: {
      src: '/champions/2026-driver.webp',
      alt: "Graphic celebrating Andrea Kimi Antonelli, 2026 World Champion in this dashboard's bundled season snapshot (original artwork, not a photograph)",
      license: 'Original F1 Dashboard artwork — see CREDITS.md',
    },
    constructor: {
      src: '/champions/2026-constructor.webp',
      alt: "Graphic celebrating Mercedes, 2026 Constructors' Champion in this dashboard's bundled season snapshot (original artwork, not a photograph)",
      license: 'Original F1 Dashboard artwork — see CREDITS.md',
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
    title: 'FIA F1 Austria 2021 Nr. 44 Hamilton (side)',
    author: 'Lukas Raich',
    license: 'CC BY-SA 4.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:FIA_F1_Austria_2021_Nr._44_Hamilton_(side).jpg',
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
    title: '2022 Miami GP - Red Bull RB18 of Sergio Pérez',
    author: 'Dcmaradiaga',
    license: 'CC BY-SA 4.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:2022_Miami_GP_-_Red_Bull_RB18_of_Sergio_P%C3%A9rez.jpg',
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
    title: 'FIA F1 Austria 2023 Nr. 1 (2)',
    author: 'Lukas Raich',
    license: 'CC BY-SA 4.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:FIA_F1_Austria_2023_Nr._1_(2).jpg',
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
    title: 'FIA F1 Austria 2024 Nr. 4 Norris (side)',
    author: 'Lukas Raich',
    license: 'CC BY-SA 4.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:FIA_F1_Austria_2024_Nr._4_Norris_(side).jpg',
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
    title: '2025 Singapore GP - McLaren - Oscar Piastri - FP2',
    author: 'Liauzh',
    license: 'CC BY-SA 4.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:2025_Singapore_GP_-_McLaren_-_Oscar_Piastri_-_FP2.jpg',
    usedFor: '2025 constructors’ champion image, McLaren (public/champions/2025-constructor.webp)',
  },
  {
    title: '2026 World Champion graphic — Andrea Kimi Antonelli (original artwork, not a photograph)',
    license: 'Original F1 Dashboard artwork',
    sourceUrl: 'https://github.com/alphanorton/f1-dashboard/blob/main/CREDITS.md',
    usedFor: '2026 drivers’ champion image (public/champions/2026-driver.webp)',
  },
  {
    title: '2026 Constructors’ Champion graphic — Mercedes (original artwork, not a photograph)',
    license: 'Original F1 Dashboard artwork',
    sourceUrl: 'https://github.com/alphanorton/f1-dashboard/blob/main/CREDITS.md',
    usedFor: '2026 constructors’ champion image (public/champions/2026-constructor.webp)',
  },
];
