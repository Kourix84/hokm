import { SEATS, createDeck, isCard, isPlayers, isSuit, nextSeat, rankOf, seatsOf, shuffle, suitOf, teamOf, type Rng } from './cards';
import { DEFAULT_RULES, handWinner, isLegal, isRules, scoreHand, winningPlay } from './rules';
import type { Card, GameEvent, GameEventBody, GameState, HandResult, HouseRules, PerTeam, Play, Players, Seat, StepResult, Suit, Target } from './types';
import type { PlayerView } from './view';

const emptyHands = (): GameState['hands'] => [[], [], [], []];

/** Applies a change: bumps the revision and stamps every event with a unique id. */
function commit(prev: GameState, patch: Partial<GameState>, bodies: GameEventBody[]): StepResult {
  const state: GameState = { ...prev, ...patch, rev: prev.rev + 1 };
  const events = bodies.map((b, i) => ({ ...b, id: `${state.matchId}:${state.rev}:${i}` }) as GameEvent);
  return { ok: true, state, events };
}

const fail = (error: Extract<StepResult, { ok: false }>['error']): StepResult => ({ ok: false, error });

/** Turn cards up one at a time around the table until somebody receives an ace. */
export function drawForHakem(deck: readonly Card[], first: Seat, n: Players = 4): { draw: Play[]; hakem: Seat } {
  const draw: Play[] = [];
  let seat = first;
  for (const card of deck) {
    draw.push({ seat, card });
    if (rankOf(card) === 14) return { draw, hakem: seat };
    seat = nextSeat(seat, n);
  }
  throw new Error('A full deck always contains an ace');
}

/** One card each, highest wins. Everybody draws again while the top cards are equal. */
export function drawHighest(deck: readonly Card[], first: Seat, n: Players): { draw: Play[]; hakem: Seat } {
  const draw: Play[] = [];
  for (let round = 0; ; round++) {
    let seat = first;
    const turned: Play[] = [];
    for (let i = 0; i < n; i++) {
      turned.push({ seat, card: deck[round * n + i]! });
      seat = nextSeat(seat, n);
    }
    draw.push(...turned);
    const top = Math.max(...turned.map((p) => rankOf(p.card)));
    const best = turned.filter((p) => rankOf(p.card) === top);
    // A deck runs out long before nobody believes in chance any more.
    if (best.length === 1 || (round + 2) * n > deck.length) return { draw, hakem: best[0]!.seat };
  }
}

const findHakem = (how: HouseRules['firstHakem'], first: Seat, n: Players, rng: Rng) => {
  if (how === 'lot') return { draw: [], hakem: first };
  const deck = shuffle(createDeck(n), rng);
  return how === 'high' ? drawHighest(deck, first, n) : drawForHakem(deck, first, n);
};

export interface TableOptions {
  players?: Players;
  rules?: HouseRules;
}

export function createMatch(target: Target, rng: Rng, matchId = Math.floor(rng() * 2 ** 40).toString(36), { players = 4, rules = DEFAULT_RULES }: TableOptions = {}): Extract<StepResult, { ok: true }> {
  const first = Math.floor(rng() * players) as Seat;
  const { draw, hakem } = findHakem(rules.firstHakem, first, players, rng);
  const base: GameState = {
    matchId,
    rev: 0,
    players,
    rules,
    target,
    phase: 'hakemDraw',
    handNo: 0,
    hakem,
    dealer: ((hakem + players - 1) % players) as Seat,
    trump: null,
    deck: [],
    hands: emptyHands(),
    offer: null,
    gone: emptyHands(),
    turn: hakem,
    trick: { leader: hakem, plays: [] },
    history: [],
    tricks: [0, 0, 0],
    tricksBySeat: [0, 0, 0, 0],
    score: [0, 0, 0],
    draw,
    handResult: null,
    winner: null,
    tally: {
      handsPlayed: 0,
      tricksBySeat: [0, 0, 0, 0],
      kots: [0, 0, 0],
      hakemKotis: [0, 0, 0],
      hakemWins: [0, 0, 0, 0],
      hakemTimes: [0, 0, 0, 0],
      trumpCalls: SEATS.map(() => ({ S: 0, H: 0, D: 0, C: 0 })),
      scoreLog: [],
    },
  };
  return commit(base, {}, [
    { type: 'GAME_STARTED', target },
    { type: 'HAKEM_SELECTED', hakem, draw },
  ]) as Extract<StepResult, { ok: true }>;
}

