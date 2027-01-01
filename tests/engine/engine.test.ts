import { describe, expect, it } from 'vitest';
import {
  beats, beginHand, chooseTrump, collectTrick, createDeck, createMatch, createSingleHand, discardCards, draftCard, drawHighest, handWinner, legalCards, nextSeat, partnerOf, playCard,
  rankOf, rebuildMatch, reviveState, scoreHand, seatAt, seededRng, shuffle, sortHand, spotOf, startPlay, suitOf, teamOf, viewFor, winningPlay,
  DEFAULT_RULES, type Card, type GameState, type HouseRules, type PerTeam, type Players, type Seat, type StepResult, type Suit, type Target,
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
const nearEnd = (hakem: Seat, tricks: PerTeam, winner: Seat, target: Target = 7, score: PerTeam = [0, 0, 0], rules: HouseRules = DEFAULT_RULES): GameState => {
  const { s } = toPlaying(3);
  const plays = [0, 1, 2, 3].map((i) => {
    const seat = ((winner + i) % 4) as Seat;
    return { seat, card: (i === 0 ? 'H14' : `H${i + 2}`) as Card };
  });
  return { ...s, rules, hakem, target, score, tricks, phase: 'trickEnd', trump: 'S', trick: { leader: winner, plays } };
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
    expect(spotOf(nextSeat(2, 4), 2, 4)).toBe(1);
    expect(spotOf(partnerOf(3, 4)!, 3, 4)).toBe(2);
    expect(teamOf(0, 4)).toBe(teamOf(2, 4));
    expect(teamOf(1, 4)).not.toBe(teamOf(0, 4));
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
      state.draw.slice(1).forEach((p, i) => expect(p.seat).toBe(nextSeat(state.draw[i]!.seat, 4)));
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
    expect(chooseTrump(s, nextSeat(s.hakem, 4), 'S')).toEqual({ ok: false, error: 'notHakem' });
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
    expect(s.turn).toBe(nextSeat(before, 4));
  });
  it('rejects out-of-turn, foreign, duplicate and off-suit cards', () => {
    const { s } = toPlaying(11);
    const other = nextSeat(s.turn, 4);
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
    expect(scoreHand(0, 0, [7, 3, 0])).toEqual({ kind: 'normal', points: 1 });
    expect(scoreHand(0, 0, [7, 0, 0])).toEqual({ kind: 'kot', points: 2 });
    expect(scoreHand(1, 0, [0, 7, 0])).toEqual({ kind: 'hakemKoti', points: 3 });
  });
  it('replaces rather than adds the normal point', () => {
    expect(ok(collectTrick(nearEnd(0, [6, 0, 0], 0))).score).toEqual([2, 0, 0]);
    expect(ok(collectTrick(nearEnd(1, [6, 0, 0], 0))).score).toEqual([3, 0, 0]);
    expect(ok(collectTrick(nearEnd(1, [6, 2, 0], 0))).score).toEqual([1, 0, 0]);
  });
  it('ends the hand at seven tricks, not before', () => {
    expect(ok(collectTrick(nearEnd(0, [5, 6, 0], 0))).phase).toBe('playing');
    expect(ok(collectTrick(nearEnd(0, [6, 6, 0], 0))).phase).toBe('handEnd');
  });
  it('lets the winner lead next', () => {
    const s = ok(collectTrick(nearEnd(0, [2, 2, 0], 3)));
    expect(s.turn).toBe(3);
    expect(s.trick.leader).toBe(3);
  });
});

describe('hakem rotation', () => {
  it('keeps a winning Hakem and passes a losing one to the right', () => {
    const rng = seededRng(1);
    expect(ok(beginHand(ok(collectTrick(nearEnd(2, [6, 1, 0], 0))), rng)).hakem).toBe(2);
    const lost = ok(beginHand(ok(collectTrick(nearEnd(1, [6, 1, 0], 0))), rng));
    expect(lost.hakem).toBe(2);
    expect(lost.dealer).toBe(1);
  });
});

