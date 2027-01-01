import { describe, expect, it } from 'vitest';
import { decide, explain, remember } from '@/ai';
import { sampleHands } from '@/ai/simulate';
import {
  beginHand, chooseTrump, collectTrick, createMatch, discardCards, draftCard, legalCards, playCard, seededRng, startPlay, suitOf, teamOf, viewFor,
  type Difficulty, type GameState, type Players, type StepResult, type Target,
} from '@/game';

const ok = (r: StepResult): GameState => {
  if (!r.ok) throw new Error(r.error);
  return r.state;
};

/** Plays a match with one difficulty per team, checking legality on every move. */
function match(seed: number, teams: [Difficulty, Difficulty], target: Target = 3, budget = { ms: 1000, maxSamples: 10 }) {
  const rng = seededRng(seed);
  let s = createMatch(target, rng).state;
  let slowest = 0;
  while (s.phase !== 'matchEnd') {
    const difficulty = teams[teamOf(s.turn, 4) as 0 | 1];
    if (s.phase === 'hakemDraw' || s.phase === 'handEnd') s = ok(beginHand(s, rng));
    else if (s.phase === 'chooseTrump') {
      const a = decide({ kind: 'trump', view: viewFor(s, s.hakem), difficulty: teams[teamOf(s.hakem, 4) as 0 | 1] }, rng, budget);
      if (a.kind !== 'trump') throw new Error();
      s = ok(chooseTrump(s, s.hakem, a.suit));
    } else if (s.phase === 'dealing') s = ok(startPlay(s));
    else if (s.phase === 'trickEnd') s = ok(collectTrick(s));
    else {
      const t0 = performance.now();
      const a = decide({ kind: 'card', view: viewFor(s, s.turn), difficulty }, rng, budget);
      slowest = Math.max(slowest, performance.now() - t0);
      if (a.kind !== 'card') throw new Error();
      expect(legalCards(s.hands[s.turn], s.trick)).toContain(a.card);
      s = ok(playCard(s, s.turn, a.card));
    }
  }
  return { winner: s.winner!, slowest };
}
const winRate = (n: number, a: Difficulty, b: Difficulty, target: Target = 3) => {
  let w = 0;
  for (let i = 0; i < n; i++) if (match(i * 7 + 1, i % 2 ? [a, b] : [b, a], target).winner === (i % 2 ? 0 : 1)) w++;
  return w / n;
};

