import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decide } from '@/ai';
import { seededRng, type PlayerView } from '@/game';
import type { GuestStatus, TokenStore } from '@/multiplayer/guest';
import { reviveSave, type HostSave } from '@/multiplayer/host';
import { DEFAULT_CONFIG, type GuestAction, type HostMessage, type RoomConfig, type RoomSnapshot } from '@/multiplayer/protocol';
import { PATIENCE, RoomSession } from '@/multiplayer/session';
import { FakeNetwork } from './fakeNetwork';

type Snap = Extract<HostMessage, { type: 'STATE_SNAPSHOT' }>;
const tick = (ms = 1) => vi.advanceTimersByTimeAsync(ms);

/** Hashing tokens happens outside the faked clock, so give it real time as well. */
async function until(done: () => boolean, rounds = 400) {
  const real = process.hrtime.bigint();
  for (let i = 0; !done() && (i < rounds || process.hrtime.bigint() - real < 1_000_000_000n); i++) await tick(20);
  expect(done()).toBe(true);
}

/** One browser at the table. */
class Seatmate {
  snap: Snap | null = null;
  status: GuestStatus | null = null;
  role: string | null = null;
  saved: HostSave | null = null;
  thrown: HostMessage[] = [];
  private map = new Map<string, string>();
  tokens: TokenStore = { get: (c) => this.map.get(c) ?? null, set: (c, t) => void this.map.set(c, t), clear: (c) => void this.map.delete(c) };
  session!: RoomSession;
  constructor(private net: FakeNetwork, readonly name: string) {
    this.fresh();
    all.push(this);
  }
  fresh(): void {
    this.session = new RoomSession({
      network: this.net, think: (r) => Promise.resolve(decide({ ...r, difficulty: 'medium' })), tokens: this.tokens, rng: seededRng(9),
      onMessage: (m) => {
        if (m.type === 'STATE_SNAPSHOT') this.snap = m;
        if (m.type === 'THROWN') this.thrown.push(m);
      },
      onStatus: (s) => void (this.status = s),
      onRole: (r) => void (this.role = r),
      onSave: (s) => void (this.saved = s && (JSON.parse(JSON.stringify(s)) as HostSave)),
    });
  }
  get room(): RoomSnapshot { return this.snap!.room; }
  get view(): PlayerView { return this.snap!.view!; }
  seat(name: string) { return this.room.seats.find((s) => s.name === name)!; }
  async sit(code: string) {
    void this.session.join(code);
    await tick();
    this.session.guest!.join(this.name, 'cat');
    await tick();
    return this;
  }
  /** The browser is gone without saying goodbye. */
  die(): void {
    this.session.suspend();
  }
}
const all: Seatmate[] = [];

/** Everybody listed plays the first legal thing until `stop`. */
async function playOn(people: Seatmate[], stop: () => boolean, limit = 3000) {
  for (let i = 0; i < limit && !stop(); i++) {
    for (const p of people) {
      const v = p.snap?.view;
      if (!v || v.turn !== v.you) continue;
      const a: GuestAction | null =
        v.phase === 'playing' && v.legal.length ? { type: 'PLAY_CARD', card: v.legal[0]! }
        : v.phase === 'chooseTrump' ? { type: 'SELECT_TRUMP', suit: 'H' }
        : v.phase === 'discard' ? { type: 'DISCARD', cards: v.hand.slice(0, v.you === v.hakem ? 3 : 2) }
        : v.phase === 'draft' ? { type: 'DRAFT', keep: i % 2 === 0 }
        : null;
      if (a) p.session.send(a);
    }
    await tick(200);
  }
  expect(stop()).toBe(true);
}

async function table(names: string[], config: Partial<RoomConfig> = {}) {
  const net = new FakeNetwork();
  const host = new Seatmate(net, 'Host');
  await host.session.create({ ...DEFAULT_CONFIG, pace: 'instant', target: 3, humans: (names.length + 1) as 2, ...config }, { together: true, name: 'Host', avatar: 'lion' });
  const code = host.session.host!.code;
  const friends: Seatmate[] = [];
  for (const n of names) friends.push(await new Seatmate(net, n).sit(code));
  // Everybody is known by a proof before anything dramatic happens.
  await until(() => (host.saved?.players ?? []).every((p) => p.proof));
  const start = async () => {
    friends.forEach((f) => f.session.send({ type: 'PLAYER_READY' }));
    await tick();
    expect(host.session.host!.start()).toBe(true);
    await tick(5);
  };
  return { net, host, friends, code, start };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  all.splice(0).forEach((s) => s.session.leave());
  vi.useRealTimers();
});

