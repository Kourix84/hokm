import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decide } from '@/ai';
import { legalCards, seededRng, type PlayerView, type Seat } from '@/game';
import { RoomGuest, type GuestStatus, type TokenStore } from '@/multiplayer/guest';
import { RoomHost } from '@/multiplayer/host';
import {
  CODE_ALPHABET, DEFAULT_CONFIG, PROTOCOL_VERSION, cleanName, codeFromText, isRoomCode, makeRoomCode, parseEnvelope,
  type HostMessage, type RoomConfig, type RoomSnapshot,
} from '@/multiplayer/protocol';
import { FakeNetwork } from './fakeNetwork';

type Snap = Extract<HostMessage, { type: 'STATE_SNAPSHOT' }>;

const tokens = (): TokenStore & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return { map, get: (c) => map.get(c) ?? null, set: (c, t) => void map.set(c, t), clear: (c) => void map.delete(c) };
};

class Client {
  snaps: Snap[] = [];
  statuses: GuestStatus[] = [];
  messages: HostMessage[] = [];
  store = tokens();
  waitFor = 0;
  guest!: RoomGuest;
  constructor(private net: FakeNetwork, private code: string, private name: string) {}
  async open() {
    this.guest = new RoomGuest({
      network: this.net, code: this.code, tokens: this.store, retryFor: 5000, waitFor: this.waitFor,
      onStatus: (s) => this.statuses.push(s),
      onMessage: (m) => {
        this.messages.push(m);
        if (m.type === 'STATE_SNAPSHOT') this.snaps.push(m);
      },
    });
    await this.guest.connect();
    await tick();
    return this;
  }
  async join() {
    if (!this.guest) await this.open();
    this.guest.join(this.name, 'cat');
    await tick();
    return this;
  }
  get room(): RoomSnapshot { return this.snaps.at(-1)!.room; }
  get view(): PlayerView { return this.snaps.at(-1)!.view!; }
  get status() { return this.statuses.at(-1)!; }
  get errors() { return this.messages.flatMap((m) => (m.type === 'ACTION_REJECTED' ? [m.error] : [])); }
}

const tick = (ms = 1) => vi.advanceTimersByTimeAsync(ms);

async function setup(config: Partial<RoomConfig> = {}, extra: { together?: boolean; aiSeatFor3?: Seat } = {}) {
  const net = new FakeNetwork();
  const hostSnaps: Snap[] = [];
  const host = await RoomHost.create({
    network: net, config: { ...DEFAULT_CONFIG, reactions: true, ...config }, together: extra.together ?? true, aiSeatFor3: extra.aiSeatFor3,
    name: 'Host', avatar: 'wrestler', rng: seededRng(5),
    think: (req) => Promise.resolve(decide({ ...req, difficulty: 'medium' })),
    onMessage: (m) => m.type === 'STATE_SNAPSHOT' && hostSnaps.push(m),
  });
  rooms.push(host);
  const client = (name: string) => new Client(net, host.code, name);
  return { net, host, client, last: () => hostSnaps.at(-1)! };
}
const rooms: RoomHost[] = [];
const ready = async (...cs: Client[]) => {
  cs.forEach((c) => c.guest.send({ type: 'PLAYER_READY' }));
  await tick();
};
/** Lets the listed humans play sensible cards until `stop` says so. */
async function playOn(host: RoomHost, last: () => Snap, clients: Client[], stop: () => boolean, limit = 4000) {
  for (let i = 0; i < limit && !stop(); i++) {
    for (const [v, send] of [
      [last().view!, (a: never) => host.perform(a)] as const,
      ...clients.map((c) => [c.view, (a: never) => c.guest.send(a)] as const),
    ]) {
      if (v.turn !== v.you) continue;
      if (v.phase === 'playing' && v.legal.length) send({ type: 'PLAY_CARD', card: v.legal[0] } as never);
      else if (v.phase === 'chooseTrump') send({ type: 'SELECT_TRUMP', suit: 'S' } as never);
    }
    await tick(200);
  }
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  rooms.splice(0).forEach((r) => r.close());
  vi.useRealTimers();
});