describe('AI', () => {
  it.each(['easy', 'medium', 'hard', 'expert'] as Difficulty[])('%s finishes full matches with legal cards only', (d) => {
    for (let i = 0; i < 4; i++) expect([0, 1]).toContain(match(i, [d, d], 7).winner);
  });

  it('gets stronger with each level', () => {
    expect(winRate(80, 'medium', 'easy')).toBeGreaterThan(0.75);
    expect(winRate(80, 'hard', 'easy')).toBeGreaterThan(0.75);
    expect(winRate(300, 'hard', 'medium', 7)).toBeGreaterThan(0.5);
    expect(winRate(60, 'expert', 'hard', 7)).toBeGreaterThan(0.52);
  });

  it('stays inside its time budget', () => {
    const rng = seededRng(4);
    let s = ok(beginHand(createMatch(7, rng).state, rng));
    s = ok(startPlay(ok(chooseTrump(s, s.hakem, 'S'))));
    const t0 = performance.now();
    decide({ kind: 'card', view: viewFor(s, s.turn), difficulty: 'expert' }, rng, { ms: 50, maxSamples: 1e6 });
    expect(performance.now() - t0).toBeLessThan(250);
  });

  it('decides from its own view: changing hidden hands does not change the answer', () => {
    const rng = seededRng(12);
    let s = ok(beginHand(createMatch(7, rng).state, rng));
    s = ok(startPlay(ok(chooseTrump(s, s.hakem, 'H'))));
    const me = s.turn;
    const swapped = s.hands.slice() as GameState['hands'];
    const [a, b] = [0, 1, 2, 3].filter((x) => x !== me) as [number, number];
    [swapped[a], swapped[b]] = [swapped[b]!, swapped[a]!];
    const other = { ...s, hands: swapped };
    for (const d of ['medium', 'hard', 'expert'] as Difficulty[]) {
      const one = decide({ kind: 'card', view: viewFor(s, me), difficulty: d }, seededRng(1), { ms: 5000, maxSamples: 12 });
      const two = decide({ kind: 'card', view: viewFor(other, me), difficulty: d }, seededRng(1), { ms: 5000, maxSamples: 12 });
      expect(one).toEqual(two);
    }
  });

  it('picks a long strong suit as trump from five cards', () => {
    const rng = seededRng(3);
    const s = ok(beginHand(createMatch(7, rng).state, rng));
    const view = { ...viewFor(s, s.hakem), hand: ['H14', 'H13', 'H9', 'S2', 'D4'] as never };
    for (const difficulty of ['easy', 'medium', 'hard', 'expert'] as Difficulty[]) {
      expect(decide({ kind: 'trump', view, difficulty }, rng, { ms: 1000, maxSamples: 40 })).toEqual({ kind: 'trump', suit: 'H' });
    }
  });

  it('samples deals that respect counts and known voids', () => {
    const rng = seededRng(6);
    let s = ok(beginHand(createMatch(7, rng).state, rng));
    s = ok(startPlay(ok(chooseTrump(s, s.hakem, 'C'))));
    for (let i = 0; i < 30 && s.phase !== 'handEnd'; i++) s = s.phase === 'trickEnd' ? ok(collectTrick(s)) : ok(playCard(s, s.turn, viewFor(s, s.turn).legal[0]!));
    if (s.phase === 'trickEnd') s = ok(collectTrick(s));
    const v = viewFor(s, s.turn);
    const m = remember(v);
    for (const seat of [0, 1, 2, 3]) for (const suit of m.voids[seat]!) expect(s.hands[seat]!.some((c) => suitOf(c) === suit)).toBe(false);
    const h = sampleHands(v, m, [...v.counts.map((n, p) => (p === v.you ? 0 : n)), 0], rng)!;
    const count = (seat: number) => [0, 1, 2, 3].reduce((n, x) => n + h[seat * 4 + x]!.toString(2).replace(/0/g, '').length, 0);
    expect([0, 1, 2, 3].map(count)).toEqual(v.counts);
  });

  /** One seat at `good`, everybody else at `bad`; the share of matches the good seat wins. */
  const table = (players: Players, n: number, good: Difficulty, bad: Difficulty) => {
    let wins = 0;
    for (let i = 0; i < n; i++) {
      const rng = seededRng(i * 11 + 3);
      const best = i % players;
      let s = createMatch(3, rng, 'm', { players }).state;
      const level = () => (s.turn === best ? good : bad);
      const ask = (kind: 'trump' | 'card' | 'discard' | 'draft') => decide({ kind, view: viewFor(s, s.turn), difficulty: level() }, rng, { ms: 1000, maxSamples: 10 });
      while (s.phase !== 'matchEnd') {
        if (s.phase === 'hakemDraw' || s.phase === 'handEnd') s = ok(beginHand(s, rng));
        else if (s.phase === 'dealing') s = ok(startPlay(s));
        else if (s.phase === 'trickEnd') s = ok(collectTrick(s));
        else {
          const a = ask(s.phase === 'chooseTrump' ? 'trump' : s.phase === 'playing' ? 'card' : s.phase);
          s = ok(a.kind === 'trump' ? chooseTrump(s, s.turn, a.suit) : a.kind === 'card' ? playCard(s, s.turn, a.card) : a.kind === 'discard' ? discardCards(s, s.turn, a.cards) : draftCard(s, s.turn, a.keep));
        }
      }
      if (s.winner === best) wins++;
    }
    return wins / n;
  };
  it.each([2, 3] as Players[])('plays proper Hokm with %i players, better at every level', (players) => {
    const even = 1 / players;
    const rates = { medium: table(players, 90, 'medium', 'easy'), hard: table(players, 90, 'hard', 'easy'), expert: table(players, 90, 'expert', 'medium') };
    expect(rates.medium).toBeGreaterThan(even + 0.1);
    expect(rates.hard).toBeGreaterThan(even + 0.1);
    expect(rates.expert).toBeGreaterThan(even + 0.05);
  });

  it('can imagine the other hands before trump is called, at every table', () => {
    for (const players of [3, 4] as Players[]) {
      const rng = seededRng(5);
      const s = ok(beginHand(createMatch(7, rng, 'm', { players }).state, rng));
      const v = viewFor(s, s.turn);
      const size = players === 3 ? 17 : 13;
      expect(sampleHands(v, remember(v), [0, 1, 2, 3].map((p) => (p >= players ? 0 : p === v.you ? size - 5 : size)), rng)).not.toBe(null);
    }
  });

  it('explains suggestions', () => {
    const rng = seededRng(12);
    let s = ok(beginHand(createMatch(7, rng).state, rng));
    s = ok(startPlay(ok(chooseTrump(s, s.hakem, 'H'))));
    const v = viewFor(s, s.turn);
    expect(['leadBoss', 'leadTrump', 'leadLow']).toContain(explain(v, v.legal[0]!));
  });
});
