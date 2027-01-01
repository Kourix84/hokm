import { Color, Group, Mesh, MeshStandardMaterial, Quaternion, Vector3, type BufferGeometry, type Material } from 'three';
import { seatAt, seatsOf, sideOf, sortHand, spotOf, teamsOf, winningPlay, type Card, type Players, type Seat, type Spot } from '@/game';
import { speed } from '@/session/effects';
import { T } from '@/session/timing';
import { useGame } from '@/stores/gameStore';
import { effectiveAnim, useSettings } from '@/stores/settingsStore';
import { CARD_H, HAND_DIST, STOCK, deckSpot, fanSpot, goneSpot, handPoint, handScale, handSlots, offerSpot, pileSpot, trickSpot, type Layout } from '@/table/layout';
import { drag } from '@/table/drag';
import { CARD_T, makeCardGeometry } from './geometry';
import { moved, wake } from './pump';
import type { CardSkins } from './textures';

/**
 * Fifty-two physical cards that are never created or destroyed. Each state
 * change says where every card belongs; this class works out which body goes
 * where and flies it there. It reads the public view only, so an opponent's card
 * has no identity until it is played, and nothing here feeds back into the game.
 */
interface Pose {
  p: Vector3;
  q: Quaternion;
  s: number;
}
interface Seg extends Pose {
  delay: number;
  dur: number;
  arc: number;
  /** Extra turn in flight, gone again on landing. */
  spin: number;
  soft: boolean;
  onEnd?: () => void;
}
interface Body {
  mesh: Mesh<BufferGeometry, Material[]>;
  loc: string;
  idx: number;
  face: Card | null;
  queue: Seg[];
  /** Milliseconds from now until everything queued has finished. */
  t: number;
  fp: Vector3;
  fq: Quaternion;
  fs: number;
}
interface Want {
  loc: string;
  idx: number;
  face: Card | null;
  from?: string;
}

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);
const LIE = new Quaternion().setFromAxisAngle(X, -Math.PI / 2);
const TURN = new Quaternion().setFromAxisAngle(Y, Math.PI);
const lying = (rotY: number, up: boolean): Quaternion => {
  const q = new Quaternion().setFromAxisAngle(Y, rotY).multiply(LIE);
  return up ? q : q.multiply(TURN);
};
const twist = new Quaternion();
const NORMAL = new Color('#efefef');
const DIM = new Color('#7f7f7f');

/** Order in which the k-th card of a seat leaves the deck: 5 to the others, then rounds of 4 to all. */
function dealOrder(fromHakem: number, j: number, n: number): number {
  if (j < 5) return (fromHakem - 1) * 5 + j;
  return (n - 1) * 5 + Math.floor((j - 5) / 4) * 4 * n + fromHakem * 4 + ((j - 5) % 4);
}

export class CardField {
  readonly group = new Group();
  private bodies: Body[] = [];
  private geometry = makeCardGeometry();
  /** Face-down cards need no face, which halves their cost. */
  private hidden = makeCardGeometry(false);
  private last = { match: '', hand: -1, phase: '', rev: -1, reset: -1, layout: null as Layout | null, home: '' };
  /** Body currently winning the trick, for the light frame that follows it. */
  winning: { mesh: Mesh; gold: boolean; trump: boolean } | null = null;

