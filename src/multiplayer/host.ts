import type { Thinker } from '@/ai/client';
import {
  SEATS, cryptoRng, isRules, rebuildMatch, reviveState, shuffle, teamOf, viewFor, type GameEvent, type GameState, type PerTeam, type PlayerView, type Players, type Rng, type RuleError, type Seat,
} from '@/game';
import { MatchDriver } from '@/session/driver';
import { AI_PLAYERS, aiBanter, aiSeat, aiThrowBack, isAvatar, type AvatarId, type ReactionId, type SeatInfo, type ThrowId } from '@/session/players';
import {
  PROTOCOL_VERSION, cleanName, isRoomCode, makeRoomCode, parseEnvelope, proofOf, randomId,
  type ActionError, type Envelope, type GuestAction, type HostMessage, type HumanCount, type Notice, type RoomConfig, type RoomSnapshot, type Slot, type Succession,
} from './protocol';
import { NetError, type HostTransport, type Link, type Network } from './transport';

export const RECONNECT_GRACE = 30_000;
/** Before the game starts nobody is kept waiting, so an empty chair is held longer. */
export const LOBBY_GRACE = 120_000;
/** Timers stopping for longer than this means our own tab or phone was asleep. */
const NAP = 7000;
const SILENCE_LIMIT = 14_000;
const REACTION_COOLDOWN = 1500;
const MAX_LINKS = 12;

interface Player {
  id: string;
  /** Secret that proves ownership of this seat after a dropped connection. Unknown in a room we took over, until they return. */
  token: string | null;
  /** Hash of that secret, shared with the table so the next host can check it. */
  proof: string;
  name: string;
  avatar: AvatarId;
  ready: boolean;
  isHost: boolean;
  link: Link | null;
  /** When the connection was lost, or 0 while it is healthy. */
  lostAt: number;
  takenOver: boolean;
  left: boolean;
  wantsRematch: boolean;
  lastReaction: number;
  recentActions: string[];
}

interface Conn {
  link: Link;
  playerId: string | null;
  heard: number;
  windowStart: number;
  count: number;
}

/** A whole room on paper: kept in the host's browser, and handed to the next host. */
export interface HostSave {
  v: 1;
  code: string;
  /** When the room was last known to be running here. */
  at: number;
  epoch: number;
  me: string;
  status: RoomSnapshot['status'];
  config: RoomConfig;
  players: { id: string; token: string | null; proof: string; name: string; avatar: AvatarId; away: boolean }[];
  slots: Slot[];
  teamWins: PerTeam;
  wins: Succession['wins'];
  state: GameState | null;
  elapsedMs: number;
}

/** Checks a saved or received room. Returns null unless everything in it fits together. */
export function reviveSave(x: unknown): HostSave | null {
  try {
    const s = x as HostSave;
    if (s.v !== 1 || !isRoomCode(s.code) || !Number.isFinite(s.at) || !Number.isFinite(s.epoch) || !['lobby', 'match', 'results'].includes(s.status)) return null;
    const { players } = s.config;
    if (!isRules(s.config.rules) || ![2, 3, 4].includes(players) || s.slots.length !== players) return null;
    if (!s.players.every((p) => typeof p.id === 'string' && typeof p.proof === 'string' && cleanName(p.name) === p.name && isAvatar(p.avatar))) return null;
    const ids = s.players.map((p) => p.id);
    if (!ids.includes(s.me) || !s.slots.every((t) => (t.kind === 'ai' ? t.persona in AI_PLAYERS : t.player === null || ids.includes(t.player)))) return null;
    if (!s.slots.some((t) => t.kind === 'human' && t.player === s.me)) return null;
    const state = s.state && reviveState(s.state);
    if (s.status !== 'lobby' && (!state || state.players !== players)) return null;
    return { ...s, state };
  } catch {
    return null;
  }
}

/** Puts a room back together from what one guest has seen of it. */
export function inherit(plan: Succession, room: RoomSnapshot, view: PlayerView | null, elapsedMs: number, me: string, token: string | null): HostSave {
  const online = new Set(plan.order);
  return {
    v: 1, code: room.code, at: Date.now(), epoch: plan.epoch + 1, me, status: room.status, config: room.config, slots: plan.slots, teamWins: room.session.teamWins, wins: plan.wins, elapsedMs,
    players: plan.players.map((p) => ({ ...p, token: p.id === me ? token : null, away: !online.has(p.id) })),
    state: view && room.status !== 'lobby' ? rebuildMatch(view) : null,
  };
}

