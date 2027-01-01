import { PerspectiveCamera, Vector3 } from 'three';
import type { Players } from '@/game';
import type { Badge } from './badge';

/**
 * Where everything sits. World units: the table top is y = 0, the viewer sits at +z.
 * The same numbers drive the 3D scene, the 2D fallback and the HTML controls laid
 * over both, so a button is always exactly on top of the card it plays.
 */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}
export interface XY {
  x: number;
  y: number;
}
export interface HandSlot extends XY {
  /** Radians, clockwise on screen. */
  rot: number;
  row: 0 | 1;
}
export interface Layout {
  w: number;
  h: number;
  portrait: boolean;
  /** Upright but short: old phones, and any phone while the browser shows its bars. */
  squat: boolean;
  /** Room for the small buttons next to the host's badge. */
  beside: boolean;
  /** Half extents of the felt. */
  a: number;
  b: number;
  camera: { pos: Vector3; target: Vector3; fov: number };
  cam: PerspectiveCamera;
  /** Hand card width in pixels. */
  cardW: number;
  /** Pixel height reserved for the hand and the controls above it. */
  handH: number;
  insets: Insets;
  /** Corner at the bottom right that belongs to the web host's badge; zero without one. */
  badge: Badge;
  /** Scale of cards lying on the table. */
  tableScale: number;
}

export const CARD_W = 1;
export const CARD_H = 1.4;
export const RAIL = 0.62;
/** Distance from the lens at which hand cards float. */
export const HAND_DIST = 5;
const EXP = 3;

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Point on the superellipse that outlines the felt, pushed outwards by `grow`. */
export function rim(a: number, b: number, t: number, grow = 0): [number, number] {
  const c = Math.cos(t);
  const s = Math.sin(t);
  const k = 2 / EXP;
  const x = Math.sign(c) * Math.abs(c) ** k * a;
  const z = Math.sign(s) * Math.abs(s) ** k * b;
  if (!grow) return [x, z];
  const nx = (Math.sign(x) * Math.abs(x / a) ** (EXP - 1)) / a;
  const nz = (Math.sign(z) * Math.abs(z / b) ** (EXP - 1)) / b;
  const len = Math.hypot(nx, nz) || 1;
  return [x + (nx / len) * grow, z + (nz / len) * grow];
}

/** Table directions for seats relative to the viewer: bottom, right, top, left. */
export const DIR: readonly [number, number][] = [[0, 1], [1, 0], [0, -1], [-1, 0]];

export function computeLayout(w: number, h: number, edges: Insets, big = false, badge: Badge = { w: 0, h: 0 }): Layout {
  const aspect = w / h;
  const portrait = aspect < 0.85;
  // Upright, the hand moves above the badge and the small buttons sit next to it.
  const docked = portrait && badge.h > 0;
  const insets = docked ? { ...edges, bottom: Math.max(edges.bottom, badge.h + 6) } : edges;
  const squat = portrait && h < 680;
  const beside = docked && w - badge.w >= 158;
  const wide = clamp((aspect - 0.7) / 0.8, 0, 1);
  const a = mix(3.7, 6.3, wide);
  const b = mix(4.6, 4.0, wide);

  const innerW = w - insets.left - insets.right;
  let cardW: number;
  if (portrait) cardW = clamp(Math.min(innerW / 5.1, squat ? h * 0.114 : 999), 56, 128);
  else cardW = clamp(Math.min(h * 0.2, innerW / 7), 66, 190);
  if (big) cardW *= portrait ? 1 : 1.08;
  const cardH = cardW * 1.4;
  const handH = portrait ? cardH * (squat ? 1.42 : 1.52) + (beside ? 44 : 58) : cardH * 0.92 + 26;

  const fov = 34;
  const cam = new PerspectiveCamera(fov, aspect, 0.5, 120);
  const elevation = ((portrait ? 64 : 57) * Math.PI) / 180;
  const top = insets.top + (squat ? 84 : portrait ? 104 + w * 0.03 : h < 500 ? 30 : 58);
  const bottom = insets.bottom + handH;
  // Ends of the visible band in normalised device coordinates.
  const yTop = 1 - (2 * top) / h;
  const yBottom = -1 + (2 * bottom) / h;
  const xMax = 1 - (2 * Math.max(insets.left, insets.right) + 12) / w;

  const outline: Vector3[] = [];
  for (let i = 0; i < 24; i++) {
    const [x, z] = rim(a, b, (i / 24) * Math.PI * 2, RAIL + (portrait ? 0.3 : 0));
    outline.push(new Vector3(x, 0.2, z));
  }
  const v = new Vector3();
  const target = new Vector3();
  const bounds = (dist: number, tz: number) => {
    target.set(0, 0, tz);
    cam.position.set(0, Math.sin(elevation) * dist, tz + Math.cos(elevation) * dist);
    cam.lookAt(target);
    cam.updateMatrixWorld();
    let lo = 9;
    let hi = -9;
    let x = 0;
    for (const p of outline) {
      v.copy(p).project(cam);
      lo = Math.min(lo, v.y);
      hi = Math.max(hi, v.y);
      x = Math.max(x, Math.abs(v.x));
    }
    return { lo, hi, x };
  };
  let near = 8;
  let far = 60;
  let tz = 0;
  const centre = (yTop + yBottom) / 2;
  const settle = (dist: number) => {
    let l = -10;
    let r = 14;
    for (let i = 0; i < 16; i++) {
      tz = (l + r) / 2;
      const m = bounds(dist, tz);
      // Moving the camera towards the viewer pushes the table up the screen.
      if ((m.lo + m.hi) / 2 < centre) l = tz;
      else r = tz;
    }
    return bounds(dist, tz);
  };
  for (let i = 0; i < 18; i++) {
    const mid = (near + far) / 2;
    const m = settle(mid);
    if (m.hi - m.lo > yTop - yBottom || m.x > xMax) near = mid;
    else far = mid;
  }
  settle(far);
  cam.updateProjectionMatrix();
  return {
    w, h, portrait, squat, beside, a, b, cam, cardW, handH, insets, badge,
    camera: { pos: cam.position.clone(), target: target.clone(), fov },
    tableScale: mix(1.08, 1.2, wide),
  };
}

