import { create } from 'zustand';
import type { HintReason } from '@/ai';
import type { Card, HandResult, PlayerView, Seat, Suit, Team } from '@/game';
import type { GuestStatus } from '@/multiplayer/guest';
import type { RoomSnapshot } from '@/multiplayer/protocol';
import type { ReactionId, SeatInfo } from '@/session/players';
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

export interface GameData {
  mode: null | 'solo' | 'host' | 'guest';
  view: PlayerView | null;
  seats: SeatInfo[];
  /** Our own public player id in a room. */
  me: string | null;
  room: RoomSnapshot | null;
  pace: Pace;
  timer: { seat: Seat; endsAt: number; totalMs: number } | null;
  elapsedMs: number;
  /** Action sent but not confirmed yet: blocks a second play. */
  pending: Card | 'trump' | null;
  /** Card lifted for preview. */
  selected: Card | null;
  hovered: Card | null;
  trumpHover: Suit | null;
  trumpPick: Suit | null;
  celebration: Celebration | null;
  reactions: ShownReaction[];
  hint: { card: Card | null; suit: Suit | null; reason: HintReason | 'hintTrump' } | null;
  paused: boolean;
  net: GuestStatus | null;
  hosting: 'idle' | 'opening' | 'open';
  hostError: string | null;
  signal: boolean;
  unlocked: AchievementId[];
  /** Text for screen readers. */
  announcement: string;
  /** Bumped when the table should be rebuilt without animation. */
  resetKey: number;
}

export const EMPTY_GAME: GameData = {
  mode: null, view: null, seats: [], me: null, room: null, pace: 'normal', timer: null, elapsedMs: 0, pending: null, selected: null, hovered: null,
  trumpHover: null, trumpPick: null, celebration: null, reactions: [], hint: null, paused: false, net: null, hosting: 'idle', hostError: null,
  signal: true, unlocked: [], announcement: '', resetKey: 0,
};

export const useGame = create<GameData>(() => EMPTY_GAME);

/** The seat we occupy, during a match as well as in the lobby. */
export const mySeat = (g: GameData): Seat => g.view?.you ?? g.seats.find((s) => (g.me ? s.playerId === g.me : s.host))?.seat ?? 0;
