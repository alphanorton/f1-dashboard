// Draws a shareable "Pit-Stop Analysis" summary card (1080x1350, 4:5 portrait) on a canvas.
// Pure drawing code: no React, following the style of src/lib/championCard.ts.

import { formatPitDuration, type PitStopRecord } from '@/lib/pitStops';
import { getTeamColor2026 } from '@/lib/teamColors';

export interface PitStopCardData {
  season: number;
  scopeTitle: string; // e.g. "Singapore Grand Prix" or "Season Overview"
  scopeSubtitle: string; // e.g. "Round 18 · Jolpica pit-lane transit" or "18 of 23 rounds loaded"
  fastestStops: PitStopRecord[];
  bestTeamName: string | null;
  bestTeamAvgSec: number | null;
  totalStops: number;
  excludedOutliers: number;
}

const CARD_W = 1080;
const CARD_H = 1350;
const ACCENT = '#E10600';
const DISPLAY = "900 {s}px Orbitron, system-ui, sans-serif";
const BODY = "{w} {s}px 'Vazirmatn', system-ui, sans-serif";
const f = (tpl: string, s: number, w = 500) => tpl.replace('{s}', String(s)).replace('{w}', String(w));

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function rgba(hex: string, a: number) {
  const h = hex.replace('#', '');
  if (h.length !== 6) return hex;
  return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${a})`;
}

export async function renderPitStopCard(canvas: HTMLCanvasElement, d: PitStopCardData): Promise<void> {
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  try {
    await Promise.all([document.fonts.load(f(DISPLAY, 56)), document.fonts.load(f(BODY, 26, 700))]);
  } catch {
    /* fonts fall back cleanly when unavailable */
  }

  const top = d.fastestStops[0] ?? null;
  const accentColor = top ? getTeamColor2026(top.team) : ACCENT;

  // Background
  ctx.fillStyle = '#0B0B14';
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  let g = ctx.createRadialGradient(140, 120, 0, 140, 120, 860);
  g.addColorStop(0, rgba(accentColor, 0.36));
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  g = ctx.createRadialGradient(CARD_W, CARD_H, 0, CARD_W, CARD_H, 760);
  g.addColorStop(0, 'rgba(225,6,0,0.18)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  // Subtle diagonal stripes
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.025)';
  ctx.lineWidth = 2;
  for (let i = -CARD_H; i < CARD_W; i += 28) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + CARD_H, CARD_H);
    ctx.stroke();
  }
  ctx.restore();

  // Frame
  roundRect(ctx, 28, 28, CARD_W - 56, CARD_H - 56, 36);
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Header
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#FF5A5A';
  ctx.font = f(BODY, 24, 700);
  ctx.fillText(`F1 / ${d.season}  ·  PIT-STOP ANALYSIS`, 72, 102);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = f(DISPLAY, 54);
  const titleText = d.scopeTitle.length > 26 ? `${d.scopeTitle.slice(0, 25)}…` : d.scopeTitle;
  ctx.fillText(titleText.toUpperCase(), 72, 174);

  ctx.fillStyle = '#9CA3AF';
  ctx.font = f(BODY, 24, 500);
  ctx.fillText(d.scopeSubtitle, 72, 218);

  // Hero fastest stop card
  roundRect(ctx, 72, 260, CARD_W - 144, 240, 24);
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  ctx.fill();
  ctx.strokeStyle = rgba(accentColor, 0.55);
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.fillStyle = '#9CA3AF';
  ctx.font = f(BODY, 22, 700);
  ctx.fillText('FASTEST PIT-LANE TRANSIT', 108, 314);

  if (top) {
    ctx.fillStyle = '#FFFFFF';
    ctx.font = f(DISPLAY, 86);
    ctx.fillText(formatPitDuration(top.durationSec), 108, 412);

    ctx.fillStyle = '#E5E7EB';
    ctx.font = f(BODY, 28, 700);
    ctx.fillText(`${top.driverName} (${top.code})`, 108, 464);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#9CA3AF';
    ctx.font = f(BODY, 24, 500);
    ctx.fillText(`${top.team} · Lap ${top.lap}`, CARD_W - 108, 464);
    ctx.textAlign = 'left';
  } else {
    ctx.fillStyle = '#9CA3AF';
    ctx.font = f(DISPLAY, 44);
    ctx.fillText('NO DATA', 108, 405);
  }

  // Stats row
  const boxY = 532;
  const boxW = (CARD_W - 144 - 36) / 3;
  const stats = [
    { label: 'BEST TEAM AVG', value: d.bestTeamAvgSec != null ? formatPitDuration(d.bestTeamAvgSec) : '—', sub: d.bestTeamName ?? '—' },
    { label: 'TOTAL STOPS', value: String(d.totalStops), sub: 'Recorded stops' },
    { label: 'OUTLIERS >60S', value: String(d.excludedOutliers), sub: 'Excluded from avg' },
  ];
  stats.forEach((st, idx) => {
    const bx = 72 + idx * (boxW + 18);
    roundRect(ctx, bx, boxY, boxW, 136, 18);
    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#9CA3AF';
    ctx.font = f(BODY, 18, 700);
    ctx.fillText(st.label, bx + 22, boxY + 42);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = f(DISPLAY, 36);
    ctx.fillText(st.value, bx + 22, boxY + 90);

    ctx.fillStyle = '#9CA3AF';
    ctx.font = f(BODY, 18, 500);
    const sub = st.sub.length > 20 ? `${st.sub.slice(0, 19)}…` : st.sub;
    ctx.fillText(sub, bx + 22, boxY + 120);
  });

  // Top 5 Fastest list
  ctx.fillStyle = '#E5E7EB';
  ctx.font = f(BODY, 22, 700);
  ctx.fillText('TOP 5 FASTEST STOPS', 72, 734);

  const topFive = d.fastestStops.slice(0, 5);
  topFive.forEach((stop, idx) => {
    const ry = 760 + idx * 92;
    roundRect(ctx, 72, ry, CARD_W - 144, 78, 16);
    ctx.fillStyle = idx === 0 ? 'rgba(225,6,0,0.12)' : 'rgba(255,255,255,0.035)';
    ctx.fill();
    ctx.strokeStyle = idx === 0 ? 'rgba(225,6,0,0.4)' : 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const teamCol = getTeamColor2026(stop.team);
    roundRect(ctx, 84, ry + 16, 8, 46, 4);
    ctx.fillStyle = teamCol;
    ctx.fill();

    ctx.fillStyle = '#9CA3AF';
    ctx.font = f(DISPLAY, 26);
    ctx.fillText(`#${idx + 1}`, 112, ry + 48);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = f(BODY, 26, 700);
    ctx.fillText(stop.driverName, 178, ry + 39);

    ctx.fillStyle = '#9CA3AF';
    ctx.font = f(BODY, 20, 500);
    ctx.fillText(`${stop.team} · Lap ${stop.lap} · Stop ${stop.stop}`, 178, ry + 65);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = f(DISPLAY, 32);
    ctx.fillText(formatPitDuration(stop.durationSec), CARD_W - 102, ry + 50);
    ctx.textAlign = 'left';
  });

  // Footer
  ctx.fillStyle = '#6B7280';
  ctx.font = f(BODY, 20, 500);
  ctx.fillText('Source: Jolpica F1 / Ergast · Times reflect pit-lane transit duration (entry to exit).', 72, CARD_H - 76);
}
