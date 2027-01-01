import { type GameEvent, type Players, type Rng, type Seat, partnerOf, teamOf } from '@/game';

export const AVATAR_IDS = [
  'luti', 'wrestler', 'teahouse', 'driver', 'nowruz', 'musician', 'grandma', 'lady', 'singer', 'lion', 'cat', 'rooster',
] as const;
export type AvatarId = (typeof AVATAR_IDS)[number];
export const isAvatar = (x: unknown): x is AvatarId => AVATAR_IDS.includes(x as AvatarId);

/** Seat as everyone at the table sees it, in Solo and online alike. */
export interface SeatInfo {
  seat: Seat;
  kind: 'human' | 'ai' | 'open';
  /** Public id, present for humans. Never the reconnect token. */
  playerId: string | null;
  name: string;
  /** Persian spelling, for computer players. */
  nameFa?: string;
  avatar: AvatarId;
  ready: boolean;
  host: boolean;
  link: 'online' | 'lost' | 'takenOver';
  /** Milliseconds until the computer takes over a lost seat. */
  lostMs?: number;
  wantsRematch?: boolean;
}

export type Mood = 'bold' | 'calm' | 'playful' | 'stern';

export const AI_PLAYERS: readonly { name: string; nameFa: string; avatar: AvatarId; mood: Mood }[] = [
  { name: 'Arash', nameFa: 'آرش', avatar: 'driver', mood: 'bold' },
  { name: 'Darya', nameFa: 'دریا', avatar: 'singer', mood: 'calm' },
  { name: 'Cyrus', nameFa: 'کوروش', avatar: 'musician', mood: 'stern' },
  { name: 'Nika', nameFa: 'نیکا', avatar: 'cat', mood: 'playful' },
  { name: 'Kian', nameFa: 'کیان', avatar: 'luti', mood: 'bold' },
  { name: 'Shirin', nameFa: 'شیرین', avatar: 'lady', mood: 'playful' },
  { name: 'Rostam', nameFa: 'رستم', avatar: 'wrestler', mood: 'bold' },
  { name: 'Arya', nameFa: 'آریا', avatar: 'teahouse', mood: 'calm' },
  { name: 'Mahsa', nameFa: 'مهسا', avatar: 'grandma', mood: 'stern' },
  { name: 'Sina', nameFa: 'سینا', avatar: 'rooster', mood: 'playful' },
];

export function aiSeat(seat: Seat, index: number): SeatInfo {
  const p = AI_PLAYERS[index % AI_PLAYERS.length]!;
  return { seat, kind: 'ai', playerId: null, name: p.name, nameFa: p.nameFa, avatar: p.avatar, ready: true, host: false, link: 'online' };
}

export const EMOJI = ['😂', '😎', '🔥', '👑', '👏', '😭', '😏', '🤯', '❤️', '💀', '🤝', '🫡'] as const;
export const MESSAGE_COUNT = 27;
/** Lines that are spoken out loud as well as shown. */
export const VOICE_COUNT = 8;
/** Reactions travel as short ids: e0.. for emoji, m0.. for quick messages, v0.. for spoken lines. */
export type ReactionId = `e${number}` | `m${number}` | `v${number}`;
const LIMITS = { e: EMOJI.length, m: MESSAGE_COUNT, v: VOICE_COUNT };
export const isReaction = (x: unknown): x is ReactionId =>
  typeof x === 'string' && /^[emv]\d{1,2}$/.test(x) && Number(x.slice(1)) < LIMITS[x[0] as 'e' | 'm' | 'v'];

/** Things that fly across the table. Tea and flowers are meant kindly. */
export const THROWS = ['tomato', 'slipper', 'tea', 'flower'] as const;
export type ThrowId = (typeof THROWS)[number];
export const isThrow = (x: unknown): x is ThrowId => THROWS.includes(x as ThrowId);

/** Computer players answer about every second throw: kindness with kindness, a tomato with a tomato. */
export function aiThrowBack(item: ThrowId, rng: Rng): ThrowId | null {
  if (rng() < 0.45) return null;
  const kind = item === 'tea' || item === 'flower';
  return kind ? (rng() < 0.5 ? 'tea' : 'flower') : rng() < 0.5 ? 'tomato' : 'slipper';
}

const emoji = (e: (typeof EMOJI)[number]): ReactionId => `e${EMOJI.indexOf(e)}`;
const MOOD_WIN: Record<Mood, ReactionId[]> = {
  bold: [emoji('🔥'), emoji('😎')],
  calm: [emoji('👏'), emoji('🤝')],
  playful: [emoji('😂'), emoji('😏')],
  stern: [emoji('👑'), emoji('🫡')],
};
const MOOD_LOSE: Record<Mood, ReactionId[]> = {
  bold: [emoji('💀')],
  calm: [emoji('👏')],
  playful: [emoji('😭'), emoji('🤯')],
  stern: [emoji('🫡')],
};

/** Computer players react now and then, in character. Purely cosmetic. */
export function aiBanter(events: readonly GameEvent[], seats: readonly SeatInfo[], rng: Rng): { seat: Seat; id: ReactionId } | null {
  for (const e of events) {
    const n = seats.length as Players;
    let happy: Seat | null = null;
    let chance = 0;
    if (e.type === 'HAND_COMPLETED') {
      // Any seat of the winning side stands for it.
      happy = e.result.winner;
      chance = e.result.kind === 'normal' ? 0.45 : 1;
    } else if (e.type === 'CARD_PLAYED' && e.cut && e.winning === e.seat) {
      happy = e.seat;
      chance = 0.12;
    }
    if (happy === null || rng() > chance) continue;
    const team = teamOf(happy, n);
    const pool = seats.filter((s) => s.kind === 'ai' && (e.type === 'HAND_COMPLETED' || s.seat === happy || s.seat === partnerOf(happy!, n))).map((s) => s.seat);
    const seat = pool[Math.floor(rng() * pool.length)];
    if (seat === undefined) continue;
    const mood = AI_PLAYERS.find((p) => p.name === seats[seat]!.name)?.mood ?? 'calm';
    const list = (teamOf(seat, n) === team ? MOOD_WIN : MOOD_LOSE)[mood];
    return { seat, id: list[Math.floor(rng() * list.length)]! };
  }
  return null;
}
