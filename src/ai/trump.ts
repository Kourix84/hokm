import { SUITS, rankOf, suitOf, type Card, type Rng, type Suit } from '@/game';

const HONOUR: Record<number, number> = { 14: 4, 13: 3, 12: 2, 11: 1.2, 10: 0.6 };

/** Length matters most; honours break ties; an ace elsewhere makes a short trump suit less attractive. */
export function trumpScore(hand: readonly Card[], suit: Suit): number {
  const own = hand.filter((c) => suitOf(c) === suit);
  return own.length * 3 + own.reduce((n, c) => n + (HONOUR[rankOf(c)] ?? 0), 0);
}

export function pickTrump(hand: readonly Card[], byLengthOnly = false, rng: Rng = Math.random): Suit {
  const score = (s: Suit) =>
    byLengthOnly ? hand.filter((c) => suitOf(c) === s).length + rng() * 0.5 : trumpScore(hand, s);
  return SUITS.reduce((best, s) => (score(s) > score(best) ? s : best));
}