describe('a room without its host', () => {
  it('comes back after a refresh with every card where it was', async () => {
    const { net, host, friends, code, start } = await table(['Ali']);
    const ali = friends[0]!;
    await start();
    await playOn([host, ali], () => ali.view.phase === 'playing' && ali.view.turn === ali.view.you && ali.view.history.length > 1);
    const before = { mine: host.view.hand, his: ali.view.hand, rev: ali.view.rev };
    const save = reviveSave(host.saved);
    host.die();
    net.crash(code);
    await tick(1000);
    expect(ali.status?.step).toBe('reconnecting');
    host.fresh();
    await host.session.reopen(save!);
    await tick(4000);
    expect(host.role).toBe('host');
    expect(ali.status?.step).toBe('joined');
    expect([host.view.hand, ali.view.hand, ali.view.rev]).toEqual([before.mine, before.his, before.rev]);
    await playOn([host, ali], () => ali.view.phase === 'matchEnd');
    expect(ali.view.winner).toBe(host.view.winner);
  });

  it('moves to the first friend when the host never returns, keeping the score', async () => {
    const { net, host, friends, code, start } = await table(['Ali', 'Sara']);
    const [ali, sara] = friends as [Seatmate, Seatmate];
    await start();
    await playOn([host, ali, sara], () => Math.max(...ali.view.score) > 0 && ali.view.phase === 'playing' && ali.view.history.length > 0);
    const { score, hakem, handNo, matchId } = ali.view;
    host.die();
    net.crash(code);
    await tick(PATIENCE.offer + 3000);
    expect(ali.status).toMatchObject({ step: 'reconnecting', mayHost: true });
    await tick(PATIENCE.takeOver);
    expect([ali.role, sara.role]).toEqual(['host', 'guest']);
    await until(() => sara.status?.step === 'joined');
    expect(sara.view).toMatchObject({ score, hakem, handNo, matchId });
    expect(sara.seat('Ali').host).toBe(true);
    expect(sara.seat('Host')).toMatchObject({ host: false, link: 'takenOver' });
    await playOn([ali, sara], () => sara.view.phase === 'matchEnd');
    expect(sara.view.winner).toBe(ali.view.winner);

    // The first host finds the room again and sits down as a guest.
    host.fresh();
    await host.session.reopen(reviveSave({ ...host.saved, at: 0 })!);
    await tick(10);
    expect([host.role, host.status?.step, host.seat('Host').link]).toEqual(['guest', 'joined', 'online']);
    expect(host.saved).toBe(null);
    expect(net.rooms.size).toBe(1);
  });

  it('lets a friend press the button instead of waiting', async () => {
    const { net, host, friends, code, start } = await table(['Ali']);
    await start();
    host.die();
    net.crash(code);
    await tick(5000);
    await friends[0]!.session.takeOver();
    expect(friends[0]!.role).toBe('host');
  });

  it('does not open a second room while the host is still there', async () => {
    const { net, host, friends, start } = await table(['Ali', 'Sara']);
    const [ali, sara] = friends as [Seatmate, Seatmate];
    await start();
    // Only this friend has lost the internet.
    const join = net.join.bind(net);
    let offline = true;
    net.join = (c) => (offline ? Promise.reject(new Error('offline')) : join(c));
    net.cut(0);
    await tick(70_000);
    expect(ali.role).toBe('guest');
    offline = false;
    await tick(4000);
    expect([ali.status?.step, host.role, sara.status?.step]).toEqual(['joined', 'host', 'joined']);
  });

  it('never gives a stranger somebody else\'s seat after the change', async () => {
    const { net, host, friends, code, start } = await table(['Ali', 'Sara']);
    await start();
    const plan = net.hostLog.map((x) => x.message as HostMessage).filter((m) => m.type === 'SUCCESSION').at(-1)!;
    const proofs = plan.type === 'SUCCESSION' ? plan.plan.players.map((p) => p.proof) : [];
    expect(proofs.every((p) => /^[0-9a-f]{64}$/.test(p))).toBe(true);
    host.die();
    net.crash(code);
    await tick(1000);
    await friends[0]!.session.takeOver();
    const spy = new Seatmate(net, 'Spy');
    // A proof is public at the table, and must not work as a token.
    spy.tokens.set(code, proofs[2]!);
    void spy.session.join(code);
    await until(() => spy.status?.step === 'failed');
    expect(spy.status).toEqual({ step: 'failed', reason: 'started' });
    expect(spy.snap).toBe(null);
  });
});

