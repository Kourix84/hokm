import { rankOf, suitOf, type Card, type Suit } from '@/game';
import type { BackId } from '@/stores/settingsStore';
import { paintCourt } from './court';
import { shamsa, star8, starBand, starCross, type LatticeStyle } from './patterns';
import { fillSuit, suitPalette } from './suits';

export const CARD_RATIO = 1.4;
export interface FaceStyle {
  big: boolean;
  fourColour: boolean;
  contrast: boolean;
}

type Ctx = CanvasRenderingContext2D;
const LABEL: Record<number, string> = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
export const rankText = (c: Card): string => LABEL[rankOf(c)] ?? String(rankOf(c));
const FONT = (px: number) => `800 ${px}px "Manrope Variable", Manrope, system-ui, sans-serif`;

export function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** Three pip columns, clear of the corner index; rows run from 0 to 1 inside the pip area. */
const L = 0.345;
const M = 0.5;
const R = 0.655;
const PIPS: Record<number, [number, number][]> = {
  2: [[M, 0], [M, 1]],
  3: [[M, 0], [M, 0.5], [M, 1]],
  4: [[L, 0], [R, 0], [L, 1], [R, 1]],
  5: [[L, 0], [R, 0], [M, 0.5], [L, 1], [R, 1]],
  6: [[L, 0], [R, 0], [L, 0.5], [R, 0.5], [L, 1], [R, 1]],
  7: [[L, 0], [R, 0], [M, 0.25], [L, 0.5], [R, 0.5], [L, 1], [R, 1]],
  8: [[L, 0], [R, 0], [M, 0.25], [L, 0.5], [R, 0.5], [M, 0.75], [L, 1], [R, 1]],
  9: [[L, 0], [R, 0], [L, 0.333], [R, 0.333], [M, 0.5], [L, 0.667], [R, 0.667], [L, 1], [R, 1]],
  10: [[L, 0], [R, 0], [M, 0.167], [L, 0.333], [R, 0.333], [L, 0.667], [R, 0.667], [M, 0.833], [L, 1], [R, 1]],
};

/** Paints a full card face at any size. The caller owns clipping to rounded corners. */
export function paintFace(ctx: Ctx, card: Card, w: number, style: FaceStyle): void {
  const h = w * CARD_RATIO;
  const suit = suitOf(card);
  const rank = rankOf(card);
  const pal = suitPalette(suit, style.fourColour);
  ctx.save();
  if (style.contrast) ctx.fillStyle = '#ffffff';
  else {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#fdfaf2');
    g.addColorStop(1, '#f6efdf');
    ctx.fillStyle = g;
  }
  ctx.fillRect(0, 0, w, h);

  const court = rank >= 11 && rank <= 13 && !style.big;
  const index = style.big ? 0.36 : 0.235;
  const drawIndex = () => {
    ctx.fillStyle = pal.ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const text = rankText(card);
    const size = w * index;
    const cx = w * (style.big ? 0.205 : 0.135);
    ctx.font = FONT(size);
    ctx.save();
    ctx.translate(cx, w * 0.055 + size * 0.75);
    // "10" is condensed so it takes the room of one figure.
    if (text.length > 1) ctx.scale(0.76, 1);
    if (text.length > 1) {
      const step = size * 0.3;
      ctx.fillText('1', -step, 0);
      ctx.fillText('0', step * 0.92, 0);
    } else ctx.fillText(text, 0, 0);
    ctx.restore();
    fillSuit(ctx, suit, cx, w * 0.055 + size * 0.75 + w * (style.big ? 0.19 : 0.125), w * (style.big ? 0.13 : 0.085));
  };

  if (style.big) {
    ctx.fillStyle = pal.ink;
    fillSuit(ctx, suit, w * 0.6, h * 0.66, w * 0.29);
    drawIndex();
    ctx.restore();
    return;
  }

  if (court) {
    const bx = w * 0.25;
    const by = h * 0.075;
    paintCourt(ctx, rank, suit, bx, by, w - bx * 2, h - by * 2, pal);
    ctx.strokeStyle = '#b99150';
    ctx.lineWidth = w * 0.008;
    ctx.strokeRect(bx, by, w - bx * 2, h - by * 2);
    ctx.strokeStyle = pal.deep;
    ctx.lineWidth = w * 0.004;
    ctx.strokeRect(bx - w * 0.014, by - w * 0.014, w - bx * 2 + w * 0.028, h - by * 2 + w * 0.028);
  } else if (rank === 14) {
    shamsa(ctx, w / 2, h / 2, w * 0.33, { line: '#c6a263', accent: pal.light, width: w * 0.004 });
    ctx.fillStyle = '#faf5e8';
    star8(ctx, w / 2, h / 2, w * 0.235);
    ctx.fill();
    ctx.strokeStyle = '#b99150';
    ctx.lineWidth = w * 0.006;
    ctx.stroke();
    ctx.fillStyle = pal.ink;
    fillSuit(ctx, suit, w / 2, h / 2, w * 0.15);
    ctx.fillStyle = 'rgba(255,255,255,.1)';
    fillSuit(ctx, suit, w / 2, h / 2 - w * 0.01, w * 0.1);
  } else {
    ctx.fillStyle = pal.ink;
    const top = h * 0.17;
    const span = h - top * 2;
    for (const [px, py] of PIPS[rank]!) fillSuit(ctx, suit, w * px, top + span * py, w * 0.088, py > 0.5);
  }
  drawIndex();
  ctx.translate(w, h);
  ctx.rotate(Math.PI);
  drawIndex();
  ctx.restore();
}