/** Shuffles the deck and gives the Hakem the first five. */
export function beginHand(state: GameState, rng: Rng): StepResult {
  if (state.phase !== 'hakemDraw' && state.phase !== 'handEnd') return fail('wrongPhase');
  const { players } = state;
  let { hakem, dealer } = state;
  const lost = !!state.handResult && teamOf(hakem, players) !== state.handResult.winner;
  if (state.phase === 'handEnd' && state.handResult && (lost || state.rules.crown === 'rotate')) {
    dealer = hakem;
    hakem = nextSeat(hakem, players);
  }
  const deck = shuffle(createDeck(players), rng);
  const hands = emptyHands();
  hands[hakem] = deck.splice(-5).reverse();
  const hakemTimes = state.tally.hakemTimes.slice() as GameState['tally']['hakemTimes'];
  hakemTimes[hakem]++;
  const handNo = state.handNo + 1;
  return commit(
    state,
    {
      phase: 'chooseTrump',
      handNo,
      hakem,
      dealer,
      trump: null,
      deck,
      hands,
      offer: null,
      gone: emptyHands(),
      turn: hakem,
      trick: { leader: hakem, plays: [] },
      history: [],
      tricks: [0, 0, 0],
      tricksBySeat: [0, 0, 0, 0],
      draw: [],
      handResult: null,
      tally: { ...state.tally, hakemTimes },
    },
    [{ type: 'INITIAL_CARDS_DEALT', hakem, handNo }],
  );
}

/**
 * Locks in trump, then completes the deal: 5 to the others, then fours until the deck is
 * out. With two players only the first five are dealt; the rest is chosen from the stock.
 */
export function chooseTrump(state: GameState, seat: Seat, suit: Suit): StepResult {
  if (state.phase !== 'chooseTrump') return fail('wrongPhase');
  if (seat !== state.hakem) return fail('notHakem');
  if (!isSuit(suit)) return fail('badSuit');
  const deck = state.deck.slice();
  const hands = state.hands.map((h) => h.slice()) as GameState['hands'];
  const deal = (to: Seat, n: number) => {
    for (let i = 0; i < n; i++) hands[to].push(deck.pop()!);
  };
  const n = state.players;
  const order = seatsOf(n).map((i) => ((state.hakem + i) % n) as Seat);
  order.slice(1).forEach((s) => deal(s, 5));
  const trumpCalls = state.tally.trumpCalls.map((t, i) => (i === seat ? { ...t, [suit]: t[suit] + 1 } : t));
  if (n === 2) {
    return commit(state, { phase: 'discard', trump: suit, deck, hands, tally: { ...state.tally, trumpCalls } }, [
      { type: 'TRUMP_SELECTED', seat, suit },
      { type: 'TURN_CHANGED', seat },
    ]);
  }
  while (deck.length > 0) order.forEach((s) => deal(s, 4));
  return commit(state, { phase: 'dealing', trump: suit, deck, hands, tally: { ...state.tally, trumpCalls } }, [
    { type: 'TRUMP_SELECTED', seat, suit },
    { type: 'CARDS_DEALT' },
  ]);
}

/** Two players: the Hakem throws away three of the first five cards, the other player two. */
export const discardCount = (state: { hakem: Seat }, seat: Seat): number => (seat === state.hakem ? 3 : 2);

export function discardCards(state: GameState, seat: Seat, cards: readonly Card[]): StepResult {
  if (state.phase !== 'discard') return fail('wrongPhase');
  if (seat !== state.turn) return fail('notYourTurn');
  const mine = state.hands[seat];
  if (cards.length !== discardCount(state, seat) || new Set(cards).size !== cards.length) return fail('badDiscard');
  if (!cards.every((c) => mine.includes(c))) return fail('notYourCard');
  const hands = state.hands.slice() as GameState['hands'];
  hands[seat] = mine.filter((c) => !cards.includes(c));
  const gone = state.gone.slice() as GameState['gone'];
  gone[seat] = cards.slice();
  const done: GameEventBody = { type: 'CARDS_DISCARDED', seat };
  const turn = nextSeat(seat, state.players);
  if (seat === state.hakem) return commit(state, { hands, gone, turn }, [done, { type: 'TURN_CHANGED', seat: turn }]);
  const deck = state.deck.slice();
  return commit(state, { hands, gone, turn, deck, offer: deck.pop()!, phase: 'draft' }, [done, { type: 'TURN_CHANGED', seat: turn }]);
}

/**
 * Two players: keep the card on offer and throw the next one away unseen by the other
 * player, or throw it away and live with the next one.
 */
