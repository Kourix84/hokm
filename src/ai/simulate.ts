import { SUITS, handSize, handWinner, rankOf, suitOf, teamOf, type Card, type PerTeam, type PlayerView, type Players, type Rng, type Seat, type Suit, type Team } from '@/game';
import { remember, type Memory } from './memory';
import { heuristicCard } from './strategy';
import { trumpScore } from './trump';

/**
 * Expert play: sample deals that fit everything publicly known, play each legal
 * card in every sampled deal, and keep the card with the best average result.
 * With two players, a fifth hand holds whatever lies thrown away.
 * Hands are 13-bit masks per suit so a full playout costs microseconds.
 */
const SI: Record<Suit, number> = { S: 0, H: 1, D: 2, C: 3 };
const suitIdx = (c: Card) => SI[suitOf(c)];
const bit = (c: Card) => 1 << (rankOf(c) - 2);
const top = (m: number) => 31 - Math.clz32(m);
const bottom = (m: number) => 31 - Math.clz32(m & -m);

export interface Budget {
  ms: number;
  maxSamples: number;
}

/** Deals the unseen cards at random while respecting hand sizes and known voids. */
export function sampleHands(v: PlayerView, m: Memory, need: number[], rng: Rng): Uint16Array | null {
  const hands = new Uint16Array(20);
  const all = [0, 1, 2, 3, 4];
  const barred = (p: number, s: Suit) => p < 4 && m.voids[p]!.has(s);
  for (const c of v.hand) hands[v.you * 4 + suitIdx(c)]! |= bit(c);
  const cards = m.unseen.slice();
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [cards[i], cards[j]] = [cards[j]!, cards[i]!];
  }
  const room = all.map((p) => need[p] ?? 0);
  const options = SUITS.map((s) => all.filter((p) => room[p]! > 0 && !barred(p, s)).length);
  cards.sort((a, b) => options[suitIdx(a)]! - options[suitIdx(b)]!);
  for (const c of cards) {
    let total = 0;
    for (const p of all) if (!barred(p, suitOf(c))) total += room[p]!;
    if (total === 0) return null;
    let pick = rng() * total;
    for (const p of all) {
      if (barred(p, suitOf(c))) continue;
      pick -= room[p]!;
      if (pick < 0 && room[p]! > 0) {
        hands[p * 4 + suitIdx(c)]! |= bit(c);
        room[p]!--;
        break;
      }
    }
  }
  return room.every((n) => n === 0) ? hands : null;
}

interface Table {
  n: Players;
  hands: Uint16Array;
  trump: number;
  turn: number;
  led: number;
  bestSeat: number;
  bestSuit: number;
  bestRank: number;
  played: number;
  tricks: PerTeam;
  hakemTeam: number;
}

const wins = (t: Table, s: number, r: number) => (s === t.bestSuit ? r > t.bestRank : s === t.trump);

function put(t: Table, s: number, r: number) {
  t.hands[t.turn * 4 + s]! &= ~(1 << r);
  if (t.played === 0) {
    t.led = s;
    t.bestSeat = t.turn;
    t.bestSuit = s;
    t.bestRank = r;
  } else if (wins(t, s, r)) {
    t.bestSeat = t.turn;
    t.bestSuit = s;
    t.bestRank = r;
  }
  t.played++;
  t.turn = (t.turn + 1) % t.n;
  if (t.played === t.n) {
    t.tricks[teamOf(t.bestSeat as Seat, t.n)]++;
    t.turn = t.bestSeat;
    t.played = 0;
  }
}

/** Fast, sensible policy used for everyone inside a playout. */
function policy(t: Table, rng: Rng): number {
  const h = t.turn * 4;
  const { hands, trump } = t;
  if (t.played === 0) {
    let lowS = -1;
    let lowKey = 99;
    for (let s = 0; s < 4; s++) {
      const mine = hands[h + s]!;
      if (!mine) continue;
      const others = (hands[s]! | hands[4 + s]! | hands[8 + s]! | hands[12 + s]!) & ~mine;
      const r = top(mine);
      const boss = others < 1 << r;
      if (s !== trump) {
        if (boss && others) return s * 16 + r;
        const key = bottom(mine) + rng() * 5;
        if (key < lowKey) {
          lowKey = key;
          lowS = s;
        }
      } else if (boss && others && teamOf(t.turn as Seat, t.n) === t.hakemTeam) return s * 16 + r;
    }
    if (lowS < 0) return trump * 16 + top(hands[h + trump]!);
    return lowS * 16 + bottom(hands[h + lowS]!);
  }
  const mateWins = t.n === 4 && ((t.bestSeat + 2) & 3) === t.turn;
  const last = t.played === t.n - 1;
  const follow = hands[h + t.led]!;
  if (follow) {
    const canWin = t.bestSuit === t.led ? follow & ~((2 << t.bestRank) - 1) : 0;
    if (!canWin) return t.led * 16 + bottom(follow);
    if (last) return t.led * 16 + (mateWins ? bottom(follow) : bottom(canWin));
    const r = top(canWin);
    const others = (hands[t.led]! | hands[4 + t.led]! | hands[8 + t.led]! | hands[12 + t.led]!) & ~follow;
    if (others < 1 << r && !(mateWins && others < 1 << t.bestRank)) return t.led * 16 + r;
    if (t.played === t.n - 2 && !mateWins) return t.led * 16 + r;
    return t.led * 16 + bottom(follow);
  }
  const trumps = hands[h + trump]!;
  if (trumps && !(mateWins && (last || t.bestRank > 9 || t.bestSuit === trump))) {
    const over = t.bestSuit === trump ? trumps & ~((2 << t.bestRank) - 1) : trumps;
    if (over) return trump * 16 + bottom(over);
  }
  let pick = -1;
  let key = 99;
  for (let s = 0; s < 4; s++) {
    if (s === trump || !hands[h + s]) continue;
    const r = bottom(hands[h + s]!);
    if (r < key) {
      key = r;
      pick = s;
    }
  }
  return pick < 0 ? trump * 16 + bottom(trumps) : pick * 16 + key;
}