describe('room codes and input', () => {
  it('creates readable codes and accepts sloppy input', () => {
    for (let i = 0; i < 200; i++) expect(isRoomCode(makeRoomCode())).toBe(true);
    for (const c of 'O0I1') expect(CODE_ALPHABET).not.toContain(c);
    expect(codeFromText('  k7m p9x ')).toBe('K7MP9X');
    expect(codeFromText('https://a.netlify.app/?room=k7mp9x')).toBe('K7MP9X');
    expect(isRoomCode('K7MP9')).toBe(false);
  });
  it('drops malformed messages and cleans names', () => {
    const base = { v: 1, id: 'a', sid: '', rev: 0 };
    expect(parseEnvelope(null)).toBeNull();
    expect(parseEnvelope({ ...base, action: { type: 'PLAY_CARD', card: 'S99' } })).toBeNull();
    expect(parseEnvelope({ ...base, action: { type: 'CHANGE_SEAT', seat: 7 } })).toBeNull();
    expect(parseEnvelope({ ...base, action: { type: 'JOIN_ROOM', name: '   ', avatar: 'cat' } })).toBeNull();
    expect(cleanName('  کوروش\u202e  بزرگ ')).toBe('کوروش بزرگ');
    expect(cleanName('x'.repeat(50))).toHaveLength(16);
  });
  it('tries another code when one is taken', async () => {
    const net = new FakeNetwork();
    const real = net.host.bind(net);
    let calls = 0;
    net.host = async (c) => {
      if (calls++ < 2) net.rooms.set(c, {} as never);
      return real(c);
    };
    const host = await RoomHost.create({ network: net, config: DEFAULT_CONFIG, together: true, name: 'H', avatar: 'wrestler', think: async (r) => decide(r), onMessage: () => undefined });
    rooms.push(host);
    expect(calls).toBe(3);
  });
});

