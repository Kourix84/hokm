import { createSingleHand, isCard, reviveState, seededRng, shuffle, teamOf, type GameState, type HandKind, type PlayerView, type Seat } from '@/game';
import { safeStorage } from '@/stores/storage';
import { AI_PLAYERS, aiSeat, type SeatInfo } from './players';

/**
 * One hand a day, the same cards for everybody. The deal follows from the date alone, so no
 * server is involved, and the computer players always answer the same cards in the same way.
 */
const KEY = 'hokm:daily';
const DAY = 86_400_000;

/** Number of today's hand in local time. Number 1 was 1 January 2027. */
export const dailyNumber = (d = new Date()): number => Math.max(1, Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(2027, 0, 1)) / DAY) + 1);
/** Milliseconds until the next hand. */
export const untilNext = (d = new Date()): number => new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() - d.getTime();

export interface DailyResult {
  won: boolean;
  kind: HandKind;
  ours: number;
  theirs: number;
  /** Who took each trick, in order: true for us. */
  marks: boolean[];
}
export interface DailySave {
  v: 1;
  no: number;
  /** The hand in progress, if it was started and not finished. */
  run: { state: GameState; seats: SeatInfo[]; elapsedMs: number } | null;
  result: DailyResult | null;
  /** Days in a row, and the last number that was finished. */
  streak: number;
  best: number;
  last: number;
  played: number;
  won: number;
}

const EMPTY: DailySave = { v: 1, no: 0, run: null, result: null, streak: 0, best: 0, last: 0, played: 0, won: 0 };
const count = (x: unknown): number => (typeof x === 'number' && Number.isInteger(x) && x >= 0 ? x : 0);

function stored(): DailySave {
  try {
    const s = JSON.parse(safeStorage.getItem(KEY) ?? 'null') as DailySave | null;
    if (!s || s.v !== 1) return EMPTY;
    const r = s.result;
    const result = r && Array.isArray(r.marks) && r.marks.length <= 13 && typeof r.won === 'boolean' ? { won: r.won, kind: r.kind, ours: count(r.ours), theirs: count(r.theirs), marks: r.marks.map(Boolean) } : null;
    const state = s.run && reviveState(s.run.state);
    const run = state && Array.isArray(s.run!.seats) && s.run!.seats.length === 4 && state.hands[0].every(isCard) ? { state, seats: s.run!.seats, elapsedMs: count(s.run!.elapsedMs) } : null;
    return { v: 1, no: count(s.no), run, result, streak: count(s.streak), best: count(s.best), last: count(s.last), played: count(s.played), won: count(s.won) };
  } catch {
    return EMPTY;
  }
}

/** Where this player stands today. A missed day ends the streak. */
export function loadDaily(no = dailyNumber()): DailySave {
  const s = stored();
  if (s.no === no) return s;
  return { ...s, no, run: null, result: null, streak: s.last === no - 1 ? s.streak : 0 };
}
const store = (s: DailySave) => safeStorage.setItem(KEY, JSON.stringify(s));

export function dealDaily(no: number): { state: GameState; seats: [SeatInfo, SeatInfo, SeatInfo] } {
  const rng = seededRng(20_270_000 + no * 7919);
  const state = createSingleHand(rng, `daily-${no}`);
  const ids = shuffle(AI_PLAYERS.map((_, i) => i), rng);
  const at = (s: Seat) => aiSeat(s, ids[s - 1]!);
  return { state, seats: [at(1), at(2), at(3)] };
}

/** Keeps the hand, so a closed page continues it instead of dealing again. */
export function saveDaily(no: number, run: NonNullable<DailySave['run']>): void {
  const s = loadDaily(no);
  if (!s.result) store({ ...s, run });
}

export function resultOf(v: PlayerView): DailyResult {
  const us = teamOf(v.you, v.players);
  return { won: v.winner === us, kind: v.handResult?.kind ?? 'normal', ours: v.tricks[us], theirs: v.tricks[us === 0 ? 1 : 0], marks: v.history.map((h) => teamOf(h.winner, v.players) === us) };
}

export function finishDaily(no: number, result: DailyResult): DailySave {
  const s = loadDaily(no);
  if (s.result) return s;
  const streak = s.streak + 1;
  const next: DailySave = { ...s, run: null, result, streak, best: Math.max(s.best, streak), last: no, played: s.played + 1, won: s.won + (result.won ? 1 : 0) };
  store(next);
  return next;
}

/** A trick per square, like everybody knows it from word games. Gives away no card. */
export const squares = (marks: readonly boolean[]): string => marks.map((m) => (m ? '🟩' : '🟥')).join('');