export interface RunOptions {
  network: Network;
  think: Thinker;
  rng?: Rng;
  /** Receives exactly what a guest would receive for the host's own seat. */
  onMessage: (m: HostMessage) => void;
  onSignal?: (online: boolean) => void;
  /** Called after every change with everything needed to reopen the room. */
  onSave?: (s: HostSave) => void;
  /** Regular sign of life between changes. */
  onBeat?: () => void;
  /** Our own page stood still for this long and is running again. */
  onNap?: (ms: number) => void;
}

export interface HostOptions extends RunOptions {
  config: RoomConfig;
  /** Seat order for the first layout, chosen on the create screen. */
  together: boolean;
  /** With three humans: the seat (1, 2 or 3) that the computer takes. */
  aiSeatFor3?: Seat;
  name: string;
  avatar: AvatarId;
}

/** The room creator's browser: referee, dealer and message hub for one private room. */
export class RoomHost {
  readonly sid = randomId(8);
  readonly me: string;
  code = '';
  epoch = 1;
  private players = new Map<string, Player>();
  private conns = new Map<Link, Conn>();
  private slots: Slot[];
  private config: RoomConfig;
  private status: RoomSnapshot['status'] = 'lobby';
  private swapReq: RoomSnapshot['swap'] = null;
  private teamWins: PerTeam = [0, 0, 0];
  private history = new Map<string, { name: string; wins: number; matches: number }>();
  private transport: HostTransport | null = null;
  private driver: MatchDriver | null = null;
  private startedAt = 0;
  private elapsed = 0;
  private beat: ReturnType<typeof setInterval> | null = null;
  private closed = false;
  private rng: Rng;

  private constructor(private opts: RunOptions, from: HostOptions | HostSave) {
    this.rng = opts.rng ?? cryptoRng;
    this.config = { ...from.config };
    if ('slots' in from) {
      this.me = from.me;
      this.code = from.code;
      this.epoch = from.epoch;
      this.status = from.status;
      this.slots = from.slots.map((s) => ({ ...s }));
      this.teamWins = from.teamWins;
      this.elapsed = from.elapsedMs;
      for (const w of from.wins) this.history.set(w.key, { name: w.name, wins: w.wins, matches: w.matches });
      for (const p of from.players) {
        const mine = p.id === from.me;
        const back = this.newPlayer(p.id, p.name, p.avatar, mine, p.token, p.proof);
        if (!mine) back.lostAt = Date.now();
        // Whoever was gone before stays with the computer, so the game does not wait for them again.
        back.takenOver = !mine && p.away && from.status === 'match';
        this.players.set(p.id, back);
      }
      return;
    }
    this.me = randomId(6);
    this.players.set(this.me, this.newPlayer(this.me, from.name, from.avatar, true));
    const order = shuffle(AI_PLAYERS.map((_, i) => i), this.rng);
    const ai = (): Slot => ({ kind: 'ai', persona: order.pop()! });
    const open = (): Slot => ({ kind: 'human', player: null });
    const mine: Slot = { kind: 'human', player: this.me };
    if (this.config.players !== 4) this.slots = [mine, ...Array.from({ length: this.config.players - 1 }, (_, i) => (i + 1 < this.config.humans ? open() : ai()))];
    else if (this.config.humans === 4) this.slots = [mine, open(), open(), open()];
    else if (this.config.humans === 3) {
      const a = from.aiSeatFor3 || 2;
      this.slots = [mine, ...([1, 2, 3] as const).map((s) => (s === a ? ai() : open()))];
    } else this.slots = from.together ? [mine, ai(), open(), ai()] : [mine, open(), ai(), ai()];
  }

  /** Registers a room, trying new codes until one is free. */
  static async create(opts: HostOptions): Promise<RoomHost> {
    const room = new RoomHost(opts, opts);
    for (let attempt = 0; ; attempt++) {
      const code = makeRoomCode();
      try {
        room.transport = await opts.network.host(code);
        room.code = code;
        break;
      } catch (e) {
        if (!(e instanceof NetError) || e.kind !== 'codeTaken' || attempt >= 5) throw e;
      }
    }
    room.open();
    return room;
  }

