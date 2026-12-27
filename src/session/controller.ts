import { sound } from '@/audio/engine';
import { explain } from '@/ai';
import { think } from '@/ai/client';
import {
  cryptoRng, isValidState, legalCards, leadSuit, shuffle, viewFor, type Card, type Difficulty, type GameEvent, type GameState, type PlayerView, type Seat, type Suit, type Target,
} from '@/game';
import { tNow } from '@/i18n';
import { RoomGuest, sessionTokens, type GuestStatus } from '@/multiplayer/guest';
import { RoomHost } from '@/multiplayer/host';
import { network } from '@/multiplayer/network';
import { cleanName, type ActionError, type GuestAction, type HostMessage, type HumanCount, type RoomConfig } from '@/multiplayer/protocol';
import { NetError } from '@/multiplayer/transport';
import { EMPTY_GAME, useGame } from '@/stores/gameStore';
import { useProfile } from '@/stores/profileStore';
import { safeStorage } from '@/stores/storage';
import { useUi } from '@/stores/uiStore';
import { MatchDriver } from './driver';
import { playEvents, resetEffects, showReaction } from './effects';
import { AI_PLAYERS, aiBanter, aiSeat, type ReactionId, type SeatInfo } from './players';
import type { Pace } from './timing';

/** The one place where the interface meets a running game, whichever kind it is. */

const SAVE_KEY = 'hokm:solo';
interface SoloSave {
  v: 1;
  state: GameState;
  seats: SeatInfo[];
  difficulty: Difficulty;
  pace: Pace;
  elapsedMs: number;
}

let driver: MatchDriver | null = null;
let host: RoomHost | null = null;
let guest: RoomGuest | null = null;
let soloStarted = 0;
let soloElapsed = 0;
let wakeLock: { release(): Promise<void> } | null = null;

const profile = () => {
  const p = useProfile.getState();
  return { name: cleanName(p.name) || tNow('defaultName'), avatar: p.avatar };
};
const ui = () => useUi.getState();

function reset(): void {
  driver?.stop();
  driver = null;
  resetEffects();
  useGame.setState({ ...EMPTY_GAME, resetKey: useGame.getState().resetKey + 1 });
}

async function keepAwake(on: boolean): Promise<void> {
  try {
    if (on && !wakeLock) wakeLock = (await navigator.wakeLock?.request('screen')) ?? null;
    else if (!on) {
      await wakeLock?.release();
      wakeLock = null;
    }
  } catch {
    wakeLock = null;
  }
}

// ---- solo ------------------------------------------------------------------

export function loadSolo(): SoloSave | null {
  const raw = safeStorage.getItem(SAVE_KEY);
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as SoloSave;
    const seatsOk = Array.isArray(s.seats) && s.seats.length === 4 && s.seats.every((x) => typeof x.name === 'string');
    const okay = s.v === 1 && isValidState(s.state) && s.state.phase !== 'matchEnd' && seatsOk && ['easy', 'medium', 'hard', 'expert'].includes(s.difficulty);
    if (okay) return s;
  } catch {
    /* handled below */
  }
  safeStorage.removeItem(SAVE_KEY);
  queueMicrotask(() => ui().toast('saveBroken', undefined, 'warn'));
  return null;
}
export const clearSolo = (): void => safeStorage.removeItem(SAVE_KEY);

const elapsedNow = () => soloElapsed + (soloStarted ? Date.now() - soloStarted : 0);

function saveSolo(): void {
  if (!driver) return;
  if (driver.state.phase === 'matchEnd') return clearSolo();
  const g = useGame.getState();
  const save: SoloSave = { v: 1, state: driver.state, seats: g.seats, difficulty: soloDifficulty, pace: g.pace, elapsedMs: elapsedNow() };
  safeStorage.setItem(SAVE_KEY, JSON.stringify(save));
}
let soloDifficulty: Difficulty = 'medium';

