import { NetError, type HostTransport, type Link, type Network } from '@/multiplayer/transport';

/** In-memory network: messages are JSON-cloned and delivered asynchronously, like a data channel. */
export class FakeNetwork implements Network {
  rooms = new Map<string, HostTransport>();
  /** Every message sent by the host, for privacy checks. */
  hostLog: { to: number; message: unknown }[] = [];
  links: { guest: Link; host: Link }[] = [];
  online = true;

  async host(code: string): Promise<HostTransport> {
    if (this.rooms.has(code)) throw new NetError('codeTaken');
    const t: HostTransport = { onLink: null, onSignal: null, destroy: () => void (this.rooms.get(code) === t && this.rooms.delete(code)) };
    this.rooms.set(code, t);
    return t;
  }

  async join(code: string): Promise<Link> {
    if (!this.online) throw new NetError('network');
    const room = this.rooms.get(code);
    if (!room) throw new NetError('notFound');
    const n = this.links.length;
    let open = true;
    const make = (): Link => ({ onMessage: null, onClose: null, send: () => undefined, close: () => undefined });
    const guest = make();
    const host = make();
    const pipe = (to: Link, log: boolean) => (m: unknown) => {
      if (!open) return;
      const text = JSON.stringify(m);
      if (log) this.hostLog.push({ to: n, message: JSON.parse(text) });
      queueMicrotask(() => to.onMessage?.(JSON.parse(text)));
    };
    guest.send = pipe(host, false);
    host.send = pipe(guest, true);
    const close = (other: Link) => () => {
      if (!open) return;
      open = false;
      queueMicrotask(() => other.onClose?.());
    };
    guest.close = close(host);
    host.close = close(guest);
    this.links.push({ guest, host });
    room.onLink?.(host);
    return guest;
  }

  /** A browser that dies without a word: its room and all its connections are gone. */
  crash(code: string): void {
    this.rooms.delete(code);
    this.links.forEach((_, i) => this.cut(i));
    this.links.length = 0;
  }

  /** Cuts a connection without either side asking for it. */
  cut(n: number): void {
    const { guest, host } = this.links[n]!;
    const g = guest.onClose;
    const h = host.onClose;
    guest.send = () => undefined;
    host.send = () => undefined;
    g?.();
    h?.();
  }
}