describe('match completion', () => {
  it.each([3, 5, 7] as Target[])('ends at %i points', (target) => {
    const s = ok(collectTrick(nearEnd(0, [6, 1, 0], 0, target, [target - 1, 2, 0])));
    expect(s.phase).toBe('matchEnd');
    expect(s.winner).toBe(0);
  });
  it('accepts overshooting the target', () => {
    const s = ok(collectTrick(nearEnd(1, [6, 0, 0], 0, 7, [6, 6, 0])));
    expect(s.score).toEqual([9, 6, 0]);
    expect(s.phase).toBe('matchEnd');
  });
  it('plays random matches to the end without losing cards', () => {
    for (let seed = 0; seed < 25; seed++) {
      const { rng, state } = start(seed, 3);
      let s = state;
      let guard = 0;
      while (s.phase !== 'matchEnd' && guard++ < 5000) {
        expect(reviveState(JSON.parse(JSON.stringify(s)))).toEqual(s);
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
    const json = JSON.stringify(viewFor(s, nextSeat(s.hakem, 4)));
    for (const c of [...s.hands[s.hakem], ...s.deck]) expect(json).not.toContain(`"${c}"`);
  });
});

describe('saved state validation', () => {
  it('rejects corrupted data', () => {
    const { s } = toPlaying(2);
    expect(reviveState(s)).toBe(s);
    expect(reviveState(null)).toBe(null);
    expect(reviveState({ ...s, hands: [[], [], [], []] })).toBe(null);
    expect(reviveState({ ...s, phase: 'nope' })).toBe(null);
  });
});

/** Plays whole matches with random legal moves at any table, checking every state on the way. */
function random(seed: number, players: Players, target: Target = 3, rules: HouseRules = DEFAULT_RULES, each?: (s: GameState) => void): GameState {
  const rng = seededRng(seed);
  let s = createMatch(target, rng, 'm', { players, rules }).state;
  for (let guard = 0; s.phase !== 'matchEnd'; guard++) {
    if (guard > 9000) throw new Error('never ends');
    each?.(s);
    if (s.phase === 'hakemDraw' || s.phase === 'handEnd') s = ok(beginHand(s, rng));
    else if (s.phase === 'chooseTrump') s = ok(chooseTrump(s, s.hakem, (['S', 'H', 'D', 'C'] as const)[Math.floor(rng() * 4)]!));
    else if (s.phase === 'discard') s = ok(discardCards(s, s.turn, s.hands[s.turn].slice(0, s.turn === s.hakem ? 3 : 2)));
    else if (s.phase === 'draft') s = ok(draftCard(s, s.turn, rng() < 0.5));
    else if (s.phase === 'dealing') s = ok(startPlay(s));
    else if (s.phase === 'trickEnd') s = ok(collectTrick(s));
    else {
      const { legal } = viewFor(s, s.turn);
      s = ok(playCard(s, s.turn, legal[Math.floor(rng() * legal.length)]!));
    }
  }
  return s;
}

describe('three players', () => {
  it('sits them at the bottom, right and left', () => {
    expect([0, 1, 2].map((s) => spotOf(s as Seat, 0, 3))).toEqual([0, 1, 3]);
    expect([0, 1, 2].map((s) => spotOf(s as Seat, 2, 3))).toEqual([1, 3, 0]);
    expect(seatAt(2, 1, 3)).toBe(null);
    expect(seatAt(3, 1, 3)).toBe(0);
    expect(partnerOf(1, 3)).toBe(null);
  });
  it('deals 17 cards each without the two of clubs', () => {
    let seen = 0;
    random(4, 3, 3, DEFAULT_RULES, (s) => {
      if (s.phase !== 'dealing') return;
      seen++;
      expect(s.hands.map((h) => h.length)).toEqual([17, 17, 17, 0]);
      expect(s.hands.flat()).not.toContain('C2');
    });
    expect(seen).toBeGreaterThan(0);
  });
  it('ends the hand as soon as nobody can catch the leader', () => {
    expect(handWinner([7, 0, 0], 3)).toBe(0);
    expect(handWinner([6, 0, 0], 3)).toBe(null);
    expect(handWinner([7, 1, 0], 3)).toBe(null);
    // 15 played, 2 left: 7 against 5 could still be levelled, 8 against 5 could not.
    expect(handWinner([7, 5, 3], 3)).toBe(null);
    expect(handWinner([8, 5, 2], 3)).toBe(0);
    expect(handWinner([2, 4, 11], 3)).toBe(2);
  });
  it('gives the hand to the third player when two finish level', () => {
    expect(handWinner([7, 3, 7], 3)).toBe(1);
    expect(handWinner([6, 6, 5], 3)).toBe(2);
  });
  it('scores kot only against two players without a trick', () => {
    expect(scoreHand(0, 0, [7, 0, 0], 3)).toEqual({ kind: 'kot', points: 2 });
    expect(scoreHand(1, 0, [0, 7, 0], 3)).toEqual({ kind: 'hakemKoti', points: 3 });
    expect(scoreHand(1, 0, [0, 9, 1], 3)).toEqual({ kind: 'normal', points: 1 });
  });
});

describe('two players', () => {
  const choosing = (seed: number) => {
    const rng = seededRng(seed);
    const s = ok(beginHand(createMatch(3, rng, 'm', { players: 2 }).state, rng));
    return ok(chooseTrump(s, s.hakem, 'D'));
  };
  it('gives both five cards and lets the Hakem discard three, the other two', () => {
    let s = choosing(2);
    const other = nextSeat(s.hakem, 2);
    expect(s.phase).toBe('discard');
    expect([s.hands[0].length, s.hands[1].length, s.deck.length]).toEqual([5, 5, 42]);
    expect(discardCards(s, other, s.hands[other].slice(0, 2))).toEqual({ ok: false, error: 'notYourTurn' });
    expect(discardCards(s, s.hakem, s.hands[s.hakem].slice(0, 2))).toEqual({ ok: false, error: 'badDiscard' });
    expect(discardCards(s, s.hakem, Array(3).fill(s.hands[s.hakem][0]))).toEqual({ ok: false, error: 'badDiscard' });
    s = ok(discardCards(s, s.hakem, s.hands[s.hakem].slice(0, 3)));
    s = ok(discardCards(s, other, s.hands[other].slice(0, 2)));
    expect(s.phase).toBe('draft');
    expect(s.turn).toBe(s.hakem);
    expect(viewFor(s, s.hakem).stock).toBe(42);
  });
  it('keeps the first card and discards the second, or the other way round', () => {
    let s = choosing(2);
    for (const n of [3, 2]) s = ok(discardCards(s, s.turn, s.hands[s.turn].slice(0, n)));
    const first = s.offer!;
    const second = s.deck.at(-1)!;
    const me = s.turn;
    const kept = ok(draftCard(s, me, true));
    expect(kept.hands[me]).toContain(first);
    expect(kept.gone[me]).toContain(second);
    const passed = ok(draftCard(s, me, false));
    expect(passed.hands[me]).toContain(second);
    expect(passed.gone[me]).toContain(first);
    expect(draftCard(kept, me, true)).toEqual({ ok: false, error: 'notYourTurn' });
  });
  it('ends the drawing with 13 cards each, the Hakem leading', () => {
    let hands = 0;
    random(7, 2, 3, DEFAULT_RULES, (s) => {
      if (s.phase !== 'playing' || s.history.length || s.trick.plays.length) return;
      hands++;
      expect([s.hands[0].length, s.hands[1].length, s.gone.flat().length]).toEqual([13, 13, 26]);
      expect(s.turn).toBe(s.hakem);
    });
    expect(hands).toBeGreaterThan(1);
  });
  it('never shows the offer or the discards to the other player', () => {
    random(5, 2, 3, DEFAULT_RULES, (s) => {
      for (const me of [0, 1] as Seat[]) {
        const other = nextSeat(me, 2);
        const json = JSON.stringify(viewFor(s, me));
        for (const c of [...s.hands[other], ...s.gone[other], ...s.deck]) if (s.phase !== 'hakemDraw') expect(json).not.toContain(`"${c}"`);
        if (s.offer && s.turn !== me) expect(json).not.toContain(`"${s.offer}"`);
      }
    });
  });
});

describe('every table', () => {
  it.each([2, 3, 4] as Players[])('%i players finish random matches without losing a card', (players) => {
    for (let seed = 0; seed < 12; seed++) {
      const end = random(seed, players, 3, DEFAULT_RULES, (s) => expect(reviveState(JSON.parse(JSON.stringify(s)))).toEqual(s));
      expect(end.score[end.winner!]).toBeGreaterThanOrEqual(3);
      expect(reviveState(JSON.parse(JSON.stringify(end)))).toEqual(end);
    }
  });
});

describe('house rules', () => {
  it('counts Hakem Koti as two points where the family says so', () => {
    expect(ok(collectTrick(nearEnd(1, [6, 0, 0], 0, 7, [0, 0, 0], { ...DEFAULT_RULES, hakemKoti: 2 }))).score).toEqual([2, 0, 0]);
  });
  it('moves the crown after every hand on request', () => {
    const won = ok(collectTrick(nearEnd(2, [6, 1, 0], 0, 7, [0, 0, 0], { ...DEFAULT_RULES, crown: 'rotate' })));
    expect(ok(beginHand(won, seededRng(1))).hakem).toBe(3);
  });
  it('finds the first Hakem by the highest card, drawing again when level', () => {
    const r = drawHighest(['H9', 'S14', 'D14', 'C3', 'H4', 'H6', 'H7', 'H8'], 1, 4);
    expect(r.draw).toHaveLength(8);
    expect(r.hakem).toBe(0);
    expect(drawHighest(['H9', 'S14', 'D13', 'C3'], 1, 4).hakem).toBe(2);
    for (const players of [2, 3, 4] as Players[]) for (let i = 0; i < 20; i++) {
      const { state } = createMatch(3, seededRng(i), 'm', { players, rules: { ...DEFAULT_RULES, firstHakem: 'high' } });
      expect(state.hakem).toBeLessThan(players);
    }
  });
  it('draws lots fairly and without cards', () => {
    const hits = [0, 0, 0, 0];
    for (let i = 0; i < 200; i++) {
      const { state } = createMatch(3, seededRng(i), 'm', { rules: { ...DEFAULT_RULES, firstHakem: 'lot' } });
      expect(state.draw).toEqual([]);
      hits[state.hakem]!++;
    }
    for (const h of hits) expect(h).toBeGreaterThan(25);
  });
});

describe('the daily hand', () => {
  it('deals the same cards to everybody on the same day, with the player as Hakem', () => {
    const a = createSingleHand(seededRng(20270101), 'd');
    expect(createSingleHand(seededRng(20270101), 'd')).toEqual(a);
    expect(createSingleHand(seededRng(20270102), 'd').hands).not.toEqual(a.hands);
    expect([a.phase, a.hakem, a.turn, a.hands[0].length]).toEqual(['chooseTrump', 0, 0, 5]);
  });
});

describe('a room that changes hands', () => {
  it('keeps the score and deals the open hand again', () => {
    const { s } = toPlaying(21);
    const later = { ...s, score: [2, 1, 0] as PerTeam, handNo: 4 };
    const back = reviveState(JSON.parse(JSON.stringify(rebuildMatch(viewFor(later, 1)))))!;
    const next = ok(beginHand(back, seededRng(3)));
    expect(next).toMatchObject({ matchId: s.matchId, score: [2, 1, 0], handNo: 4, hakem: s.hakem, phase: 'chooseTrump' });
    expect(next.tally.hakemTimes).toEqual(s.tally.hakemTimes);
    expect(next.rev).toBeGreaterThan(later.rev);
  });
  it('carries on after a finished hand, still moving the crown', () => {
    const won = ok(collectTrick(nearEnd(1, [6, 1, 0], 0)));
    const back = reviveState(JSON.parse(JSON.stringify(rebuildMatch(viewFor(won, 3)))))!;
    expect(ok(beginHand(back, seededRng(3)))).toMatchObject({ hakem: 2, dealer: 1, score: [1, 0, 0] });
  });
});

describe('older saves', () => {
  it('opens a game saved before there were other tables', () => {
    const { s } = toPlaying(13);
    const old = JSON.parse(JSON.stringify(s)) as Record<string, unknown> & GameState;
    for (const k of ['players', 'rules', 'offer', 'gone']) delete (old as Record<string, unknown>)[k];
    (old as Record<string, unknown>).score = [0, 0];
    (old as Record<string, unknown>).tricks = [0, 0];
    (old.tally as unknown as Record<string, unknown>).kots = [0, 0];
    expect(reviveState(old)).toEqual(s);
  });
});
