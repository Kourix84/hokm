import { describe, expect, it } from 'vitest';
import { suitPalette } from '@/art/suits';
import { SUITS } from '@/game';

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

describe('card colours', () => {
  it('has two: black for spades and clubs, red for hearts and diamonds', () => {
    for (const s of SUITS) {
      const [r, g, b] = rgb(suitPalette(s).ink);
      if (s === 'H' || s === 'D') expect(r).toBeGreaterThan(150);
      else expect(r).toBeLessThan(40);
      expect(Math.max(g, b)).toBeLessThan(60);
    }
  });
});
