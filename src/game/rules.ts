import { rankOf, suitOf, teamOf } from './cards';
import type { Card, HandKind, Play, Seat, Suit, Team, Trick } from './types';

export const TRICKS_TO_WIN = 7;

export const leadSuit = (trick: Trick): Suit | null => {
  const first = trick.plays[0];
  return first ? suitOf(first.card) : null;
};

/** True when `a` beats `b`, given the suit that was led. */
export function beats(a: Card, b: Card, trump: Suit | null, lead: Suit): boolean {
  const sa = suitOf(a);
  const sb = suitOf(b);
  if (sa === sb) return rankOf(a) > rankOf(b);
  if (sa === trump) return true;
  if (sb === trump) return false;
  return sa === lead;
}

/** The play currently winning, or null for an empty trick. */
export function winningPlay(plays: readonly Play[], trump: Suit | null): Play | null {
  const first = plays[0];
  if (!first) return null;
  const lead = suitOf(first.card);
  return plays.reduce((best, p) => (beats(p.card, best.card, trump, lead) ? p : best), first);
}

/** Players must follow the led suit when they can. They are never forced to trump. */
export function legalCards(hand: readonly Card[], trick: Trick): Card[] {
  const lead = leadSuit(trick);
  if (!lead) return hand.slice();
  const following = hand.filter((c) => suitOf(c) === lead);
  return following.length > 0 ? following : hand.slice();
}

export const isLegal = (hand: readonly Card[], trick: Trick, card: Card): boolean =>
  legalCards(hand, trick).includes(card);

/**
 * 1 point for a normal win, 2 for Kot (Hakem's team wins 7-0),
 * 3 for Hakem Koti (Hakem's team loses 0-7). Specials replace the normal point.
 */
export function scoreHand(winner: Team, hakem: Seat, tricks: readonly [number, number]): { kind: HandKind; points: 1 | 2 | 3 } {
  const loserTricks = tricks[winner === 0 ? 1 : 0];
  if (loserTricks > 0) return { kind: 'normal', points: 1 };
  return teamOf(hakem) === winner ? { kind: 'kot', points: 2 } : { kind: 'hakemKoti', points: 3 };
}