  constructor(private skins: CardSkins) {
    for (let i = 0; i < 52; i++) {
      const mesh = new Mesh<BufferGeometry, Material[]>(this.hidden, [skins.blank, skins.back]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.bodies.push({ mesh, loc: 'deck', idx: i, face: null, queue: [], t: 0, fp: new Vector3(), fq: new Quaternion(), fs: 1 });
    }
  }

  dispose(): void {
    this.geometry.dispose();
    this.hidden.dispose();
  }

  // ---- poses -------------------------------------------------------------

  private pose(x: number, y: number, z: number, rotY: number, up: boolean, s: number): Pose {
    return { p: new Vector3(x, y, z), q: lying(rotY, up), s };
  }

  private deckPose(i: number, { x, z }: { x: number; z: number }): Pose {
    return this.pose(x + ((i * 37) % 7) * 0.0012, 0.012 + i * CARD_T * 0.92, z + ((i * 23) % 5) * 0.0015, 0.05 + ((i * 13) % 9) * 0.002, false, 0.92);
  }

  private fanPose(l: Layout, rel: number, i: number, n: number): Pose {
    const f = fanSpot(l, rel);
    const k = i - (n - 1) / 2;
    const step = Math.min(0.2, 2.5 / Math.max(n, 1)) * (l.portrait ? 0.86 : 1);
    const lx = k * step;
    const lz = k * k * 0.0065;
    const c = Math.cos(f.rot);
    const s = Math.sin(f.rot);
    return this.pose(f.x + lx * c + lz * s, 0.03 + i * 0.008, f.z - lx * s + lz * c, f.rot - k * 0.045, false, l.portrait ? 0.62 : 0.72);
  }

  private pilePose(l: Layout, side: number, n: Players, i: number): Pose {
    const o = pileSpot(l, side, n);
    const trick = Math.floor(i / n);
    const inwards = o.x > 0 ? -1 : 1;
    return this.pose(o.x + inwards * trick * 0.13, 0.014 + i * 0.0085, o.z + (trick % 2) * 0.05, 0.16 * (((trick * 3) % 5) - 2) * 0.5, false, 0.6);
  }

  private trickPose(l: Layout, rel: number, order: number, raised: boolean): Pose {
    const t = trickSpot(l, rel);
    return this.pose(t.x, 0.02 + order * 0.016 + (raised ? 0.42 : 0), t.z, raised ? 0 : t.rot, true, l.tableScale * (raised ? 1.07 : 1));
  }

  private handPose(l: Layout, i: number, n: number, lift: number, active: number): Pose {
    const slot = handSlots(l, n, active)[i]!;
    const depth = HAND_DIST - i * 0.012 - (lift > 0.12 ? 0.22 : 0);
    const up = { x: slot.x + Math.sin(slot.rot) * lift * l.cardW, y: slot.y - Math.cos(slot.rot) * lift * l.cardW * CARD_H };
    const q = l.cam.quaternion.clone().multiply(new Quaternion().setFromAxisAngle(Z, -slot.rot * (lift > 0.12 ? 0.4 : 1)));
    return { p: handPoint(l, up, depth), q, s: handScale(l, l.cardW * (lift > 0.12 ? 1.07 : 1), depth) };
  }

  // ---- movement ------------------------------------------------------------

  private put(b: Body, pose: Pose): void {
    b.queue = [];
    b.t = 0;
    b.mesh.position.copy(pose.p);
    b.mesh.quaternion.copy(pose.q);
    b.mesh.scale.setScalar(pose.s);
  }

  /** Queues a flight that starts `at` ms from now, or as soon as earlier flights are done. */
  private fly(b: Body, pose: Pose, dur: number, o: { at?: number; arc?: number; spin?: number; soft?: boolean; fresh?: boolean; onEnd?: () => void } = {}): void {
    if (o.fresh) {
      b.queue = [];
      b.t = 0;
    }
    const start = Math.max(b.t, o.at ?? 0);
    b.queue.push({ ...pose, delay: start - b.t, dur: Math.max(1, dur), arc: o.arc ?? 0, spin: o.spin ?? 0, soft: o.soft ?? false, ...(o.onEnd ? { onEnd: o.onEnd } : {}) });
    b.t = start + dur;
    wake(b.t + 150);
  }

  /** Small corrections (a fan closing up, a resized window) replace whatever small move was running. */
  private nudge(b: Body, pose: Pose, dur: number): void {
    const last = b.queue.at(-1);
    const p = last?.p ?? b.mesh.position;
    const s = last?.s ?? b.mesh.scale.x;
    const q = last?.q ?? b.mesh.quaternion;
    if (p.distanceToSquared(pose.p) < 1e-7 && Math.abs(s - pose.s) < 1e-4 && Math.abs(q.dot(pose.q)) > 0.99999) return;
    if (last && b.queue.length > 1) {
      // Still travelling: only change where the journey ends.
      last.p = pose.p;
      last.q = pose.q;
      last.s = pose.s;
      wake(b.t + 150);
      return;
    }
    if (last && (last.delay > 0 || last.dur > 260)) {
      last.p = pose.p;
      last.q = pose.q;
      last.s = pose.s;
      return;
    }
    this.fly(b, pose, dur, { fresh: true, soft: true });
  }

  private setFace(b: Body, card: Card | null): void {
    b.face = card;
    b.mesh.geometry = card ? this.geometry : this.hidden;
    b.mesh.material = [card ? this.skins.face(card) : this.skins.blank, this.skins.back];
  }

  tick(dtSeconds: number): void {
    const ms = Math.min(dtSeconds, 0.1) * 1000;
    let moving = false;
    for (const b of this.bodies) {
      if (b.face && b.face === drag.card && b.loc === 'hand') {
        this.follow(b);
        moving = true;
        continue;
      }
      let left = ms;
      b.t = Math.max(0, b.t - ms);
      while (b.queue.length > 0 && left > 0) {
        const s = b.queue[0]! as Seg & { e?: number };
        if (s.delay > 0) {
          const d = Math.min(s.delay, left);
          s.delay -= d;
          left -= d;
          if (s.delay > 0) break;
        }
        if (s.e === undefined) {
          s.e = 0;
          b.fp.copy(b.mesh.position);
          b.fq.copy(b.mesh.quaternion);
          b.fs = b.mesh.scale.x;
        }
        const use = Math.min(left, s.dur - s.e);
        s.e += use;
        left -= use;
        const t = s.e / s.dur;
        // Throws leave fast and slide to rest; gathers ease at both ends.
        const k = s.soft ? t * t * (3 - 2 * t) : 1 - (1 - t) ** 3;
        b.mesh.position.lerpVectors(b.fp, s.p, k);
        if (s.arc) b.mesh.position.y += Math.sin(Math.min(1, k * 1.04) * Math.PI) * s.arc;
        b.mesh.quaternion.slerpQuaternions(b.fq, s.q, k);
        if (s.spin) b.mesh.quaternion.premultiply(twist.setFromAxisAngle(Y, Math.sin(k * Math.PI) * s.spin));
        b.mesh.scale.setScalar(b.fs + (s.s - b.fs) * k);
        if (t >= 1) {
          b.queue.shift();
          s.onEnd?.();
        } else break;
      }
      if (b.queue.length > 0) moving = true;
    }
    if (!moving) return;
    moved();
    wake(120);
  }

  private follow(b: Body): void {
    const l = this.last.layout;
    if (!l) return;
    b.queue = [];
    b.t = 0;
    const p = handPoint(l, drag, HAND_DIST - 0.4);
    b.mesh.position.lerp(p, 0.5);
    b.mesh.quaternion.slerp(l.cam.quaternion, 0.3);
    b.mesh.scale.setScalar(handScale(l, l.cardW * 1.08, HAND_DIST - 0.4));
  }

  // ---- reading the state -----------------------------------------------------

  sync(l: Layout): void {
    const { view: v, selected, hovered, hint, pending, picked, resetKey } = useGame.getState();
    const set = useSettings.getState();
    const relaid = this.last.layout !== l;
    if (!v) {
      this.still(l, this.last.match !== '' || this.last.phase === '');
      this.last = { match: '', hand: -1, phase: 'menu', rev: -1, reset: resetKey, layout: l, home: '' };
      return;
    }
    const f = Math.max(speed(), 0.02);
    const newMatch = this.last.match !== v.matchId;
    const n = v.players;
    // The daily hand skips the draw for the first Hakem and begins with the shuffle.
    const opening = v.phase === 'hakemDraw' || (v.target === 1 && v.phase === 'chooseTrump');
    const jump = (newMatch && !opening) || (!newMatch && this.last.reset !== resetKey) || effectiveAnim() === 'instant';
    const newHand = !jump && (this.last.hand !== v.handNo || newMatch) && v.phase === 'chooseTrump';
    const starting = !jump && newMatch && v.phase === 'hakemDraw';
    const dealt = !jump && v.phase === 'dealing' && this.last.phase !== 'dealing';
    const collected = !jump && this.last.phase === 'trickEnd' && v.phase !== 'trickEnd';
    const resolved = v.phase === 'trickEnd' && this.last.phase !== 'trickEnd';
    const rel = (s: Seat) => spotOf(s, v.you, n);
    const drawing = n === 2 && (v.phase === 'discard' || v.phase === 'draft');
    const home = v.phase === 'hakemDraw' ? { x: 0, z: 0 } : drawing ? STOCK : deckSpot(l, rel(v.dealer));

    if (newHand || starting) this.gather(home, f, newHand);

    // 1. What has to be where.
    const hand = sortHand(v.hand, v.trump, set.sort);
    const wants: Want[] = [];
    v.trick.plays.forEach((p, i) => wants.push({ loc: 'trick', idx: i, face: p.card, from: rel(p.seat) === 0 ? 'hand' : `fan${rel(p.seat)}` }));
    if (v.phase === 'hakemDraw') v.draw.forEach((p, i) => wants.push({ loc: 'draw', idx: i, face: p.card }));
    for (const t of teamsOf(n)) for (let i = 0; i < v.tricks[t] * n; i++) wants.push({ loc: `pile${sideOf(t, v.you, n)}`, idx: i, face: null, from: 'trick' });
    for (const s of seatsOf(n)) if (s !== v.you) for (let i = 0; i < v.counts[s]; i++) wants.push({ loc: `fan${rel(s)}`, idx: i, face: null });
    hand.forEach((c, i) => wants.push({ loc: 'hand', idx: i, face: c }));
    // Every card on offer has its own number, so a passed one is not mistaken for the next.
    if (v.phase === 'draft' && v.stock > 0) wants.push({ loc: 'offer', idx: v.discards, face: v.offer });
    // Last, because whatever a hand has just let go of ends up here.
    for (let i = 0; i < v.discards; i++) wants.push({ loc: 'gone', idx: i, face: null });

    const free = new Set(this.bodies);
    const chosen = new Map<Want, Body>();
    const take = (w: Want, b: Body | undefined) => {
      if (!b) return false;
      chosen.set(w, b);
      free.delete(b);
      return true;
    };
    for (const w of wants) if (w.face) take(w, [...free].find((b) => b.face === w.face));
    for (const w of wants) {
      if (chosen.has(w)) continue;
      const pool = [...free];
      const same = w.face ? undefined : pool.filter((b) => b.loc === w.loc && (w.loc !== 'offer' || b.idx === w.idx)).sort((a, b) => a.idx - b.idx)[0];
      const origin = w.loc === 'gone' ? pool.filter((b) => b.loc !== 'deck' && b.loc !== 'gone') : pool.filter((b) => b.loc === w.from);
      const deck = pool.filter((b) => b.loc === 'deck').sort((a, b) => b.idx - a.idx)[0];
      take(w, same ?? origin[Math.floor(origin.length / 2)] ?? deck ?? pool[0]);
    }

    // 2. Send every card on its way.
    const active = selected ? hand.indexOf(selected) : hovered ? hand.indexOf(hovered) : -1;
    const myTurn = v.phase === 'playing' && v.turn === v.you && !pending;
    const best = v.trick.plays.length > 0 ? winningPlay(v.trick.plays, v.trump)! : null;
    const last = v.history.at(-1);
    this.winning = null;

    for (const [w, b] of chosen) {
      const from = b.loc;
      const moved = from !== w.loc;
      if (w.face !== b.face && (w.face || w.loc.startsWith('fan'))) this.setFace(b, w.face);
      b.loc = w.loc;
      b.idx = w.idx;
      let pose: Pose;
      let dur = 200;
      const opt: Parameters<CardField['fly']>[3] = {};
      switch (w.loc) {
        case 'trick': {
          const play = v.trick.plays[w.idx]!;
          const won = v.phase === 'trickEnd' && best?.seat === play.seat;
          pose = this.trickPose(l, rel(play.seat), w.idx, false);
          dur = 290 * Math.min(1, f + 0.15);
          opt.arc = rel(play.seat) === 0 ? 0.25 : 0.85;
          if (effectiveAnim() === 'full') opt.spin = rel(play.seat) === 0 ? 0.22 : 0.75;
          if (moved && !jump) {
            this.fly(b, pose, dur, { ...opt, fresh: true });
            if (won) this.fly(b, this.trickPose(l, rel(play.seat), 5, true), 180 * f, { at: 760 * f, soft: true });
          } else if (won && resolved && !jump) this.fly(b, this.trickPose(l, rel(play.seat), 5, true), 180 * f, { at: 760 * f, soft: true });
          else if (jump || relaid) this.put(b, won ? this.trickPose(l, rel(play.seat), 5, true) : pose);
          if (best?.seat === play.seat) this.winning = { mesh: b.mesh, gold: v.phase === 'trickEnd', trump: play.card[0] === v.trump && v.trick.plays[0]!.card[0] !== v.trump };
          b.mesh.castShadow = true;
          continue;
        }
        case 'pile0':
        case 'pile1':
        case 'pile2':
          pose = this.pilePose(l, Number(w.loc[4]), n, w.idx);
          if (moved && collected && last && from === 'trick') {
            // Slip under the winning card, then sweep the packet to the winner's side.
            const under = this.trickPose(l, rel(last.winner), w.idx % n, false);
            under.p.y = b.face === last.plays.find((p) => p.seat === last.winner)?.card ? 0.1 : 0.03 + (w.idx % n) * 0.012;
            this.fly(b, under, 170 * f, { fresh: true, soft: true });
            this.fly(b, pose, 400 * f, { arc: 0.7, soft: true });
            b.mesh.castShadow = true;
            continue;
          }
          break;
        case 'draw': {
          const p = v.draw[w.idx]!;
          const r = rel(p.seat);
          const mine = v.draw.slice(0, w.idx).filter((x) => x.seat === p.seat).length;
          const spot = fanSpot(l, r);
          const side = (mine - 1) * 0.3;
          pose = this.pose(spot.x * 0.72 + (r % 2 ? 0 : side), 0.03 + mine * 0.014, spot.z * 0.68 + (r % 2 ? side : 0), 0, true, 0.86);
          dur = 320 * f;
          opt.at = (w.idx + 1) * T.drawStep * f - 200 * f;
          opt.arc = 0.7;
          break;
        }
        case 'offer': {
          const mine = v.turn === v.you;
          const spot = offerSpot(l, mine);
          pose = this.pose(spot.x, mine ? 0.3 : 0.06, spot.z, 0, !!w.face, spot.scale);
          dur = 300 * f;
          opt.at = this.last.phase === 'draft' ? 190 * f : 420 * f;
          opt.arc = 0.5;
          break;
        }
        case 'gone': {
          const spot = goneSpot(l);
          pose = this.pose(spot.x + ((w.idx * 7) % 5) * 0.03, 0.014 + w.idx * 0.0085, spot.z + ((w.idx * 3) % 4) * 0.03, 0.2 + ((w.idx * 5) % 7) * 0.05, false, 0.62);
          dur = 330 * f;
          opt.arc = 0.5;
          if (b.face) opt.onEnd = () => this.setFace(b, null);
          break;
        }
        case 'hand': {
          const legal = myTurn && set.highlight;
          const ok = !legal || v.legal.includes(w.face!);
          const lift = w.face === pending || picked.includes(w.face!) ? 0.3 : w.face === selected || (hint?.card === w.face && !selected) ? 0.24 : w.face === hovered ? 0.13 : legal && ok ? 0.035 : 0;
          pose = this.handPose(l, w.idx, hand.length, lift, active);
          const m = b.mesh.material[0] as MeshStandardMaterial;
          m.color.copy(ok ? NORMAL : DIM);
          m.emissiveIntensity = ok ? 0.32 : 0.1;
          dur = 110;
          if (moved && newHand) {
            opt.at = (T.shuffle + v.hand.indexOf(w.face!) * 90) * f;
            dur = 380 * f;
          } else if (moved && dealt) {
            opt.at = (T.trumpShow + dealOrder((v.you - v.hakem + n) % n, v.hand.indexOf(w.face!), n) * T.dealStep) * f;
            dur = 380 * f;
          } else if (dealt && !jump) {
            this.fly(b, pose, 300 * f, { at: T.trumpShow * f, soft: true });
            continue;
          }
          break;
        }
        default: {
          const r = Number(w.loc[3]) as Spot;
          const s = seatAt(r, v.you, n)!;
          pose = this.fanPose(l, r, w.idx, v.counts[s]);
          dur = 180;
          if (moved && newHand) {
            opt.at = (T.shuffle + w.idx * 90) * f;
            dur = 360 * f;
            opt.arc = 0.55;
          } else if (moved && dealt) {
            opt.at = (T.trumpShow + dealOrder((s - v.hakem + n) % n, w.idx, n) * T.dealStep) * f;
            dur = 340 * f;
            opt.arc = 0.5;
          }
        }
      }
      // Cards in the hand hover near the lens; their shadow would land in odd places.
      b.mesh.castShadow = w.loc !== 'hand';
      // Unplayed cards would block the view once the camera leaves the chair.
      b.mesh.visible = w.loc !== 'hand' || v.phase !== 'matchEnd';
      if (jump || (relaid && !moved)) this.put(b, pose);
      else if (moved) this.fly(b, pose, dur, opt);
      else this.nudge(b, pose, dur);
    }

    // 3. Whatever is left forms the deck.
    const place = `${home.x},${home.z}`;
    const carried = this.last.home !== '' && this.last.home !== place;
    [...free]
      .sort((a, b) => (a.loc === 'deck' ? 0 : 1) - (b.loc === 'deck' ? 0 : 1) || a.idx - b.idx)
      .forEach((b, i) => {
        const moved = b.loc !== 'deck';
        // Three players leave the two of clubs out. It is the last one here, and not on the table.
        b.mesh.visible = n !== 3 || i > 0;
        const pose = this.deckPose(i, home);
        b.loc = 'deck';
        b.idx = i;
        if (jump) {
          this.setFace(b, null);
          this.put(b, pose);
        } else if (moved) this.fly(b, pose, 400 * f, { soft: true, arc: 0.3, onEnd: () => this.setFace(b, null) });
        else if (relaid) this.put(b, pose);
        else if (carried && !newHand && !starting) this.fly(b, pose, 420 * f, { soft: true });
      });

    this.last = { match: v.matchId, hand: v.handNo, phase: v.phase, rev: v.rev, reset: resetKey, layout: l, home: place };
    wake(400);
  }

  /** Sweeps all cards into the deck and, for a new hand, riffles it. */
  private gather(at: { x: number; z: number }, f: number, shuffle: boolean): void {
    const order = this.bodies.slice().sort((a, b) => a.loc.localeCompare(b.loc) || a.idx - b.idx);
    order.forEach((b, i) => {
      const home = this.deckPose(i, at);
      const known = b.loc;
      b.loc = 'deck';
      b.idx = i;
      b.face = null;
      b.mesh.castShadow = true;
      b.mesh.visible = true;
      this.fly(b, home, 380 * f, { at: i * 2 * f, soft: true, arc: known === 'deck' ? 0 : 0.5, fresh: true, onEnd: () => !b.face && this.setFace(b, null) });
      if (!shuffle || f < 0.2) return;
      // Split into two packets, lean them together, let the edges interleave, square up.
      const left = i < 26;
      const side = left ? -1 : 1;
      const packet: Pose = { p: home.p.clone().add(new Vector3(side * 0.56, 0.22 + (i % 26) * 0.004 - (left ? 0 : 26 * CARD_T * 0.92), 0)), q: new Quaternion().setFromAxisAngle(Z, side * -0.16).multiply(home.q), s: home.s };
      this.fly(b, packet, 190 * f, { at: 500 * f, soft: true });
      const slot = (i % 26) * 2 + (left ? 0 : 1);
      const woven = this.deckPose(slot, at);
      const half: Pose = { p: woven.p.clone().add(new Vector3(side * 0.2, 0.05, 0)), q: woven.q, s: woven.s };
      this.fly(b, half, 90 * f, { at: (720 + slot * 8) * f, soft: true });
      this.fly(b, woven, 130 * f, { at: 1230 * f, soft: true });
      b.idx = slot;
    });
  }

  /** Deck and a few open cards for the menu and lobby. */
  private still(l: Layout, animate: boolean): void {
    const show: Card[] = ['C11', 'D12', 'S13', 'H14'];
    this.bodies.forEach((b, i) => {
      const open = i - (52 - show.length);
      let pose: Pose;
      if (open >= 0) {
        const k = open - 1.5;
        pose = this.pose(0.55 + k * 0.52, 0.02 + open * 0.016, 0.95 + k * k * 0.06, -k * 0.16 - 0.06, true, 1.12);
        if (b.face !== show[open]) this.setFace(b, show[open]!);
        const m = b.mesh.material[0] as MeshStandardMaterial;
        m.color.copy(NORMAL);
        m.emissiveIntensity = 0.2;
      } else {
        pose = this.deckPose(i, { x: -0.95, z: -0.65 });
        if (b.face) this.setFace(b, null);
      }
      b.loc = open >= 0 ? 'show' : 'deck';
      b.idx = i;
      b.mesh.castShadow = true;
      b.mesh.visible = true;
      if (animate && this.last.phase !== '') this.fly(b, pose, 500, { soft: true, fresh: true, at: i * 4 });
      else if (this.last.layout !== l) this.put(b, pose);
    });
    this.winning = null;
  }
}
