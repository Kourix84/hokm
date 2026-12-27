// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { combine } from '@/multiplayer/network';
import { relayNetwork } from '@/multiplayer/relay';
import { NetError, type HostTransport, type Link, type Network } from '@/multiplayer/transport';

/** A message broker in memory, speaking just enough MQTT for the real client. */
class Broker {
  static subs = new Map<string, Set<FakeSocket>>();
  static seen: { topic: string; body: string }[] = [];
  static down = new Set<string>();
  static sockets = new Set<FakeSocket>();
  static publish(url: string, topic: string, frame: Uint8Array) {
    for (const s of this.subs.get(url + topic) ?? []) s.deliver(frame);
  }
}
class FakeSocket {
  static OPEN = 1;
  readyState = 0;
  binaryType = '';
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((e: { data: ArrayBuffer }) => void) | null = null;
  constructor(readonly url: string) {
    setTimeout(() => {
      if (Broker.down.has(url)) return this.onerror?.();
      this.readyState = 1;
      Broker.sockets.add(this);
      this.onopen?.();
    }, 1);
  }
  deliver(b: Uint8Array) {
    // Cut in two, as real networks may do.
    const cut = Math.ceil(b.length / 2);
    setTimeout(() => {
      this.onmessage?.({ data: b.slice(0, cut).buffer as ArrayBuffer });
      this.onmessage?.({ data: b.slice(cut).buffer as ArrayBuffer });
    }, 1);
  }
  send(p: Uint8Array) {
    const type = p[0]! >> 4;
    let i = 1;
    while (p[i]! & 128) i++;
    const body = p.subarray(i + 1);
    if (type === 1) this.deliver(new Uint8Array([0x20, 2, 0, 0]));
    if (type === 8) {
      const topic = new TextDecoder().decode(body.subarray(4, 4 + ((body[2]! << 8) | body[3]!)));
      const key = this.url + topic;
      Broker.subs.set(key, (Broker.subs.get(key) ?? new Set()).add(this));
      this.deliver(new Uint8Array([0x90, 3, body[0]!, body[1]!, 0]));
    }
    if (type === 3) {
      const n = (body[0]! << 8) | body[1]!;
      const topic = new TextDecoder().decode(body.subarray(2, 2 + n));
      Broker.seen.push({ topic, body: new TextDecoder().decode(body.subarray(2 + n)) });
      Broker.publish(this.url, topic, p.slice());
    }
  }
  close() {
    this.readyState = 3;
    Broker.sockets.delete(this);
    for (const s of Broker.subs.values()) s.delete(this);
  }
  cut() {
    this.close();
    this.onclose?.();
  }
}

const until = (ok: () => boolean) => vi.waitFor(() => expect(ok()).toBe(true), { timeout: 5000, interval: 5 });
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const URLS = ['wss://one', 'wss://two'];
const opened: HostTransport[] = [];

async function room(code = 'ABCDEF', net: Network = relayNetwork(URLS)) {
  const links: Link[] = [];
  const got: unknown[] = [];
  const t = await net.host(code);
  opened.push(t);
  t.onLink = (l) => {
    links.push(l);
    l.onMessage = (m) => got.push(m);
  };
  return { t, links, got };
}

beforeEach(() => {
  vi.stubGlobal('WebSocket', FakeSocket);
  Broker.subs.clear();
  Broker.sockets.clear();
  Broker.down.clear();
  Broker.seen.length = 0;
});
afterEach(() => {
  opened.splice(0).forEach((t) => t.destroy());
  vi.unstubAllGlobals();
});

