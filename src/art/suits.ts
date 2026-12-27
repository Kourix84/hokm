import type { Suit } from '@/game';

/** Suit outlines in a unit box from -1 to 1, y pointing down. One source for canvas, SVG and 3D. */
export type PathCmd = ['M' | 'L', number, number] | ['C', number, number, number, number, number, number] | ['Z'];

export const SUIT_PATHS: Record<Suit, PathCmd[]> = {
  H: [
    ['M', 0, 0.95],
    ['C', -0.18, 0.62, -0.96, 0.22, -0.96, -0.34],
    ['C', -0.96, -0.72, -0.7, -0.92, -0.46, -0.92],
    ['C', -0.22, -0.92, -0.06, -0.76, 0, -0.54],
    ['C', 0.06, -0.76, 0.22, -0.92, 0.46, -0.92],
    ['C', 0.7, -0.92, 0.96, -0.72, 0.96, -0.34],
    ['C', 0.96, 0.22, 0.18, 0.62, 0, 0.95],
    ['Z'],
  ],
  S: [
    ['M', 0, -0.98],
    ['C', 0.16, -0.62, 0.94, -0.28, 0.94, 0.24],
    ['C', 0.94, 0.56, 0.7, 0.68, 0.5, 0.68],
    ['C', 0.32, 0.68, 0.17, 0.58, 0.09, 0.44],
    ['C', 0.11, 0.7, 0.2, 0.86, 0.36, 0.95],
    ['L', -0.36, 0.95],
    ['C', -0.2, 0.86, -0.11, 0.7, -0.09, 0.44],
    ['C', -0.17, 0.58, -0.32, 0.68, -0.5, 0.68],
    ['C', -0.7, 0.68, -0.94, 0.56, -0.94, 0.24],
    ['C', -0.94, -0.28, -0.16, -0.62, 0, -0.98],
    ['Z'],
  ],
  D: [
    ['M', 0, -1],
    ['C', 0.2, -0.62, 0.46, -0.26, 0.76, 0],
    ['C', 0.46, 0.26, 0.2, 0.62, 0, 1],
    ['C', -0.2, 0.62, -0.46, 0.26, -0.76, 0],
    ['C', -0.46, -0.26, -0.2, -0.62, 0, -1],
    ['Z'],
  ],
  C: [
    ['M', 0, -0.96],
    ['C', 0.27, -0.96, 0.46, -0.76, 0.46, -0.51],
    ['C', 0.46, -0.33, 0.36, -0.2, 0.24, -0.1],
    ['C', 0.32, -0.16, 0.42, -0.2, 0.52, -0.2],
    ['C', 0.77, -0.2, 0.96, -0.01, 0.96, 0.24],
    ['C', 0.96, 0.49, 0.77, 0.68, 0.52, 0.68],
    ['C', 0.32, 0.68, 0.16, 0.56, 0.09, 0.4],
    ['C', 0.11, 0.68, 0.2, 0.86, 0.36, 0.95],
    ['L', -0.36, 0.95],
    ['C', -0.2, 0.86, -0.11, 0.68, -0.09, 0.4],
    ['C', -0.16, 0.56, -0.32, 0.68, -0.52, 0.68],
    ['C', -0.77, 0.68, -0.96, 0.49, -0.96, 0.24],
    ['C', -0.96, -0.01, -0.77, -0.2, -0.52, -0.2],
    ['C', -0.42, -0.2, -0.32, -0.16, -0.24, -0.1],
    ['C', -0.36, -0.2, -0.46, -0.33, -0.46, -0.51],
    ['C', -0.46, -0.76, -0.27, -0.96, 0, -0.96],
    ['Z'],
  ],
};

export const suitSvgPath = (s: Suit): string => SUIT_PATHS[s].map((c) => c.join(' ')).join(' ');

export interface SuitPalette {
  ink: string;
  deep: string;
  light: string;
}
const RED: SuitPalette = { ink: '#a3182f', deep: '#741d35', light: '#d4576a' };
const BLACK: SuitPalette = { ink: '#14181d', deep: '#0b0d10', light: '#4b5661' };
export const suitPalette = (s: Suit, fourColour: boolean): SuitPalette => {
  if (fourColour && s === 'D') return { ink: '#1257a8', deep: '#0c3a72', light: '#5b9bdf' };
  if (fourColour && s === 'C') return { ink: '#0f6b3f', deep: '#08432a', light: '#4faf80' };
  return s === 'H' || s === 'D' ? RED : BLACK;
};

export function fillSuit(ctx: CanvasRenderingContext2D, s: Suit, x: number, y: number, r: number, flip = false): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(r, flip ? -r : r);
  ctx.beginPath();
  for (const c of SUIT_PATHS[s]) {
    if (c[0] === 'M') ctx.moveTo(c[1], c[2]);
    else if (c[0] === 'L') ctx.lineTo(c[1], c[2]);
    else if (c[0] === 'C') ctx.bezierCurveTo(c[1], c[2], c[3], c[4], c[5], c[6]);
    else ctx.closePath();
  }
  ctx.restore();
  ctx.fill();
}
