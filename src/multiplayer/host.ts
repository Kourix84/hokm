import type { Thinker } from '@/ai/client';
import {
  SEATS, cryptoRng, shuffle, teamOf, viewFor, type GameEvent, type Rng, type RuleError, type Seat,
} from '@/game';
import { MatchDriver } from '@/session/driver';
import { AI_PLAYERS, aiBanter, aiSeat, type AvatarId, type ReactionId, type SeatInfo } from '@/session/players';
import {
  PROTOCOL_VERSION, makeRoomCode, parseEnvelope, randomId,
  type ActionError, type Envelope, type GuestAction, type HostMessage, type HumanCount, type Notice, type RoomConfig, type RoomSnapshot,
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
  /** Secret that proves ownership of this seat after a dropped connection. */
  token: string;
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

type Slot = { kind: 'ai'; persona: number } | { kind: 'human'; player: string | null };

interface Conn {
  link: Link;
  playerId: string | null;
  heard: number;
  windowStart: number;
  count: number;
}

export interface HostOptions {
  network: Network;
  think: Thinker;
  config: RoomConfig;
  /** Seat order for the first layout, chosen on the create screen. */
  together: boolean;
  /** With three humans: the seat (1, 2 or 3) that the computer takes. */
  aiSeatFor3?: Seat;
  name: string;
  avatar: AvatarId;
  rng?: Rng;
  /** Receives exactly what a guest would receive for the host's own seat. */
  onMessage: (m: HostMessage) => void;
  onSignal?: (online: boolean) => void;
}

/** The room creator's browser: referee, dealer and message hub for one private room. */
export class RoomHost {
  readonly sid = randomId(8);
  readonly me: string;
  code = '';
  private players = new Map<string, Player>();
  private conns = new Map<Link, Conn>();
  private slots: Slot[];
  private config: RoomConfig;
  private status: RoomSnapshot['status'] = 'lobby';
  private swapReq: RoomSnapshot['swap'] = null;
  private teamWins: [number, number] = [0, 0];
  private history = new Map<string, { name: string; wins: number; matches: number }>();
  private transport: HostTransport | null = null;
  private driver: MatchDriver | null = null;
  private startedAt = 0;
  private elapsed = 0;
  private beat: ReturnType<typeof setInterval> | null = null;
  private closed = false;
  private rng: Rng;

  private constructor(private opts: HostOptions) {
    this.rng = opts.rng ?? cryptoRng;
    this.config = { ...opts.config };
    this.me = randomId(6);
    this.players.set(this.me, this.newPlayer(this.me, opts.name, opts.avatar, true));
    const order = shuffle(AI_PLAYERS.map((_, i) => i), this.rng);
    const ai = (): Slot => ({ kind: 'ai', persona: order.pop()! });
    const open = (): Slot => ({ kind: 'human', player: null });
    const mine: Slot = { kind: 'human', player: this.me };
    if (this.config.humans === 4) this.slots = [mine, open(), open(), open()];
    else if (this.config.humans === 3) {
      const a = opts.aiSeatFor3 || 2;
      this.slots = [mine, ...([1, 2, 3] as const).map((s) => (s === a ? ai() : open()))];
    } else this.slots = opts.together ? [mine, ai(), open(), ai()] : [mine, open(), ai(), ai()];
  }

  /** Registers a room, trying new codes until one is free. */
  static async create(opts: HostOptions): Promise<RoomHost> {
    const room = new RoomHost(opts);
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
    room.transport.onLink = (l) => room.accept(l);
    room.transport.onSignal = (on) => opts.onSignal?.(on);
    room.beat = setInterval(() => room.heartbeat(), 2000);
    room.broadcast();
    return room;
  }

  // ---- connections -------------------------------------------------------

  private newPlayer(id: string, name: string, avatar: AvatarId, isHost: boolean): Player {
    return {
      id, name, avatar, isHost, token: randomId(24), ready: isHost, link: null, lostAt: 0,
      takenOver: false, left: false, wantsRematch: false, lastReaction: 0, recentActions: [],
    };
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
          code: this.code, hostName: host.name, hostAvatar: host.avatar, humans: this.config.humans,
          connected: this.seated().length, target: this.config.target, status: this.status,
        },
      });
    }
    if (a.type === 'RECONNECT') {
      const p = [...this.players.values()].find((x) => !x.isHost && x.token === a.token);
      if (!p) return say({ type: 'JOIN_REFUSED', reason: 'badToken' });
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
      say({ type: 'WELCOME', playerId: p.id, token: p.token, sid: this.sid });
      // Cancels any pending computer move for this seat.
      this.driver?.refresh();
      this.notice('PLAYER_RECONNECTED', p.name, p.id);
      return this.broadcast();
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
    say({ type: 'WELCOME', playerId: p.id, token: p.token, sid: this.sid });
    this.notice('PLAYER_JOINED', p.name, p.id);
    this.broadcast();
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
    if (slept > NAP) {
      // We were the ones who went quiet: nobody else may lose their seat for it.
      for (const c of this.conns.values()) c.heard = now;
      for (const p of this.players.values()) if (p.lostAt && !p.takenOver) p.lostAt = now;
      this.transport?.wake?.();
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
      case 'SELECT_TRUMP': {
        if (!this.driver || this.status !== 'match') return 'wrongPhase';
        if (env.rev !== this.driver.state.rev) return 'stale';
        const err: RuleError | null = a.type === 'PLAY_CARD' ? this.driver.play(seat as Seat, a.card) : this.driver.callTrump(seat as Seat, a.suit);
        return err;
      }
      case 'PLAYER_READY':
      case 'PLAYER_UNREADY':
        if (!lobby) return 'wrongPhase';
        p.ready = a.type === 'PLAYER_READY';
        break;
      case 'CHANGE_SEAT': {
        if (!lobby) return 'wrongPhase';
        const s = this.slots[a.seat]!;
        if (s.kind !== 'human' || s.player) return 'seatTaken';
        this.exchange(seat as Seat, a.seat);
        break;
      }
      case 'REQUEST_SWAP':
        if (!lobby) return 'wrongPhase';
        if (a.seat === seat) return 'invalid';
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
        if (!this.config.reactions) return 'notAllowed';
        const now = Date.now();
        if (now - p.lastReaction < REACTION_COOLDOWN) return 'cooldown';
        p.lastReaction = now;
        this.reaction(seat as Seat, a.reaction);
        return null;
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
    this.teamWins = [0, 0];
    this.unready();
  }

  /** Important changes need fresh consent from everybody but the host. */
  private unready(): void {
    for (const p of this.players.values()) p.ready = p.isHost;
  }

  // ---- host controls -----------------------------------------------------

  setConfig(patch: Partial<Omit<RoomConfig, 'humans'>>): void {
    if (this.status !== 'lobby') return;
    const important = (['difficulty', 'target', 'turnSeconds'] as const).some((k) => k in patch && patch[k] !== this.config[k]);
    this.config = { ...this.config, ...patch };
    if (important) this.unready();
    this.broadcast();
  }

  setHumans(n: HumanCount): boolean {
    if (this.status !== 'lobby' || n < this.seated().length || n === this.config.humans) return false;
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
    if (this.status === 'match' || a === b) return;
    this.exchange(a, b);
    this.notice('TEAMS_CHANGED', '');
    this.broadcast();
  }

  shuffleTeams(): void {
    if (this.status === 'match') return;
    const pairs = this.slots.slice();
    // One of three partners for the first seat, chosen evenly, then random sides.
    const others = shuffle(pairs.slice(1), this.rng);
    this.slots = [pairs[0]!, others[0]!, others[1]!, others[2]!];
    this.swapReq = null;
    this.teamsChanged();
    this.notice('TEAMS_CHANGED', '');
    this.broadcast();
  }

  kick(playerId: string): void {
    const p = this.players.get(playerId);
    if (!p || p.isHost) return;
    p.link?.send({ type: 'ROOM_CLOSED', reason: 'removed' } satisfies HostMessage);
    if (this.status === 'match') p.token = randomId(24);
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
    this.driver = new MatchDriver({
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
      for (const s of SEATS) {
        const info = this.seatInfo(s);
        const key = info.playerId ?? info.name;
        const h = this.history.get(key) ?? { name: info.name, wins: 0, matches: 0 };
        h.name = info.name;
        h.matches++;
        if (teamOf(s) === end.winner) h.wins++;
        this.history.set(key, h);
      }
    }
    this.broadcast(events);
    if (this.config.reactions) {
      const b = aiBanter(events, SEATS.map((s) => this.seatInfo(s)), Math.random);
      if (b) setTimeout(() => !this.closed && this.reaction(b.seat, b.id), 700);
    }
  }

  // ---- outgoing ----------------------------------------------------------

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
      seats: SEATS.map((s) => this.seatInfo(s)) as RoomSnapshot['seats'],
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
      elapsedMs: this.status === 'match' ? Date.now() - this.startedAt : this.elapsed,
    });
  }

  private broadcast(events: GameEvent[] = []): void {
    if (this.closed) return;
    for (const p of this.players.values()) this.sendState(p, events);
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
