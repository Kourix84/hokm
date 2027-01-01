import {
  beats, leadSuit, nextSeat, partnerOf, rankOf, seatsOf, suitOf, teamOf, winningPlay, type Card, type PlayerView, type Suit,
} from '@/game';
import { canHoldSuit, isBoss, remember, type Memory } from './memory';

const low = (cards: readonly Card[]) => cards.reduce((a, b) => (rankOf(b) < rankOf(a) ? b : a));
const high = (cards: readonly Card[]) => cards.reduce((a, b) => (rankOf(b) > rankOf(a) ? b : a));

/** Throw away the card we will miss least, keeping trumps and guarded honours. */
function discard(v: PlayerView, cards: readonly Card[], m: Memory | null): Card {
  const plain = cards.filter((c) => suitOf(c) !== v.trump);
  if (plain.length === 0) return low(cards);
  const cost = (c: Card) => {
    const mates = v.hand.filter((x) => suitOf(x) === suitOf(c));
    let n = rankOf(c);
    if (m ? isBoss(c, m.unseen) : rankOf(c) === 14) n += 20;
    // A king with one small card beside it still protects a trick: keep the small card.
    if (mates.length === 2 && mates.some((x) => rankOf(x) === 13) && rankOf(c) !== 13) n += 5;
    // Emptying a short suit creates a chance to trump later.
    if (mates.length === 1 && v.hand.some((x) => suitOf(x) === v.trump)) n -= 3;
    return n;
  };
  return plain.reduce((a, b) => (cost(b) < cost(a) ? b : a));
}

function lead(v: PlayerView, m: Memory | null): Card {
  const trump = v.trump!;
  const mate = partnerOf(v.you, v.players);
  const foes = seatsOf(v.players).filter((s) => s !== v.you && s !== mate);
  const boss = (c: Card) => (m ? isBoss(c, m.unseen) : rankOf(c) === 14);
  const trumps = v.legal.filter((c) => suitOf(c) === trump);
  const plain = v.legal.filter((c) => suitOf(c) !== trump);
  const foesMayTrump = (s: Suit) => !!m && foes.some((f) => m.voids[f]!.has(s) && canHoldSuit(m, f, trump));

  // Strong trump holding on the Hakem's side: pull the opponents' trumps first.
  const ours = teamOf(v.hakem, v.players) === teamOf(v.you, v.players);
  const foesHaveTrump = !m || foes.some((f) => canHoldSuit(m, f, trump));
  if (ours && foesHaveTrump && trumps.length >= 4 && trumps.some(boss)) return high(trumps);

  const winners = plain.filter((c) => boss(c) && !foesMayTrump(suitOf(c)));
  if (winners.length > 0) {
    // Cash from the suit with the most cards still out: least likely to be cut.
    const out = (c: Card) => (m ? m.unseen.filter((x) => suitOf(x) === suitOf(c)).length : -v.hand.filter((x) => suitOf(x) === suitOf(c)).length);
    return winners.reduce((a, b) => (out(b) > out(a) ? b : a));
  }
  if (m) {
    const ruff = mate === null ? [] : plain.filter((c) => m.voids[mate]!.has(suitOf(c)) && canHoldSuit(m, mate, trump) && !foesMayTrump(suitOf(c)));
    if (ruff.length > 0) return low(ruff);
    if (plain.length === 0 || (!foesHaveTrump && trumps.length > 0 && v.tricks[teamOf(v.you, v.players)] + trumps.length >= 7)) return high(trumps);
  }
  if (plain.length === 0) return trumps.some(boss) ? high(trumps) : low(trumps);
  // Lead low, away from suits headed by an unprotected king or queen.
  const risk = (c: Card) => {
    const s = suitOf(c);
    const mates = plain.filter((x) => suitOf(x) === s);
    const top = Math.max(...mates.map(rankOf));
    return rankOf(c) + (top === 13 ? 6 : top === 12 ? 3 : 0) + (foesMayTrump(s) ? 8 : 0) - mates.length * 0.6 - (mates.length === 1 && trumps.length > 0 ? 4 : 0);
  };
  return plain.reduce((a, b) => (risk(b) < risk(a) ? b : a));
}

/** Rule-based play. Without memory it reasons like a casual player, with memory like a regular. */
export function heuristicCard(v: PlayerView, useMemory: boolean): Card {
  const legal = v.legal;
  if (legal.length === 1) return legal[0]!;
  const m = useMemory ? remember(v) : null;
  const led = leadSuit(v.trick);
  if (!led) return lead(v, m);

  const best = winningPlay(v.trick.plays, v.trump)!;
  const last = v.trick.plays.length === v.players - 1;
  // Only one more player after us.
  const third = v.trick.plays.length === v.players - 2;
  const mateWins = best.seat === partnerOf(v.you, v.players);
  const winners = legal.filter((c) => beats(c, best.card, v.trump, led));
  const following = suitOf(legal[0]!) === led;
  const next = nextSeat(v.you, v.players);
  const boss = (c: Card) => (m ? isBoss(c, m.unseen) : rankOf(c) === 14);
  const throwAway = () => (following ? low(legal) : discard(v, legal, m));

  if (mateWins) {
    const nextMayCut = !!m && m.voids[next]!.has(led) && canHoldSuit(m, next, v.trump!);
    const safe = last || (boss(best.card) && !nextMayCut) || (suitOf(best.card) === v.trump && suitOf(best.card) !== led && rankOf(best.card) > 9);
    if (safe) return throwAway();
    if (following) {
      const sure = winners.filter(boss);
      if (sure.length > 0 && !boss(best.card) && !nextMayCut) return low(sure);
      if (third && winners.length > 0 && rankOf(best.card) < 11) return high(winners);
    }
    return throwAway();
  }
  if (winners.length === 0) return throwAway();
  if (last) return low(winners);
  if (following) {
    const sure = winners.filter(boss);
    if (sure.length > 0) return low(sure);
    // Last but one: push a high card out of the last opponent. Earlier: stay low and let partner act.
    if (third) return high(winners);
    return throwAway();
  }
  // Void: cut with the smallest trump, a little higher if the next player may overtrump.
  const overtrump = !!m && !last && m.voids[next]!.has(led) && canHoldSuit(m, next, v.trump!);
  if (overtrump) {
    const sure = winners.filter(boss);
    if (sure.length > 0) return low(sure);
  }
  return low(winners);
}

