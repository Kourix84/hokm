import { legalCards } from './rules';
import type { Card, CompletedTrick, GameState, HandResult, HouseRules, MatchTally, PerTeam, Phase, Play, Players, Seat, Suit, Target, Team, Trick } from './types';

/**
 * Everything one seat is allowed to know. This is the only game data that leaves
 * the host, and the only thing the AI, the renderer and the interface ever see.
 */
export interface PlayerView {
  matchId: string;
  rev: number;
  you: Seat;
  players: Players;
  rules: HouseRules;
  phase: Phase;
  target: Target;
  handNo: number;
  hakem: Seat;
  dealer: Seat;
  trump: Suit | null;
  turn: Seat;
  hand: Card[];
  counts: [number, number, number, number];
  legal: Card[];
  /** Two players: the card from the stock you are deciding about. Only ever your own. */
  offer: Card | null;
  /** Two players: what you threw away yourself. */
  gone: Card[];
  /** Two players: cards thrown away by everybody, and cards left to draw. */
  discards: number;
  stock: number;
  trick: Trick;
  history: CompletedTrick[];
  tricks: PerTeam;
  tricksBySeat: [number, number, number, number];
  score: PerTeam;
  draw: Play[];
  handResult: HandResult | null;
  winner: Team | null;
  tally: MatchTally;
}

export function viewFor(s: GameState, you: Seat): PlayerView {
  return {
    matchId: s.matchId,
    rev: s.rev,
    you,
    players: s.players,
    rules: s.rules,
    phase: s.phase,
    target: s.target,
    handNo: s.handNo,
    hakem: s.hakem,
    dealer: s.dealer,
    trump: s.trump,
    turn: s.turn,
    hand: s.hands[you].slice(),
    counts: s.hands.map((h) => h.length) as PlayerView['counts'],
    legal: s.phase === 'playing' && s.turn === you ? legalCards(s.hands[you], s.trick) : [],
    offer: s.turn === you ? s.offer : null,
    gone: s.gone[you].slice(),
    discards: s.gone.reduce((n, g) => n + g.length, 0),
    stock: s.deck.length + (s.offer ? 1 : 0),
    trick: s.trick,
    history: s.history,
    tricks: s.tricks,
    tricksBySeat: s.tricksBySeat,
    score: s.score,
    draw: s.draw,
    handResult: s.handResult,
    winner: s.winner,
    tally: s.tally,
  };
}

export const lastTrick = (v: PlayerView): CompletedTrick | null => v.history[v.history.length - 1] ?? null;