function runSolo(seats: SeatInfo[], o: { difficulty: Difficulty; target: Target; pace: Pace; resume?: GameState; elapsedMs?: number }): void {
  leaveRooms();
  reset();
  soloDifficulty = o.difficulty;
  soloElapsed = o.elapsedMs ?? 0;
  soloStarted = Date.now();
  useGame.setState({ mode: 'solo', seats, pace: o.pace });
  const publish = (events: GameEvent[]) => {
    if (!driver) return;
    apply(viewFor(driver.state, 0), events, null, elapsedNow());
    saveSolo();
    const b = aiBanter(events, seats, Math.random);
    if (b) setTimeout(() => useGame.getState().mode === 'solo' && showReaction(b.seat, b.id), 700);
  };
  driver = new MatchDriver({
    target: o.target, difficulty: o.difficulty, pace: o.pace, turnSeconds: 0, think, rng: cryptoRng,
    isAuto: (s) => s !== 0, onUpdate: publish, ...(o.resume ? { resume: o.resume } : {}),
  });
  if (o.resume) publish([]);
  ui().go('game');
  void keepAwake(true);
}

function apply(view: PlayerView | null, events: GameEvent[], timer: { seat: Seat; remainingMs: number; totalMs: number } | null, elapsedMs: number): void {
  const prev = useGame.getState();
  const moved = prev.view?.rev !== view?.rev || prev.view?.matchId !== view?.matchId;
  useGame.setState({
    view,
    elapsedMs,
    timer: timer && { seat: timer.seat, endsAt: Date.now() + timer.remainingMs, totalMs: timer.totalMs },
    ...(moved ? { pending: null, hint: null, trumpPick: null, trumpHover: null } : {}),
    // A lifted card stays lifted while others play, and drops once it has left the hand.
    ...(prev.selected && !view?.hand.includes(prev.selected) ? { selected: null } : {}),
    ...(prev.hovered && !view?.hand.includes(prev.hovered) ? { hovered: null } : {}),
    ...(events.some((e) => e.type === 'GAME_STARTED') ? { celebration: null, unlocked: [] } : {}),
  });
  if (view) playEvents(events, view);
}

export function startSolo(o: { difficulty: Difficulty; target: Target; pace: Pace }): void {
  const ids = shuffle(AI_PLAYERS.map((_, i) => i), cryptoRng);
  const me: SeatInfo = { seat: 0, kind: 'human', playerId: 'me', ...profile(), ready: true, host: false, link: 'online' };
  runSolo([me, aiSeat(1, ids[0]!), aiSeat(2, ids[1]!), aiSeat(3, ids[2]!)], o);
}

export function resumeSolo(): boolean {
  const s = loadSolo();
  if (!s) return false;
  const seats = s.seats.map((x) => (x.seat === 0 ? { ...x, ...profile() } : x));
  runSolo(seats, { difficulty: s.difficulty, target: s.state.target, pace: s.pace, resume: s.state, elapsedMs: s.elapsedMs });
  return true;
}

export function restartSolo(): void {
  const g = useGame.getState();
  if (g.mode !== 'solo' || !g.view) return;
  runSolo(g.seats, { difficulty: soloDifficulty, target: g.view.target, pace: g.pace });
}

export function setPaused(paused: boolean): void {
  if (!driver) return;
  if (paused) {
    soloElapsed = elapsedNow();
    soloStarted = 0;
    driver.pause();
  } else {
    soloStarted = Date.now();
    driver.resume();
  }
  useGame.setState({ paused });
}

/** Applies in-game changes to computer level and speed immediately. */
export function tuneSolo(p: { difficulty?: Difficulty; pace?: Pace }): void {
  if (!driver) return;
  if (p.difficulty) soloDifficulty = p.difficulty;
  if (p.pace) useGame.setState({ pace: p.pace });
  driver.configure(p);
  saveSolo();
}

/** Ends a celebration early. Only Solo may also move the match along. */
export function skip(): void {
  if (useGame.getState().celebration?.kind !== 'match') useGame.setState({ celebration: null });
  if (useGame.getState().mode === 'solo') driver?.skip();
}

// ---- multiplayer -----------------------------------------------------------

