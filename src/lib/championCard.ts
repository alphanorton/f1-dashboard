// Draws the shareable "World Champion" card (1080x1350, 4:5 portrait) on a canvas.
// Pure drawing code: no React, so it can also be exercised outside the app.

export interface ChampionCardData {
  name: string;
  team: string;
  teamColor: string;
  code: string;
  number?: number | null;
  points: number;
  wins: number;
  podiums: number;
  pointsFinishes: number;
  dnfs: number;
  chips: Array<{ round: number; label: string; kind: 'p1' | 'p2' | 'p3' | 'pts' | 'dnf' | 'other' }>;
  headline: string; // e.g. "Title clinched with 4 races to spare"
  sprintPoints?: number | null; // part of `points` that came from sprints
  headshotUrls: string[]; // tried in order; falls back to initials
  season?: number;
}

export const CARD_W = 1080;
export const CARD_H = 1350;
const GOLD = '#F5C542';
const DISPLAY = "900 {s}px Orbitron, system-ui, sans-serif";
const BODY = "{w} {s}px 'Vazirmatn', system-ui, sans-serif";
const f = (tpl: string, s: number, w = 500) => tpl.replace('{s}', String(s)).replace('{w}', String(w));

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous'; // keeps the canvas exportable; a failed CORS load just falls back
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

async function firstImage(urls: string[]) {
  for (const u of urls) {
    const img = await loadImage(u);
    if (img) return img;
  }
  return null;
}

