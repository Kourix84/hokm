import type { Thinker } from '@/ai/client';
import type { Rng, Seat } from '@/game';
import type { AvatarId } from '@/session/players';
import { RoomGuest, type GuestStatus, type TokenStore } from './guest';
import { RoomHost, inherit, reviveSave, type HostSave, type RunOptions } from './host';
import type { GuestAction, HostMessage, RoomConfig } from './protocol';
import { NetError, type Network } from './transport';

/**
 * Our place in one room, whichever side of it we are on. A room lives in its host's browser.
 * When that browser disappears, the first friend in line carries on under the same code, and
 * the old host finds the room again as an ordinary player.
 */
export const PATIENCE = {
  /** Silence after which a running game moves to the next friend. */
  takeOver: 45_000,
  /** Extra wait for every place further back in the line, so only one of them acts. */
  stagger: 20_000,
  /** When waiting friends are offered the choice themselves: in a game, and before it starts. */
  offer: 12_000,
  offerLobby: 45_000,
  /** How long a former host looks for the room before giving up. */
  reopen: 120_000,
};

export interface SessionOptions {
  network: Network;
  think: Thinker;
  tokens: TokenStore;
  rng?: Rng;
  onMessage: (m: HostMessage) => void;
  onStatus: (s: GuestStatus) => void;
  /** We became host or guest. Called again whenever that changes. */
  onRole: (role: 'host' | 'guest', me: string | null) => void;
  /** Looking for our own room after a break. */
  onReopening?: (on: boolean) => void;
  onSignal?: (online: boolean) => void;
  /** Null once the room is closed or belongs to somebody else. */
  onSave?: (s: HostSave | null) => void;
  onBeat?: () => void;
}

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class RoomSession {
  host: RoomHost | null = null;
  guest: RoomGuest | null = null;
  private done = false;
  private claiming = false;
  private watch: ReturnType<typeof setInterval> | null = null;

  constructor(private opts: SessionOptions) {}

  private run(): RunOptions {
    const { network, think, rng, onMessage, onSignal, onSave, onBeat } = this.opts;
    return {
      network, think, onMessage,
      ...(rng ? { rng } : {}),
      ...(onSignal ? { onSignal } : {}),
      ...(onSave ? { onSave } : {}),
      ...(onBeat ? { onBeat } : {}),
      onNap: (ms) => this.afterNap(ms),
    };
  }

  // ---- ways in -------------------------------------------------------------

  async create(config: RoomConfig, o: { together: boolean; aiSeatFor3?: Seat; name: string; avatar: AvatarId }): Promise<void> {
    const host = await RoomHost.create({ ...this.run(), config, ...o });
    if (this.done) return host.close();
    this.become(host);
  }

  join(code: string): Promise<void> {
    return this.enter(code);
  }

  /** Comes back to a room we were hosting: as a guest if somebody took over, otherwise as its host. */
  async reopen(save: HostSave): Promise<void> {
    this.opts.onReopening?.(true);
    const until = Date.now() + PATIENCE.reopen;
    const mine = save.players.find((p) => p.id === save.me)?.token;
    // Right after a refresh nobody can have taken over yet.
    let ask = Date.now() - save.at > PATIENCE.offer;
    while (!this.done) {
      if (ask && mine && (await this.rejoin(save.code, mine))) return;
      if (this.done) return;
      try {
        const host = await RoomHost.restore(this.run(), save);
        if (this.done) return host.suspend();
        return this.become(host);
      } catch (e) {
        const kind = e instanceof NetError ? e.kind : 'network';
        if (Date.now() > until || kind === 'unsupported') {
          this.opts.onReopening?.(false);
          return this.opts.onStatus({ step: 'failed', reason: kind });
        }
        // Either our own old connection is still fading, or a friend runs the room now.
        ask = kind === 'codeTaken';
        await pause(kind === 'codeTaken' ? 1500 : 3000);
      }
    }
  }

  // ---- roles ---------------------------------------------------------------

  private become(host: RoomHost): void {
    this.stopWatch();
    const { guest } = this;
    this.guest = null;
    guest?.dispose();
    this.host = host;
    this.opts.tokens.clear(host.code);
    this.opts.onReopening?.(false);
    this.opts.onRole('host', host.me);
    this.opts.onSave?.(host.save());
    // Everything up to here was announced before anybody listened.
    host.perform({ type: 'REQUEST_RESYNC' });
  }

  private enter(code: string): Promise<void> {
    const guest = new RoomGuest({
      network: this.opts.network, code, tokens: this.opts.tokens,
      onStatus: (s) => this.guest === guest && this.status(s),
      onMessage: (m) => this.guest === guest && this.hear(m),
    });
    this.guest = guest;
    this.opts.onRole('guest', null);
    return guest.connect();
  }

  /** Tries to walk back into a room that may have a new host. */
  private rejoin(code: string, token: string): Promise<boolean> {
    return new Promise((resolve) => {
      this.opts.tokens.set(code, token);
      let inside = false;
      const held: HostMessage[] = [];
      const guest: RoomGuest = new RoomGuest({
        network: this.opts.network, code, tokens: this.opts.tokens, waitFor: 0,
        onMessage: (m) => (inside ? this.guest === guest && this.hear(m) : held.push(m)),
        onStatus: (s) => {
          if (inside) return void (this.guest === guest && this.status(s));
          if (s.step === 'joined') {
            inside = true;
            if (this.done) guest.dispose();
            else {
              this.guest = guest;
              this.opts.onSave?.(null);
              this.opts.onReopening?.(false);
              this.opts.onRole('guest', guest.me);
              this.status(s);
              held.forEach((m) => this.hear(m));
            }
            resolve(true);
          } else if (s.step === 'failed' || s.step === 'greeting') {
            guest.dispose();
            this.opts.tokens.clear(code);
            resolve(false);
          }
        },
      });
      void guest.connect();
    });
  }

  private hear(m: HostMessage): void {
    if (m.type === 'HANDOVER') {
      const save = reviveSave(m.save);
      const secret = this.guest?.secret ?? null;
      if (!save || save.me !== this.guest?.me) return;
      for (const p of save.players) if (p.id === save.me) p.token = secret;
      void this.claim(save);
      return;
    }
    this.opts.onMessage(m);
  }

  private status(s: GuestStatus): void {
    if (this.claiming && s.step !== 'joined' && s.step !== 'failed') return;
    if (s.step === 'reconnecting') this.startWatch();
    else if (s.step === 'joined') this.stopWatch();
    // While we are opening the room ourselves, not finding the old host is no failure.
    if (s.step === 'failed' && this.claiming && s.reason === 'hostLost') return;
    this.opts.onStatus(s);
  }

  // ---- a host that went missing ----------------------------------------------

  private startWatch(): void {
    if (this.watch) return;
    let offered = false;
    this.watch = setInterval(() => {
      const g = this.guest;
      if (!g || !g.lostAt || this.claiming) return;
      const gone = Date.now() - g.lostAt;
      const lobby = g.last?.room.status === 'lobby';
      const place = g.plan && g.me ? g.plan.order.indexOf(g.me) : -1;
      if (place < 0) return;
      if (!offered && gone > (lobby ? PATIENCE.offerLobby : PATIENCE.offer)) {
        offered = true;
        this.opts.onStatus({ step: 'reconnecting', until: g.lostAt + 180_000, mayHost: true });
      }
      // Only when the room is really gone. If we are the ones without internet, the others play on.
      const absent = g.trouble === 'notFound' || g.trouble === 'timeout';
      if (!lobby && absent && gone > PATIENCE.takeOver + place * PATIENCE.stagger) void this.takeOver();
    }, 1000);
  }

  private stopWatch(): void {
    if (this.watch) clearInterval(this.watch);
    this.watch = null;
  }

  /** Runs the room from here on, with everything the table knows about it. */
  async takeOver(): Promise<void> {
    const g = this.guest;
    if (!g?.plan || !g.last || !g.me || this.claiming) return;
    await this.claim(inherit(g.plan, g.last.room, g.last.view, g.last.elapsedMs, g.me, g.secret));
  }

  private async claim(save: HostSave): Promise<void> {
    if (this.claiming) return;
    this.claiming = true;
    const g = this.guest;
    const until = Date.now() + PATIENCE.reopen;
    this.opts.onStatus({ step: 'reconnecting', until, hosting: true });
    try {
      // If the old host answers after all, `joined` clears lostAt and the attempt ends.
      for (let first = true; !this.done && this.guest === g && (first || g?.lostAt); first = false) {
        try {
          const host = await RoomHost.restore(this.run(), save);
          if (this.done || this.guest !== g || (!first && !g?.lostAt)) return host.suspend();
          return this.become(host);
        } catch (e) {
          const kind = e instanceof NetError ? e.kind : 'network';
          if (Date.now() > until || kind === 'unsupported') {
            g?.dispose();
            return this.opts.onStatus({ step: 'failed', reason: kind === 'codeTaken' ? 'hostLost' : kind });
          }
          await pause(kind === 'codeTaken' ? 1000 : 3000);
        }
      }
    } finally {
      this.claiming = false;
    }
  }

  /** Our page slept. If friends moved on without us, follow them instead of running a second room. */
  private afterNap(ms: number): void {
    const { host } = this;
    if (!host || ms < PATIENCE.offer || !host.hasGuests()) return;
    setTimeout(() => {
      if (this.done || this.host !== host || host.linked()) return;
      const save = { ...host.save(), at: 0 };
      this.host = null;
      host.suspend();
      void this.reopen(save);
    }, 8000);
  }

  // ---- while inside ----------------------------------------------------------

  send(action: GuestAction): void {
    if (this.host) this.host.perform(action);
    else this.guest?.send(action);
  }

  wake(): void {
    this.guest?.wake();
    this.host?.wake();
  }

  /** Leaves for good. A host may pass the room on; otherwise it closes for everybody. */
  leave(passOn = false): void {
    this.done = true;
    this.stopWatch();
    if (this.host) {
      if (!passOn || !this.host.handOver()) this.host.close();
      this.opts.onSave?.(null);
    }
    this.guest?.leave();
    this.host = null;
    this.guest = null;
  }

  /** The page goes away, maybe only to reload. Nobody is told that the room is over. */
  suspend(): void {
    this.done = true;
    this.stopWatch();
    this.host?.suspend();
    this.guest?.dispose();
  }
}