function onHostMessage(m: HostMessage): void {
  switch (m.type) {
    case 'WELCOME':
      useGame.setState({ me: m.playerId });
      break;
    case 'STATE_SNAPSHOT': {
      const prev = useGame.getState();
      useGame.setState({ room: m.room, seats: m.room.seats, pace: m.room.config.pace });
      apply(m.view, m.events, m.timer, m.elapsedMs);
      if (guest && !prev.room) ui().set({ roomTheme: m.room.config.theme });
      const target = m.room.status === 'lobby' ? 'lobby' : 'game';
      if (target === 'lobby' && prev.celebration) useGame.setState({ celebration: null });
      if (ui().screen !== target) ui().go(target);
      break;
    }
    case 'ACTION_REJECTED':
      useGame.setState({ pending: null });
      rejected(m.error);
      break;
    case 'REACTION':
      showReaction(m.seat, m.reaction);
      break;
    case 'NOTICE': {
      const s = { PLAYER_JOINED: 'join', PLAYER_LEFT: 'leave', PLAYER_DISCONNECTED: 'lost', PLAYER_RECONNECTED: 'returned', AI_TOOK_OVER: 'leave', TEAMS_CHANGED: 'navigate' } as const;
      sound(s[m.notice]);
      ui().toast(`n_${m.notice}`, { name: m.name }, m.notice === 'PLAYER_DISCONNECTED' ? 'warn' : 'info');
      break;
    }
  }
}

function rejected(error: ActionError): void {
  sound('deny');
  const v = useGame.getState().view;
  const lead = v && leadSuit(v.trick);
  if (error === 'mustFollowSuit' && lead) return ui().toast('mustFollow', { suit: tNow(lead) }, 'warn');
  const key = {
    notYourTurn: 'notYourTurn', stale: 'staleMove', duplicate: 'staleMove', cooldown: 'slowDown', notAllowed: 'notAllowed', seatTaken: 'seatTaken',
    notHakem: 'notAllowed', wrongPhase: 'notYet', notYourCard: 'notYet', mustFollowSuit: 'notYet', badSuit: 'notYet', invalid: 'notYet',
  } as const;
  ui().toast(key[error], undefined, 'warn');
}

export async function createRoom(config: RoomConfig, layout: { together: boolean; aiSeatFor3: Seat }): Promise<void> {
  leaveRooms();
  reset();
  useGame.setState({ mode: 'host', hosting: 'opening', hostError: null });
  let mine: RoomHost;
  try {
    mine = await RoomHost.create({
      network, think, config, ...layout, ...profile(), onMessage: onHostMessage,
      onSignal: (signal) => {
        useGame.setState({ signal });
        if (!signal) ui().toast('signalLost', undefined, 'warn');
      },
    });
  } catch (e) {
    if (useGame.getState().hosting === 'opening') useGame.setState({ hosting: 'idle', mode: null, hostError: e instanceof NetError ? e.kind : 'network' });
    return;
  }
  // The player may have backed out while the room was being registered.
  if (useGame.getState().hosting !== 'opening') return mine.close();
  host = mine;
  useGame.setState({ hosting: 'open' });
  sound('join');
  void keepAwake(true);
}

export function openRoom(code: string): void {
  leaveRooms();
  reset();
  useGame.setState({ mode: 'guest', net: { step: 'connecting' } });
  const mine = new RoomGuest({
    network, code, tokens: sessionTokens, onMessage: onHostMessage,
    onStatus: (s: GuestStatus) => {
      if (guest !== mine) return;
      const before = useGame.getState().net?.step;
      useGame.setState({ net: s });
      if (s.step === 'reconnecting' && before !== 'reconnecting') sound('lost');
      if (s.step === 'joined') void keepAwake(true);
      if (s.step === 'failed') void keepAwake(false);
    },
  });
  guest = mine;
  void mine.connect();
}

export const sitDown = (): void => {
  const { name, avatar } = profile();
  guest?.join(name, avatar);
};

function leaveRooms(): void {
  host?.close();
  host = null;
  guest?.leave();
  guest = null;
}

/** Leaves whatever is running and returns to the menu. Solo games stay saved. */
export function leave(): void {
  if (driver && useGame.getState().mode === 'solo') saveSolo();
  leaveRooms();
  reset();
  void keepAwake(false);
  if (location.search.includes('room=')) window.history.replaceState(null, '', location.pathname);
  ui().set({ code: '', roomTheme: null });
  ui().go('menu');
}

function send(action: GuestAction): void {
  if (host) host.perform(action);
  else guest?.send(action);
}

