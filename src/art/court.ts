import type { Rank, Suit } from '@/game';
import { star8 } from './patterns';
import { fillSuit, type SuitPalette } from './suits';

/**
 * Original court figures in the manner of Persian miniatures: a Sasanian-style
 * king, a queen with a pomegranate blossom and a turbaned cavalier. Drawn as a
 * half figure in a 100 x 70 box and mirrored for the lower half of the card.
 */
type Ctx = CanvasRenderingContext2D;

interface Dress {
  robe: string;
  robe2: string;
  trim: string;
  jewel: string;
  hair: string;
}
const RED = '#bf1029';
const BLACK = '#171717';
const CREAM = '#f7eedd';
/** Only black and red on cream, like the pips. The front panels tell the two suits of a colour apart. */
const DRESS: Record<Suit, Dress> = {
  S: { robe: BLACK, robe2: RED, trim: CREAM, jewel: RED, hair: BLACK },
  C: { robe: BLACK, robe2: '#3b3b3b', trim: CREAM, jewel: RED, hair: BLACK },
  H: { robe: RED, robe2: BLACK, trim: CREAM, jewel: BLACK, hair: BLACK },
  D: { robe: RED, robe2: '#8e0c1f', trim: CREAM, jewel: BLACK, hair: BLACK },
};
const SKIN = '#f8e3cd';
const SKIN_SHADE = '#e8c9ae';
const INK = BLACK;

const path = (ctx: Ctx, d: string, fill?: string, stroke?: string, w = 0.8) => {
  const p = new Path2D(d);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill(p);
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = w;
    ctx.stroke(p);
  }
};
const dot = (ctx: Ctx, x: number, y: number, r: number, fill: string) => {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 7);
  ctx.fillStyle = fill;
  ctx.fill();
};

function robe(ctx: Ctx, d: Dress, suit: Suit) {
  // Shoulders sweep to the edges of the half panel.
  const body = 'M50 41 C38 41 24 45 15 54 C9 60 7 66 6 72 L94 72 C93 66 91 60 85 54 C76 45 62 41 50 41 Z';
  path(ctx, body, d.robe, INK, 0.7);
  ctx.save();
  ctx.clip(new Path2D(body));
  for (let i = 0; i < 9; i++)
    for (let j = 0; j < 4; j++) {
      const x = 6 + i * 11 + (j % 2) * 5.5;
      const y = 46 + j * 8;
      if (Math.abs(x - 50) < 13) continue;
      star8(ctx, x, y, 2.3);
      ctx.fillStyle = d.trim;
      ctx.globalAlpha = 0.75;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  ctx.restore();
  // Crossed front panels with a gold hem.
  path(ctx, 'M38 41 L50 60 L62 41 L69 44 L56 72 L44 72 L31 44 Z', d.robe2, d.trim, 1.3);
  path(ctx, 'M41 41 L50 55 L59 41 Z', CREAM, INK, 0.5);
  ctx.fillStyle = d.trim;
  fillSuit(ctx, suit, 50, 65, 3.4);
}

function face(ctx: Ctx, female: boolean) {
  path(ctx, 'M45 33 L45 43 C47 46 53 46 55 43 L55 33 Z', SKIN_SHADE);
  path(ctx, 'M37.5 23 C37.5 34 43 40.5 50 40.5 C57 40.5 62.5 34 62.5 23 C62.5 14 57 10 50 10 C43 10 37.5 14 37.5 23 Z', SKIN, INK, 0.6);
  // Joined brows, the beauty ideal of Qajar portraits.
  path(ctx, 'M40 22.4 C42.5 19.6 46.5 19.8 50 22 C53.5 19.8 57.5 19.6 60 22.4', undefined, INK, female ? 1 : 1.5);
  for (const s of [-1, 1]) {
    const x = 50 + s * 5.6;
    path(ctx, `M${x - 3.6} 25.6 C${x - 1.5} 23.4 ${x + 1.5} 23.4 ${x + 3.6} 25.6 C${x + 1.5} 27.4 ${x - 1.5} 27.4 ${x - 3.6} 25.6 Z`, '#fffaf0', INK, 0.6);
    dot(ctx, x, 25.3, 1.4, INK);
  }
  path(ctx, 'M50 24 C49.4 27 48.4 29.6 48.6 30.6 C49.4 31.4 50.8 31.3 51.6 30.6', undefined, INK, 0.8);
  path(ctx, 'M46.8 34.4 C48.4 33.2 49.3 33.4 50 33.9 C50.7 33.4 51.6 33.2 53.2 34.4 C51.4 36.2 48.6 36.2 46.8 34.4 Z', RED);
  if (female) for (const s of [-1, 1]) dot(ctx, 50 + s * 8, 31, 2, 'rgba(204,84,84,.35)');
}

function king(ctx: Ctx, d: Dress) {
  // Curled locks, beard, then the crenellated crown with its globe.
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) dot(ctx, 50 + s * (14.4 + (i % 2)), 21 + i * 5.4, 3.7, d.hair);
  }
  face(ctx, false);
  path(ctx, 'M38 28 C38.4 40 43 52 50 55 C57 52 61.6 40 62 28 C60 33 57.6 34 55 32.8 C53 31.6 51.4 32 50 32.6 C48.6 32 47 31.6 45 32.8 C42.4 34 40 33 38 28 Z', d.hair);
  path(ctx, 'M46.8 35.4 C48.6 34.6 51.4 34.6 53.2 35.4 C51.4 36.9 48.6 36.9 46.8 35.4 Z', RED);
  for (let i = 0; i < 3; i++) path(ctx, `M${43 + i * 4.6} ${40 + (i % 2) * 3} q2.4 2.6 4.8 0`, undefined, '#8a8a8a', 0.7);
  path(ctx, 'M35.5 17 L34 5.5 L40.4 9.6 L43.4 2.6 L50 8.4 L56.6 2.6 L59.6 9.6 L66 5.5 L64.5 17 C56 14 44 14 35.5 17 Z', d.trim, INK, 0.7);
  path(ctx, 'M35.5 17 C44 14 56 14 64.5 17 L64 20.6 C56 17.6 44 17.6 36 20.6 Z', d.robe, INK, 0.5);
  for (const x of [41, 50, 59]) dot(ctx, x, 16.9, 1.3, d.jewel);
  dot(ctx, 50, 2.4, 3.3, d.jewel);
  path(ctx, 'M50 -1 a3.3 3.3 0 1 0 0.01 0', undefined, INK, 0.5);
  // Sword held upright.
  path(ctx, 'M81 6 L83.2 2 L85.4 6 L85.4 44 L81 44 Z', '#ededed', INK, 0.6);
  path(ctx, 'M83.2 5 L83.2 43', undefined, '#8a8a8a', 0.6);
  path(ctx, 'M75.5 44 H91 V47 H75.5 Z', d.trim, INK, 0.6);
  path(ctx, 'M81.6 47 H84.9 V58 H81.6 Z', d.robe2, INK, 0.5);
  dot(ctx, 83.2, 60, 2.6, d.trim);
  path(ctx, 'M77.6 49.4 C79.6 47.6 86.8 47.6 88.4 49.6 C89.6 52 88.6 56 86.6 56.8 C82.6 57.8 79 57 77.8 55 Z', SKIN, INK, 0.6);
}

