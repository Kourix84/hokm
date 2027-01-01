import { createDeck, rankOf, suitOf, type Card, type PlayerView, type Seat, type Suit } from '@/game';

/** What an attentive player can deduce from public information. */
export interface Memory {
  /** Cards this player has not seen: they are in somebody else's hand, undealt or thrown away. */
  unseen: Card[];
  /** voids[seat] holds the suits that seat has failed to follow. */
  voids: Set<Suit>[];
}

export function remember(v: PlayerView): Memory {
  const seen = new Set<Card>([...v.hand, ...v.gone, ...(v.offer ? [v.offer] : [])]);
  const voids: Set<Suit>[] = [new Set(), new Set(), new Set(), new Set()];
  for (const t of [...v.history, v.trick]) {
    const lead = t.plays[0] && suitOf(t.plays[0].card);
    for (const p of t.plays) {
      seen.add(p.card);
      if (lead && suitOf(p.card) !== lead) voids[p.seat]!.add(lead);
    }
  }
  return { unseen: createDeck(v.players).filter((c) => !seen.has(c)), voids };
}

/** No unseen card of the same suit outranks this one. */
export const isBoss = (card: Card, unseen: readonly Card[]): boolean =>
  !unseen.some((c) => suitOf(c) === suitOf(card) && rankOf(c) > rankOf(card));

export const canHoldSuit = (m: Memory, seat: Seat, suit: Suit): boolean =>
  !m.voids[seat]!.has(suit) && m.unseen.some((c) => suitOf(c) === suit);
