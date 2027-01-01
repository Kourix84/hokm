import { sound } from '@/audio/engine';
import { explain, explainDraft } from '@/ai';
import { think } from '@/ai/client';
import {
  cryptoRng, discardCount, legalCards, leadSuit, reviveState, seatsOf, shuffle, viewFor,
  type Card, type Difficulty, type GameEvent, type GameState, type HouseRules, type PlayerView, type Players, type Seat, type Suit, type Target,
} from '@/game';
import { tNow } from '@/i18n';
import { sessionTokens } from '@/multiplayer/guest';
import { reviveSave, type HostSave } from '@/multiplayer/host';
import { network } from '@/multiplayer/network';
import { cleanName, type ActionError, type GuestAction, type HostMessage, type HumanCount, type RoomConfig } from '@/multiplayer/protocol';
import { RoomSession } from '@/multiplayer/session';
import { NetError } from '@/multiplayer/transport';
import { EMPTY_GAME, useGame } from '@/stores/gameStore';
import { useProfile } from '@/stores/profileStore';
import { useSettings } from '@/stores/settingsStore';
import { safeStorage } from '@/stores/storage';
import { useUi } from '@/stores/uiStore';
import { dailyNumber, dealDaily, finishDaily, loadDaily, resultOf, saveDaily } from './daily';
import { MatchDriver } from './driver';
import { playEvents, resetEffects, showReaction, showThrow } from './effects';
import { AI_PLAYERS, aiBanter, aiSeat, aiThrowBack, type ReactionId, type SeatInfo, type ThrowId } from './players';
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
let session: RoomSession | null = null;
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
    const state = reviveState(s.state);
    const seatsOk = !!state && Array.isArray(s.seats) && s.seats.length === state.players && s.seats.every((x) => typeof x.name === 'string');
    const okay = s.v === 1 && seatsOk && state.phase !== 'matchEnd' && ['easy', 'medium', 'hard', 'expert'].includes(s.difficulty);
    if (okay) return { ...s, state };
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
  const g = useGame.getState();
  if (g.daily) {
    if (driver.state.phase !== 'matchEnd') saveDaily(g.daily, { state: driver.state, seats: g.seats, elapsedMs: elapsedNow() });
    return;
  }
  if (driver.state.phase === 'matchEnd') return clearSolo();
  const save: SoloSave = { v: 1, state: driver.state, seats: g.seats, difficulty: soloDifficulty, pace: g.pace, elapsedMs: elapsedNow() };
  safeStorage.setItem(SAVE_KEY, JSON.stringify(save));
}
let soloDifficulty: Difficulty = 'medium';

interface SoloOptions {
  difficulty: Difficulty;
  target: Target;
  pace: Pace;
  players?: Players;
  rules?: HouseRules;
  resume?: GameState;
  elapsedMs?: number;
  daily?: number;
}

function runSolo(seats: SeatInfo[], o: SoloOptions): void {
  leaveRooms();
  reset();
  soloDifficulty = o.difficulty;
  soloElapsed = o.elapsedMs ?? 0;
  soloStarted = Date.now();
  useGame.setState({ mode: 'solo', seats, pace: o.pace, daily: o.daily ?? null });
  const publish = (events: GameEvent[]) => {
    if (!driver) return;
    if (o.daily && events.some((e) => e.type === 'MATCH_COMPLETED')) finishDaily(o.daily, resultOf(viewFor(driver.state, 0)));
    apply(viewFor(driver.state, 0), events, null, elapsedNow());
    saveSolo();
    const b = aiBanter(events, seats, Math.random);
    if (b) setTimeout(() => useGame.getState().mode === 'solo' && showReaction(b.seat, b.id), 700);
  };
  driver = new MatchDriver({
    target: o.target, difficulty: o.difficulty, pace: o.pace, turnSeconds: 0, think, rng: cryptoRng,
    isAuto: (s) => s !== 0, onUpdate: publish,
    ...(o.players ? { players: o.players } : {}), ...(o.rules ? { rules: o.rules } : {}), ...(o.resume ? { resume: o.resume } : {}),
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
    ...(moved ? { pending: null, hint: null, trumpPick: null, trumpHover: null, picked: [] } : {}),
    // A lifted card stays lifted while others play, and drops once it has left the hand.
    ...(prev.selected && !view?.hand.includes(prev.selected) ? { selected: null } : {}),
    ...(prev.hovered && !view?.hand.includes(prev.hovered) ? { hovered: null } : {}),
    ...(events.some((e) => e.type === 'GAME_STARTED') ? { celebration: null, unlocked: [] } : {}),
  });
  if (view) playEvents(events, view);
}

