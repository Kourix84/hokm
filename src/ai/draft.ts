import { rankOf, suitOf, type Card, type PlayerView, type Rng, type Suit } from '@/game';
import { remember } from './memory';

/** Choosing cards in the game for two: what a card is likely to be worth in the hand it joins. */
const HONOUR: Record<number, number> = { 14: 12, 13: 8.5, 12: 5, 11: 2.8, 10: 1.5 };

export function worth(card: Card, hand: readonly Card[], trump: Suit | null): number {
  const suit = suitOf(card);
  const rank = rankOf(card);
  // Every trump can take a trick, a big one almost surely.
  if (suit === trump) return 9 + rank * 0.7;
  const mates = hand.filter((c) => c !== card && suitOf(c) === suit);
  const honour = HONOUR[rank] ?? rank * 0.12;
  // A king or queen needs small cards beside it to survive the ace.
  const guard = rank === 13 || rank === 12 ? Math.min(mates.length, 2) * 0.8 : 0;
  // Running a long suit wins tricks with small cards once the others are out.
  return honour + guard + Math.min(mates.length, 5) * 0.25;
}

/** The cards that will be missed least. */
export function pickDiscards(hand: readonly Card[], trump: Suit | null, n: number): Card[] {
  return hand.slice().sort((a, b) => worth(a, hand, trump) - worth(b, hand, trump)).slice(0, n);
}

/** Keep the offer when it beats the average of everything that could come instead. */
export function shouldKeep(v: PlayerView, careful: boolean, rng: Rng): boolean {
  const offer = v.offer;
  if (!offer) return true;
  const mine = worth(offer, v.hand, v.trump);
  if (!careful) return mine + (rng() - 0.5) * 8 > 5;
  const { unseen } = remember(v);
  return mine > unseen.reduce((sum, c) => sum + worth(c, v.hand, v.trump), 0) / Math.max(1, unseen.length);
}
