import type { AvatarId } from '@/session/players';
import {
  PROTOCOL_VERSION, isHostMessage, randomId, type CloseReason, type GuestAction, type HostMessage, type RefuseReason, type RoomInfo, type Succession,
} from './protocol';
import { NetError, type Link, type NetErrorKind, type Network } from './transport';

export type GuestStatus =
  | { step: 'connecting' }
  /** The room does not answer yet: its host may be in another app, sending the invitation. */
  | { step: 'waiting' }
  | { step: 'greeting'; info: RoomInfo }
  | { step: 'joined' }
  /** `mayHost`: waiting has lasted long enough to offer running the room ourselves. `hosting`: we are trying to. */
  | { step: 'reconnecting'; until: number; mayHost?: boolean; hosting?: boolean }
  | { step: 'failed'; reason: NetErrorKind | RefuseReason | CloseReason | 'hostLost' };

export interface TokenStore {
  get(code: string): string | null;
  set(code: string, token: string): void;
  clear(code: string): void;
}

/** SessionStorage survives a refresh but is private to this tab. */
export const sessionTokens: TokenStore = {
  get: (c) => {
    try {
      return sessionStorage.getItem(`hokm:token:${c}`);
    } catch {
      return null;
    }
  },
  set: (c, t) => {
    try {
      sessionStorage.setItem(`hokm:token:${c}`, t);
    } catch {
      /* private mode: reconnecting after a refresh is unavailable */
    }
  },
  clear: (c) => {
    try {
      sessionStorage.removeItem(`hokm:token:${c}`);
    } catch {
      /* nothing stored */
    }
  },
};

export interface GuestOptions {
  network: Network;
  code: string;
  tokens: TokenStore;
  onStatus: (s: GuestStatus) => void;
  onMessage: (m: HostMessage) => void;
  /** How long to look for a room that was lost during play. */
  retryFor?: number;
  /** How long to wait for a room that does not answer the first time. */
  waitFor?: number;
}

const PING_EVERY = 4000;
const SILENCE_LIMIT = 14_000;
/** After waking up, an answer has to come this fast or the connection counts as dead. */
const PROBE = 4000;
const NAP = 9000;

/** A friend's side of the room: sends intentions, shows what the host confirms. */
export class RoomGuest {
  private link: Link | null = null;
  private sid = '';
  private token: string | null;
  private heard = 0;
  private beat: ReturnType<typeof setInterval> | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private dialing = false;
  private done = false;
  private until = 0;
  private beatAt = 0;
  private probe: ReturnType<typeof setTimeout> | null = null;
  rev = 0;
  /** What we would need to carry on if the host never comes back. */
  plan: Succession | null = null;
  last: Extract<HostMessage, { type: 'STATE_SNAPSHOT' }> | null = null;
  me: string | null = null;
  /** Why the latest attempt to reach the room failed. */
  trouble: NetErrorKind | null = null;
  lostAt = 0;

  constructor(private opts: GuestOptions, private epoch = 0) {
    this.token = opts.tokens.get(opts.code);
  }

  async connect(): Promise<void> {
    this.opts.onStatus({ step: 'connecting' });
    this.beatAt = Date.now();
    const giveUp = Date.now() + (this.opts.waitFor ?? 180_000);
    for (;;) {
      try {
        return await this.dial();
      } catch (e) {
        if (this.done) return;
        const kind = e instanceof NetError ? e.kind : 'network';
        if ((kind !== 'notFound' && kind !== 'timeout') || Date.now() >= giveUp) return this.fail(kind);
        this.opts.onStatus({ step: 'waiting' });
        await new Promise<void>((r) => {
          this.nudge = r;
          setTimeout(r, 2500);
        });
        if (this.done) return;
      }
    }
  }
  /** Cuts the pause between two attempts short. */
  private nudge: (() => void) | null = null;

  private async dial(): Promise<void> {
    if (this.dialing || this.done) return;
    this.dialing = true;
    try {
      const link = await this.opts.network.join(this.opts.code);
      if (this.done) return link.close();
      this.link = link;
      this.heard = Date.now();
      link.onMessage = (m) => this.receive(m);
      link.onClose = () => this.lost();
      this.beat ??= setInterval(() => this.heartbeat(), PING_EVERY);
      this.send(this.token ? { type: 'RECONNECT', token: this.token } : { type: 'HELLO' });
    } finally {
      this.dialing = false;
    }
  }

