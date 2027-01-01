import { DEFAULT_RULES, isCard, isSuit, type Card, type Difficulty, type GameEvent, type HouseRules, type PerTeam, type PlayerView, type Players, type RuleError, type Seat, type Suit, type Target } from '@/game';
import type { TurnTimer } from '@/session/driver';
import { isAvatar, isReaction, isThrow, type AvatarId, type ReactionId, type SeatInfo, type ThrowId } from '@/session/players';
import type { Pace } from '@/session/timing';

/** Bump when messages change shape. Mismatched versions refuse to pair up. */
export const PROTOCOL_VERSION = 2;
export const PEER_PREFIX = 'hokm-dorehami-v1-';

/** No O, 0, I or 1: codes get read out loud and typed on phones. */
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 6;

export function makeRoomCode(): string {
  // 32 symbols divide 256 evenly, so masking introduces no bias.
  return Array.from(crypto.getRandomValues(new Uint8Array(CODE_LENGTH)), (b) => CODE_ALPHABET[b & 31]).join('');
}
export const normalizeCode = (s: string): string => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);
export const isRoomCode = (s: string): boolean => s.length === CODE_LENGTH && [...s].every((c) => CODE_ALPHABET.includes(c));

/** Accepts a bare code or a whole invitation link pasted into the code field. */
export function codeFromText(text: string): string {
  const m = /[?&]room=([A-Za-z0-9]+)/.exec(text);
  return normalizeCode(m ? m[1]! : text);
}

export type HumanCount = 2 | 3 | 4;
export type TurnSeconds = 0 | 15 | 30 | 45 | 60;
export type RoomTheme = 'royal' | 'midnight' | 'burgundy' | 'onyx';

export interface RoomConfig {
  /** Seats at the table. Computers fill what people leave free. */
  players: Players;
  rules: HouseRules;
  humans: HumanCount;
  difficulty: Difficulty;
  target: Target;
  turnSeconds: TurnSeconds;
  pace: Pace;
  reactions: boolean;
  /** Table the host suggests; everybody may keep their own. */
  theme: RoomTheme;
}

export const DEFAULT_CONFIG: RoomConfig = {
  players: 4, rules: DEFAULT_RULES, humans: 2, difficulty: 'medium', target: 7, turnSeconds: 0, pace: 'normal', reactions: true, theme: 'royal',
};

export interface SessionBoard {
  /** Wins per side since the teams last changed. */
  teamWins: PerTeam;
  /** Per-player history for the whole room, across team shuffles. */
  players: { name: string; wins: number; matches: number }[];
}

export interface RoomSnapshot {
  code: string;
  status: 'lobby' | 'match' | 'results';
  config: RoomConfig;
  /** One entry per seat at this table. */
  seats: SeatInfo[];
  swap: { from: Seat; to: Seat } | null;
  session: SessionBoard;
}

export interface RoomInfo {
  code: string;
  hostName: string;
  hostAvatar: AvatarId;
  players: Players;
  humans: HumanCount;
  connected: number;
  target: Target;
  status: RoomSnapshot['status'];
}

export type RefuseReason = 'full' | 'started' | 'version' | 'badToken' | 'invalid';
export type CloseReason = 'hostLeft' | 'removed';
export type ActionError = RuleError | 'stale' | 'duplicate' | 'notAllowed' | 'seatTaken' | 'cooldown' | 'invalid';

export type GuestAction =
  | { type: 'HELLO' }
  | { type: 'JOIN_ROOM'; name: string; avatar: AvatarId }
  | { type: 'RECONNECT'; token: string }
  | { type: 'PLAYER_READY' }
  | { type: 'PLAYER_UNREADY' }
  | { type: 'CHANGE_SEAT'; seat: Seat }
  | { type: 'REQUEST_SWAP'; seat: Seat }
  | { type: 'ANSWER_SWAP'; accept: boolean }
  | { type: 'CHANGE_AVATAR'; name: string; avatar: AvatarId }
  | { type: 'SELECT_TRUMP'; suit: Suit }
  | { type: 'PLAY_CARD'; card: Card }
  | { type: 'DISCARD'; cards: Card[] }
  | { type: 'DRAFT'; keep: boolean }
  | { type: 'SEND_REACTION'; reaction: ReactionId }
  | { type: 'THROW'; item: ThrowId; to: Seat }
  | { type: 'REQUEST_REMATCH' }
  | { type: 'REQUEST_RESYNC' }
  | { type: 'LEAVE_ROOM' }
  | { type: 'PING' };

export interface Envelope {
  v: number;
  /** Unique per action, so a repeated delivery is recognised. */
  id: string;
  /** Host session the sender believes it is part of. */
  sid: string;
  /** Game revision the action was based on. */
  rev: number;
  action: GuestAction;
}

export type Slot = { kind: 'ai'; persona: number } | { kind: 'human'; player: string | null };

/**
 * What every guest knows in case the host disappears: who takes over, and how to recognise
 * the others. A proof is the hash of somebody's secret token, so it identifies them without
 * letting anyone else take their seat. Hidden cards are never part of it.
 */
