import { create } from 'zustand';
import type { HintReason } from '@/ai';
import type { Card, HandResult, PlayerView, Seat, Suit, Team } from '@/game';
import type { GuestStatus } from '@/multiplayer/guest';
import type { RoomSnapshot } from '@/multiplayer/protocol';
import type { ReactionId, SeatInfo, ThrowId } from '@/session/players';
import type { Pace } from '@/session/timing';
import type { AchievementId } from './statisticsStore';

export interface Celebration {
  id: string;
  kind: 'hand' | 'kot' | 'hakemKoti' | 'match';
  team: Team;
  result: HandResult | null;
}

export interface ShownReaction {
  key: number;
  seat: Seat;
  id: ReactionId;
}

/** Something on its way across the table. */
export interface Flying {
  key: number;
  from: Seat;
  to: Seat;
  item: ThrowId;
}

export interface GameData {
  mode: null | 'solo' | 'host' | 'guest';
  /** Number of today's hand while that is what is being played. */
  daily: number | null;
  view: PlayerView | null;
  seats: SeatInfo[];
  /** Our own public player id in a room. */
  me: string | null;
  room: RoomSnapshot | null;
  pace: Pace;
  timer: { seat: Seat; endsAt: number; totalMs: number } | null;
  elapsedMs: number;
  /** Action sent but not confirmed yet: blocks a second play. */
  pending: Card | 'trump' | 'discard' | 'draft' | null;
  /** Card lifted for preview. */
  selected: Card | null;
  hovered: Card | null;
  /** Two players: cards marked to be thrown away. */
  picked: Card[];
  trumpHover: Suit | null;
  trumpPick: Suit | null;
  celebration: Celebration | null;
  reactions: ShownReaction[];
  throws: Flying[];
  hint: { card: Card | null; suit: Suit | null; keep?: boolean; reason: HintReason | 'hintTrump' } | null;
  paused: boolean;
  net: GuestStatus | null;
  /** `reopening`: looking for a room we ran before a reload. */
  hosting: 'idle' | 'opening' | 'open' | 'reopening';
  hostError: string | null;
  signal: boolean;
  unlocked: AchievementId[];
  /** Text for screen readers. */
  announcement: string;
  /** Bumped when the table should be rebuilt without animation. */
  resetKey: number;
}

export const EMPTY_GAME: GameData = {
  mode: null, daily: null, view: null, seats: [], me: null, room: null, pace: 'normal', timer: null, elapsedMs: 0, pending: null, selected: null, hovered: null, picked: [],
  trumpHover: null, trumpPick: null, celebration: null, reactions: [], throws: [], hint: null, paused: false, net: null, hosting: 'idle', hostError: null,
  signal: true, unlocked: [], announcement: '', resetKey: 0,
};

export const useGame = create<GameData>(() => EMPTY_GAME);

/** The seat we occupy, during a match as well as in the lobby. */
export const mySeat = (g: GameData): Seat => g.view?.you ?? g.seats.find((s) => (g.me ? s.playerId === g.me : s.host))?.seat ?? 0;