describe('a host who leaves on purpose', () => {
  it('hands the running game to a friend without losing a card', async () => {
    const { host, friends, start, net } = await table(['Ali', 'Sara']);
    const [ali, sara] = friends as [Seatmate, Seatmate];
    await start();
    await playOn([host, ali, sara], () => ali.view.phase === 'playing' && ali.view.turn === ali.view.you && ali.view.history.length > 0);
    const before = [ali.view.hand, sara.view.hand, ali.view.tricks, ali.view.rev];
    host.session.leave(true);
    await until(() => sara.status?.step === 'joined' && ali.role === 'host');
    expect(sara.role).toBe('guest');
    expect([ali.view.hand, sara.view.hand, ali.view.tricks, ali.view.rev]).toEqual(before);
    expect(host.saved).toBe(null);
    expect(net.rooms.size).toBe(1);
    // Only the new host received the hidden cards, and nobody received a token that is not theirs.
    const handed = net.hostLog.filter((x) => (x.message as HostMessage).type === 'HANDOVER');
    expect(handed).toHaveLength(1);
    expect(JSON.stringify(handed)).not.toMatch(/"token":"/);
    await playOn([ali, sara], () => sara.view.phase === 'matchEnd');
  });

  it('passes on the lobby too, with the seat free again', async () => {
    const { host, friends } = await table(['Ali', 'Sara']);
    const [ali, sara] = friends as [Seatmate, Seatmate];
    host.session.leave(true);
    await until(() => sara.status?.step === 'joined' && ali.role === 'host');
    expect(sara.room.seats.filter((s) => s.kind === 'open')).toHaveLength(1);
    expect(sara.room.seats.some((s) => s.name === 'Host')).toBe(false);
  });

  it('closes the room when asked to, or when nobody is there', async () => {
    const one = await table(['Ali']);
    one.host.session.leave(false);
    await tick(10);
    expect(one.friends[0]!.status).toEqual({ step: 'failed', reason: 'hostLeft' });
    const two = await table([], { humans: 2 });
    two.host.session.leave(true);
    await tick(10);
    expect(two.net.rooms.size).toBe(0);
  });
});

describe('other tables online', () => {
  it.each([[2, ['Ali']], [3, ['Ali', 'Sara']], [3, ['Ali']]] as const)('%i seats: %s play to the end in step', async (players, names) => {
    const { net, host, friends, start } = await table([...names], { players });
    expect(host.room.seats).toHaveLength(players);
    await start();
    await playOn([host, ...friends], () => host.view.phase === 'matchEnd');
    for (const f of friends) expect(f.view.score).toEqual(host.view.score);
    // No snapshot shows a guest more than their own cards, offer and discards.
    for (const { message } of net.hostLog) {
      const m = message as HostMessage;
      if (m.type === 'STATE_SNAPSHOT' && m.view?.offer) expect(m.view.turn).toBe(m.view.you);
    }
  });

  it('changes the table in the lobby without unseating anybody', async () => {
    const { host, friends } = await table(['Ali'], { humans: 2 });
    const h = host.session.host!;
    expect(h.setTable(2, 2)).toBe(true);
    await tick();
    expect(friends[0]!.room.seats.map((s) => s.name)).toEqual(['Host', 'Ali']);
    expect(h.setTable(3, 3)).toBe(true);
    await tick();
    expect(friends[0]!.room.seats.map((s) => s.kind)).toEqual(['human', 'human', 'open']);
    expect(h.setTable(2, 3)).toBe(false);
    expect(h.setTable(4, 2)).toBe(true);
    await tick();
    expect(friends[0]!.room.seats.map((s) => s.kind)).toEqual(['human', 'human', 'ai', 'ai']);
  });

  it('asks everybody again when a house rule changes', async () => {
    const { host, friends } = await table(['Ali']);
    friends[0]!.session.send({ type: 'PLAYER_READY' });
    await tick();
    expect(host.session.host!.canStart()).toBe(true);
    host.session.host!.setConfig({ rules: { ...host.room.config.rules, hakemKoti: 2 } });
    expect(host.session.host!.canStart()).toBe(false);
  });

  it('throws tomatoes at somebody, not at yourself and not nonstop', async () => {
    const { host, friends, start } = await table(['Ali']);
    await start();
    const ali = friends[0]!;
    ali.session.send({ type: 'THROW', item: 'tomato', to: ali.view.you });
    ali.session.send({ type: 'THROW', item: 'tomato', to: host.view.you });
    ali.session.send({ type: 'THROW', item: 'tomato', to: host.view.you });
    await tick();
    expect(host.thrown).toEqual([{ type: 'THROWN', from: ali.view.you, to: host.view.you, item: 'tomato' }]);
  });
});
