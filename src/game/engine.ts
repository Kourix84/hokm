import { SEATS, createDeck, isCard, isSuit, nextSeat, rankOf, shuffle, suitOf, teamOf, type Rng } from './cards';
import { TRICKS_TO_WIN, isLegal, scoreHand, winningPlay } from './rules';
import type { Card, GameEvent, GameEventBody, GameState, HandResult, Play, Seat, StepResult, Suit, Target } from './types';

const emptyHands = (): GameState['hands'] => [[], [], [], []];

/** Applies a change: bumps the revision and stamps every event with a unique id. */
function commit(prev: GameState, patch: Partial<GameState>, bodies: GameEventBody[]): StepResult {
  const state: GameState = { ...prev, ...patch, rev: prev.rev + 1 };
  const events = bodies.map((b, i) => ({ ...b, id: `${state.matchId}:${state.rev}:${i}` }) as GameEvent);
  return { ok: true, state, events };
}

const fail = (error: Extract<StepResult, { ok: false }>['error']): StepResult => ({ ok: false, error });

/** Turn cards up one at a time around the table until somebody receives an ace. */
export function drawForHakem(deck: readonly Card[], first: Seat): { draw: Play[]; hakem: Seat } {
  const draw: Play[] = [];
  let seat = first;
  for (const card of deck) {
    draw.push({ seat, card });
    if (rankOf(card) === 14) return { draw, hakem: seat };
    seat = nextSeat(seat);
  }
  throw new Error('A full deck always contains an ace');
}