/** World position to screen pixels, using the resting game camera. */
export function project(l: Layout, x: number, y: number, z: number): XY & { scale: number } {
  const v = new Vector3(x, y, z).project(l.cam);
  const d = new Vector3(x, y, z).distanceTo(l.cam.position);
  // Pixels per world unit at that depth.
  const scale = l.h / (2 * d * Math.tan((l.camera.fov * Math.PI) / 360));
  return { x: ((v.x + 1) / 2) * l.w, y: ((1 - v.y) / 2) * l.h, scale };
}

/** Width of the panel beside the table in the lobby. */
const lobbyPanel = (l: Layout) => Math.min(400, Math.max(300, l.w * 0.42));
const lobbyCache = new WeakMap<Layout, Layout>();
/** Same table, seen from a seat that leaves room for the lobby panel. */
export function lobbyLayout(l: Layout): Layout {
  let out = lobbyCache.get(l);
  if (!out) {
    const i = l.insets;
    const insets = l.portrait ? { left: i.left + 10, right: i.right + 10, top: i.top - 40, bottom: i.bottom + l.h * (l.squat ? 0.6 : 0.5) - l.handH + 52 } : { ...i, left: i.left + 16, right: i.right + lobbyPanel(l) / 2 + 16, bottom: i.bottom - l.handH + 66 };
    out = { ...computeLayout(l.w, l.h, insets), cardW: l.cardW, handH: l.handH, badge: l.badge };
    lobbyCache.set(l, out);
  }
  return out;
}
/** Pixels the table moves aside for that panel. */
export const lobbyShift = (l: Layout, rtl: boolean): number => (l.portrait ? 0 : ((rtl ? 1 : -1) * lobbyPanel(l)) / 2);

export const gutter = (w: number): number => clamp(w * 0.1, 64, 150);

/** Screen slots for a hand of n cards, left to right. */
export function handSlots(l: Layout, n: number, lifted = -1): HandSlot[] {
  const { cardW: cw, insets } = l;
  const ch = cw * 1.4;
  // Landscape keeps a gutter on both sides for the action buttons.
  const side = l.portrait ? 12 : gutter(l.w);
  const left = insets.left + side;
  const right = l.w - insets.right - side;
  const middle = (left + right) / 2;
  const limit = l.portrait || !l.badge.w ? right : Math.min(right, l.w - l.badge.w - 10);
  // Next to the badge the fan may use the free side of the screen instead.
  const avail = limit - (limit < right ? insets.left + 16 : left);
  const slots: HandSlot[] = [];
  const row = (count: number, y: number, which: 0 | 1, from: number) => {
    const arc = l.portrait ? 0.018 : 0.03;
    // Tilted cards are wider than they look: their corners stick out at both ends.
    const lean = limit < right ? (ch / 2) * Math.sin(((count - 1) / 2) * arc) : 0;
    const step = count > 1 ? Math.min(cw * (l.portrait ? 0.8 : 0.66), (avail - cw - 2 * lean) / (count - 1)) : 0;
    const cx = Math.min(middle, limit - lean - (cw + step * (count - 1)) / 2);
    for (let i = 0; i < count; i++) {
      const k = i - (count - 1) / 2;
      const spread = lifted >= from && lifted < from + count && from + i !== lifted ? Math.sign(from + i - lifted) * Math.min(cw * 0.1, 9) : 0;
      slots.push({ x: cx + k * step + spread, y: y + k * k * arc * step * 0.32, rot: k * arc, row: which });
    }
  };
  const bottom = l.h - insets.bottom;
  if (l.portrait && n > 7) {
    const back = Math.ceil(n / 2);
    row(back, bottom - ch * (l.squat ? 0.92 : 1.02), 0, 0);
    row(n - back, bottom - ch * 0.5, 1, back);
  } else row(n, bottom - ch * (l.portrait ? 0.62 : 0.45), 0, 0);
  return slots;
}