describe('lobby', () => {
  it.each([[2, 2], [3, 1], [4, 0]] as const)('%i humans leaves %i computer seats and reserves the rest', async (humans, ai) => {
    const { last } = await setup({ humans });
    expect(last().room.seats.filter((s) => s.kind === 'ai')).toHaveLength(ai);
    expect(last().room.seats.filter((s) => s.kind === 'open')).toHaveLength(humans - 1);
  });
  it('lays out two players as partners or rivals', async () => {
    const a = await setup({ humans: 2 }, { together: true });
    expect(a.last().room.seats[2]!.kind).toBe('open');
    const b = await setup({ humans: 2 }, { together: false });
    expect(b.last().room.seats[1]!.kind).toBe('open');
    expect(b.last().room.seats[2]!.kind).toBe('ai');
  });
  it('shows room info before joining', async () => {
    const { client } = await setup({ humans: 3 });
    const c = await client('A').open();
    expect(c.status).toMatchObject({ step: 'greeting', info: { hostName: 'Host', humans: 3, connected: 1 } });
  });
  it('waits for a room whose host is away, then walks in', async () => {
    const { net, host } = await setup();
    const room = net.rooms.get(host.code)!;
    net.rooms.delete(host.code);
    const c = new Client(net, host.code, 'A');
    c.waitFor = 60_000;
    void c.open();
    await tick(6000);
    expect(c.status).toEqual({ step: 'waiting' });
    net.rooms.set(host.code, room);
    await tick(3000);
    expect(c.status).toMatchObject({ step: 'greeting' });
  });
  it('keeps everybody seated when the host itself was asleep', async () => {
    const { net, client, last } = await setup();
    const c = await client('A').join();
    expect(last().room.seats.filter((s) => s.link === 'online' && s.kind === 'human')).toHaveLength(2);
    // The page was frozen: the clock moves on, timers do not run.
    vi.setSystemTime(Date.now() + 90_000);
    await tick(4000);
    expect(net.rooms.size).toBe(1);
    expect(last().room.seats.filter((s) => s.link === 'online' && s.kind === 'human')).toHaveLength(2);
    expect(c.status).toMatchObject({ step: 'joined' });
  });
  it('fails for unknown rooms without creating one', async () => {
    const { net } = await setup();
    const c = await new Client(net, 'ZZZZZZ', 'A').open();
    expect(c.status).toEqual({ step: 'failed', reason: 'notFound' });
    expect(net.rooms.size).toBe(1);
  });
  it('rejects a fifth player, even when everybody joins at once', async () => {
    const { client, last } = await setup({ humans: 4 });
    const cs = ['A', 'B', 'C', 'D', 'E'].map(client);
    await Promise.all(cs.map((c) => c.open()));
    cs.forEach((c) => c.guest.join(c['name'], 'cat'));
    await tick();
    expect(cs.filter((c) => c.status.step === 'joined')).toHaveLength(3);
    expect(cs.filter((c) => c.status.step === 'failed' && c.status.reason === 'full')).toHaveLength(2);
    expect(last().room.seats.every((s) => s.kind === 'human')).toBe(true);
  });
  it('tells a late visitor the room is full before asking for a name', async () => {
    const { client } = await setup({ humans: 2 });
    await client('A').join();
    const late = await client('B').open();
    expect(late.status).toEqual({ step: 'failed', reason: 'full' });
  });
  it('refuses other versions', async () => {
    const { net, host } = await setup();
    const link = await net.join(host.code);
    const got: unknown[] = [];
    link.onMessage = (m) => got.push(m);
    link.send({ v: 99, id: 'x', sid: '', rev: 0, action: { type: 'HELLO' } });
    await tick();
    expect(got).toEqual([{ type: 'JOIN_REFUSED', reason: 'version' }]);
    expect(PROTOCOL_VERSION).not.toBe(99);
  });
  it('moves seats, swaps by consent and resets readiness', async () => {
    const { client, host, last } = await setup({ humans: 4 });
    const [a, b] = [await client('A').join(), await client('B').join()];
    await ready(a, b);
    expect(last().room.seats.filter((s) => s.ready)).toHaveLength(3);
    a.guest.send({ type: 'CHANGE_SEAT', seat: 3 });
    await tick();
    expect(last().room.seats[3]!.name).toBe('A');
    expect(last().room.seats[3]!.ready).toBe(false);
    a.guest.send({ type: 'CHANGE_SEAT', seat: 0 });
    await tick();
    expect(a.errors).toContain('seatTaken');
    a.guest.send({ type: 'REQUEST_SWAP', seat: 2 });
    await tick();
    expect(b.room.swap).toEqual({ from: 3, to: 2 });
    b.guest.send({ type: 'ANSWER_SWAP', accept: true });
    await tick();
    expect(last().room.seats[2]!.name).toBe('A');
    host.shuffleTeams();
    await tick();
    expect(last().room.seats.map((s) => s.name).sort()).toEqual(['', 'A', 'B', 'Host']);
  });
  it('only starts when seats are filled, ready and online', async () => {
    const { client, host } = await setup({ humans: 2 });
    expect(host.start()).toBe(false);
    const a = await client('A').join();
    expect(host.start()).toBe(false);
    await ready(a);
    host.setConfig({ target: 3 });
    expect(host.canStart()).toBe(false);
    await ready(a);
    expect(host.start()).toBe(true);
  });
  it('changes the player count without dropping anybody', async () => {
    const { client, host, last } = await setup({ humans: 4 });
    await client('A').join();
    await client('B').join();
    expect(host.setHumans(2)).toBe(false);
    expect(host.setHumans(3)).toBe(true);
    expect(last().room.seats.filter((s) => s.kind === 'ai')).toHaveLength(1);
  });
  it('removes players', async () => {
    const { client, host, last } = await setup();
    const a = await client('A').join();
    host.kick(last().room.seats[2]!.playerId!);
    await tick();
    expect(a.status).toEqual({ step: 'failed', reason: 'removed' });
    expect(last().room.seats[2]!.kind).toBe('open');
  });
});