/** Seats for us and as many computer players as the table needs. */
export function startSolo(o: { difficulty: Difficulty; target: Target; pace: Pace; players: Players; rules: HouseRules }): void {
  const ids = shuffle(AI_PLAYERS.map((_, i) => i), cryptoRng);
  const me: SeatInfo = { seat: 0, kind: 'human', playerId: 'me', ...profile(), ready: true, host: false, link: 'online' };
  runSolo([me, ...seatsOf(o.players).slice(1).map((s) => aiSeat(s, ids[s - 1]!))], o);
}

/** Today's hand: begins it, continues it, or shows how it went. */
export function playDaily(): void {
  const no = dailyNumber();
  const day = loadDaily(no);
  if (day.result) return ui().go('daily');
  const fresh = dealDaily(no);
  const me: SeatInfo = { seat: 0, kind: 'human', playerId: 'me', ...profile(), ready: true, host: false, link: 'online' };
  runSolo([me, ...(day.run ? day.run.seats.slice(1) : fresh.seats)], {
    daily: no, difficulty: 'hard', target: 1, pace: useSettings.getState().pace, resume: day.run?.state ?? fresh.state, elapsedMs: day.run?.elapsedMs ?? 0,
  });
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
  if (g.mode !== 'solo' || g.daily || !g.view) return;
  runSolo(g.seats, { difficulty: soloDifficulty, target: g.view.target, pace: g.pace, players: g.view.players, rules: g.view.rules });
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
  // Everybody plays the daily hand against the same opponents.
  if (useGame.getState().daily) delete p.difficulty;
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
      const runs = (r: typeof m.room | null) => r?.seats.find((s) => s.host) ?? null;
      const now = runs(m.room);
      if (now && prev.room && runs(prev.room)?.playerId !== now.playerId && now.playerId !== prev.me) ui().toast('nowHost', { name: now.name });
      useGame.setState({ room: m.room, seats: m.room.seats, pace: m.room.config.pace });
      apply(m.view, m.events, m.timer, m.elapsedMs);
      if (prev.mode === 'guest' && !prev.room) ui().set({ roomTheme: m.room.config.theme });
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
    case 'THROWN':
      showThrow(m.from, m.to, m.item);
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
    notHakem: 'notAllowed', wrongPhase: 'notYet', notYourCard: 'notYet', mustFollowSuit: 'notYet', badSuit: 'notYet', badDiscard: 'notYet', invalid: 'notYet',
  } as const;
  ui().toast(key[error], undefined, 'warn');
}

/** The room we run, kept in this browser so that closing the page does not end it. */
const ROOM_KEY = 'hokm:room';
const BEAT_KEY = 'hokm:room:at';
/** Marks the tab that runs the room: reloading that tab brings the room straight back. */
const TAB_KEY = 'hokm:room:tab';
const ROOM_LIFE = 6 * 3_600_000;

const tabMark = (code?: string | null): string | null => {
  try {
    if (code) sessionStorage.setItem(TAB_KEY, code);
    else if (code === null) sessionStorage.removeItem(TAB_KEY);
    return sessionStorage.getItem(TAB_KEY);
  } catch {
    return null;
  }
};

function keepRoom(s: HostSave | null): void {
  tabMark(s?.code ?? null);
  if (s) safeStorage.setItem(ROOM_KEY, JSON.stringify(s));
  else [ROOM_KEY, BEAT_KEY].forEach((k) => safeStorage.removeItem(k));
}

/** A room of ours that was running not long ago. */
export function loadRoom(): HostSave | null {
  const raw = safeStorage.getItem(ROOM_KEY);
  if (!raw) return null;
  try {
    const s = reviveSave(JSON.parse(raw));
    if (s) {
      const at = Math.max(s.at, Number(safeStorage.getItem(BEAT_KEY)) || 0);
      if (Date.now() - at < ROOM_LIFE) return { ...s, at };
    }
  } catch {
    /* unreadable: forget it */
  }
  keepRoom(null);
  return null;
}

const showCode = (code: string | null) => window.history.replaceState(window.history.state, '', code ? `${location.pathname}?room=${code}` : location.pathname);

