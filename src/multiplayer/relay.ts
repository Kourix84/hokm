import { randomId } from './protocol';
import { connectMqtt, type Mqtt } from './mqtt';
import { NetError, type HostTransport, type Link, type Network } from './transport';

/**
 * The way round when two browsers cannot reach each other directly (mobile data, strict
 * routers). Messages travel through free public message brokers instead, which need no
 * account. Those brokers are open to anyone, so everything is encrypted end to end: each
 * guest and the host agree on a fresh key, and the room code is mixed into it.
 */
export const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];

const HELLO_EVERY = 1500;
const MAX_SESSIONS = 16;
const utf8 = new TextEncoder();

const b64 = (b: ArrayBuffer | Uint8Array): string => {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b);
  let s = '';
  for (let i = 0; i < u.length; i += 4096) s += String.fromCharCode(...u.subarray(i, i + 4096));
  return btoa(s);
};
const bytes = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

interface Secret {
  topic: string;
  salt: Uint8Array<ArrayBuffer>;
}
/** Slow on purpose: the broker sees the topic, and must not be able to try out all codes. */
async function secretOf(code: string): Promise<Secret> {
  const key = await crypto.subtle.importKey('raw', utf8.encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: utf8.encode('hokm-dorehami-relay-1'), iterations: 200_000 }, key, 384));
  return { topic: `hokmdorehami/1/${[...bits.subarray(0, 16)].map((x) => x.toString(16).padStart(2, '0')).join('')}`, salt: bits.slice(16) };
}

const CURVE = { name: 'ECDH', namedCurve: 'P-256' } as const;
const newPair = () => crypto.subtle.generateKey(CURVE, false, ['deriveBits']);
const publicOf = async (p: CryptoKeyPair) => b64(await crypto.subtle.exportKey('raw', p.publicKey));

async function agree(mine: CryptoKeyPair, theirs: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const other = await crypto.subtle.importKey('raw', bytes(theirs), CURVE, false, []);
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: other }, mine.privateKey, 256);
  const base = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: utf8.encode('room') }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

type Wire =
  | { k: 'hi'; g: string; p: string }
  | { k: 'ok'; p: string }
  | { k: 'm'; g: string; n: number; d: string }
  | { k: 'gone' };

function parse(raw: string): Wire | null {
  if (raw.length > 200_000) return null;
  try {
    const m = JSON.parse(raw) as Record<string, unknown>;
    const s = (v: unknown, max: number) => typeof v === 'string' && v.length <= max;
    if (m.k === 'gone') return { k: 'gone' };
    if (m.k === 'ok' && s(m.p, 200)) return m as Wire;
    if (m.k === 'hi' && s(m.g, 40) && s(m.p, 200)) return m as Wire;
    if (m.k === 'm' && s(m.g, 40) && Number.isSafeInteger(m.n) && typeof m.d === 'string') return m as Wire;
  } catch {
    /* noise on a public topic */
  }
  return null;
}

/** An ordered, encrypted pipe over a broker. `out` and `into` name the two directions. */
class Pipe implements Link {
  onMessage: Link['onMessage'] = null;
  onClose: Link['onClose'] = null;
  /** Called before the first genuine message is delivered. */
  onProven: (() => void) | null = null;
  readonly born = Date.now();
  get proven(): boolean {
    return this.seen > 0;
  }
  private sent = 0;
  private seen = 0;
  private closed = false;
  private outbox: Promise<unknown> = Promise.resolve();
  private inbox: Promise<unknown> = Promise.resolve();

  constructor(private key: CryptoKey, private id: string, private out: string, private into: string, private publish: (m: Wire) => void, private onDone: () => void) {}

  private post(body: unknown): void {
    const n = ++this.sent;
    this.outbox = this.outbox.then(async () => {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8.encode(`${this.out}${n}`) }, this.key, utf8.encode(JSON.stringify(body))));
      const all = new Uint8Array(12 + data.length);
      all.set(iv);
      all.set(data, 12);
      this.publish({ k: 'm', g: this.id, n, d: b64(all) });
    }).catch(() => undefined);
  }
  send(m: unknown): void {
    if (!this.closed) this.post({ m });
  }
  close(): void {
    if (this.closed) return;
    this.post({ bye: 1 });
    this.closed = true;
    void this.outbox.then(() => setTimeout(this.onDone, 150));
  }
  /** The other side, or the way there, is gone. */
  drop(): void {
    if (this.closed) return;
    this.closed = true;
    this.onDone();
    this.onClose?.();
  }
  take(w: Extract<Wire, { k: 'm' }>): void {
    this.inbox = this.inbox.then(async () => {
      // Never accept a repeated or older message.
      if (this.closed || w.n <= this.seen) return;
      let body: { m?: unknown; bye?: number };
      try {
        const all = bytes(w.d);
        const open = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.subarray(0, 12), additionalData: utf8.encode(`${this.into}${w.n}`) }, this.key, all.subarray(12));
        body = JSON.parse(new TextDecoder().decode(open)) as typeof body;
      } catch {
        return;
      }
      if (this.closed || w.n <= this.seen) return;
      if (!this.seen) this.onProven?.();
      this.seen = w.n;
      if (body.bye) this.drop();
      else this.onMessage?.(body.m);
    });
  }
}

