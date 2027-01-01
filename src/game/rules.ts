import { rankOf, suitOf, teamOf, teamsOf } from './cards';
import type { Card, HandKind, HouseRules, PerTeam, Play, Players, Seat, Suit, Team, Trick } from './types';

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

export const DEFAULT_RULES: HouseRules = { hakemKoti: 3, firstHakem: 'ace', crown: 'keep' };
export const isRules = (x: unknown): x is HouseRules => {
  const r = x as HouseRules | null;
  return !!r && (r.hakemKoti === 2 || r.hakemKoti === 3) && ['ace', 'high', 'lot'].includes(r.firstHakem) && ['keep', 'rotate'].includes(r.crown);
};

/** Cards in a full hand, and therefore the most tricks a hand can have. */
export const handSize = (n: Players): number => (n === 3 ? 17 : 13);

/**
 * Who has won the hand, or null while it is still open. Two sides race to seven tricks.
 * Three players go on until nobody can catch the leader any more. If two of them end
 * level at the top, the third one wins.
 */
export function handWinner(tricks: Readonly<PerTeam>, n: Players): Team | null {
  if (n !== 3) return tricks[0] >= TRICKS_TO_WIN ? 0 : tricks[1] >= TRICKS_TO_WIN ? 1 : null;
  const [first, second, third] = teamsOf(3).slice().sort((a, b) => tricks[b] - tricks[a]) as [Team, Team, Team];
  const left = handSize(3) - tricks[0] - tricks[1] - tricks[2];
  if (tricks[first] >= TRICKS_TO_WIN && tricks[second] === 0) return first;
  if (tricks[first] > tricks[second] + left) return first;
  return left > 0 ? null : third;
}

/**
 * 1 point for a normal win, 2 for Kot (the Hakem's side takes the first seven),
 * 2 or 3 for Hakem Koti (somebody does that to the Hakem). Specials replace the normal point.
 */
export function scoreHand(winner: Team, hakem: Seat, tricks: Readonly<PerTeam>, n: Players = 4, rules: HouseRules = DEFAULT_RULES): { kind: HandKind; points: 1 | 2 | 3 } {
  const clean = tricks[winner] >= TRICKS_TO_WIN && teamsOf(n).every((t) => t === winner || tricks[t] === 0);
  if (!clean) return { kind: 'normal', points: 1 };
  return teamOf(hakem, n) === winner ? { kind: 'kot', points: 2 } : { kind: 'hakemKoti', points: rules.hakemKoti };
}