describe('match', () => {
  async function started(config: Partial<RoomConfig> = {}, names = ['A']) {
    const s = await setup({ pace: 'instant', target: 3, ...config });
    const cs: Client[] = [];
    for (const n of names) cs.push(await s.client(n).join());
    await ready(...cs);
    expect(s.host.start()).toBe(true);
    await tick(5);
    return { ...s, cs };
  }

  it('locks the room once started', async () => {
    const { client } = await started();
    const late = await client('Late').join();
    expect(late.status).toEqual({ step: 'failed', reason: 'started' });
  });

  it('plays a full match in sync, keeps hidden cards private, then offers a rematch', async () => {
    const { host, last, cs, net } = await started({ humans: 4 }, ['A', 'B', 'C']);
    await playOn(host, last, cs, () => last().view!.phase === 'matchEnd');
    expect(last().room.status).toBe('results');
    for (const c of cs) {
      expect(c.view.score).toEqual(last().view!.score);
      expect(c.view.winner).toBe(last().view!.winner);
      expect(c.room.session.teamWins.reduce((a, b) => a + b)).toBe(1);
    }
    // Every snapshot a guest ever received may only contain its own unplayed cards.
    const snaps = net.hostLog.filter((x) => (x.message as Snap).type === 'STATE_SNAPSHOT');
    expect(snaps.length).toBeGreaterThan(100);
    const mine = new Map<string, Set<string>>();
    for (const { to, message } of snaps) {
      const v = (message as Snap).view;
      if (!v) continue;
      expect(Object.keys(v)).not.toContain('deck');
      expect(Object.keys(v)).not.toContain('hands');
      const key = `${v.matchId}:${v.rev}`;
      for (const c of v.hand) {
        const owner = mine.get(`${key}:${c}`) ?? new Set();
        owner.add(String(to));
        mine.set(`${key}:${c}`, owner);
        expect(owner.size).toBe(1);
      }
    }
    expect(JSON.stringify(snaps)).not.toContain('token');

    const code = host.code;
    cs.forEach((c) => c.guest.send({ type: 'REQUEST_REMATCH' }));
    await tick();
    expect(last().room.status).toBe('results');
    host.perform({ type: 'REQUEST_REMATCH' });
    await tick(5);
    expect(last().room.status).toBe('match');
    expect(last().view!.score).toEqual([0, 0, 0]);
    expect(last().room.code).toBe(code);
  });

  it('rejects illegal, out-of-turn, stale and duplicate actions', async () => {
    const { host, last, cs } = await started({ humans: 2 });
    const a = cs[0]!;
    await playOn(host, last, [], () => a.view.phase === 'playing' && a.view.turn !== a.view.you, 200);
    a.guest.send({ type: 'PLAY_CARD', card: a.view.hand[0]! });
    await tick();
    expect(a.errors.at(-1)).toBe('notYourTurn');
    await playOn(host, last, [], () => a.view.phase === 'playing' && a.view.turn === a.view.you, 400);
    const v = a.view;
    const foreign = last().view!.hand[0]!;
    a.guest.send({ type: 'PLAY_CARD', card: foreign });
    await tick();
    expect(a.errors.at(-1)).toBe('notYourCard');
    a.guest.rev = v.rev - 1;
    a.guest.send({ type: 'PLAY_CARD', card: v.legal[0]! });
    await tick();
    expect(a.errors.at(-1)).toBe('stale');
    // The same envelope twice, as a double tap or a repeated packet would do.
    const env = { v: PROTOCOL_VERSION, id: 'dup', sid: host.sid, rev: v.rev, action: { type: 'PLAY_CARD', card: v.legal[0]! } };
    a.guest['link']!.send(env);
    a.guest['link']!.send(env);
    await tick();
    expect(a.errors.at(-1)).toBe('duplicate');
    expect(a.view.hand).toHaveLength(v.hand.length - 1);
  });

  it('restores a reconnecting player to the same seat and hand', async () => {
    const { host, last, cs, net } = await started({ humans: 2 });
    const a = cs[0]!;
    await playOn(host, last, [], () => a.view.phase === 'playing' && a.view.turn === a.view.you, 400);
    const before = a.view;
    net.online = false;
    net.cut(0);
    await tick();
    expect(last().room.seats[2]!.link).toBe('lost');
    expect(last().room.seats[2]!.lostMs).toBeGreaterThan(29_000);
    await tick(3000);
    net.online = true;
    await tick(3000);
    expect(a.status.step).toBe('joined');
    expect(last().room.seats[2]!.link).toBe('online');
    expect(a.view.hand).toEqual(before.hand);
    expect(a.view.turn).toBe(a.view.you);
  });

  it('hands a lost seat to the computer after the countdown and gives it back', async () => {
    const { host, last, cs, net } = await started({ humans: 2 });
    const a = cs[0]!;
    await playOn(host, last, [], () => a.view.phase === 'playing' && a.view.turn === a.view.you, 400);
    const token = a.store.map.get(host.code)!;
    const revBefore = last().view!.rev;
    net.online = false;
    net.cut(0);
    await tick(20_000);
    expect(last().view!.rev).toBe(revBefore);
    await tick(14_000);
    expect(last().room.seats[2]!.link).toBe('takenOver');
    expect(last().view!.rev).toBeGreaterThan(revBefore);
    net.online = true;
    const back = new Client(net, host.code, 'A');
    back.store.set(host.code, token);
    await back.open();
    expect(back.status.step).toBe('joined');
    expect(last().room.seats[2]!.link).toBe('online');
    expect(back.view.you).toBe(2);
  });

  it('does not accept a wrong token', async () => {
    const { net, host, last } = await started();
    const spy = new Client(net, host.code, 'Spy');
    spy.store.set(host.code, 'guess');
    await spy.open();
    expect(spy.status).toEqual({ step: 'failed', reason: 'started' });
    expect(spy.snaps).toHaveLength(0);
    expect(last().room.seats[2]!.link).toBe('online');
  });

  it('tells guests when the host leaves or vanishes', async () => {
    const one = await started();
    one.host.close();
    await tick();
    expect(one.cs[0]!.status).toEqual({ step: 'failed', reason: 'hostLeft' });
    const two = await started();
    two.net.rooms.clear();
    two.net.cut(0);
    await tick();
    expect(two.cs[0]!.status.step).toBe('reconnecting');
    await tick(12_000);
    expect(two.cs[0]!.status).toEqual({ step: 'failed', reason: 'hostLost' });
  });

  it('plays for a human who runs out of time', async () => {
    const { last } = await started({ humans: 2, turnSeconds: 15 });
    for (let i = 0; i < 400 && last().view!.history.length < 1; i++) await tick(500);
    expect(last().view!.history.length).toBeGreaterThan(0);
  });

  it('limits reaction spam', async () => {
    const { cs, last } = await started();
    const a = cs[0]!;
    a.guest.send({ type: 'SEND_REACTION', reaction: 'e2' });
    a.guest.send({ type: 'SEND_REACTION', reaction: 'e2' });
    await tick();
    expect(a.messages.filter((m) => m.type === 'REACTION' && m.seat === 2)).toHaveLength(1);
    expect(a.errors).toContain('cooldown');
    expect(legalCards(last().view!.hand, { leader: 0, plays: [] })).toEqual(last().view!.hand);
  });
});