  /** Opens a known room again under its old code. Fails with 'codeTaken' while somebody else runs it. */
  static async restore(opts: RunOptions, save: HostSave): Promise<RoomHost> {
    const transport = await opts.network.host(save.code);
    const room = new RoomHost(opts, save);
    room.transport = transport;
    if (save.state) room.drive(save.state);
    room.startedAt = Date.now() - save.elapsedMs;
    room.open();
    return room;
  }

  private open(): void {
    const t = this.transport!;
    t.onLink = (l) => this.accept(l);
    t.onSignal = (on) => this.opts.onSignal?.(on);
    this.beatAt = Date.now();
    this.beat = setInterval(() => this.heartbeat(), 2000);
    this.broadcast();
  }

  // ---- connections -------------------------------------------------------

  private newPlayer(id: string, name: string, avatar: AvatarId, isHost: boolean, token: string | null = randomId(24), proof = ''): Player {
    const p: Player = {
      id, name, avatar, isHost, token, proof, ready: isHost, link: null, lostAt: 0,
      takenOver: false, left: false, wantsRematch: false, lastReaction: 0, recentActions: [],
    };
    this.prove(p);
    return p;
  }

  private prove(p: Player): void {
    if (p.proof || !p.token) return;
    void proofOf(p.token).then((h) => {
      p.proof = h;
      if (!this.closed && this.transport) {
        this.tellSuccession();
        this.opts.onSave?.(this.save());
      }
    });
  }

  private accept(link: Link): void {
    if (this.closed || this.conns.size >= MAX_LINKS) return link.close();
    const conn: Conn = { link, playerId: null, heard: Date.now(), windowStart: 0, count: 0 };
    this.conns.set(link, conn);
    link.onMessage = (m) => this.receive(conn, m);
    link.onClose = () => this.dropped(conn);
  }

  private receive(conn: Conn, raw: unknown): void {
    if (this.closed) return;
    const now = Date.now();
    conn.heard = now;
    if (now - conn.windowStart > 1000) {
      conn.windowStart = now;
      conn.count = 0;
    }
    if (++conn.count > 40) return;
    const env = parseEnvelope(raw);
    if (!env) {
      // An incompatible client may not even parse: tell it why.
      const v = (raw as { v?: unknown } | null)?.v;
      if (!conn.playerId) conn.link.send({ type: 'JOIN_REFUSED', reason: v !== PROTOCOL_VERSION ? 'version' : 'invalid' } satisfies HostMessage);
      return;
    }
    if (env.action.type === 'PING') return conn.link.send({ type: 'PONG' } satisfies HostMessage);
    if (env.v !== PROTOCOL_VERSION) return conn.link.send({ type: 'JOIN_REFUSED', reason: 'version' } satisfies HostMessage);

    const player = conn.playerId ? this.players.get(conn.playerId) : undefined;
    if (!player) return this.greet(conn, env.action);
    if (env.sid !== this.sid) return this.reject(player, env.id, 'stale');
    if (player.recentActions.includes(env.id)) return this.reject(player, env.id, 'duplicate');
    player.recentActions.push(env.id);
    if (player.recentActions.length > 64) player.recentActions.shift();
    const error = this.act(player, env);
    if (error) {
      this.reject(player, env.id, error);
      this.sendState(player, []);
    }
  }

  private greet(conn: Conn, a: GuestAction): void {
    const say = (m: HostMessage) => conn.link.send(m);
    if (a.type === 'HELLO') {
      const host = this.players.get(this.me)!;
      return say({
        type: 'ROOM_INFO',
        info: {
          code: this.code, hostName: host.name, hostAvatar: host.avatar, players: this.config.players, humans: this.config.humans,
          connected: this.seated().length, target: this.config.target, status: this.status,
        },
      });
    }
    if (a.type === 'RECONNECT') {
      const guests = () => [...this.players.values()].filter((x) => !x.isHost);
      const known = guests().find((x) => x.token === a.token);
      if (known) return this.seatAgain(conn, known);
      const no = () => say({ type: 'JOIN_REFUSED', reason: 'badToken' });
      // In a room we took over, a token is checked against the proof its owner left with the table.
      if (!guests().some((x) => x.token === null && x.proof)) return no();
      void proofOf(a.token).then((h) => {
        if (this.closed || !this.conns.has(conn.link) || conn.playerId) return;
        const p = h && guests().find((x) => x.token === null && x.proof === h);
        if (!p) return no();
        p.token = a.token;
        this.seatAgain(conn, p);
      });
      return;
    }
    if (a.type !== 'JOIN_ROOM') return;
    if (this.status !== 'lobby') return say({ type: 'JOIN_REFUSED', reason: 'started' });
    const free = this.slots.findIndex((s) => s.kind === 'human' && !s.player);
    if (free < 0) return say({ type: 'JOIN_REFUSED', reason: 'full' });
    const p = this.newPlayer(randomId(6), this.uniqueName(a.name), a.avatar, false);
    p.link = conn.link;
    conn.playerId = p.id;
    this.players.set(p.id, p);
    (this.slots[free] as { player: string | null }).player = p.id;
    this.welcome(p);
    this.notice('PLAYER_JOINED', p.name, p.id);
    this.broadcast();
  }

