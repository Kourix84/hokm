import { SEATS, type GameEvent, type Rng, type Seat, partnerOf, teamOf } from '@/game';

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
/** Reactions travel as short ids: e0..e11 for emoji, m0..m26 for quick messages. */
export type ReactionId = `e${number}` | `m${number}`;
export const isReaction = (x: unknown): x is ReactionId =>
  typeof x === 'string' && /^[em]\d{1,2}$/.test(x) && Number(x.slice(1)) < (x[0] === 'e' ? EMOJI.length : MESSAGE_COUNT);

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
    let happy: Seat | null = null;
    let chance = 0;
    if (e.type === 'HAND_COMPLETED') {
      happy = e.result.winner;
      chance = e.result.kind === 'normal' ? 0.45 : 1;
    } else if (e.type === 'CARD_PLAYED' && e.cut && e.winning === e.seat) {
      happy = e.seat;
      chance = 0.12;
    }
    if (happy === null || rng() > chance) continue;
    const pool = SEATS.filter((s) => seats[s]?.kind === 'ai' && (e.type === 'HAND_COMPLETED' || s === happy || s === partnerOf(happy!)));
    const seat = pool[Math.floor(rng() * pool.length)];
    if (seat === undefined) continue;
    const mood = AI_PLAYERS.find((p) => p.name === seats[seat]!.name)?.mood ?? 'calm';
    const list = (teamOf(seat) === teamOf(happy) ? MOOD_WIN : MOOD_LOSE)[mood];
    return { seat, id: list[Math.floor(rng() * list.length)]! };
  }
  return null;
}
