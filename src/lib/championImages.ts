/**
 * Season-correct champion imagery, self-hosted under public/champions/.
 *
 * Driver entries are freely licensed Wikimedia Commons photographs of that
 * season's champion, verified against the Commons API licence metadata
 * before download. Constructors' entries show the whole team — garage/pit
 * crew photographs where a freely licensed season-correct one exists
 * (Mercedes 2021, Red Bull 2022, McLaren 2025), never a single driver or
 * car. Where no suitable free whole-team photograph exists (Red Bull 2023,
 * McLaren 2024, and 2026, this dashboard's bundled snapshot season), the
 * entry is an original typographic team graphic naming both drivers,
 * clearly labelled as not a photograph — never another season's picture
 * presented as that season.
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
      alt: "Mercedes team mechanics working on a car in the team garage at the 2021 British Grand Prix at Silverstone — Mercedes won the 2021 Constructors' Championship",
      credit: 'Jen Ross, CC BY 2.0, via Wikimedia Commons',
      license: 'CC BY 2.0',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Mercedes_F1_Team_Garage,_British_GP,_Silverstone_2021_(51348557562).jpg',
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
      alt: "Graphic celebrating McLaren, 2024 Constructors' Champion, with Lando Norris and Oscar Piastri (original artwork, not a photograph)",
      license: 'Original F1 Dashboard artwork — see CREDITS.md',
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
      alt: "Graphic celebrating Mercedes, 2026 Constructors' Champion in this dashboard's bundled season snapshot, with Andrea Kimi Antonelli and George Russell (original artwork, not a photograph)",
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
    title: '2024 Constructors’ Champion graphic — McLaren, Norris · Piastri (original artwork, not a photograph)',
    license: 'Original F1 Dashboard artwork',
    sourceUrl: 'https://github.com/alphanorton/f1-dashboard/blob/main/CREDITS.md',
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