function newSession(): RoomSession {
  leaveRooms();
  reset();
  const mine: RoomSession = new RoomSession({
    network, think, tokens: sessionTokens,
    onMessage: (m) => session === mine && onHostMessage(m),
    onStatus: (s) => {
      if (session !== mine) return;
      const g = useGame.getState();
      if (s.step === 'failed' && g.hosting === 'reopening') {
        // The room stays saved, so the menu offers to try again.
        session = null;
        mine.suspend();
        reset();
        ui().go('menu');
        return ui().toast('reopenFailed', undefined, 'warn');
      }
      useGame.setState({ net: s });
      if (s.step === 'reconnecting' && g.net?.step !== 'reconnecting') sound('lost');
      if (s.step === 'joined') void keepAwake(true);
      if (s.step === 'failed') void keepAwake(false);
    },
    onRole: (role, me) => {
      if (session !== mine) return;
      const was = useGame.getState();
      if (role === 'host') {
        useGame.setState({ mode: 'host', hosting: 'open', me, net: null, signal: true });
        showCode(null);
        if (was.mode === 'guest') ui().toast('youHost', undefined, 'gold');
        sound(was.mode === 'guest' ? 'crown' : 'join');
        void keepAwake(true);
      } else {
        useGame.setState({ mode: 'guest', hosting: 'idle', me });
        const code = mine.guest?.code;
        if (code) {
          ui().set({ code });
          showCode(code);
        }
      }
    },
    onReopening: (on) => session === mine && on && useGame.setState({ mode: 'host', hosting: 'reopening' }),
    onSignal: (signal) => {
      if (session !== mine) return;
      useGame.setState({ signal });
      if (!signal) ui().toast('signalLost', undefined, 'warn');
    },
    onSave: (s) => session === mine && keepRoom(s),
    onBeat: () => session === mine && safeStorage.setItem(BEAT_KEY, String(Date.now())),
  });
  session = mine;
  return mine;
}

export async function createRoom(config: RoomConfig, layout: { together: boolean; aiSeatFor3: Seat }): Promise<void> {
  const mine = newSession();
  useGame.setState({ mode: 'host', hosting: 'opening', hostError: null });
  try {
    await mine.create(config, { ...layout, ...profile() });
  } catch (e) {
    if (session !== mine) return;
    session = null;
    useGame.setState({ hosting: 'idle', mode: null, hostError: e instanceof NetError ? e.kind : 'network' });
  }
}

export function openRoom(code: string): void {
  const mine = newSession();
  useGame.setState({ mode: 'guest', net: { step: 'connecting' } });
  void mine.join(code);
}

/** Opens our own room again under the same code, or joins it if a friend runs it by now. */
export function reopenRoom(): boolean {
  const save = loadRoom();
  if (!save) return false;
  const mine = newSession();
  useGame.setState({ mode: 'host', hosting: 'reopening' });
  void mine.reopen(save);
  return true;
}

/** After a reload of the page that ran a room. */
export function reopenAfterReload(invited: string | null): boolean {
  const code = tabMark();
  return !!code && (!invited || invited === code) && loadRoom()?.code === code && reopenRoom();
}

export const sitDown = (): void => {
  const { name, avatar } = profile();
  session?.guest?.join(name, avatar);
};

function leaveRooms(passOn = false): void {
  // Still set while it says goodbye, so that it can clear what was saved.
  session?.leave(passOn);
  session = null;
}

/** Leaves whatever is running and returns to the menu. Solo games stay saved. */
export function leave(): void {
  exit(false);
}
/** The host goes, the room stays: the friend who is first in line runs it from now on. */
export function leaveToFriends(): void {
  exit(true);
}

function exit(passOn: boolean): void {
  if (driver && useGame.getState().mode === 'solo') saveSolo();
  leaveRooms(passOn);
  reset();
  void keepAwake(false);
  if (location.search.includes('room=')) window.history.replaceState(null, '', location.pathname);
  ui().set({ code: '', roomTheme: null });
  ui().go('menu');
}

function send(action: GuestAction): void {
  session?.send(action);
}