  private welcome(p: Player): void {
    this.deliver(p, { type: 'WELCOME', playerId: p.id, token: p.token!, sid: this.sid, epoch: this.epoch });
    this.deliver(p, { type: 'SUCCESSION', plan: this.succession() });
  }

  private seatAgain(conn: Conn, p: Player): void {
    const old = p.link;
    p.link = conn.link;
    conn.playerId = p.id;
    if (old && old !== conn.link) {
      this.conns.delete(old);
      old.onClose = null;
      old.close();
    }
    p.lostAt = 0;
    p.takenOver = false;
    p.left = false;
    this.welcome(p);
    // Cancels any pending computer move for this seat.
    this.driver?.refresh();
    this.notice('PLAYER_RECONNECTED', p.name, p.id);
    this.broadcast();
  }

  /** What the table needs to go on without us. */
  private succession(): Succession {
    const all = [...this.players.values()];
    return {
      epoch: this.epoch,
      order: all.filter((p) => !p.isHost && p.link && !p.left).map((p) => p.id),
      players: all.map(({ id, name, avatar, proof }) => ({ id, name, avatar, proof })),
      slots: this.slots,
      wins: [...this.history].map(([key, h]) => ({ key, ...h })),
    };
  }
  private told = '';
  private tellSuccession(): void {
    const plan = this.succession();
    const text = JSON.stringify(plan);
    if (text === this.told) return;
    this.told = text;
    for (const p of this.players.values()) if (!p.isHost) p.link?.send({ type: 'SUCCESSION', plan } satisfies HostMessage);
  }

  /** Everything needed to open this room again, here or in another browser. */
  save(): HostSave {
    return {
      v: 1, code: this.code, at: Date.now(), epoch: this.epoch, me: this.me, status: this.status, config: this.config,
      players: [...this.players.values()].map((p) => ({ id: p.id, token: p.token, proof: p.proof, name: p.name, avatar: p.avatar, away: p.takenOver || p.left })),
      slots: this.slots, teamWins: this.teamWins, wins: this.succession().wins, state: this.driver?.state ?? null, elapsedMs: this.elapsedNow(),
    };
  }

  /** Whether any friend is connected right now. */
  linked(): boolean {
    return [...this.players.values()].some((p) => !p.isHost && p.link);
  }
  hasGuests(): boolean {
    return [...this.players.values()].some((p) => !p.isHost && !p.left);
  }
  private elapsedNow(): number {
    return this.status === 'match' ? Date.now() - this.startedAt : this.elapsed;
  }

  private uniqueName(name: string, self?: string): string {
    const used = new Set([...this.players.values()].filter((p) => p.id !== self).map((p) => p.name));
    if (!used.has(name)) return name;
    for (let i = 2; ; i++) {
      const n = `${name.slice(0, 13)} ${i}`;
      if (!used.has(n)) return n;
    }
  }

  private dropped(conn: Conn): void {
    this.conns.delete(conn.link);
    const p = conn.playerId ? this.players.get(conn.playerId) : undefined;
    if (!p || p.link !== conn.link || this.closed) return;
    p.link = null;
    p.lostAt = Date.now();
    p.ready = false;
    this.notice('PLAYER_DISCONNECTED', p.name);
    this.broadcast();
  }

  private beatAt = Date.now();
  private grace(): number {
    return this.status === 'match' ? RECONNECT_GRACE : LOBBY_GRACE;
  }

  /** The host's phone woke up or the network came back. */
  wake(): void {
    this.transport?.wake?.();
    this.heartbeat();
  }