export const room = {
  ready: (on: boolean) => send({ type: on ? 'PLAYER_READY' : 'PLAYER_UNREADY' }),
  takeSeat: (seat: Seat) => send({ type: 'CHANGE_SEAT', seat }),
  askSwap: (seat: Seat) => send({ type: 'REQUEST_SWAP', seat }),
  answerSwap: (accept: boolean) => send({ type: 'ANSWER_SWAP', accept }),
  syncProfile: () => send({ type: 'CHANGE_AVATAR', ...profile() }),
  rematch: () => (host ? host.rematch() : send({ type: 'REQUEST_REMATCH' })),
  start: () => host?.start() ?? false,
  canStart: () => host?.canStart() ?? false,
  swap: (a: Seat, b: Seat) => host?.swapSeats(a, b),
  shuffleTeams: () => host?.shuffleTeams(),
  kick: (id: string) => host?.kick(id),
  configure: (p: Partial<Omit<RoomConfig, 'humans'>>) => host?.setConfig(p),
  setHumans: (n: HumanCount) => host?.setHumans(n) ?? false,
  toLobby: () => host?.toLobby(),
  /** Reshuffles teams and starts again without a detour through the lobby. */
  shuffleRematch: () => {
    host?.shuffleTeams();
    host?.rematch();
  },
};

// ---- moves -----------------------------------------------------------------

/** Explains why a card cannot be played, or returns null when it can. */
export function whyNot(card: Card): ActionError | null {
  const { view: v, pending, paused } = useGame.getState();
  if (!v || paused || v.phase !== 'playing') return 'wrongPhase';
  if (v.turn !== v.you) return 'notYourTurn';
  if (pending) return 'duplicate';
  return legalCards(v.hand, v.trick).includes(card) ? null : 'mustFollowSuit';
}

export function playCard(card: Card): boolean {
  const reason = whyNot(card);
  if (reason === 'duplicate') return false;
  if (reason) {
    rejected(reason);
    return false;
  }
  useGame.setState({ pending: card, selected: null, hovered: null });
  if (driver) driver.play(0, card);
  else send({ type: 'PLAY_CARD', card });
  return true;
}

export function callTrump(suit: Suit): void {
  const { view: v, pending } = useGame.getState();
  if (!v || pending || v.phase !== 'chooseTrump' || v.hakem !== v.you) return;
  useGame.setState({ pending: 'trump' });
  if (driver) driver.callTrump(0, suit);
  else send({ type: 'SELECT_TRUMP', suit });
}

let lastReaction = 0;
export function react(id: ReactionId): void {
  const now = Date.now();
  if (now - lastReaction < 1600) return ui().toast('slowDown');
  lastReaction = now;
  if (useGame.getState().mode === 'solo') showReaction(0, id);
  else send({ type: 'SEND_REACTION', reaction: id });
}

export async function askHint(): Promise<void> {
  const v = useGame.getState().view;
  if (!v || v.turn !== v.you || (v.phase !== 'playing' && v.phase !== 'chooseTrump')) return;
  const a = await think({ kind: v.phase === 'playing' ? 'card' : 'trump', view: v, difficulty: 'expert' });
  if (useGame.getState().view?.rev !== v.rev) return;
  useGame.setState({
    hint: a.kind === 'card' ? { card: a.card, suit: null, reason: explain(v, a.card) } : { card: null, suit: a.suit, reason: 'hintTrump' },
    ...(a.kind === 'card' ? { selected: a.card } : { trumpPick: a.suit }),
  });
}

// ---- browser events ----------------------------------------------------------

export function installLifecycle(): void {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (driver) saveSolo();
      return;
    }
    guest?.wake();
    host?.wake();
    if (useGame.getState().mode) {
      wakeLock = null;
      void keepAwake(true);
      useGame.setState((s) => ({ resetKey: s.resetKey + 1 }));
    }
  });
  addEventListener('online', () => {
    ui().set({ online: true });
    guest?.wake();
    host?.wake();
  });
  addEventListener('offline', () => {
    ui().set({ online: false });
    ui().toast('offlineSolo', undefined, 'warn');
  });
  addEventListener('beforeunload', (e) => {
    if (host && useGame.getState().seats.some((s) => s.kind === 'human' && !s.host)) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  addEventListener('pagehide', (e) => {
    if (e.persisted) return;
    host?.close();
    guest?.dispose();
  });
}