export function draftCard(state: GameState, seat: Seat, keep: boolean): StepResult {
  if (state.phase !== 'draft' || !state.offer) return fail('wrongPhase');
  if (seat !== state.turn) return fail('notYourTurn');
  const deck = state.deck.slice();
  const second = deck.pop()!;
  const hands = state.hands.slice() as GameState['hands'];
  hands[seat] = [...hands[seat], keep ? state.offer : second];
  const gone = state.gone.slice() as GameState['gone'];
  gone[seat] = [...gone[seat], keep ? second : state.offer];
  const done: GameEventBody = { type: 'DRAFTED', seat, keep };
  if (deck.length === 0) {
    return commit(state, { hands, gone, deck, offer: null, phase: 'playing', turn: state.hakem }, [done, { type: 'TURN_CHANGED', seat: state.hakem }]);
  }
  const turn = nextSeat(seat, state.players);
  return commit(state, { hands, gone, offer: deck.pop()!, deck, turn }, [done, { type: 'TURN_CHANGED', seat: turn }]);
}

export function startPlay(state: GameState): StepResult {
  if (state.phase !== 'dealing') return fail('wrongPhase');
  return commit(state, { phase: 'playing', turn: state.hakem }, [{ type: 'TURN_CHANGED', seat: state.hakem }]);
}

export function playCard(state: GameState, seat: Seat, card: Card): StepResult {
  if (state.phase !== 'playing') return fail('wrongPhase');
  if (seat !== state.turn) return fail('notYourTurn');
  if (!isCard(card) || !state.hands[seat].includes(card)) return fail('notYourCard');
  if (!isLegal(state.hands[seat], state.trick, card)) return fail('mustFollowSuit');

  const hands = state.hands.slice() as GameState['hands'];
  hands[seat] = hands[seat].filter((c) => c !== card);
  const lead = state.trick.plays[0];
  const plays = [...state.trick.plays, { seat, card }];
  const trick = { leader: state.trick.leader, plays };
  const winning = winningPlay(plays, state.trump)!.seat;
  const cut = !!lead && suitOf(card) === state.trump && suitOf(lead.card) !== state.trump;
  const played: GameEventBody = { type: 'CARD_PLAYED', seat, card, cut, winning };

  if (plays.length < state.players) {
    const turn = nextSeat(seat, state.players);
    return commit(state, { hands, trick, turn }, [played, { type: 'TURN_CHANGED', seat: turn }]);
  }
  return commit(state, { hands, trick, phase: 'trickEnd', turn: winning }, [
    played,
    { type: 'TRICK_COMPLETED', winner: winning, team: teamOf(winning, state.players) },
  ]);
}

/** Collects the finished trick, then either opens the next one or ends the hand. */
export function collectTrick(state: GameState): StepResult {
  if (state.phase !== 'trickEnd') return fail('wrongPhase');
  const n = state.players;
  const winner = winningPlay(state.trick.plays, state.trump)!.seat;
  const tricks = state.tricks.slice() as PerTeam;
  tricks[teamOf(winner, n)]++;
  const tricksBySeat = state.tricksBySeat.slice() as GameState['tricksBySeat'];
  tricksBySeat[winner]++;
  const tallyBySeat = state.tally.tricksBySeat.slice() as GameState['tricksBySeat'];
  tallyBySeat[winner]++;
  const common: Partial<GameState> = {
    tricks,
    tricksBySeat,
    history: [...state.history, { ...state.trick, winner }],
    trick: { leader: winner, plays: [] },
    turn: winner,
    tally: { ...state.tally, tricksBySeat: tallyBySeat },
  };

  const team = handWinner(tricks, n);
  if (team === null) {
    return commit(state, { ...common, phase: 'playing' }, [
      { type: 'SCORE_UPDATED', tricks, score: state.score },
      { type: 'TURN_CHANGED', seat: winner },
    ]);
  }

  const { kind, points } = scoreHand(team, state.hakem, tricks, n, state.rules);
  const score = state.score.slice() as PerTeam;
  score[team] += points;
  const result: HandResult = { winner: team, kind, points, hakem: state.hakem, trump: state.trump!, tricks };
  const t = common.tally!;
  const tally = {
    ...t,
    handsPlayed: t.handsPlayed + 1,
    kots: t.kots.map((n, i) => n + (kind === 'kot' && i === team ? 1 : 0)) as PerTeam,
    hakemKotis: t.hakemKotis.map((n, i) => n + (kind === 'hakemKoti' && i === team ? 1 : 0)) as PerTeam,
    hakemWins: t.hakemWins.map((w, i) => w + (i === state.hakem && teamOf(state.hakem, n) === team ? 1 : 0)) as GameState['tricksBySeat'],
    scoreLog: [...t.scoreLog, score],
  };
  const over = score[team] >= state.target;
  const events: GameEventBody[] = [
    { type: 'SCORE_UPDATED', tricks, score },
    { type: 'HAND_COMPLETED', result, score },
  ];
  if (over) events.push({ type: 'MATCH_COMPLETED', winner: team, score });
  return commit(
    state,
    { ...common, tally, score, handResult: result, phase: over ? 'matchEnd' : 'handEnd', winner: over ? team : null },
    events,
  );
}