export function createMatch(target: Target, rng: Rng, matchId = Math.floor(rng() * 2 ** 40).toString(36)): Extract<StepResult, { ok: true }> {
  const first = Math.floor(rng() * 4) as Seat;
  const { draw, hakem } = drawForHakem(shuffle(createDeck(), rng), first);
  const base: GameState = {
    matchId,
    rev: 0,
    target,
    phase: 'hakemDraw',
    handNo: 0,
    hakem,
    dealer: ((hakem + 3) % 4) as Seat,
    trump: null,
    deck: [],
    hands: emptyHands(),
    turn: hakem,
    trick: { leader: hakem, plays: [] },
    history: [],
    tricks: [0, 0],
    tricksBySeat: [0, 0, 0, 0],
    score: [0, 0],
    draw,
    handResult: null,
    winner: null,
    tally: {
      handsPlayed: 0,
      tricksBySeat: [0, 0, 0, 0],
      kots: [0, 0],
      hakemKotis: [0, 0],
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

/** Shuffles all 52 cards and gives the Hakem the first five. */
export function beginHand(state: GameState, rng: Rng): StepResult {
  if (state.phase !== 'hakemDraw' && state.phase !== 'handEnd') return fail('wrongPhase');
  let { hakem, dealer } = state;
  if (state.phase === 'handEnd' && state.handResult && teamOf(hakem) !== state.handResult.winner) {
    dealer = hakem;
    hakem = nextSeat(hakem);
  }
  const deck = shuffle(createDeck(), rng);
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
      turn: hakem,
      trick: { leader: hakem, plays: [] },
      history: [],
      tricks: [0, 0],
      tricksBySeat: [0, 0, 0, 0],
      draw: [],
      handResult: null,
      tally: { ...state.tally, hakemTimes },
    },
    [{ type: 'INITIAL_CARDS_DEALT', hakem, handNo }],
  );
}

/** Locks in trump, then completes the deal: 5 to the others, 4 each, 4 each. */
export function chooseTrump(state: GameState, seat: Seat, suit: Suit): StepResult {
  if (state.phase !== 'chooseTrump') return fail('wrongPhase');
  if (seat !== state.hakem) return fail('notHakem');
  if (!isSuit(suit)) return fail('badSuit');
  const deck = state.deck.slice();
  const hands = state.hands.map((h) => h.slice()) as GameState['hands'];
  const deal = (to: Seat, n: number) => {
    for (let i = 0; i < n; i++) hands[to].push(deck.pop()!);
  };
  const order = [0, 1, 2, 3].map((i) => ((state.hakem + i) % 4) as Seat);
  order.slice(1).forEach((s) => deal(s, 5));
  order.forEach((s) => deal(s, 4));
  order.forEach((s) => deal(s, 4));
  const trumpCalls = state.tally.trumpCalls.map((t, i) => (i === seat ? { ...t, [suit]: t[suit] + 1 } : t));
  return commit(state, { phase: 'dealing', trump: suit, deck, hands, tally: { ...state.tally, trumpCalls } }, [
    { type: 'TRUMP_SELECTED', seat, suit },
    { type: 'CARDS_DEALT' },
  ]);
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

  if (plays.length < 4) {
    const turn = nextSeat(seat);
    return commit(state, { hands, trick, turn }, [played, { type: 'TURN_CHANGED', seat: turn }]);
  }
  return commit(state, { hands, trick, phase: 'trickEnd', turn: winning }, [
    played,
    { type: 'TRICK_COMPLETED', winner: winning, team: teamOf(winning) },
  ]);
}

/** Collects the finished trick, then either opens the next one or ends the hand. */
export function collectTrick(state: GameState): StepResult {
  if (state.phase !== 'trickEnd') return fail('wrongPhase');
  const winner = winningPlay(state.trick.plays, state.trump)!.seat;
  const team = teamOf(winner);
  const tricks = state.tricks.slice() as [number, number];
  tricks[team]++;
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

  if (tricks[team] < TRICKS_TO_WIN) {
    return commit(state, { ...common, phase: 'playing' }, [
      { type: 'SCORE_UPDATED', tricks, score: state.score },
      { type: 'TURN_CHANGED', seat: winner },
    ]);
  }

  const { kind, points } = scoreHand(team, state.hakem, tricks);
  const score = state.score.slice() as [number, number];
  score[team] += points;
  const result: HandResult = { winner: team, kind, points, hakem: state.hakem, trump: state.trump!, tricks };
  const t = common.tally!;
  const tally = {
    ...t,
    handsPlayed: t.handsPlayed + 1,
    kots: t.kots.map((n, i) => n + (kind === 'kot' && i === team ? 1 : 0)) as [number, number],
    hakemKotis: t.hakemKotis.map((n, i) => n + (kind === 'hakemKoti' && i === team ? 1 : 0)) as [number, number],
    hakemWins: t.hakemWins.map((n, i) => n + (i === state.hakem && teamOf(state.hakem) === team ? 1 : 0)) as GameState['tricksBySeat'],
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

/** Structural check used when loading a saved game, so corrupted data is never resumed. */
export function isValidState(x: unknown): x is GameState {
  try {
    const s = x as GameState;
    if (!s || typeof s !== 'object' || typeof s.rev !== 'number' || typeof s.matchId !== 'string') return false;
    if (![3, 5, 7].includes(s.target) || ![0, 1, 2, 3].includes(s.hakem) || ![0, 1, 2, 3].includes(s.turn)) return false;
    if (!['hakemDraw', 'chooseTrump', 'dealing', 'playing', 'trickEnd', 'handEnd', 'matchEnd'].includes(s.phase)) return false;
    if (s.trump !== null && !isSuit(s.trump)) return false;
    if (s.hands.length !== 4 || s.score.length !== 2 || s.tricks.length !== 2) return false;
    if (s.tally.hakemTimes.length !== 4 || s.tally.trumpCalls.length !== 4 || !Array.isArray(s.tally.scoreLog)) return false;
    if (s.phase === 'hakemDraw') return s.draw.length > 0 && s.draw.every((p) => isCard(p.card));
    const cards = [...s.deck, ...s.hands.flat(), ...s.trick.plays.map((p) => p.card), ...s.history.flatMap((h) => h.plays.map((p) => p.card))];
    return cards.length === 52 && new Set(cards).size === 52 && cards.every(isCard);
  } catch {
    return false;
  }
}