function queen(ctx: Ctx, d: Dress) {
  // Veil behind, long hair in front of the shoulders.
  path(ctx, 'M50 5 C30 5 27 24 28 42 C24 50 20 54 17 57 L83 57 C80 54 76 50 72 42 C73 24 70 5 50 5 Z', d.robe2, INK, 0.6);
  path(ctx, 'M50 8 C35 8 33 22 34 36 C34 44 31 48 29 52 L41 50 C38 42 38 34 38 26 C41 17 46 15 50 15 C54 15 59 17 62 26 C62 34 62 42 59 50 L71 52 C69 48 66 44 66 36 C67 22 65 8 50 8 Z', d.hair);
  face(ctx, true);
  path(ctx, 'M37.6 23 C38 14.6 44 11.4 50 13.6 C56 11.4 62 14.6 62.4 23 C60 18.4 55 16.4 50 17.6 C45 16.4 40 18.4 37.6 23 Z', d.hair);
  path(ctx, 'M36 14.5 C40 9 45 7.6 47 5 L50 -0.5 L53 5 C55 7.6 60 9 64 14.5 C56 10.8 44 10.8 36 14.5 Z', d.trim, INK, 0.6);
  dot(ctx, 50, 6.6, 1.9, d.jewel);
  dot(ctx, 43, 9.9, 1.1, d.jewel);
  dot(ctx, 57, 9.9, 1.1, d.jewel);
  for (const s of [-1, 1]) {
    dot(ctx, 50 + s * 12.6, 33, 1.5, d.trim);
    dot(ctx, 50 + s * 12.6, 36.4, 1.1, d.jewel);
  }
  for (let i = -3; i <= 3; i++) dot(ctx, 50 + i * 2.5, 44.6 - Math.abs(i) * 0.75, 1.15, '#fbf4e6');
  // Pomegranate blossom.
  path(ctx, 'M80 56 C82 44 80 34 78 24', undefined, INK, 1.5);
  path(ctx, 'M80.6 41 C86 40 89 36 90 32 C85 32 81.4 35 80.6 41 Z', BLACK, INK, 0.4);
  path(ctx, 'M79.8 34 C75 34 72 31 71 27.4 C75.6 27 79 30 79.8 34 Z', BLACK, INK, 0.4);
  path(ctx, 'M78 25 C70 24 69 15 71.6 10.6 L74.8 14 L77.6 8.8 L80.6 14 L84 10.6 C86.6 15 85.6 24 78 25 Z', RED, INK, 0.6);
  dot(ctx, 77.7, 16.5, 1.6, CREAM);
  path(ctx, 'M75.4 47.4 C78 45.4 84 45.8 86 48 C87 51 85.6 54.4 83.4 55 C79.4 55.6 76.4 54.4 75.4 52.4 Z', SKIN, INK, 0.6);
}

