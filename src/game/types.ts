/** Core domain types. Nothing in src/game may import React, three, audio or networking. */
export type Suit = 'S' | 'H' | 'D' | 'C';
/** 11 = Jack, 12 = Queen, 13 = King, 14 = Ace */
export type Rank = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;
/** A card is a compact string such as "S14" (ace of spades) or "H10". */
export type Card = `${Suit}${Rank}`;

/**
 * Seats are numbered in playing order. Hokm is played counterclockwise, so
 * seat + 1 is the player sitting to the right of `seat`.
 * Four people: partners sit opposite each other, seats 0 and 2 against 1 and 3.
 * Two or three people use seats 0 to n - 1 and everybody plays alone.
 */
export type Seat = 0 | 1 | 2 | 3;
/** A side that scores together: a pair at a table of four, otherwise a single player. */
export type Team = 0 | 1 | 2;
export type Players = 2 | 3 | 4;
/** One number per team. The third stays 0 unless three people play. */
export type PerTeam = [number, number, number];
/** 1 is only used by the daily hand. */
export type Target = 1 | 3 | 5 | 7;

/** What families do differently. */
export interface HouseRules {
  /** Points for beating the Hakem 7 to 0. */
  hakemKoti: 2 | 3;
  /** How the first Hakem is found: the first ace, the highest card, or by lot. */
  firstHakem: 'ace' | 'high' | 'lot';
  /** Whether a winning Hakem keeps the crown or it moves on after every hand. */
  crown: 'keep' | 'rotate';
}
export type Difficulty = 'easy' | 'medium' | 'hard' | 'expert';

export type Phase =
  | 'hakemDraw' // cards are turned up until the first ace appears
  | 'chooseTrump' // the Hakem holds five cards, everybody else none
  | 'discard' // two players: throw away some of the first five
  | 'draft' // two players: take turns choosing cards from the stock
  | 'dealing' // trump is public, the rest of the deck is being dealt
  | 'playing'
  | 'trickEnd' // everybody has played, winner decided
  | 'handEnd'
  | 'matchEnd';

export interface Play {
  seat: Seat;
  card: Card;
}

export interface Trick {
  leader: Seat;
  plays: Play[];
}

export interface CompletedTrick extends Trick {
  winner: Seat;
}

export type HandKind = 'normal' | 'kot' | 'hakemKoti';

export interface HandResult {
  winner: Team;
  kind: HandKind;
  points: 1 | 2 | 3;
  hakem: Seat;
  trump: Suit;
  tricks: PerTeam;
}

export interface MatchTally {
  handsPlayed: number;
  tricksBySeat: [number, number, number, number];
  kots: PerTeam;
  hakemKotis: PerTeam;
  /** Hands won while being Hakem, and times each seat held the role. */
  hakemWins: [number, number, number, number];
  hakemTimes: [number, number, number, number];
  /** Trump suits each seat has called as Hakem. */
  trumpCalls: Record<Suit, number>[];
  /** Score line after each hand, used for match-point and comeback checks. */
  scoreLog: PerTeam[];
}

export interface GameState {
  matchId: string;
  /** Incremented on every accepted change. */
  rev: number;
  players: Players;
  rules: HouseRules;
  target: Target;
  phase: Phase;
  handNo: number;
  hakem: Seat;
  dealer: Seat;
  trump: Suit | null;
  /** Undealt cards, next card last. */
  deck: Card[];
  hands: [Card[], Card[], Card[], Card[]];
  /** Two players: the card from the stock that the player on turn is looking at. */
  offer: Card | null;
  /** Two players: what each seat has thrown away, face down. */
  gone: [Card[], Card[], Card[], Card[]];
  turn: Seat;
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

export type GameEventBody =
  | { type: 'GAME_STARTED'; target: Target }
  | { type: 'HAKEM_SELECTED'; hakem: Seat; draw: Play[] }
  | { type: 'INITIAL_CARDS_DEALT'; hakem: Seat; handNo: number }
  | { type: 'TRUMP_SELECTED'; seat: Seat; suit: Suit }
  | { type: 'CARDS_DEALT' }
  | { type: 'CARDS_DISCARDED'; seat: Seat }
  | { type: 'DRAFTED'; seat: Seat; keep: boolean }
  | { type: 'TURN_CHANGED'; seat: Seat }
  | { type: 'CARD_PLAYED'; seat: Seat; card: Card; cut: boolean; winning: Seat }
  | { type: 'TRICK_COMPLETED'; winner: Seat; team: Team }
  | { type: 'SCORE_UPDATED'; tricks: PerTeam; score: PerTeam }
  | { type: 'HAND_COMPLETED'; result: HandResult; score: PerTeam }
  | { type: 'MATCH_COMPLETED'; winner: Team; score: PerTeam };

/** Events carry a stable id so a client never animates the same one twice. */
export type GameEvent = GameEventBody & { id: string };

export type RuleError =
  | 'wrongPhase'
  | 'notYourTurn'
  | 'notYourCard'
  | 'mustFollowSuit'
  | 'notHakem'
  | 'badDiscard'
  | 'badSuit';

export type StepResult =
  | { ok: true; state: GameState; events: GameEvent[] }
  | { ok: false; error: RuleError };
