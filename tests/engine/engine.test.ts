import { describe, expect, it } from 'vitest';
import {
  beats, beginHand, chooseTrump, collectTrick, createDeck, createMatch, isValidState, legalCards, nextSeat, partnerOf, playCard,
  rankOf, relativeSeat, scoreHand, seededRng, shuffle, sortHand, startPlay, suitOf, teamOf, viewFor, winningPlay,
  type Card, type GameState, type Seat, type StepResult, type Suit, type Target,
} from '@/game';

const ok = (r: StepResult): GameState => {
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const start = (seed: number, target: Target = 7) => {
  const rng = seededRng(seed);
  return { rng, state: createMatch(target, rng).state };
};
const toPlaying = (seed: number, trump: Suit = 'S') => {
  const { rng, state } = start(seed);
  let s = ok(beginHand(state, rng));
  s = ok(chooseTrump(s, s.hakem, trump));
  return { rng, s: ok(startPlay(s)) };
};
/** Builds a playing state with chosen tricks so scoring paths can be hit directly. */
const nearEnd = (hakem: Seat, tricks: [number, number], winner: Seat, target: Target = 7, score: [number, number] = [0, 0]): GameState => {
  const { s } = toPlaying(3);
  const plays = [0, 1, 2, 3].map((i) => {
    const seat = ((winner + i) % 4) as Seat;
    return { seat, card: (i === 0 ? 'H14' : `H${i + 2}`) as Card };
  });
  return { ...s, hakem, target, score, tricks, phase: 'trickEnd', trump: 'S', trick: { leader: winner, plays } };
};

describe('deck', () => {
  it('has 52 unique cards', () => {
    const d = createDeck();
    expect(d).toHaveLength(52);
    expect(new Set(d).size).toBe(52);
  });
  it('keeps every card when shuffled and does not mutate its input', () => {
    const d = createDeck();
    const copy = d.slice();
    const s = shuffle(d, seededRng(1));
    expect(d).toEqual(copy);
    expect(s).not.toEqual(d);
    expect(s.slice().sort()).toEqual(copy.sort());
  });
  it('sorts by suit then rank, trump first on request', () => {
    const h: Card[] = ['D2', 'S3', 'H14', 'S14', 'C9'];
    expect(sortHand(h, 'C')).toEqual(['S14', 'S3', 'H14', 'C9', 'D2']);
    expect(sortHand(h, 'C', 'trumpFirst')[0]).toBe('C9');
    expect(sortHand(h, 'C', 'rank').map(rankOf)).toEqual([14, 14, 9, 3, 2]);
  });
});

describe('ranking and trick winner', () => {
  it('orders ace above king down to two', () => {
    for (let r = 3; r <= 14; r++) expect(beats(`H${r}` as Card, `H${r - 1}` as Card, 'S', 'H')).toBe(true);
  });
  it('lets the lowest trump beat the highest lead card', () => expect(beats('S2', 'H14', 'S', 'H')).toBe(true));
  it('never lets an unrelated suit win', () => {
    expect(beats('D14', 'H2', 'S', 'H')).toBe(false);
    const w = winningPlay([{ seat: 0, card: 'H2' }, { seat: 1, card: 'D14' }, { seat: 2, card: 'C14' }, { seat: 3, card: 'D13' }], 'S');
    expect(w?.seat).toBe(0);
  });
  it('gives the trick to the highest trump', () => {
    const w = winningPlay([{ seat: 2, card: 'H14' }, { seat: 3, card: 'S3' }, { seat: 0, card: 'S9' }, { seat: 1, card: 'H13' }], 'S');
    expect(w?.seat).toBe(0);
  });
});

describe('legal cards', () => {
  it('forces following suit when possible', () => {
    expect(legalCards(['H2', 'S14', 'H9'], { leader: 0, plays: [{ seat: 0, card: 'H5' }] })).toEqual(['H2', 'H9']);
  });
  it('allows anything when void and never forces a trump', () => {
    const hand: Card[] = ['D2', 'S14'];
    expect(legalCards(hand, { leader: 0, plays: [{ seat: 0, card: 'H5' }] })).toEqual(hand);
  });
});

describe('seating', () => {
  it('plays counterclockwise: next seat is on the right', () => {
    expect(relativeSeat(nextSeat(2), 2)).toBe(1);
    expect(relativeSeat(partnerOf(3), 3)).toBe(2);
    expect(teamOf(0)).toBe(teamOf(2));
    expect(teamOf(1)).not.toBe(teamOf(0));
  });
});

describe('hakem selection and dealing', () => {
  it('makes the first player to receive an ace Hakem', () => {
    for (let seed = 0; seed < 60; seed++) {
      const { state } = start(seed);
      const last = state.draw.at(-1)!;
      expect(rankOf(last.card)).toBe(14);
      expect(last.seat).toBe(state.hakem);
      expect(state.draw.slice(0, -1).every((p) => rankOf(p.card) !== 14)).toBe(true);
      state.draw.slice(1).forEach((p, i) => expect(p.seat).toBe(nextSeat(state.draw[i]!.seat)));
    }
  });
  it('gives only the Hakem five cards before trump is chosen', () => {
    const { rng, state } = start(5);
    const s = ok(beginHand(state, rng));
    expect(s.hands.map((h) => h.length)).toEqual([0, 1, 2, 3].map((i) => (i === s.hakem ? 5 : 0)));
    expect(s.deck).toHaveLength(47);
  });
  it('finishes with exactly 13 unique cards each', () => {
    for (let seed = 0; seed < 40; seed++) {
      const { s } = toPlaying(seed);
      expect(s.hands.map((h) => h.length)).toEqual([13, 13, 13, 13]);
      expect(new Set(s.hands.flat()).size).toBe(52);
      expect(s.deck).toHaveLength(0);
    }
  });
  it('keeps the five cards the Hakem saw', () => {
    const { rng, state } = start(9);
    const a = ok(beginHand(state, rng));
    const b = ok(chooseTrump(a, a.hakem, 'D'));
    expect(b.hands[a.hakem].slice(0, 5)).toEqual(a.hands[a.hakem]);
  });
  it('only lets the Hakem choose, once, from real suits', () => {
    const { rng, state } = start(5);
    const s = ok(beginHand(state, rng));
    expect(chooseTrump(s, nextSeat(s.hakem), 'S')).toEqual({ ok: false, error: 'notHakem' });
    expect(chooseTrump(s, s.hakem, 'X' as Suit)).toEqual({ ok: false, error: 'badSuit' });
    const t = ok(chooseTrump(s, s.hakem, 'H'));
    expect(chooseTrump(t, s.hakem, 'S')).toEqual({ ok: false, error: 'wrongPhase' });
  });
});

describe('play validation', () => {
  it('starts with the Hakem and moves counterclockwise', () => {
    let { s } = toPlaying(11);
    expect(s.turn).toBe(s.hakem);
    const before = s.turn;
    s = ok(playCard(s, s.turn, viewFor(s, s.turn).legal[0]!));
    expect(s.turn).toBe(nextSeat(before));
  });
  it('rejects out-of-turn, foreign, duplicate and off-suit cards', () => {
    const { s } = toPlaying(11);
    const other = nextSeat(s.turn);
    expect(playCard(s, other, s.hands[other][0]!)).toEqual({ ok: false, error: 'notYourTurn' });
    expect(playCard(s, s.turn, s.hands[other][0]!)).toEqual({ ok: false, error: 'notYourCard' });
    const card = s.hands[s.turn].find((c) => {
      const lead = suitOf(c);
      return s.hands[other].some((x) => suitOf(x) === lead) && s.hands[other].some((x) => suitOf(x) !== lead);
    })!;
    const t = ok(playCard(s, s.turn, card));
    expect(playCard(t, s.turn, card)).toEqual({ ok: false, error: 'notYourTurn' });
    const off = t.hands[other].find((c) => suitOf(c) !== suitOf(card))!;
    expect(playCard(t, other, off)).toEqual({ ok: false, error: 'mustFollowSuit' });
  });
});

describe('scoring', () => {
  it('awards 1, 2 or 3 points', () => {
    expect(scoreHand(0, 0, [7, 3])).toEqual({ kind: 'normal', points: 1 });
    expect(scoreHand(0, 0, [7, 0])).toEqual({ kind: 'kot', points: 2 });
    expect(scoreHand(1, 0, [0, 7])).toEqual({ kind: 'hakemKoti', points: 3 });
  });
  it('replaces rather than adds the normal point', () => {
    expect(ok(collectTrick(nearEnd(0, [6, 0], 0))).score).toEqual([2, 0]);
    expect(ok(collectTrick(nearEnd(1, [6, 0], 0))).score).toEqual([3, 0]);
    expect(ok(collectTrick(nearEnd(1, [6, 2], 0))).score).toEqual([1, 0]);
  });
  it('ends the hand at seven tricks, not before', () => {
    expect(ok(collectTrick(nearEnd(0, [5, 6], 0))).phase).toBe('playing');
    expect(ok(collectTrick(nearEnd(0, [6, 6], 0))).phase).toBe('handEnd');
  });
  it('lets the winner lead next', () => {
    const s = ok(collectTrick(nearEnd(0, [2, 2], 3)));
    expect(s.turn).toBe(3);
    expect(s.trick.leader).toBe(3);
  });
});

describe('hakem rotation', () => {
  it('keeps a winning Hakem and passes a losing one to the right', () => {
    const rng = seededRng(1);
    expect(ok(beginHand(ok(collectTrick(nearEnd(2, [6, 1], 0))), rng)).hakem).toBe(2);
    const lost = ok(beginHand(ok(collectTrick(nearEnd(1, [6, 1], 0))), rng));
    expect(lost.hakem).toBe(2);
    expect(lost.dealer).toBe(1);
  });
});

describe('match completion', () => {
  it.each([3, 5, 7] as Target[])('ends at %i points', (target) => {
    const s = ok(collectTrick(nearEnd(0, [6, 1], 0, target, [target - 1, 2])));
    expect(s.phase).toBe('matchEnd');
    expect(s.winner).toBe(0);
  });
  it('accepts overshooting the target', () => {
    const s = ok(collectTrick(nearEnd(1, [6, 0], 0, 7, [6, 6])));
    expect(s.score).toEqual([9, 6]);
    expect(s.phase).toBe('matchEnd');
  });
  it('plays random matches to the end without losing cards', () => {
    for (let seed = 0; seed < 25; seed++) {
      const { rng, state } = start(seed, 3);
      let s = state;
      let guard = 0;
      while (s.phase !== 'matchEnd' && guard++ < 5000) {
        expect(isValidState(JSON.parse(JSON.stringify(s)))).toBe(true);
        if (s.phase === 'hakemDraw' || s.phase === 'handEnd') s = ok(beginHand(s, rng));
        else if (s.phase === 'chooseTrump') s = ok(chooseTrump(s, s.hakem, 'H'));
        else if (s.phase === 'dealing') s = ok(startPlay(s));
        else if (s.phase === 'trickEnd') s = ok(collectTrick(s));
        else {
          const { legal } = viewFor(s, s.turn);
          s = ok(playCard(s, s.turn, legal[Math.floor(rng() * legal.length)]!));
        }
      }
      expect(s.phase).toBe('matchEnd');
      expect(Math.max(...s.score)).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('player view', () => {
  it('contains no hidden cards', () => {
    const { s } = toPlaying(21);
    const json = JSON.stringify(viewFor(s, 0));
    for (const seat of [1, 2, 3] as Seat[]) for (const c of s.hands[seat]) expect(json).not.toContain(`"${c}"`);
    expect(json).not.toContain('deck');
  });
  it('hides the Hakem\'s five cards from everybody else', () => {
    const { rng, state } = start(8);
    const s = ok(beginHand(state, rng));
    const json = JSON.stringify(viewFor(s, nextSeat(s.hakem)));
    for (const c of [...s.hands[s.hakem], ...s.deck]) expect(json).not.toContain(`"${c}"`);
  });
});

describe('saved state validation', () => {
  it('rejects corrupted data', () => {
    const { s } = toPlaying(2);
    expect(isValidState(s)).toBe(true);
    expect(isValidState(null)).toBe(false);
    expect(isValidState({ ...s, hands: [[], [], [], []] })).toBe(false);
    expect(isValidState({ ...s, phase: 'nope' })).toBe(false);
  });
});