  private heartbeat(): void {
    const now = Date.now();
    const slept = now - this.beatAt;
    this.beatAt = now;
    this.opts.onBeat?.();
    if (slept > NAP) {
      // We were the ones who went quiet: nobody else may lose their seat for it.
      for (const c of this.conns.values()) c.heard = now;
      for (const p of this.players.values()) if (p.lostAt && !p.takenOver) p.lostAt = now;
      this.transport?.wake?.();
      this.opts.onNap?.(slept);
      if (this.closed) return;
    }
    for (const c of [...this.conns.values()]) {
      if (now - c.heard > SILENCE_LIMIT) {
        c.link.onClose = null;
        c.link.close();
        this.dropped(c);
      }
    }
    let changed = false;
    for (const p of [...this.players.values()]) {
      if (!p.lostAt || p.takenOver || now - p.lostAt < this.grace()) continue;
      if (this.status === 'match') {
        p.takenOver = true;
        this.driver?.refresh();
        this.notice('AI_TOOK_OVER', p.name);
      } else this.remove(p);
      changed = true;
    }
    if (changed) this.broadcast();
  }

  private remove(p: Player): void {
    this.players.delete(p.id);
    for (const s of this.slots) if (s.kind === 'human' && s.player === p.id) s.player = null;
    this.swapReq = null;
  }

  // ---- actions -----------------------------------------------------------

  /** The host's own seat goes through the same validation as everybody else's. */
  perform(action: GuestAction): ActionError | null {
    const me = this.players.get(this.me)!;
    const error = this.act(me, { v: PROTOCOL_VERSION, id: '', sid: this.sid, rev: this.driver?.state.rev ?? 0, action });
    if (error) this.opts.onMessage({ type: 'ACTION_REJECTED', id: '', error });
    return error;
  }

  private seatOf(p: Player): Seat | -1 {
    return this.slots.findIndex((s) => s.kind === 'human' && s.player === p.id) as Seat | -1;
  }

  private act(p: Player, env: Envelope): ActionError | null {
    const a = env.action;
    const seat = this.seatOf(p);
    if (seat < 0) return 'notAllowed';
    const lobby = this.status === 'lobby';
    switch (a.type) {
      case 'PLAY_CARD':
      case 'DISCARD':
      case 'DRAFT':
      case 'SELECT_TRUMP': {
        if (!this.driver || this.status !== 'match') return 'wrongPhase';
        if (env.rev !== this.driver.state.rev) return 'stale';
        const d = this.driver;
        const s = seat as Seat;
        const err: RuleError | null = a.type === 'PLAY_CARD' ? d.play(s, a.card) : a.type === 'DISCARD' ? d.discard(s, a.cards) : a.type === 'DRAFT' ? d.draft(s, a.keep) : d.callTrump(s, a.suit);
        return err;
      }
      case 'PLAYER_READY':
      case 'PLAYER_UNREADY':
        if (!lobby) return 'wrongPhase';
        p.ready = a.type === 'PLAYER_READY';
        break;
      case 'CHANGE_SEAT': {
        if (!lobby) return 'wrongPhase';
        const s = this.slots[a.seat];
        if (!s) return 'invalid';
        if (s.kind !== 'human' || s.player) return 'seatTaken';
        this.exchange(seat as Seat, a.seat);
        break;
      }
      case 'REQUEST_SWAP':
        if (!lobby) return 'wrongPhase';
        if (a.seat === seat || !this.slots[a.seat]) return 'invalid';
        this.swapReq = { from: seat as Seat, to: a.seat };
        break;
      case 'ANSWER_SWAP': {
        if (!lobby || !this.swapReq) return 'wrongPhase';
        const target = this.slots[this.swapReq.to]!;
        // The person sitting there decides; for computer or empty seats the host does.
        const decider = target.kind === 'human' && target.player ? target.player : this.me;
        const requester = this.slots[this.swapReq.from]!;
        const cancels = !a.accept && requester.kind === 'human' && requester.player === p.id;
        if (p.id !== decider && !cancels) return 'notAllowed';
        const { from, to } = this.swapReq;
        this.swapReq = null;
        if (a.accept) this.exchange(from, to);
        break;
      }
      case 'CHANGE_AVATAR':
        p.name = this.uniqueName(a.name, p.id);
        p.avatar = a.avatar;
        break;
      case 'SEND_REACTION': {
        const no = this.mayReact(p);
        if (!no) this.reaction(seat as Seat, a.reaction);
        return no;
      }
      case 'THROW': {
        if (a.to === seat || !this.slots[a.to]) return 'invalid';
        const no = this.mayReact(p);
        if (!no) this.hurl(seat as Seat, a.to, a.item);
        return no;
      }
      case 'REQUEST_REMATCH':
        if (this.status !== 'results') return 'wrongPhase';
        p.wantsRematch = true;
        if (this.humansAtTable().every((x) => x.wantsRematch)) {
          this.begin();
          return null;
        }
        break;
      case 'REQUEST_RESYNC':
        this.sendState(p, []);
        return null;
      case 'LEAVE_ROOM':
        this.leave(p);
        break;
      default:
        return 'invalid';
    }
    this.broadcast();
    return null;
  }