export const room = {
  ready: (on: boolean) => send({ type: on ? 'PLAYER_READY' : 'PLAYER_UNREADY' }),
  takeSeat: (seat: Seat) => send({ type: 'CHANGE_SEAT', seat }),
  askSwap: (seat: Seat) => send({ type: 'REQUEST_SWAP', seat }),
  answerSwap: (accept: boolean) => send({ type: 'ANSWER_SWAP', accept }),
  syncProfile: () => send({ type: 'CHANGE_AVATAR', ...profile() }),
  rematch: () => (session?.host ? session.host.rematch() : send({ type: 'REQUEST_REMATCH' })),
  start: () => session?.host?.start() ?? false,
  swap: (a: Seat, b: Seat) => session?.host?.swapSeats(a, b),
  shuffleTeams: () => session?.host?.shuffleTeams(),
  kick: (id: string) => session?.host?.kick(id),
  configure: (p: Partial<Omit<RoomConfig, 'humans' | 'players'>>) => session?.host?.setConfig(p),
  setTable: (players: Players, humans: HumanCount) => session?.host?.setTable(players, humans) ?? false,
  toLobby: () => session?.host?.toLobby(),
  /** Carry on without a host who has disappeared. */
  takeOver: () => void session?.takeOver(),
  /** Whether a friend could run the room if we left now. */
  hasFriends: () => session?.host?.linked() ?? false,
  /** Reshuffles teams and starts again without a detour through the lobby. */
  shuffleRematch: () => {
    session?.host?.shuffleTeams();
    session?.host?.rematch();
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

/** Cards the player on turn has to throw away now (two players). */
export const mustDiscard = (v: PlayerView): number => (v.phase === 'discard' && v.turn === v.you ? discardCount(v, v.you) : 0);

export function pickDiscard(card: Card): void {
  const { view: v, picked, pending } = useGame.getState();
  const n = v ? mustDiscard(v) : 0;
  if (!n || pending) return;
  sound('select');
  // One more than allowed replaces the card marked first.
  useGame.setState({ picked: picked.includes(card) ? picked.filter((c) => c !== card) : [...picked, card].slice(-n), hint: null });
}

export function throwAway(): void {
  const { view: v, picked, pending } = useGame.getState();
  if (!v || pending || !mustDiscard(v) || picked.length !== mustDiscard(v)) return;
  useGame.setState({ pending: 'discard' });
  if (driver) driver.discard(0, picked);
  else send({ type: 'DISCARD', cards: picked });
}

/** Two players: keep the card from the stock, or pass it and take the next one unseen. */
export function decideDraft(keep: boolean): void {
  const { view: v, pending } = useGame.getState();
  if (!v || pending || v.phase !== 'draft' || v.turn !== v.you) return;
  useGame.setState({ pending: 'draft' });
  if (driver) driver.draft(0, keep);
  else send({ type: 'DRAFT', keep });
}

let lastReaction = 0;
const tooSoon = (): boolean => {
  const now = Date.now();
  if (now - lastReaction < 1600) {
    ui().toast('slowDown');
    return true;
  }
  lastReaction = now;
  return false;
};

/** Sends a tomato, a slipper, a glass of tea or a flower to somebody's seat. */
export function throwAt(item: ThrowId, to: Seat): void {
  if (tooSoon()) return;
  if (useGame.getState().mode !== 'solo') return send({ type: 'THROW', item, to });
  showThrow(0, to, item);
  const back = aiThrowBack(item, Math.random);
  const { resetKey } = useGame.getState();
  if (back) setTimeout(() => useGame.getState().mode === 'solo' && useGame.getState().resetKey === resetKey && showThrow(to, 0, back), 1900);
}

export function react(id: ReactionId): void {
  if (tooSoon()) return;
  if (useGame.getState().mode === 'solo') showReaction(0, id);
  else send({ type: 'SEND_REACTION', reaction: id });
}

const HINT_FOR = { playing: 'card', chooseTrump: 'trump', discard: 'discard', draft: 'draft' } as const;
export const canHint = (v: PlayerView): boolean => v.turn === v.you && v.phase in HINT_FOR;

export async function askHint(): Promise<void> {
  const v = useGame.getState().view;
  if (!v || !canHint(v)) return;
  const a = await think({ kind: HINT_FOR[v.phase as keyof typeof HINT_FOR], view: v, difficulty: 'expert' });
  if (useGame.getState().view?.rev !== v.rev) return;
  const none = { card: null, suit: null };
  switch (a.kind) {
    case 'card':
      return useGame.setState({ hint: { card: a.card, suit: null, reason: explain(v, a.card) }, selected: a.card });
    case 'trump':
      return useGame.setState({ hint: { card: null, suit: a.suit, reason: 'hintTrump' }, trumpPick: a.suit });
    case 'discard':
      return useGame.setState({ hint: { ...none, reason: 'throwLow' }, picked: a.cards });
    case 'draft':
      return useGame.setState({ hint: { ...none, keep: a.keep, reason: explainDraft(v, a.keep) } });
  }
}

// ---- browser events ----------------------------------------------------------

export function installLifecycle(): void {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (driver) saveSolo();
      return;
    }
    session?.wake();
    if (useGame.getState().mode) {
      wakeLock = null;
      void keepAwake(true);
      useGame.setState((s) => ({ resetKey: s.resetKey + 1 }));
    }
  });
  addEventListener('online', () => {
    ui().set({ online: true });
    session?.wake();
  });
  addEventListener('offline', () => {
    ui().set({ online: false });
    ui().toast('offlineSolo', undefined, 'warn');
  });
  addEventListener('pagehide', (e) => {
    if (e.persisted) return;
    if (driver) saveSolo();
    // Perhaps only a reload. A room is not closed: we reopen it, or a friend carries on.
    session?.suspend();
  });
}