  private receive(raw: unknown): void {
    this.heard = Date.now();
    if (this.done || !isHostMessage(raw)) return;
    switch (raw.type) {
      case 'PONG':
        return;
      case 'ROOM_INFO':
        // Say so before asking for a name and avatar that could not be used.
        if (raw.info.status !== 'lobby') return this.fail('started');
        if (raw.info.connected >= raw.info.humans) return this.fail('full');
        return this.opts.onStatus({ step: 'greeting', info: raw.info });
      case 'WELCOME':
        // Somebody who was replaced while away still answers: look for the current host.
        if (raw.epoch < this.epoch) return this.hangUp();
        this.epoch = raw.epoch;
        this.me = raw.playerId;
        this.lostAt = 0;
        this.sid = raw.sid;
        this.token = raw.token;
        this.until = 0;
        this.opts.tokens.set(this.opts.code, raw.token);
        this.opts.onMessage(raw);
        return this.opts.onStatus({ step: 'joined' });
      case 'JOIN_REFUSED':
        if (raw.reason === 'badToken') {
          // The room moved on (or is a new one): start over as a newcomer.
          this.token = null;
          this.opts.tokens.clear(this.opts.code);
          this.send({ type: 'HELLO' });
          return;
        }
        return this.fail(raw.reason);
      case 'ROOM_CLOSED':
        this.opts.tokens.clear(this.opts.code);
        return this.fail(raw.reason);
      case 'SUCCESSION':
        this.plan = raw.plan;
        return;
      case 'STATE_SNAPSHOT':
        this.last = raw;
        this.rev = raw.view?.rev ?? 0;
        break;
    }
    this.opts.onMessage(raw);
  }

  join(name: string, avatar: AvatarId): void {
    this.send({ type: 'JOIN_ROOM', name, avatar });
  }

  send(action: GuestAction): string {
    const id = randomId(8);
    this.link?.send({ v: PROTOCOL_VERSION, id, sid: this.sid, rev: this.rev, action });
    return id;
  }

  /** Call when the tab becomes visible or the network returns. */
  wake(): void {
    if (this.done) return;
    if (!this.sid) return this.nudge?.();
    if (!this.link) return this.tryAgain(0);
    this.send({ type: 'REQUEST_RESYNC' });
    const { link } = this;
    const asked = Date.now();
    if (this.probe) clearTimeout(this.probe);
    this.probe = setTimeout(() => this.link === link && this.heard < asked && this.hangUp(), PROBE);
  }

  private hangUp(): void {
    const l = this.link;
    if (!l) return;
    l.onClose = null;
    l.close();
    this.lost();
  }

  private heartbeat(): void {
    const now = Date.now();
    const slept = this.beatAt > 0 && now - this.beatAt > NAP;
    this.beatAt = now;
    if (!this.link) return;
    if (slept) {
      // Our own timers stood still, so the silence says nothing about the host.
      this.heard = Math.max(this.heard, now - SILENCE_LIMIT + PROBE);
      return this.wake();
    }
    if (now - this.heard > SILENCE_LIMIT) return this.hangUp();
    this.send({ type: 'PING' });
  }

  private lost(): void {
    this.link = null;
    if (this.done) return;
    // Lost before sitting down: nothing to restore.
    if (!this.sid) return this.fail('network');
    this.lostAt ||= Date.now();
    if (!this.until) this.until = Date.now() + (this.opts.retryFor ?? 180_000);
    this.opts.onStatus({ step: 'reconnecting', until: this.until });
    this.tryAgain(300);
  }

  private tryAgain(ms: number): void {
    if (this.retry) clearTimeout(this.retry);
    this.retry = setTimeout(async () => {
      if (this.done || this.link || this.dialing) return;
      try {
        await this.dial();
      } catch (e) {
        this.trouble = e instanceof NetError ? e.kind : 'network';
        if (Date.now() > this.until) this.fail('hostLost');
        else this.tryAgain(2500);
      }
    }, ms);
  }

  private fail(reason: Extract<GuestStatus, { step: 'failed' }>['reason']): void {
    if (this.done) return;
    this.dispose();
    this.opts.onStatus({ step: 'failed', reason });
  }

  get code(): string {
    return this.opts.code;
  }
  get secret(): string | null {
    return this.token;
  }

  leave(): void {
    if (this.sid) this.send({ type: 'LEAVE_ROOM' });
    this.opts.tokens.clear(this.opts.code);
    this.dispose();
  }

  /** Drops the connection but keeps the token, so a refreshed tab can return. */
  dispose(): void {
    this.done = true;
    if (this.beat) clearInterval(this.beat);
    if (this.retry) clearTimeout(this.retry);
    if (this.probe) clearTimeout(this.probe);
    this.nudge?.();
    if (this.link) {
      this.link.onClose = null;
      this.link.close();
    }
    this.link = null;
  }
}