  private mayReact(p: Player): ActionError | null {
    if (!this.config.reactions) return 'notAllowed';
    const now = Date.now();
    if (now - p.lastReaction < REACTION_COOLDOWN) return 'cooldown';
    p.lastReaction = now;
    return null;
  }

  private hurl(from: Seat, to: Seat, item: ThrowId): void {
    this.toAll({ type: 'THROWN', from, to, item });
    if (this.slots[to]!.kind !== 'ai') return;
    const back = aiThrowBack(item, Math.random);
    if (back) setTimeout(() => !this.closed && this.toAll({ type: 'THROWN', from: to, to: from, item: back }), 1900);
  }

  private leave(p: Player): void {
    const link = p.link;
    if (link) {
      this.conns.delete(link);
      link.onClose = null;
      link.close();
    }
    p.link = null;
    if (this.status === 'match') {
      // The seat stays theirs in case they come back, but the game goes on at once.
      p.lostAt = Date.now() - RECONNECT_GRACE;
      p.takenOver = true;
      p.left = true;
      this.driver?.refresh();
    } else this.remove(p);
    this.notice('PLAYER_LEFT', p.name);
  }

  private exchange(a: Seat, b: Seat): void {
    [this.slots[a], this.slots[b]] = [this.slots[b]!, this.slots[a]!];
    this.swapReq = null;
    this.teamsChanged();
  }

  private teamsChanged(): void {
    this.teamWins = [0, 0, 0];
    this.unready();
  }

  /** Important changes need fresh consent from everybody but the host. */
  private unready(): void {
    for (const p of this.players.values()) p.ready = p.isHost;
  }

  // ---- host controls -----------------------------------------------------

  setConfig(patch: Partial<Omit<RoomConfig, 'humans' | 'players'>>): void {
    if (this.status !== 'lobby') return;
    const important = (['difficulty', 'target', 'turnSeconds', 'rules'] as const).some((k) => k in patch && JSON.stringify(patch[k]) !== JSON.stringify(this.config[k]));
    this.config = { ...this.config, ...patch };
    if (important) this.unready();
    this.broadcast();
  }

  /** Another table: how many sit there, and how many of them are people. Nobody loses a seat. */
  setTable(players: Players, humans: HumanCount): boolean {
    if (players === this.config.players) return this.setHumans(humans);
    const here = this.slots.flatMap((s) => (s.kind === 'human' && s.player ? [s.player] : []));
    if (this.status !== 'lobby' || humans > players || here.length > humans) return false;
    const personas = shuffle(AI_PLAYERS.map((_, i) => i), this.rng);
    this.slots = Array.from({ length: players }, (_, i): Slot => (i < humans ? { kind: 'human', player: here[i] ?? null } : { kind: 'ai', persona: personas[i]! }));
    this.config = { ...this.config, players, humans };
    this.swapReq = null;
    this.teamsChanged();
    this.broadcast();
    return true;
  }

  setHumans(n: HumanCount): boolean {
    if (this.status !== 'lobby' || n < this.seated().length || n > this.config.players || n === this.config.humans) return false;
    const humans = () => this.slots.filter((s) => s.kind === 'human').length;
    const used = () => new Set(this.slots.flatMap((s) => (s.kind === 'ai' ? [s.persona] : [])));
    while (humans() < n) this.slots[this.slots.findIndex((s) => s.kind === 'ai')] = { kind: 'human', player: null };
    while (humans() > n) {
      const i = this.slots.findLastIndex((s) => s.kind === 'human' && !s.player);
      const taken = used();
      const free = shuffle(AI_PLAYERS.map((_, k) => k).filter((k) => !taken.has(k)), this.rng);
      this.slots[i] = { kind: 'ai', persona: free[0]! };
    }
    this.config = { ...this.config, humans: n };
    this.teamsChanged();
    this.broadcast();
    return true;
  }

