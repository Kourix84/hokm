/**
 * Pacing of a match. The authoritative side waits this long between phases so
 * clients have room to animate; clients use the same numbers to time their
 * animations. Neither side ever waits for the other.
 */
export type Pace = 'relaxed' | 'normal' | 'fast' | 'instant';
export const PACES: readonly Pace[] = ['relaxed', 'normal', 'fast', 'instant'];

export const PACE_FACTOR: Record<Pace, number> = { relaxed: 1.35, normal: 1, fast: 0.5, instant: 0.08 };

export const T = {
  drawStep: 230,
  drawHold: 2100,
  shuffle: 1500,
  dealStep: 45,
  dealFirst: 900,
  trumpShow: 1300,
  dealRest: 2900,
  trickHold: 1150,
  handHold: 3000,
  specialHold: 4200,
  thinkMin: 500,
  thinkMax: 1500,
  draftThink: 650,
} as const;
