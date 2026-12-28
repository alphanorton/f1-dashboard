# Image credits

Champion imagery in `public/champions/` (manifest: `src/lib/championImages.ts`)
and the social-card image `public/og-image.png`.

All photographs below are from Wikimedia Commons. The licence and author for
each file were verified against the Commons API (`imageinfo`/`extmetadata`)
before download — not from memory. No Formula 1, team, news or social-media
photography is used, and nothing is hotlinked: every image is self-hosted.

Modifications applied to every photograph unless noted otherwise: resized to
1600 px wide (aspect ratio preserved, no crop) and re-encoded as WebP
(quality 80; `2021-driver.webp` and `2021-constructor.webp` quality 74 to
stay under 300 KB; `2022-constructor.webp` additionally cropped at the top
to focus on the garage bays and driver signage).

## Drivers' and constructors' champion images, 2021–2025

| File | Title (Commons) | Author | Licence | Source |
| --- | --- | --- | --- | --- |
| `public/champions/2021-driver.webp` (1600×644, 250 KB) | Max Verstappen (Austin 2021) — Verstappen's Red Bull RB16B in free practice at the Circuit of the Americas, Oct 2021 | Grahampurse | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | https://commons.wikimedia.org/wiki/File:Max_Verstappen_(Austin_2021).jpg |
| `public/champions/2021-constructor.webp` (1600×894, 295 KB) | Mercedes F1 Team Garage, British GP, Silverstone 2021 (51348557562) — Mercedes mechanics working on a car in the team garage, 15 Jul 2021 | Jen Ross | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0) | https://commons.wikimedia.org/wiki/File:Mercedes_F1_Team_Garage,_British_GP,_Silverstone_2021_(51348557562).jpg |
| `public/champions/2022-driver.webp` (1600×928, 88 KB) | Max Verstappen 2022 — Verstappen's Red Bull RB18 at Imola, 23 Apr 2022 | Wastrick | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | https://commons.wikimedia.org/wiki/File:Max_Verstappen_2022.jpg |
| `public/champions/2022-constructor.webp` (1600×945, 179 KB) | Circuit de Monaco - Redbull box (54799616884) — Red Bull Racing pit garage with Pérez/Verstappen signage, Monaco, 23 May 2022 | crash71100 | [CC0](https://creativecommons.org/publicdomain/zero/1.0) | https://commons.wikimedia.org/wiki/File:Circuit_de_Monaco_-_Redbull_box_(54799616884).jpg |
| `public/champions/2023-driver.webp` (1600×900, 85 KB) | FIA F1 Austria 2023 Nr. 1 (3) — Verstappen's Red Bull RB19 sparking, 30 Jun 2023 | Lukas Raich | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | https://commons.wikimedia.org/wiki/File:FIA_F1_Austria_2023_Nr._1_(3).jpg |
| `public/champions/2024-driver.webp` (1600×913, 72 KB) | 2024 British Grand Prix, Verstappen (2) — Verstappen's Red Bull RB20 at Silverstone, 6 Jul 2024 | Jen Ross | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0) | https://commons.wikimedia.org/wiki/File:2024_British_Grand_Prix,_Verstappen_(2).jpg |
| `public/champions/2025-driver.webp` (1600×900, 234 KB) | FIA F1 Austria 2025 Nr. 4 Norris — Norris's McLaren MCL39, 27 Jun 2025 | Lukas Raich | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | https://commons.wikimedia.org/wiki/File:FIA_F1_Austria_2025_Nr._4_Norris.jpg |
| `public/champions/2025-constructor.webp` (1600×900, 143 KB) | 2025 Japan GP - McLaren - MCL39 - Thursday — McLaren mechanics assembling an MCL39 in the team garage at Suzuka, 3 Apr 2025 | Liauzh | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | https://commons.wikimedia.org/wiki/File:2025_Japan_GP_-_McLaren_-_MCL39_-_Thursday.jpg |

Driver photographs show the named driver in that season's car, taken during
that season. Constructors' photographs show the whole team — the Mercedes
garage crew (2021), Red Bull's Monaco pit garage with both drivers' signage
(2022) and the McLaren garage crew (2025) — never a single driver or car.
No suitable freely licensed whole-team photograph was found for Red Bull
2023 or McLaren 2024 (Commons holds only single-car/driver shots, wrong-era
crew photos, and for McLaren 2024 one 651×869 px distant garage view), so
those two entries are original team graphics, below.

## Original graphics (not photographs)

Where no suitable freely licensed whole-team photograph exists (Red Bull
2023, McLaren 2024, and 2026 — this dashboard's bundled snapshot season),
these are original typographic graphics generated locally (Python/PIL,
DejaVu Sans), each labelled in-image as not a photograph and naming both
of the team's drivers. No team logo is reproduced:

| File | Description |
| --- | --- |
| `public/champions/2023-constructor.webp` (1600×900, 78 KB) | "Constructors' Champion — Red Bull Racing (Max Verstappen · Sergio Pérez)" on a navy/red/yellow graphic. Original F1 Dashboard artwork. |
| `public/champions/2024-constructor.webp` (1600×900, 72 KB) | "Constructors' Champion — McLaren (Lando Norris · Oscar Piastri)" on a papaya/dark graphic. Original F1 Dashboard artwork. |
| `public/champions/2026-driver.webp` (1600×900, 53 KB) | "World Champion — Andrea Kimi Antonelli, Mercedes #12" on a Mercedes-teal/gold graphic with an Italian tricolour accent. Original F1 Dashboard artwork. |
| `public/champions/2026-constructor.webp` (1600×900, 57 KB) | "Constructors' Champion — Mercedes (Antonelli · Russell)" on the matching graphic. Original F1 Dashboard artwork. |

## Social card

`public/og-image.png` (1200×630, 400 KB) is an original composition: dashboard
title/typography over a cropped, darkened, slightly blurred version of
"FIA F1 Austria 2025 Nr. 4 Norris" by Lukas Raich,
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0),
https://commons.wikimedia.org/wiki/File:FIA_F1_Austria_2025_Nr._4_Norris.jpg —
the same photograph credited above for `2025-driver.webp`, here cropped to
the card format, darkened under a left-to-right gradient, and palette-reduced
to keep the PNG near 400 KB.

## Pre-existing repository images with unclear provenance (flagged, not replaced here)

The following bundled assets predate this file and have no recorded source or
licence anywhere in the repository. They are listed so they can be replaced
with freely licensed equivalents or removed; this change does not alter them.

- `public/hero-champion.webp` (1920×1080) — composite promo-style artwork of
  Andrea Kimi Antonelli with Italian flag and Mercedes car, used as the 2026
  champion hero. No source/licence recorded; looks like official team/F1
  artwork. The season-correct replacement is
  `public/champions/2026-driver.webp` (original graphic) via the manifest.
- `public/hero-parts.webp` (1920×1080) — interior scene with F1 car parts and
  sponsor logos; not referenced by any source file found in the audit.
  Provenance unclear (possibly AI-generated); candidate for removal.
- `public/headshots/*.webp` (22 files, 384×384) and `public/drivers/*.webp`
  (22 files, full-length) — studio portraits in 2026 team kit (Audi, Cadillac,
  etc.). Person-to-filename matching looks correct, but they are 2026-season
  images: shown on 2021–2025 season pages they put drivers in the wrong team
  kit (e.g. Hamilton in Ferrari red for 2021). No source/licence recorded;
  they resemble official F1/team photography. `public/drivers/` was not
  referenced by any source file found in the audit (~1.1 MB).
- `public/circuits/*.webp` (25 files) — circuit aerial/race photos.
  `src/lib/circuitPhotos.ts` records every source only as "bundled asset" and
  itself warns "Check licensing before publishing the site."
  **Wrong-circuit bug:** `bahrain.webp` and `jeddah.webp` are swapped —
  `bahrain.webp` shows the Jeddah Corniche at night ("SAUDI" track lettering,
  Aramco branding, waterfront), while `jeddah.webp` shows Bahrain's Sakhir
  circuit (control tower, desert layout). Also: `madring.webp` is a
  construction-site aerial, not a finished circuit; `las_vegas.webp`,
  `spa.webp` and `yas_marina.webp` are square (1024×1024) in a landscape
  hero slot.
- `public/logos/teams/*.png` (11 files, ~96 px tall) — team logos/trademarks
  with no recorded source; low resolution for large display.
  `public/logos/README.md` also still describes `.svg` logos and `.png`
  headshots, which no longer match the bundled `.png`/`.webp` files.
- `public/data/track-maps/*.png` — **removed** (see "Track schematics"
  below). These were downloaded Formula1.com map images with no recorded
  licence; they are no longer bundled or referenced.
- Hotlinked external images found in the audit: country flags from
  `flagcdn.com` (`src/lib/flags.ts`, allowed in the CSP in `vercel.json`),
  and — at the start of the audit — a Mercedes team-celebration photograph
  hotlinked from `images.ctfassets.net` in the constructors' champion banner
  (official team photo, credited in the UI but with no licence). Parallel
  work during this upgrade replaced that banner photo with the manifest
  image; the `images.ctfassets.net` and `media.formula1.com` entries remain
  in the CSP and can be dropped once nothing references those hosts;
  nothing in the track-map code references `media.formula1.com` any more.

## Track schematics (original SVG, no map images)

Circuit schematics on `/track-map` are original SVG rendered in the browser
from centre-line coordinates in `public/data/track-paths.json`, with corner
speed/gear and braking overlays derived from the OpenF1 qualifying-lap
telemetry snapshot in `public/data/corner_telemetry_2026.json`. No official
Formula 1, team or media track-map image is bundled, hotlinked or
reproduced; the previously bundled downloaded map images under
`public/data/track-maps/` were deleted, and circuits without an outline in
the repo show a "no outline available" panel instead. Sector-boundary and
DRS-zone positions are not present in the free data used here, so they are
not drawn or estimated.