  swapSeats(a: Seat, b: Seat): void {
    if (this.status === 'match' || a === b || !this.slots[a] || !this.slots[b]) return;
    this.exchange(a, b);
    this.notice('TEAMS_CHANGED', '');
    this.broadcast();
  }

  shuffleTeams(): void {
    if (this.status === 'match') return;
    const pairs = this.slots.slice();
    // One of three partners for the first seat, chosen evenly, then random sides.
    this.slots = [pairs[0]!, ...shuffle(pairs.slice(1), this.rng)];
    this.swapReq = null;
    this.teamsChanged();
    this.notice('TEAMS_CHANGED', '');
    this.broadcast();
  }

  kick(playerId: string): void {
    const p = this.players.get(playerId);
    if (!p || p.isHost) return;
    p.link?.send({ type: 'ROOM_CLOSED', reason: 'removed' } satisfies HostMessage);
    if (this.status === 'match') {
      p.token = randomId(24);
      p.proof = '';
      this.prove(p);
    }
    this.leave(p);
    this.broadcast();
  }

  canStart(): boolean {
    return (
      this.status === 'lobby' &&
      this.slots.every((s) => s.kind === 'ai' || (s.player && this.players.get(s.player)?.ready && this.isOnline(s.player)))
    );
  }

  start(): boolean {
    if (!this.canStart()) return false;
    this.begin();
    return true;
  }

  rematch(): void {
    if (this.status === 'results') this.begin();
  }

  toLobby(): void {
    if (this.status !== 'results') return;
    this.status = 'lobby';
    this.driver?.stop();
    this.driver = null;
    for (const p of [...this.players.values()]) {
      if (!p.isHost && !p.link && (p.left || p.takenOver)) this.remove(p);
      p.wantsRematch = false;
    }
    this.unready();
    this.broadcast();
  }

  close(): void {
    if (this.closed) return;
    this.toAll({ type: 'ROOM_CLOSED', reason: 'hostLeft' });
    this.suspend();
  }

  /**
   * Leaves the room to the friend who is first in line, with the game exactly as it stands.
   * From here on they deal and referee, and the computer plays our cards.
   */
  handOver(): boolean {
    const me = this.players.get(this.me)!;
    const heir = this.succession().order.map((id) => this.players.get(id)!)[0];
    if (this.closed || !heir) return false;
    this.notice('PLAYER_LEFT', me.name, me.id);
    const save = this.save();
    const gone = this.status === 'match' ? save.players.map((p) => (p.id === me.id ? { ...p, away: true } : p)) : save.players.filter((p) => p.id !== me.id);
    const slots = this.status === 'match' ? save.slots : save.slots.map((s) => (s.kind === 'human' && s.player === me.id ? { ...s, player: null } : s));
    heir.link!.send({ type: 'HANDOVER', save: { ...save, me: heir.id, epoch: this.epoch + 1, slots, players: gone.map((p) => ({ ...p, token: null })) } satisfies HostSave } satisfies HostMessage);
    this.suspend();
    return true;
  }

  /** Stops without closing the room: friends wait, and somebody may open it again. */
  suspend(): void {
    if (this.closed) return;
    this.closed = true;
    this.driver?.stop();
    if (this.beat) clearInterval(this.beat);
    for (const c of this.conns.values()) {
      c.link.onClose = null;
      c.link.close();
    }
    this.transport?.destroy();
  }

  // ---- match -------------------------------------------------------------

  private begin(): void {
    this.driver?.stop();
    this.status = 'match';
    this.swapReq = null;
    this.startedAt = Date.now();
    for (const p of this.players.values()) p.wantsRematch = false;
    this.drive();
  }

  private drive(resume?: GameState): void {
    this.driver = new MatchDriver({
      ...(resume ? { resume } : {}),
      players: this.config.players,
      rules: this.config.rules,
      target: this.config.target,
      difficulty: this.config.difficulty,
      pace: this.config.pace,
      turnSeconds: this.config.turnSeconds,
      think: this.opts.think,
      rng: this.rng,
      isAuto: (s) => this.isAuto(s),
      onUpdate: (events) => this.onGame(events),
    });
  }

