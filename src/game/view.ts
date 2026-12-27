import { legalCards } from './rules';
import type { Card, CompletedTrick, GameState, HandResult, MatchTally, Phase, Play, Seat, Suit, Target, Team, Trick } from './types';

/**
 * Everything one seat is allowed to know. This is the only game data that leaves
 * the host, and the only thing the AI, the renderer and the interface ever see.
 */
export interface PlayerView {
  matchId: string;
  rev: number;
  you: Seat;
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
  trick: Trick;
  history: CompletedTrick[];
  tricks: [number, number];
  tricksBySeat: [number, number, number, number];
  score: [number, number];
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