interface BackStyle {
  ground: string;
  frame: string;
  lattice: LatticeStyle;
  medallion: { line: string; fill: string; accent: string } | null;
}
const lat = (star: string, cross: string, strap: string, core: string): LatticeStyle => ({ star, cross, strap, core, width: 1 });
export const BACKS: Record<BackId, BackStyle> = {
  girih: { ground: '#0b3b3a', frame: '#e3c48b', lattice: lat('#127a78', '#0b2f3d', '#e3c48b', '#f2e3bf'), medallion: null },
  emerald: { ground: '#063d32', frame: '#d4af73', lattice: lat('#0a5142', '#063529', '#b99150', '#0f6b57'), medallion: { line: '#d4af73', fill: '#063d32', accent: '#28b8b1' } },
  noir: { ground: '#0d0f12', frame: '#d4af73', lattice: lat('#15181d', '#0d0f12', '#7d6335', '#2a2418'), medallion: { line: '#d4af73', fill: '#101216', accent: '#f0d49c' } },
  burgundy: { ground: '#5c1429', frame: '#e0bd82', lattice: lat('#7c1f39', '#541124', '#c79a5b', '#a13a52'), medallion: { line: '#e0bd82', fill: '#5c1429', accent: '#f3dcae' } },
  midnight: { ground: '#10203f', frame: '#c9d3e0', lattice: lat('#1a3160', '#0e1c38', '#8fa3c0', '#3b5b94'), medallion: { line: '#dbe4ef', fill: '#10203f', accent: '#7fb4e6' } },
  ivory: { ground: '#f3ead6', frame: '#b99150', lattice: lat('#f3ead6', '#f3ead6', '#e0d0ac', '#ead9b4'), medallion: { line: '#b99150', fill: '#f6efdf', accent: '#741d35' } },
  turquoise: { ground: '#137f7c', frame: '#f8f3e8', lattice: lat('#1fa09b', '#0f6d74', '#d9f1ea', '#0b4a63'), medallion: { line: '#f8f3e8', fill: '#0f6d74', accent: '#e3c48b' } },
};

export function paintBack(ctx: Ctx, id: BackId, w: number): void {
  const h = w * CARD_RATIO;
  const b = BACKS[id];
  ctx.save();
  ctx.fillStyle = '#f8f3e8';
  ctx.fillRect(0, 0, w, h);
  const m = w * 0.045;
  ctx.fillStyle = b.ground;
  roundRect(ctx, m, m, w - m * 2, h - m * 2, w * 0.045);
  ctx.fill();
  const f = w * 0.135;
  starCross(ctx, f, f, w - f * 2, h - f * 2, (w - f * 2) / (b.medallion ? 5 : 4), { ...b.lattice, width: w * 0.008 });
  ctx.strokeStyle = b.frame;
  ctx.lineWidth = w * 0.012;
  ctx.strokeRect(f, f, w - f * 2, h - f * 2);
  ctx.lineWidth = w * 0.006;
  roundRect(ctx, m * 1.45, m * 1.45, w - m * 2.9, h - m * 2.9, w * 0.035);
  ctx.stroke();
  const c = (m * 1.45 + f) / 2;
  for (const [x0, y0, x1, y1] of [[c, c, w - c, c], [c, h - c, w - c, h - c], [c, c, c, h - c], [w - c, c, w - c, h - c]] as const) {
    starBand(ctx, x0, y0, x1, y1, w * 0.034, b.frame);
  }
  if (b.medallion) {
    ctx.fillStyle = b.medallion.fill;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, w * 0.27, 0, 7);
    ctx.fill();
    shamsa(ctx, w / 2, h / 2, w * 0.29, { ...b.medallion, width: w * 0.007 });
  }
  ctx.restore();
}

// ---- cached images for the interface and the 2D table ------------------------

const urls = new Map<string, string>();
function image(key: string, w: number, paint: (ctx: Ctx) => void): string {
  const hit = urls.get(key);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = Math.round(w * CARD_RATIO);
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  roundRect(ctx, 0, 0, w, w * CARD_RATIO, w * 0.065);
  ctx.clip();
  paint(ctx);
  const url = canvas.toDataURL('image/png');
  urls.set(key, url);
  return url;
}
export const faceUrl = (card: Card, style: FaceStyle, w = 240): string =>
  image(`${card}:${w}:${+style.big}${+style.fourColour}${+style.contrast}`, w, (c) => paintFace(c, card, w, style));
export const backUrl = (id: BackId, w = 240): string => image(`${id}:${w}`, w, (c) => paintBack(c, id, w));
export const suitColor = (s: Suit, four: boolean): string => suitPalette(s, four).ink;