function playout(t: Table, v: PlayerView, team: Team, rng: Rng): number {
  let winner = handWinner(t.tricks, t.n);
  while (winner === null) {
    const m = policy(t, rng);
    put(t, m >> 4, m & 15);
    if (t.played === 0) winner = handWinner(t.tricks, t.n);
  }
  const most = Math.max(...t.tricks);
  const shut = t.tricks[winner] >= 7 && t.tricks[0] + t.tricks[1] + t.tricks[2] === t.tricks[winner];
  const raw = shut ? (winner === t.hakemTeam ? 2 : v.rules.hakemKoti) : 1;
  // Points beyond the target are worthless, so the score line changes how much risk is right.
  const points = Math.min(raw, v.target - v.score[winner]);
  // With three players a lead is only worth something while it is not shared.
  const margin = t.n === 3 ? (t.tricks[team] - most) * 0.006 : (t.tricks[team] - t.tricks[team === 0 ? 1 : 0]) * 0.012;
  if (winner === team) return points + margin;
  return (t.n === 3 ? -points / 2 : -points) + margin;
}

const open = (v: PlayerView, hands: Uint16Array, trump: number, leader: number, tricks: Readonly<PerTeam>): Table => ({
  n: v.players, hands, trump, turn: leader, led: 0, bestSeat: 0, bestSuit: 0, bestRank: 0, played: 0, tricks: [tricks[0], tricks[1], tricks[2]], hakemTeam: teamOf(v.hakem, v.players),
});

export function expertCard(v: PlayerView, budget: Budget, rng: Rng): Card {
  const legal = v.legal;
  if (legal.length === 1) return legal[0]!;
  const m = remember(v);
  // The last entry is the pile of cards other people threw away.
  const need = [...v.counts.map((n, p) => (p === v.you ? 0 : n)), v.discards - v.gone.length];
  const team = teamOf(v.you, v.players);
  const totals = new Float64Array(legal.length);
  const prior = heuristicCard(v, true);
  const trump = SI[v.trump!];
  const hakemTrumpsPlayed = v.history.reduce((n, t) => n + t.plays.filter((p) => p.seat === v.hakem && suitOf(p.card) === v.trump).length, 0);
  const until = performance.now() + budget.ms;
  let samples = 0;
  for (let tries = 0; samples < budget.maxSamples && tries < budget.maxSamples * 6; tries++) {
    if ((tries & 3) === 3 && performance.now() > until) break;
    const hands = sampleHands(v, m, need, rng);
    if (!hands) continue;
    // The Hakem called this suit from five cards, so deals where they barely hold it are unlikely.
    if (v.hakem !== v.you && hakemTrumpsPlayed === 0) {
      const n = hands[v.hakem * 4 + trump]!;
      if ((n & (n - 1)) === 0 && v.history.length < 6 && rng() < 0.7) continue;
    }
    samples++;
    for (let i = 0; i < legal.length; i++) {
      const c = legal[i]!;
      const t = open(v, hands.slice(), trump, v.trick.leader, v.tricks);
      for (const p of v.trick.plays) put(t, suitIdx(p.card), rankOf(p.card) - 2);
      put(t, suitIdx(c), rankOf(c) - 2);
      totals[i]! += playout(t, v, team, rng);
    }
  }
  if (samples === 0) return prior;
  let best = 0;
  // Near-ties go to the principled choice, then to the cheaper card.
  const value = (i: number) => totals[i]! / samples + (legal[i] === prior ? 0.03 : 0) - rankOf(legal[i]!) * 0.0008;
  for (let i = 1; i < legal.length; i++) if (value(i) > value(best)) best = i;
  return legal[best]!;
}

export function expertTrump(v: PlayerView, budget: Budget, rng: Rng): Suit {
  const m = remember(v);
  const totals = [0, 0, 0, 0];
  const until = performance.now() + budget.ms;
  const size = handSize(v.players);
  const need = [0, 1, 2, 3].map((p) => (p >= v.players ? 0 : p === v.you ? size - 5 : size));
  let samples = 0;
  while (samples < budget.maxSamples && ((samples & 3) !== 3 || performance.now() < until)) {
    const hands = sampleHands(v, m, need, rng);
    if (!hands) break;
    samples++;
    for (let s = 0; s < 4; s++) {
      totals[s]! += playout(open(v, hands.slice(), s, v.you, [0, 0, 0]), { ...v, score: [0, 0, 0] }, teamOf(v.you, v.players), rng);
    }
  }
  const value = (s: number) => (samples ? totals[s]! / samples : 0) + trumpScore(v.hand, SUITS[s]!) * 0.03;
  return SUITS[[0, 1, 2, 3].reduce((a, b) => (value(b) > value(a) ? b : a))]!;
}