function rgba(hex: string, a: number) {
  const h = hex.replace('#', '');
  if (h.length !== 6) return hex;
  return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${a})`;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Shrinks the font until the text fits maxW, then draws it. */
function fitText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, size: number, min = 36) {
  let s = size;
  ctx.font = f(DISPLAY, s);
  while (ctx.measureText(text).width > maxW && s > min) {
    s -= 2;
    ctx.font = f(DISPLAY, s);
  }
  ctx.fillText(text, x, y);
}

const CHIP_STYLE: Record<ChampionCardData['chips'][number]['kind'], { fg: string; bg: string; bd: string }> = {
  p1: { fg: GOLD, bg: 'rgba(245,197,66,.16)', bd: 'rgba(245,197,66,.6)' },
  p2: { fg: '#C9CFDB', bg: 'rgba(201,207,219,.08)', bd: 'rgba(201,207,219,.45)' },
  p3: { fg: '#D9915F', bg: 'rgba(217,145,95,.09)', bd: 'rgba(217,145,95,.5)' },
  pts: { fg: '#FFFFFF', bg: 'rgba(255,255,255,.05)', bd: 'rgba(255,255,255,.14)' },
  dnf: { fg: '#FF7A7A', bg: 'rgba(255,90,90,.1)', bd: 'rgba(255,90,90,.4)' },
  other: { fg: '#9CA3AF', bg: 'rgba(255,255,255,.03)', bd: 'rgba(255,255,255,.1)' },
};

export async function renderChampionCard(canvas: HTMLCanvasElement, d: ChampionCardData): Promise<void> {
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  try {
    await Promise.all([document.fonts.load(f(DISPLAY, 64)), document.fonts.load(f(BODY, 28, 700))]);
  } catch {
    /* fonts are a nicety; system fonts are used when they are not available */
  }
  const photo = await firstImage(d.headshotUrls);

  // --- background ---
  ctx.fillStyle = '#0B0B14';
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  let g = ctx.createRadialGradient(120, 80, 0, 120, 80, 900);
  g.addColorStop(0, rgba(d.teamColor, 0.42));
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  g = ctx.createRadialGradient(CARD_W, CARD_H, 0, CARD_W, CARD_H, 800);
  g.addColorStop(0, 'rgba(245,197,66,.22)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,.025)';
  ctx.lineWidth = 2;
  for (let i = -CARD_H; i < CARD_W; i += 26) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + CARD_H, CARD_H);
    ctx.stroke();
  }
  ctx.restore();

  // ghost code watermark
  ctx.save();
  ctx.font = f(DISPLAY, 420);
  ctx.textAlign = 'right';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255,255,255,.06)';
  ctx.strokeText(d.code, CARD_W - 30, 800);
  ctx.restore();

  // frame
  roundRect(ctx, 28, 28, CARD_W - 56, CARD_H - 56, 36);
  ctx.strokeStyle = 'rgba(245,197,66,.55)';
  ctx.lineWidth = 3;
  ctx.stroke();

  // --- header ---
  const season = d.season ?? 2026;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#9CA3AF';
  ctx.font = f(BODY, 26, 700);
  ctx.fillText(`FORMULA 1  ·  ${season} SEASON`, 84, 110);
  ctx.fillStyle = GOLD;
  fitText(ctx, 'WORLD CHAMPION', 84, 190, CARD_W - 168, 84);

  // --- avatar ---
  const cx = 230;
  const cy = 430;
  const R = 130;
  ctx.save();
  g = ctx.createConicGradient ? ctx.createConicGradient(3.5, cx, cy) : (ctx.createLinearGradient(cx - R, cy - R, cx + R, cy + R) as unknown as CanvasGradient);
  g.addColorStop(0, '#FFFFFF');
  g.addColorStop(0.3, rgba(d.teamColor, 0.85));
  g.addColorStop(0.6, '#C9CFDB');
  g.addColorStop(1, '#FFFFFF');
  ctx.shadowColor = rgba(d.teamColor, 0.45);
  ctx.shadowBlur = 36;
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, R + 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = d.teamColor;
  ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
  if (photo) {
    const scale = (R * 2) / Math.min(photo.width, photo.height);
    const w = photo.width * scale;
    const h = photo.height * scale;
    ctx.drawImage(photo, cx - w / 2, cy - R, w, h); // top-aligned, like the on-page avatar
  } else {
    ctx.fillStyle = '#0B0B14';
    ctx.font = f(DISPLAY, 96);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(d.code, cx, cy);
  }
  ctx.restore();

  // --- name block ---
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const nx = 410;
  const nameParts = d.name.toUpperCase().split(' ');
  const first = nameParts.slice(0, -1).join(' ');
  const last = nameParts[nameParts.length - 1];
  ctx.fillStyle = '#E5E7EB';
  fitText(ctx, first, nx, 372, CARD_W - nx - 70, 46, 28);
  ctx.fillStyle = '#FFFFFF';
  fitText(ctx, last, nx, 446, CARD_W - nx - 70, 78, 40);
  ctx.fillStyle = d.teamColor;
  ctx.font = f(BODY, 32, 700);
  ctx.fillText(`${d.team}${d.number ? `  ·  #${d.number}` : ''}`, nx, 498);

  // --- points ---
  ctx.fillStyle = '#FFFFFF';
  ctx.font = f(DISPLAY, 150);
  ctx.fillText(String(d.points), 84, 700);
  const pw = ctx.measureText(String(d.points)).width;
  ctx.fillStyle = '#9CA3AF';
  ctx.font = f(BODY, 34, 700);
  ctx.fillText('POINTS', 84 + pw + 24, 700);
  ctx.fillStyle = GOLD;
  ctx.font = f(BODY, 30, 500);
  ctx.fillText(d.headline, 84, 756);

  // --- stat tiles ---
  const tiles: Array<[string, number]> = [['GP WINS', d.wins], ['PODIUMS', d.podiums], ['POINTS FINISHES', d.pointsFinishes], ['RETIREMENTS', d.dnfs]];
  const gap = 18;
  const tw = (CARD_W - 168 - gap * 3) / 4;
  tiles.forEach(([label, value], i) => {
    const x = 84 + i * (tw + gap);
    roundRect(ctx, x, 800, tw, 150, 22);
    ctx.fillStyle = 'rgba(255,255,255,.05)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.1)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = f(DISPLAY, 64);
    ctx.fillText(String(value), x + 22, 884);
    ctx.fillStyle = '#9CA3AF';
    ctx.font = f(BODY, 19, 700);
    ctx.fillText(label, x + 22, 925);
  });

  // --- season run ---
  ctx.fillStyle = '#9CA3AF';
  ctx.font = f(BODY, 22, 700);
  ctx.fillText('SEASON RUN  ·  GRAND PRIX FINISHES', 84, 1012);
  const cols = 10;
  const cgap = 12;
  const cw = (CARD_W - 168 - cgap * (cols - 1)) / cols;
  const ch = 84;
  d.chips.forEach((c, i) => {
    const x = 84 + (i % cols) * (cw + cgap);
    const y = 1036 + Math.floor(i / cols) * (ch + cgap);
    const st = CHIP_STYLE[c.kind];
    roundRect(ctx, x, y, cw, ch, 14);
    ctx.fillStyle = st.bg;
    ctx.fill();
    ctx.strokeStyle = st.bd;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = st.fg;
    ctx.globalAlpha = 0.7;
    ctx.font = f(BODY, 15, 700);
    ctx.fillText(`R${c.round}`, x + cw / 2, y + 30);
    ctx.globalAlpha = 1;
    ctx.font = f(DISPLAY, 24);
    ctx.fillText(c.label, x + cw / 2, y + 64);
    ctx.textAlign = 'left';
  });

  // --- footer ---
  ctx.fillStyle = '#6B7280';
  ctx.font = f(BODY, 22, 500);
  ctx.fillText(`F1 Dashboard ${season}  ·  ${d.sprintPoints ? `${d.points} points include ${d.sprintPoints} from sprints` : 'Grand Prix finishes shown above'}`, 84, CARD_H - 70);
}

export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not export the card'))), 'image/png');
  });
}

// ---------------------------------------------------------------------------------------------
// Constructors' champion card (same 1080 x 1350 format)

export interface ConstructorCardData {
  season?: number;
  team: string;
  teamColor: string;
  points: number;
  wins: number;
  podiums: number;
  oneTwos: number;
  margin: number; // points ahead of the runner-up
  second: string; // the runner-up
  remaining: number; // races still to run when the title was decided
  drivers: Array<{ name: string; points: number }>;
  /** points scored by the team in each race weekend (Grand Prix + sprint) */
  chips: Array<{ round: number; label: string; kind: 'p1' | 'p2' | 'p3' | 'pts' | 'dnf' | 'other' }>;
  logoUrls: string[]; // tried in order; falls back to the team name
}

function paintBackground(ctx: CanvasRenderingContext2D, color: string) {
  ctx.fillStyle = '#0B0B14';
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  let g = ctx.createRadialGradient(120, 80, 0, 120, 80, 900);
  g.addColorStop(0, rgba(color, 0.42));
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  g = ctx.createRadialGradient(CARD_W, CARD_H, 0, CARD_W, CARD_H, 800);
  g.addColorStop(0, 'rgba(245,197,66,.22)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,.025)';
  ctx.lineWidth = 2;
  for (let i = -CARD_H; i < CARD_W; i += 26) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + CARD_H, CARD_H); ctx.stroke(); }
  ctx.restore();
  roundRect(ctx, 28, 28, CARD_W - 56, CARD_H - 56, 36);
  ctx.strokeStyle = 'rgba(245,197,66,.55)';
  ctx.lineWidth = 3;
  ctx.stroke();
}

export async function renderConstructorCard(canvas: HTMLCanvasElement, d: ConstructorCardData): Promise<void> {
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  try {
    await Promise.all([document.fonts.load(f(DISPLAY, 64)), document.fonts.load(f(BODY, 28, 700))]);
  } catch { /* system fonts are used when these are not available */ }
  const logo = await firstImage(d.logoUrls);

  const season = d.season ?? 2026;
  paintBackground(ctx, d.teamColor);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#9CA3AF';
  ctx.font = f(BODY, 26, 700);
  ctx.fillText(`FORMULA 1  ·  ${season} SEASON`, 84, 110);
  ctx.fillStyle = GOLD;
  fitText(ctx, "CONSTRUCTORS' CHAMPION", 84, 190, CARD_W - 168, 78);

  // logo plate
  const px = 84, py = 280, ps = 270;
  roundRect(ctx, px, py, ps, ps, 36);
  ctx.fillStyle = 'rgba(255,255,255,.10)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(245,197,66,.6)';
  ctx.lineWidth = 3;
  ctx.stroke();
  if (logo) {
    const k = Math.min((ps - 60) / logo.width, (ps - 60) / logo.height);
    ctx.drawImage(logo, px + (ps - logo.width * k) / 2, py + (ps - logo.height * k) / 2, logo.width * k, logo.height * k);
  } else {
    ctx.fillStyle = d.teamColor;
    ctx.font = f(DISPLAY, 70);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(d.team.slice(0, 3).toUpperCase(), px + ps / 2, py + ps / 2);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  // team name + drivers
  const nx = px + ps + 50;
  ctx.fillStyle = '#FFFFFF';
  fitText(ctx, d.team.toUpperCase(), nx, 392, CARD_W - nx - 70, 74, 36);
  ctx.fillStyle = d.teamColor;
  ctx.font = f(BODY, 30, 700);
  d.drivers.slice(0, 2).forEach((dr, i) => ctx.fillText(`${dr.name}  ·  ${dr.points}`, nx, 452 + i * 46));

  // points
  ctx.fillStyle = '#FFFFFF';
  ctx.font = f(DISPLAY, 150);
  ctx.fillText(String(d.points), 84, 720);
  const pw = ctx.measureText(String(d.points)).width;
  ctx.fillStyle = '#9CA3AF';
  ctx.font = f(BODY, 34, 700);
  ctx.fillText('POINTS', 84 + pw + 24, 720);
  ctx.fillStyle = GOLD;
  ctx.font = f(BODY, 28, 500);
  ctx.fillText(`Title decided with ${d.remaining} ${d.remaining === 1 ? 'race' : 'races'} to spare  ·  ${d.margin} points clear of ${d.second}`, 84, 774, CARD_W - 168);

  // stat tiles
  const tiles: Array<[string, number]> = [['GP WINS', d.wins], ['PODIUMS', d.podiums], ['1-2 FINISHES', d.oneTwos], ['POINTS CLEAR', d.margin]];
  const gap = 18;
  const tw = (CARD_W - 168 - gap * 3) / 4;
  tiles.forEach(([label, value], i) => {
    const x = 84 + i * (tw + gap);
    roundRect(ctx, x, 818, tw, 150, 22);
    ctx.fillStyle = 'rgba(255,255,255,.05)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.1)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = f(DISPLAY, 64);
    ctx.fillText(String(value), x + 22, 902);
    ctx.fillStyle = '#9CA3AF';
    ctx.font = f(BODY, 19, 700);
    ctx.fillText(label, x + 22, 943);
  });

  // points per weekend
  ctx.fillStyle = '#9CA3AF';
  ctx.font = f(BODY, 22, 700);
  ctx.fillText('SEASON RUN  ·  TEAM POINTS PER RACE WEEKEND', 84, 1030);
  const cols = 11, cgap = 10;
  const cw = (CARD_W - 168 - cgap * (cols - 1)) / cols, ch = 84;
  d.chips.forEach((c, i) => {
    const x = 84 + (i % cols) * (cw + cgap);
    const y = 1054 + Math.floor(i / cols) * (ch + cgap);
    const st = CHIP_STYLE[c.kind];
    roundRect(ctx, x, y, cw, ch, 14);
    ctx.fillStyle = st.bg;
    ctx.fill();
    ctx.strokeStyle = st.bd;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = st.fg;
    ctx.globalAlpha = 0.7;
    ctx.font = f(BODY, 14, 700);
    ctx.fillText(`R${c.round}`, x + cw / 2, y + 28);
    ctx.globalAlpha = 1;
    ctx.font = f(DISPLAY, 24);
    ctx.fillText(c.label, x + cw / 2, y + 62);
    ctx.textAlign = 'left';
  });

  ctx.fillStyle = '#6B7280';
  ctx.font = f(BODY, 22, 500);
  ctx.fillText(`F1 Dashboard ${season}  ·  Grand Prix + sprint points of both cars`, 84, CARD_H - 70);
}

// ---------------------------------------------------------------------------------------------
// Season-vs-Season comparison card (1080 x 1350)

export interface SeasonComparisonCardData {
  seasonA: number;
  seasonB: number;
  champAName: string;
  champACode: string;
  champATeam: string;
  champAColor: string;
  champAPoints: number;
  marginA: number;
  winsA: number;
  winnersA: number;
  constructorA: string;
  champBName: string;
  champBCode: string;
  champBTeam: string;
  champBColor: string;
  champBPoints: number;
  marginB: number;
  winsB: number;
  winnersB: number;
  constructorB: string;
  siteUrl: string;
}

export async function renderSeasonComparisonCard(
  canvas: HTMLCanvasElement,
  d: SeasonComparisonCardData,
): Promise<void> {
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  try {
    await Promise.all([document.fonts.load(f(DISPLAY, 64)), document.fonts.load(f(BODY, 28, 700))]);
  } catch {
    /* fallback to system fonts */
  }

  paintBackground(ctx, d.champAColor);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#9CA3AF';
  ctx.font = f(BODY, 26, 700);
  ctx.fillText('FORMULA 1  ·  SEASON COMPARISON', 84, 110);
  ctx.fillStyle = '#FFFFFF';
  fitText(ctx, `${d.seasonA}  VS  ${d.seasonB}`, 84, 194, CARD_W - 168, 86, 44);

  const boxW = (CARD_W - 168 - 28) / 2;
  const cards = [
    {
      x: 84,
      season: d.seasonA,
      name: d.champAName,
      code: d.champACode,
      team: d.champATeam,
      color: d.champAColor,
      points: d.champAPoints,
      margin: d.marginA,
      wins: d.winsA,
      winners: d.winnersA,
      ctor: d.constructorA,
    },
    {
      x: 84 + boxW + 28,
      season: d.seasonB,
      name: d.champBName,
      code: d.champBCode,
      team: d.champBTeam,
      color: d.champBColor,
      points: d.champBPoints,
      margin: d.marginB,
      wins: d.winsB,
      winners: d.winnersB,
      ctor: d.constructorB,
    },
  ];

  for (const c of cards) {
    roundRect(ctx, c.x, 260, boxW, 430, 26);
    ctx.fillStyle = 'rgba(255,255,255,.04)';
    ctx.fill();
    ctx.strokeStyle = rgba(c.color, 0.55);
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = c.color;
    ctx.font = f(DISPLAY, 48);
    ctx.fillText(String(c.season), c.x + 32, 336);

    ctx.fillStyle = '#9CA3AF';
    ctx.font = f(BODY, 22, 700);
    ctx.fillText('WORLD CHAMPION', c.x + 32, 384);

    ctx.fillStyle = '#FFFFFF';
    fitText(ctx, c.name.toUpperCase(), c.x + 32, 442, boxW - 64, 38, 22);

    ctx.fillStyle = c.color;
    ctx.font = f(BODY, 24, 700);
    ctx.fillText(c.team, c.x + 32, 486, boxW - 64);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = f(DISPLAY, 88);
    ctx.fillText(String(c.points), c.x + 32, 608);

    ctx.fillStyle = '#9CA3AF';
    ctx.font = f(BODY, 22, 700);
    ctx.fillText(`POINTS  ·  +${c.margin} MARGIN`, c.x + 32, 650, boxW - 64);
  }

  const rows: Array<[string, string, string]> = [
    ['GP WINS', String(d.winsA), String(d.winsB)],
    ['TITLE MARGIN', `+${d.marginA} pts`, `+${d.marginB} pts`],
    ['RACE WINNERS', `${d.winnersA} drivers`, `${d.winnersB} drivers`],
    ['CONSTRUCTORS', d.constructorA, d.constructorB],
  ];

  rows.forEach(([label, valA, valB], i) => {
    const y = 740 + i * 124;
    roundRect(ctx, 84, y, CARD_W - 168, 100, 18);
    ctx.fillStyle = 'rgba(255,255,255,.04)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.1)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = d.champAColor;
    ctx.font = f(DISPLAY, 30);
    ctx.fillText(valA, 114, y + 60, 270);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#9CA3AF';
    ctx.font = f(BODY, 20, 700);
    ctx.fillText(label, CARD_W / 2, y + 58);

    ctx.textAlign = 'right';
    ctx.fillStyle = d.champBColor;
    ctx.font = f(DISPLAY, 30);
    ctx.fillText(valB, CARD_W - 114, y + 60, 270);
  });

  ctx.textAlign = 'left';
  ctx.fillStyle = '#6B7280';
  ctx.font = f(BODY, 22, 500);
  ctx.fillText(`F1 Dashboard  ·  ${d.siteUrl}`, 84, CARD_H - 70);
}

// ---------------------------------------------------------------------------------------------
// Driver Head-to-Head comparison card (1080 x 1350)

export interface DriverComparisonCardData {
  season: number;
  leftName: string;
  leftCode: string;
  leftTeam: string;
  leftColor: string;
  leftPoints: number;
  leftWins: number;
  leftPodiums: number;
  leftBestFinish: string;
  leftHeadshotUrls: string[];
  rightName: string;
  rightCode: string;
  rightTeam: string;
  rightColor: string;
  rightPoints: number;
  rightWins: number;
  rightPodiums: number;
  rightBestFinish: string;
  rightHeadshotUrls: string[];
  siteUrl: string;
}

export async function renderDriverComparisonCard(
  canvas: HTMLCanvasElement,
  d: DriverComparisonCardData,
): Promise<void> {
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  try {
    await Promise.all([document.fonts.load(f(DISPLAY, 64)), document.fonts.load(f(BODY, 28, 700))]);
  } catch {
    /* fallback */
  }
  const [leftPhoto, rightPhoto] = await Promise.all([
    firstImage(d.leftHeadshotUrls),
    firstImage(d.rightHeadshotUrls),
  ]);

  paintBackground(ctx, d.leftColor);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#9CA3AF';
  ctx.font = f(BODY, 26, 700);
  ctx.fillText(`FORMULA 1  ·  ${d.season} HEAD TO HEAD`, 84, 110);
  ctx.fillStyle = '#FFFFFF';
  fitText(ctx, `${d.leftCode}  VS  ${d.rightCode}`, 84, 194, CARD_W - 168, 84, 42);

  const boxW = (CARD_W - 168 - 28) / 2;
  const sides = [
    {
      x: 84,
      name: d.leftName,
      code: d.leftCode,
      team: d.leftTeam,
      color: d.leftColor,
      points: d.leftPoints,
      photo: leftPhoto,
    },
    {
      x: 84 + boxW + 28,
      name: d.rightName,
      code: d.rightCode,
      team: d.rightTeam,
      color: d.rightColor,
      points: d.rightPoints,
      photo: rightPhoto,
    },
  ];

  for (const s of sides) {
    roundRect(ctx, s.x, 260, boxW, 440, 26);
    ctx.fillStyle = 'rgba(255,255,255,.04)';
    ctx.fill();
    ctx.strokeStyle = rgba(s.color, 0.55);
    ctx.lineWidth = 3;
    ctx.stroke();

    const cx = s.x + boxW / 2;
    const cy = 370;
    const R = 74;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = s.color;
    ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
    if (s.photo) {
      const scale = (R * 2) / Math.min(s.photo.width, s.photo.height);
      const w = s.photo.width * scale;
      const h = s.photo.height * scale;
      ctx.drawImage(s.photo, cx - w / 2, cy - R, w, h);
    } else {
      ctx.fillStyle = '#0B0B14';
      ctx.font = f(DISPLAY, 56);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(s.code, cx, cy);
    }
    ctx.restore();

    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFFFFF';
    fitText(ctx, s.name.toUpperCase(), cx, 502, boxW - 48, 34, 20);
    ctx.fillStyle = s.color;
    ctx.font = f(BODY, 22, 700);
    ctx.fillText(s.team, cx, 540, boxW - 48);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = f(DISPLAY, 78);
    ctx.fillText(String(s.points), cx, 636);
    ctx.fillStyle = '#9CA3AF';
    ctx.font = f(BODY, 20, 700);
    ctx.fillText('POINTS', cx, 672);
  }

  const rows: Array<[string, string, string]> = [
    ['SEASON POINTS', String(d.leftPoints), String(d.rightPoints)],
    ['GRAND PRIX WINS', String(d.leftWins), String(d.rightWins)],
    ['PODIUMS', String(d.leftPodiums), String(d.rightPodiums)],
    ['BEST FINISH', d.leftBestFinish, d.rightBestFinish],
  ];

  rows.forEach(([label, vL, vR], i) => {
    const y = 746 + i * 122;
    roundRect(ctx, 84, y, CARD_W - 168, 98, 18);
    ctx.fillStyle = 'rgba(255,255,255,.04)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.1)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = d.leftColor;
    ctx.font = f(DISPLAY, 32);
    ctx.fillText(vL, 114, y + 60, 260);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#9CA3AF';
    ctx.font = f(BODY, 20, 700);
    ctx.fillText(label, CARD_W / 2, y + 58);

    ctx.textAlign = 'right';
    ctx.fillStyle = d.rightColor;
    ctx.font = f(DISPLAY, 32);
    ctx.fillText(vR, CARD_W - 114, y + 60, 260);
  });

  ctx.textAlign = 'left';
  ctx.fillStyle = '#6B7280';
  ctx.font = f(BODY, 22, 500);
  ctx.fillText(`F1 Dashboard ${d.season}  ·  ${d.siteUrl}`, 84, CARD_H - 70);
}