function jack(ctx: Ctx, d: Dress) {
  for (const s of [-1, 1]) path(ctx, `M${50 + s * 12.4} 20 C${50 + s * 18} 27 ${50 + s * 17} 35 ${50 + s * 13.6} 38 C${50 + s * 12} 34 ${50 + s * 12} 28 ${50 + s * 12.4} 20 Z`, d.hair);
  face(ctx, false);
  path(ctx, 'M50 32.2 C47 30.6 43 31.4 39.6 29.6 C41 34 46 35 50 33.4 C54 35 59 34 60.4 29.6 C57 31.4 53 30.6 50 32.2 Z', d.hair);
  // Turban with folds and an aigrette.
  path(ctx, 'M33.6 18 C30.6 8 39 1.4 50 1.4 C61 1.4 69.4 8 66.4 18 C58 13.4 42 13.4 33.6 18 Z', CREAM, INK, 0.7);
  path(ctx, 'M34 13 C42 6 54 5 65 9 M37 7.4 C46 8 58 10 66.6 15.6 M44 2.6 C52 6 60 9 66 12', undefined, '#8a8a8a', 0.9);
  path(ctx, 'M33.6 18 C42 13.4 58 13.4 66.4 18 L65.4 21 C57 16.8 43 16.8 34.6 21 Z', d.robe, INK, 0.5);
  path(ctx, 'M50 8 C46 2 48 -5 56 -8 C55 -2 55 3 51.6 8 Z', d.robe, INK, 0.5);
  path(ctx, 'M50.6 6.5 C51 1 53 -4 55.6 -7', undefined, d.trim, 0.8);
  dot(ctx, 50.4, 9.6, 2.5, d.trim);
  dot(ctx, 50.4, 9.6, 1.4, d.jewel);
  // Spear with a pennant.
  path(ctx, 'M16.2 6 V72', undefined, INK, 2);
  path(ctx, 'M16.2 -8 L19.6 1 L16.2 7 L12.8 1 Z', '#ededed', INK, 0.6);
  path(ctx, 'M17.2 9 C23 7 26 12 32 9.6 C29.4 14 31 17 32 20 C26 21.6 23 17 17.2 19 Z', d.jewel, INK, 0.5);
  path(ctx, 'M11.4 47.4 C14 45.4 20 45.8 21.8 48 C22.8 51 21.4 55 19.4 55.6 C15.4 56.2 12.4 54.8 11.4 52.6 Z', SKIN, INK, 0.6);
}

/** Paints a mirrored court figure inside the given box. */
export function paintCourt(ctx: Ctx, rank: Rank, suit: Suit, x: number, y: number, w: number, h: number, pal: SuitPalette): void {
  const d = DRESS[suit];
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  const bg = ctx.createLinearGradient(x, y, x, y + h);
  bg.addColorStop(0, '#fcf7ec');
  bg.addColorStop(0.5, '#f5ebd9');
  bg.addColorStop(1, '#fcf7ec');
  ctx.fillStyle = bg;
  ctx.fillRect(x, y, w, h);
  const k = w / 100;
  const half = h / k / 2;
  for (const flip of [false, true]) {
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2);
    if (flip) ctx.rotate(Math.PI);
    ctx.scale(k, k);
    ctx.beginPath();
    ctx.rect(-50, -half, 100, half);
    ctx.clip();
    // Slightly larger than the frame, so sleeves run out of the picture.
    ctx.scale(1.3, 1.3);
    // Halo behind the head.
    ctx.translate(-50, -70);
    ctx.beginPath();
    ctx.arc(50, 24, 29, 0, 7);
    ctx.fillStyle = pal.ink === RED ? 'rgba(191,16,41,.13)' : 'rgba(20,20,20,.11)';
    ctx.fill();
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 0.7;
    ctx.stroke();
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(50 + Math.cos(a) * 30, 24 + Math.sin(a) * 30);
      ctx.lineTo(50 + Math.cos(a) * 34, 24 + Math.sin(a) * 34);
      ctx.stroke();
    }
    robe(ctx, d, suit);
    if (rank === 13) king(ctx, d);
    else if (rank === 12) queen(ctx, d);
    else jack(ctx, d);
    ctx.restore();
  }
  // Belt across the middle hides the seam.
  ctx.fillStyle = pal.deep;
  ctx.fillRect(x, y + h / 2 - 2.6 * k, w, 5.2 * k);
  ctx.strokeStyle = CREAM;
  ctx.lineWidth = 0.8 * k;
  ctx.strokeRect(x - 2, y + h / 2 - 2.6 * k, w + 4, 5.2 * k);
  ctx.fillStyle = CREAM;
  for (let i = 0; i < 11; i++) {
    star8(ctx, x + (i + 0.5) * (w / 11), y + h / 2, 1.5 * k);
    ctx.fill();
  }
  ctx.restore();
}