export function relayNetwork(brokers: readonly string[] = BROKERS): Network {
  const supported = () => typeof WebSocket !== 'undefined' && !!globalThis.crypto?.subtle;
  return {
    async host(code) {
      if (!supported()) throw new NetError('unsupported');
      const secret = await secretOf(code);
      const pair = await newPair();
      const pub = await publicOf(pair);
      let gone = false;
      const live = new Set<Mqtt>();
      const transport: HostTransport = {
        onLink: null,
        onSignal: null,
        wake: () => kicks.forEach((k) => k()),
        destroy() {
          gone = true;
          // Leaves time for the goodbye to every guest.
          setTimeout(() => live.forEach((m) => m.close()), 700);
        },
      };
      const kicks: (() => void)[] = [];

      const serve = (url: string): Promise<void> => {
        let wait = 1000;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let busy = false;
        const open = async (): Promise<void> => {
          if (gone || busy) return;
          busy = true;
          clearTimeout(timer);
          try {
            const mq = await connectMqtt(url, `${secret.topic}/h`, `h${randomId(10)}`);
            if (gone) return mq.close();
            wait = 1000;
            live.add(mq);
            transport.onSignal?.(true);
            const pipes = new Map<string, Pipe>();
            const greeted = new Set<string>();
            mq.onMessage = async (raw) => {
              const w = parse(raw);
              if (!w || gone || (w.k !== 'hi' && w.k !== 'm')) return;
              const to = `${secret.topic}/${w.g}`;
              const say = (m: Wire) => mq.publish(to, JSON.stringify(m));
              if (w.k === 'm') return pipes.has(w.g) ? pipes.get(w.g)!.take(w) : greeted.has(w.g) ? undefined : say({ k: 'gone' });
              if (greeted.has(w.g)) return pipes.has(w.g) ? say({ k: 'ok', p: pub }) : undefined;
              // Guests knock at every broker and stay with one; forget the others.
              for (const [g, p] of pipes) if (!p.proven && Date.now() - p.born > 20_000) pipes.delete(g);
              if (pipes.size >= MAX_SESSIONS) return;
              greeted.add(w.g);
              try {
                const pipe = new Pipe(await agree(pair, w.p, secret.salt), w.g, 'h', 'g', say, () => pipes.delete(w.g));
                pipes.set(w.g, pipe);
                pipe.onProven = () => transport.onLink?.(pipe);
                say({ k: 'ok', p: pub });
              } catch {
                /* not a valid key */
              }
            };
            mq.onClose = () => {
              live.delete(mq);
              [...pipes.values()].forEach((p) => p.drop());
              if (live.size === 0) transport.onSignal?.(false);
              again();
            };
          } catch (e) {
            again();
            throw e;
          } finally {
            busy = false;
          }
        };
        const again = () => {
          if (gone) return;
          clearTimeout(timer);
          timer = setTimeout(() => void open().catch(() => undefined), wait);
          wait = Math.min(wait * 2, 20_000);
        };
        kicks.push(() => {
          wait = 1000;
          if (!live.size) void open().catch(() => undefined);
        });
        return open();
      };
      try {
        await Promise.any(brokers.map(serve));
      } catch {
        gone = true;
        throw new NetError('network');
      }
      return transport;
    },

    async join(code, signal) {
      if (!supported()) throw new NetError('unsupported');
      const [secret, pair] = await Promise.all([secretOf(code), newPair()]);
      const pub = await publicOf(pair);
      return new Promise<Link>((resolve, reject) => {
        const all: Mqtt[] = [];
        let settled = false;
        let failed = 0;
        const stops: (() => void)[] = [];
        const finish = () => {
          settled = true;
          stops.forEach((s) => s());
          signal?.removeEventListener('abort', cancel);
        };
        const cancel = () => {
          if (settled) return;
          finish();
          all.forEach((m) => m.close());
          reject(new NetError('timeout'));
        };
        if (signal?.aborted) return cancel();
        signal?.addEventListener('abort', cancel);

        const knock = async (url: string) => {
          const id = randomId(12);
          let mq: Mqtt;
          try {
            mq = await connectMqtt(url, `${secret.topic}/${id}`, `g${id}`);
          } catch {
            if (++failed === brokers.length && !settled) {
              finish();
              reject(new NetError('network'));
            }
            return;
          }
          if (settled) return mq.close();
          all.push(mq);
          const say = (m: Wire) => mq.publish(`${secret.topic}/h`, JSON.stringify(m));
          const hi = () => say({ k: 'hi', g: id, p: pub });
          const timer = setInterval(hi, HELLO_EVERY);
          stops.push(() => clearInterval(timer));
          let pipe: Pipe | null = null;
          mq.onMessage = async (raw) => {
            const w = parse(raw);
            if (!w) return;
            if (pipe) return w.k === 'm' ? pipe.take(w) : w.k === 'gone' ? pipe.drop() : undefined;
            if (w.k !== 'ok' || settled) return;
            finish();
            all.filter((m) => m !== mq).forEach((m) => m.close());
            try {
              pipe = new Pipe(await agree(pair, w.p, secret.salt), id, 'g', 'h', say, () => mq.close());
              mq.onClose = () => pipe?.drop();
              resolve(pipe);
            } catch {
              mq.close();
              reject(new NetError('network'));
            }
          };
          hi();
        };
        brokers.forEach((u) => void knock(u));
      });
    },
  };
}