export interface Succession {
  /** Counts changes of host. A lower number belongs to a host who has been replaced. */
  epoch: number;
  /** Ids of connected guests, first in line first. */
  order: string[];
  players: { id: string; name: string; avatar: AvatarId; proof: string }[];
  slots: Slot[];
  wins: { key: string; name: string; wins: number; matches: number }[];
}

export type Notice = 'PLAYER_JOINED' | 'PLAYER_LEFT' | 'PLAYER_DISCONNECTED' | 'PLAYER_RECONNECTED' | 'AI_TOOK_OVER' | 'TEAMS_CHANGED';

export type HostMessage =
  | { type: 'ROOM_INFO'; info: RoomInfo }
  | { type: 'JOIN_REFUSED'; reason: RefuseReason }
  | { type: 'WELCOME'; playerId: string; token: string; sid: string; epoch: number }
  | { type: 'STATE_SNAPSHOT'; room: RoomSnapshot; view: PlayerView | null; events: GameEvent[]; timer: TurnTimer | null; elapsedMs: number }
  | { type: 'ACTION_REJECTED'; id: string; error: ActionError }
  | { type: 'REACTION'; seat: Seat; reaction: ReactionId }
  | { type: 'THROWN'; from: Seat; to: Seat; item: ThrowId }
  | { type: 'SUCCESSION'; plan: Succession }
  /** The host leaves on purpose and passes on the whole room. Sent to one guest only. */
  | { type: 'HANDOVER'; save: unknown }
  | { type: 'NOTICE'; notice: Notice; name: string }
  | { type: 'ROOM_CLOSED'; reason: CloseReason }
  | { type: 'PONG' };

const isSeat = (x: unknown): x is Seat => x === 0 || x === 1 || x === 2 || x === 3;
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

export const MAX_NAME = 16;
/** Keeps letters of any script, drops control and direction-override characters. */
export function cleanName(x: unknown): string {
  if (typeof x !== 'string') return '';
  const safe = x.replace(/[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069<>]/gu, '').replace(/\s+/g, ' ').trim();
  return [...safe].slice(0, MAX_NAME).join('');
}

/** Validates untrusted input from a guest. Returns null for anything malformed. */
export function parseEnvelope(x: unknown): Envelope | null {
  if (!isObj(x) || typeof x.v !== 'number' || typeof x.id !== 'string' || x.id.length > 40) return null;
  if (typeof x.sid !== 'string' || x.sid.length > 40 || typeof x.rev !== 'number' || !isObj(x.action)) return null;
  const a = x.action;
  let action: GuestAction | null = null;
  switch (a.type) {
    case 'HELLO': case 'PLAYER_READY': case 'PLAYER_UNREADY': case 'REQUEST_REMATCH':
    case 'REQUEST_RESYNC': case 'LEAVE_ROOM': case 'PING':
      action = { type: a.type };
      break;
    case 'JOIN_ROOM': case 'CHANGE_AVATAR': {
      const name = cleanName(a.name);
      if (name && isAvatar(a.avatar)) action = { type: a.type, name, avatar: a.avatar };
      break;
    }
    case 'RECONNECT':
      if (typeof a.token === 'string' && a.token.length <= 64) action = { type: 'RECONNECT', token: a.token };
      break;
    case 'CHANGE_SEAT': case 'REQUEST_SWAP':
      if (isSeat(a.seat)) action = { type: a.type, seat: a.seat };
      break;
    case 'ANSWER_SWAP':
      if (typeof a.accept === 'boolean') action = { type: 'ANSWER_SWAP', accept: a.accept };
      break;
    case 'SELECT_TRUMP':
      if (isSuit(a.suit)) action = { type: 'SELECT_TRUMP', suit: a.suit };
      break;
    case 'PLAY_CARD':
      if (isCard(a.card)) action = { type: 'PLAY_CARD', card: a.card };
      break;
    case 'DISCARD':
      if (Array.isArray(a.cards) && a.cards.length <= 3 && a.cards.every(isCard)) action = { type: 'DISCARD', cards: a.cards };
      break;
    case 'DRAFT':
      if (typeof a.keep === 'boolean') action = { type: 'DRAFT', keep: a.keep };
      break;
    case 'THROW':
      if (isThrow(a.item) && isSeat(a.to)) action = { type: 'THROW', item: a.item, to: a.to };
      break;
    case 'SEND_REACTION':
      if (isReaction(a.reaction)) action = { type: 'SEND_REACTION', reaction: a.reaction };
      break;
  }
  return action && { v: x.v, id: x.id, sid: x.sid, rev: x.rev, action };
}

const HOST_TYPES = ['ROOM_INFO', 'JOIN_REFUSED', 'WELCOME', 'STATE_SNAPSHOT', 'ACTION_REJECTED', 'REACTION', 'THROWN', 'SUCCESSION', 'HANDOVER', 'NOTICE', 'ROOM_CLOSED', 'PONG'];
export const isHostMessage = (x: unknown): x is HostMessage => isObj(x) && HOST_TYPES.includes(x.type as string);

export const randomId = (bytes = 12): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, '0')).join('');

/** SHA-256 of a token, or '' where the browser offers no cryptography. */
export async function proofOf(token: string): Promise<string> {
  if (!globalThis.crypto?.subtle) return '';
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}
