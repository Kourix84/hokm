import type { Card, Players, Rank, Seat, Suit, Team } from './types';

export const SUITS: readonly Suit[] = ['S', 'H', 'D', 'C'];
export const RANKS: readonly Rank[] = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
export const SEATS: readonly Seat[] = [0, 1, 2, 3];

export const suitOf = (c: Card): Suit => c[0] as Suit;
export const rankOf = (c: Card): Rank => Number(c.slice(1)) as Rank;
export const makeCard = (s: Suit, r: Rank): Card => `${s}${r}`;

export const isPlayers = (x: unknown): x is Players => x === 2 || x === 3 || x === 4;
export const seatsOf = (n: Players): readonly Seat[] => SEATS.slice(0, n);
export const teamsOf = (n: Players): readonly Team[] => (n === 3 ? [0, 1, 2] : [0, 1]);
export const nextSeat = (s: Seat, n: Players): Seat => ((s + 1) % n) as Seat;
/** Only a table of four has partners. */
export const partnerOf = (s: Seat, n: Players): Seat | null => (n === 4 ? (((s + 2) % 4) as Seat) : null);
export const teamOf = (s: Seat, n: Players): Team => (n === 3 ? s : s % 2) as Team;
/** Sides as one player sees them: 0 is their own, then the others in playing order. Takes a seat or, just as well, a team. */
export const sideOf = (s: Seat | Team, viewer: Seat, n: Players): Team => ((s - viewer + n) % n % (n === 3 ? 3 : 2)) as Team;

/** A place at the table as the viewer sees it: 0 = bottom (viewer), 1 = right, 2 = top, 3 = left. */
export type Spot = 0 | 1 | 2 | 3;
const SPOTS: Record<Players, readonly Spot[]> = { 2: [0, 2], 3: [0, 1, 3], 4: [0, 1, 2, 3] };
export const spotsOf = (n: Players): readonly Spot[] => SPOTS[n];
export const spotOf = (s: Seat, viewer: Seat, n: Players): Spot => SPOTS[n][(s - viewer + n) % n]!;
/** The seat at a place, or null where nobody sits. */
export const seatAt = (spot: Spot, viewer: Seat, n: Players): Seat | null => {
  const i = SPOTS[n].indexOf(spot);
  return i < 0 ? null : (((viewer + i) % n) as Seat);
};

/** Three players leave out the two of clubs, so everybody gets 17 cards. */
export function createDeck(n: Players = 4): Card[] {
  const all = SUITS.flatMap((s) => RANKS.map((r) => makeCard(s, r)));
  return n === 3 ? all.filter((c) => c !== 'C2') : all;
}

const ALL = new Set<string>(createDeck());
export const isCard = (x: unknown): x is Card => typeof x === 'string' && ALL.has(x);
export const isSuit = (x: unknown): x is Suit => typeof x === 'string' && x.length === 1 && 'SHDC'.includes(x);

/** Random source returning a float in [0, 1). */
export type Rng = () => number;

export const cryptoRng: Rng = () => {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0]! / 2 ** 32;
};

/** Small deterministic generator for tests and simulations. */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/** Display order alternates colours so neighbouring suits are easy to tell apart. */
const SORT_SUITS: readonly Suit[] = ['S', 'H', 'C', 'D'];

export type SortMode = 'suit' | 'trumpFirst' | 'rank';

export function sortHand(cards: readonly Card[], trump: Suit | null, mode: SortMode = 'suit'): Card[] {
  const order = (s: Suit) => (mode === 'trumpFirst' && s === trump ? -1 : SORT_SUITS.indexOf(s));
  return cards.slice().sort((a, b) =>
    mode === 'rank'
      ? rankOf(b) - rankOf(a) || order(suitOf(a)) - order(suitOf(b))
      : order(suitOf(a)) - order(suitOf(b)) || rankOf(b) - rankOf(a),
  );
}