  private isAuto(seat: Seat): boolean {
    const s = this.slots[seat]!;
    if (s.kind === 'ai') return true;
    const p = s.player ? this.players.get(s.player) : undefined;
    return !p || p.takenOver;
  }

  private onGame(events: GameEvent[]): void {
    const end = events.find((e) => e.type === 'MATCH_COMPLETED');
    if (end) {
      this.status = 'results';
      this.elapsed = Date.now() - this.startedAt;
      this.teamWins[end.winner]++;
      for (const s of this.seatList()) {
        const info = this.seatInfo(s);
        const key = info.playerId ?? info.name;
        const h = this.history.get(key) ?? { name: info.name, wins: 0, matches: 0 };
        h.name = info.name;
        h.matches++;
        if (teamOf(s, this.config.players) === end.winner) h.wins++;
        this.history.set(key, h);
      }
    }
    this.broadcast(events);
    if (this.config.reactions) {
      const b = aiBanter(events, this.seatList().map((s) => this.seatInfo(s)), Math.random);
      if (b) setTimeout(() => !this.closed && this.reaction(b.seat, b.id), 700);
    }
  }

  // ---- outgoing ----------------------------------------------------------

  private seatList(): readonly Seat[] {
    return SEATS.slice(0, this.slots.length);
  }
  private seated(): Player[] {
    return this.slots.flatMap((s) => (s.kind === 'human' && s.player ? [this.players.get(s.player)!] : []));
  }
  private humansAtTable(): Player[] {
    return this.seated().filter((p) => p.isHost || p.link);
  }
  private isOnline(id: string): boolean {
    const p = this.players.get(id);
    return !!p && (p.isHost || !!p.link);
  }

  private seatInfo(seat: Seat): SeatInfo {
    const slot = this.slots[seat]!;
    if (slot.kind === 'ai') return aiSeat(seat, slot.persona);
    const p = slot.player ? this.players.get(slot.player) : undefined;
    if (!p) return { seat, kind: 'open', playerId: null, name: '', avatar: 'rooster', ready: false, host: false, link: 'online' };
    const info: SeatInfo = {
      seat, kind: 'human', playerId: p.id, name: p.name, avatar: p.avatar, ready: p.ready, host: p.isHost,
      link: p.takenOver ? 'takenOver' : p.lostAt ? 'lost' : 'online', wantsRematch: p.wantsRematch,
    };
    if (info.link === 'lost') info.lostMs = Math.max(0, this.grace() - (Date.now() - p.lostAt));
    return info;
  }

  snapshot(): RoomSnapshot {
    return {
      code: this.code,
      status: this.status,
      config: this.config,
      seats: this.seatList().map((s) => this.seatInfo(s)),
      swap: this.swapReq,
      session: { teamWins: this.teamWins, players: [...this.history.values()].sort((a, b) => b.wins - a.wins) },
    };
  }

  private deliver(p: Player, m: HostMessage): void {
    if (p.isHost) this.opts.onMessage(m);
    else p.link?.send(m);
  }

  /** Each player gets a snapshot built for their seat alone. */
  private sendState(p: Player, events: GameEvent[]): void {
    const seat = this.seatOf(p);
    if (seat < 0) return;
    this.deliver(p, {
      type: 'STATE_SNAPSHOT',
      room: this.snapshot(),
      view: this.driver ? viewFor(this.driver.state, seat as Seat) : null,
      events,
      timer: this.driver?.timer() ?? null,
      elapsedMs: this.elapsedNow(),
    });
  }

  private broadcast(events: GameEvent[] = []): void {
    if (this.closed) return;
    for (const p of this.players.values()) this.sendState(p, events);
    this.tellSuccession();
    this.opts.onSave?.(this.save());
  }

  private toAll(m: HostMessage, except?: string): void {
    for (const p of this.players.values()) if (p.id !== except) this.deliver(p, m);
  }

  private notice(notice: Notice, name: string, except?: string): void {
    this.toAll({ type: 'NOTICE', notice, name }, except);
  }

  private reaction(seat: Seat, reaction: ReactionId): void {
    this.toAll({ type: 'REACTION', seat, reaction });
  }

  private reject(p: Player, id: string, error: ActionError): void {
    this.deliver(p, { type: 'ACTION_REJECTED', id, error });
  }
}