/** Converts a screen slot to a world point on the hand plane in front of the lens. */
export function handPoint(l: Layout, s: XY, depth = HAND_DIST, out = new Vector3()): Vector3 {
  const half = Math.tan((l.camera.fov * Math.PI) / 360) * depth;
  out.set(((s.x / l.w) * 2 - 1) * half * (l.w / l.h), (1 - (s.y / l.h) * 2) * half, -depth);
  return out.applyMatrix4(l.cam.matrixWorld);
}
/** World scale that makes a unit card appear `px` pixels wide at the given depth. */
export const handScale = (l: Layout, px = l.cardW, depth = HAND_DIST): number =>
  (px * 2 * Math.tan((l.camera.fov * Math.PI) / 360) * depth) / l.h;

// ---- table spots -------------------------------------------------------------

export const trickSpot = (l: Layout, rel: number): { x: number; z: number; rot: number } => {
  const k = l.tableScale;
  const [dx, dz] = DIR[rel]!;
  return { x: dx * 1.12 * k, z: dz * 0.82 * k + (dx ? 0.02 : 0), rot: [-0.05, -0.11, 0.06, 0.1][rel]! };
};
export const medalSpot = (l: Layout, rel: number): { x: number; z: number } => {
  const [dx, dz] = DIR[rel]!;
  return { x: dx * (l.a + RAIL * 0.5), z: dz * (l.b + RAIL * 0.5) };
};
/** Middle of a hidden hand lying in front of its owner. */
export const fanSpot = (l: Layout, rel: number): { x: number; z: number; rot: number } => {
  const [dx, dz] = DIR[rel]!;
  return { x: dx * (l.a - 0.95), z: dz * (l.b - 0.92), rot: [0, Math.PI / 2, Math.PI, -Math.PI / 2][rel]! };
};
/** The dealer's side of the table, where the deck waits. */
export const deckSpot = (l: Layout, rel: number): { x: number; z: number } => {
  const [dx, dz] = DIR[rel]!;
  return { x: dx * l.a * (l.portrait ? 0.68 : 0.55) - dz * 1.35, z: dz * l.b * 0.52 + dx * l.b * (l.portrait ? 0.34 : 0.66) };
};
/** Collected tricks: ours bottom right, theirs top left. Three players each have the corner to their right. */
const corner = (side: number, n: Players): [number, number] => (side === 0 ? [1, 1] : n === 3 && side === 1 ? [1, -1] : [-1, -1]);
export const pileSpot = (l: Layout, side: number, n: Players): { x: number; z: number } => {
  const [sx, sz] = corner(side, n);
  return { x: sx * l.a * 0.7, z: sz * l.b * 0.66 };
};
/** Two players: the stock, the card on offer, and what has been thrown away. */
export const STOCK = { x: -0.85, z: -0.3 };
export const offerSpot = (l: Layout, mine: boolean): { x: number; z: number; scale: number } => ({ x: mine && l.portrait ? 0.95 : 0.8, z: -0.3, scale: !mine ? 0.95 : l.portrait ? 1.95 : 1.45 });
export const goneSpot = (l: Layout): { x: number; z: number } => ({ x: -l.a * 0.74, z: -0.1 });
/** Turquoise stones set into the rail beside each side's pile. */
export const stoneSpots = (l: Layout, side: number, n: Players): { x: number; z: number }[] =>
  Array.from({ length: 7 }, (_, i) => {
    const mid = l.portrait ? Math.PI * 0.2 : Math.PI * 0.27;
    const [sx, sz] = corner(side, n);
    const t = (sx === sz ? (sx > 0 ? mid : Math.PI + mid) : -mid) + (i - 3) * (l.portrait ? 0.075 : 0.085) * -1;
    const [x, z] = rim(l.a, l.b, t, RAIL * 0.5);
    return { x, z };
  });