describe('relay', () => {
  it('carries messages both ways, in order, large ones too', async () => {
    const h = await room();
    const g = await relayNetwork(URLS).join('ABCDEF');
    const back: unknown[] = [];
    g.onMessage = (m) => back.push(m);
    const big = 'حکم'.repeat(9000);
    for (let i = 0; i < 20; i++) g.send({ i });
    g.send({ big });
    await until(() => h.got.length === 21);
    expect(h.got.slice(0, 20)).toEqual(Array.from({ length: 20 }, (_, i) => ({ i })));
    expect(h.got[20]).toEqual({ big });
    h.links.at(-1)!.send({ hello: 'guest' });
    await until(() => back.length === 1);
    expect(back[0]).toEqual({ hello: 'guest' });
  });

  it('shows the broker neither the room code nor what is said', async () => {
    await room('SECRET');
    const g = await relayNetwork(URLS).join('SECRET');
    g.send({ token: 'very-private' });
    await until(() => Broker.seen.some((s) => s.body.includes('"m"')));
    const all = JSON.stringify(Broker.seen);
    expect(all).not.toContain('SECRET');
    expect(all).not.toContain('very-private');
  });

  it('ignores repeated, forged and broken messages', async () => {
    const h = await room();
    const g = await relayNetwork(URLS).join('ABCDEF');
    g.send({ n: 1 });
    await until(() => h.got.length === 1);
    const last = Broker.seen.filter((s) => s.body.includes('"k":"m"')).at(-1)!;
    const spy = new FakeSocket(URLS[0]!);
    await pause(10);
    const enc = new TextEncoder();
    const post = (body: string) => {
      const t = enc.encode(last.topic);
      const b = enc.encode(body);
      const n = 2 + t.length + b.length;
      for (const url of URLS) Broker.publish(url, last.topic, new Uint8Array([0x30, (n & 127) | 128, n >> 7, t.length >> 8, t.length & 255, ...t, ...b]));
    };
    post(last.body);
    post(JSON.stringify({ ...JSON.parse(last.body), n: 9 }));
    post('not json');
    post('{"k":"hi","g":"x","p":"AAAA"}');
    await pause(60);
    expect(h.got).toHaveLength(1);
    g.send({ n: 2 });
    await until(() => h.got.length === 2);
    spy.close();
  });

  it('tells the other side about a goodbye', async () => {
    const h = await room();
    const g = await relayNetwork(URLS).join('ABCDEF');
    g.send(1);
    await until(() => h.links.length > 0);
    let left = false;
    h.links.forEach((l) => (l.onClose = () => (left = true)));
    g.close();
    await until(() => left);
    expect(h.links).toHaveLength(1);
  });

  it('works while one broker is down, and refuses when both are', async () => {
    Broker.down.add(URLS[0]!);
    await room();
    const g = await relayNetwork(URLS).join('ABCDEF');
    g.close();
    Broker.down.add(URLS[1]!);
    await expect(relayNetwork(URLS).host('ABCDEF')).rejects.toBeInstanceOf(NetError);
    await expect(relayNetwork(URLS).join('ABCDEF')).rejects.toBeInstanceOf(NetError);
  });

  it('comes back after the broker dropped the host, and tells old guests to redial', async () => {
    const h = await room();
    const signals: boolean[] = [];
    h.t.onSignal = (s) => signals.push(s);
    const g = await relayNetwork(URLS).join('ABCDEF');
    let lost = false;
    g.onClose = () => (lost = true);
    [...Broker.sockets].filter((s) => [...Broker.subs].some(([k, v]) => k.endsWith('/h') && v.has(s))).forEach((s) => s.cut());
    expect(signals.at(-1)).toBe(false);
    h.t.wake?.();
    await until(() => signals.at(-1) === true);
    await pause(30);
    g.send({ still: 'there?' });
    await until(() => lost);
    (await relayNetwork(URLS).join('ABCDEF')).close();
  });
});

describe('both routes together', () => {
  const broken = (kind: NetError['kind']): Network => ({ host: () => Promise.reject(new NetError(kind)), join: () => Promise.reject(new NetError(kind)) });

  it('uses the relay when no direct connection is possible', async () => {
    const net = combine(broken('network'), relayNetwork(URLS));
    const h = await room('ABCDEF', net);
    const g = await net.join('ABCDEF');
    g.send('hi');
    await until(() => h.got.length === 1);
  });
  it('reports a taken code so the host picks another one', async () => {
    await expect(combine(broken('codeTaken'), relayNetwork(URLS)).host('ABCDEF')).rejects.toMatchObject({ kind: 'codeTaken' });
  });
  it('says why the direct route failed when the relay is closed too', async () => {
    URLS.forEach((u) => Broker.down.add(u));
    await expect(combine(broken('unsupported'), relayNetwork(URLS)).join('ABCDEF')).rejects.toMatchObject({ kind: 'unsupported' });
  });
  it('prefers the direct route', async () => {
    const link: Link = { send: () => undefined, close: () => undefined, onMessage: null, onClose: null };
    const direct: Network = { host: () => Promise.reject(new NetError('network')), join: () => Promise.resolve(link) };
    expect(await combine(direct, relayNetwork(URLS)).join('ABCDEF')).toBe(link);
    expect(Broker.seen).toHaveLength(0);
  });
});