/** A match of a single hand with the viewer as Hakem, dealt from a seed so everybody gets the same cards. */
export function createSingleHand(rng: Rng, matchId: string): GameState {
  const { state } = createMatch(1, rng, matchId, { rules: { ...DEFAULT_RULES, firstHakem: 'lot' } });
  return (beginHand({ ...state, hakem: 0, dealer: 3, turn: 0 }, rng) as Extract<StepResult, { ok: true }>).state;
}

/**
 * Rebuilds a match from what everybody at the table may know, for the player who takes
 * over a room whose host is gone. Nobody else ever had the hidden cards, so an unfinished
 * hand is dealt again. Score, Hakem and hand number stay.
 */
export function rebuildMatch(v: PlayerView): GameState {
  const open = v.phase !== 'handEnd' && v.phase !== 'matchEnd' && v.phase !== 'hakemDraw';
  const hakemTimes = v.tally.hakemTimes.slice() as GameState['tricksBySeat'];
  // The hand that starts over is counted again when it is dealt.
  if (open) hakemTimes[v.hakem]--;
  return {
    matchId: v.matchId,
    rev: v.rev + 1000,
    players: v.players,
    rules: v.rules,
    target: v.target,
    phase: open ? 'hakemDraw' : v.phase,
    handNo: open ? v.handNo - 1 : v.handNo,
    hakem: v.hakem,
    dealer: v.dealer,
    trump: open ? null : v.trump,
    deck: [],
    hands: emptyHands(),
    offer: null,
    gone: emptyHands(),
    turn: v.hakem,
    trick: { leader: v.hakem, plays: [] },
    history: open ? [] : v.history,
    tricks: open ? [0, 0, 0] : v.tricks,
    tricksBySeat: open ? [0, 0, 0, 0] : v.tricksBySeat,
    score: v.score,
    draw: open ? [] : v.draw,
    handResult: open ? null : v.handResult,
    winner: v.winner,
    tally: { ...v.tally, hakemTimes },
  };
}

const three = (x: readonly number[]): PerTeam => [x[0] ?? 0, x[1] ?? 0, x[2] ?? 0];
/** Saves from before there were tables of two and three. */
function upgrade(s: GameState): GameState {
  if (s.players) return s;
  const { tally: t } = s;
  return {
    ...s, players: 4, rules: DEFAULT_RULES, offer: null, gone: emptyHands(), tricks: three(s.tricks), score: three(s.score),
    handResult: s.handResult && { ...s.handResult, tricks: three(s.handResult.tricks) },
    tally: { ...t, kots: three(t.kots), hakemKotis: three(t.hakemKotis), scoreLog: t.scoreLog.map(three) },
  };
}

const PHASES = ['hakemDraw', 'chooseTrump', 'discard', 'draft', 'dealing', 'playing', 'trickEnd', 'handEnd', 'matchEnd'];

/** Reads a saved game. Returns null unless it is complete, so corrupted data is never resumed. */
export function reviveState(x: unknown): GameState | null {
  try {
    const s = upgrade(x as GameState);
    if (!s || typeof s !== 'object' || typeof s.rev !== 'number' || typeof s.matchId !== 'string') return null;
    if (!isPlayers(s.players) || !isRules(s.rules)) return null;
    const seat = (v: unknown) => seatsOf(s.players).includes(v as Seat);
    if (![1, 3, 5, 7].includes(s.target) || !seat(s.hakem) || !seat(s.turn) || !seat(s.dealer)) return null;
    if (!PHASES.includes(s.phase)) return null;
    if (s.trump !== null && !isSuit(s.trump)) return null;
    if (s.hands.length !== 4 || s.gone.length !== 4 || s.score.length !== 3 || s.tricks.length !== 3) return null;
    if (s.tally.hakemTimes.length !== 4 || s.tally.trumpCalls.length !== 4 || !Array.isArray(s.tally.scoreLog)) return null;
    if (s.phase === 'hakemDraw') return s.draw.every((p) => isCard(p.card)) ? s : null;
    if ((s.phase === 'draft') !== (s.offer !== null)) return null;
    const cards = [...s.deck, ...s.hands.flat(), ...s.gone.flat(), ...(s.offer ? [s.offer] : []), ...s.trick.plays.map((p) => p.card), ...s.history.flatMap((h) => h.plays.map((p) => p.card))];
    const full = createDeck(s.players).length;
    // A hand rebuilt after a change of host has ended without its hidden cards.
    const ended = s.phase === 'handEnd' || s.phase === 'matchEnd';
    return (ended ? cards.length <= full : cards.length === full) && new Set(cards).size === cards.length && cards.every(isCard) ? s : null;
  } catch {
    return null;
  }
}
