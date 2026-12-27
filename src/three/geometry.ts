import { BufferGeometry, ExtrudeGeometry, Float32BufferAttribute, LatheGeometry, Shape, Vector2 } from 'three';
import { SUIT_PATHS } from '@/art/suits';
import type { Suit } from '@/game';
import { CARD_H, CARD_W, rim } from '@/table/layout';

export const CARD_T = 0.012;

/**
 * One card: rounded, with real thickness. Group 0 is the face together with the
 * ivory edge (which samples the blank rim of the face texture), group 1 the back.
 */
export function makeCardGeometry(face = true): BufferGeometry {
  const r = 0.065;
  const outline: [number, number][] = [];
  const steps = 5;
  for (const [cx, cy, a0] of [[1, 1, 0], [-1, 1, 90], [-1, -1, 180], [1, -1, 270]] as const) {
    for (let i = 0; i <= steps; i++) {
      const a = ((a0 + (90 * i) / steps) * Math.PI) / 180;
      outline.push([cx * (CARD_W / 2 - r) + Math.cos(a) * r, cy * (CARD_H / 2 - r) + Math.sin(a) * r]);
    }
  }
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const n = outline.length;
  const cap = (z: number, sign: 1 | -1) => {
    const base = pos.length / 3;
    pos.push(0, 0, z);
    nor.push(0, 0, sign);
    uv.push(0.5, 0.5);
    for (const [x, y] of outline) {
      pos.push(x, y, z);
      nor.push(0, 0, sign);
      uv.push(0.5 + (sign * x) / CARD_W, 0.5 + y / CARD_H);
    }
    for (let i = 0; i < n; i++) {
      const a = base + 1 + i;
      const b = base + 1 + ((i + 1) % n);
      if (sign > 0) idx.push(base, a, b);
      else idx.push(base, b, a);
    }
  };
  if (face) cap(CARD_T / 2, 1);
  const base = pos.length / 3;
  outline.forEach(([x, y], i) => {
    const [px, py] = outline[(i + n - 1) % n]!;
    const [qx, qy] = outline[(i + 1) % n]!;
    const len = Math.hypot(qx - px, qy - py) || 1;
    for (const z of [CARD_T / 2, -CARD_T / 2]) {
      pos.push(x, y, z);
      nor.push((qy - py) / len, -(qx - px) / len, 0);
      uv.push(0.5, 0.012);
    }
  });
  for (let i = 0; i < n; i++) {
    const a = base + i * 2;
    const b = base + ((i + 1) % n) * 2;
    idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const front = idx.length;
  cap(-CARD_T / 2, -1);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.addGroup(0, front, face ? 0 : 1);
  if (!face) {
    g.clearGroups();
    g.addGroup(0, idx.length, 1);
    return g;
  }
  g.addGroup(front, idx.length - front, 1);
  return g;
}

/** Flat felt with planar UVs covering the bounding box. */
export function makeFeltGeometry(a: number, b: number): BufferGeometry {
  const seg = 96;
  const pos = [0, 0, 0];
  const uv = [0.5, 0.5];
  const nor = [0, 1, 0];
  const idx: number[] = [];
  for (let i = 0; i < seg; i++) {
    const [x, z] = rim(a, b, (i / seg) * Math.PI * 2);
    pos.push(x, 0, z);
    nor.push(0, 1, 0);
    uv.push(0.5 + x / (2 * a), 0.5 - z / (2 * b));
    idx.push(0, 1 + ((i + 1) % seg), 1 + i);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Sweeps a cross-section (offset outwards, height) around the table outline. */
export function sweep(a: number, b: number, profile: readonly (readonly [number, number])[], seg = 128, repeat = 14): BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const m = profile.length;
  for (let i = 0; i <= seg; i++) {
    const t = (i / seg) * Math.PI * 2;
    profile.forEach(([off, y], j) => {
      const [x, z] = rim(a, b, t, off);
      pos.push(x, y, z);
      uv.push((i / seg) * repeat, j / (m - 1));
    });
  }
  for (let i = 0; i < seg; i++)
    for (let j = 0; j < m - 1; j++) {
      const p = i * m + j;
      const q = p + m;
      idx.push(p, p + 1, q, q, p + 1, q + 1);
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function suitShape(s: Suit): Shape {
  const sh = new Shape();
  for (const c of SUIT_PATHS[s]) {
    if (c[0] === 'M') sh.moveTo(c[1], -c[2]);
    else if (c[0] === 'L') sh.lineTo(c[1], -c[2]);
    else if (c[0] === 'C') sh.bezierCurveTo(c[1], -c[2], c[3], -c[4], c[5], -c[6]);
  }
  return sh;
}

export function makeSuitGeometry(s: Suit): ExtrudeGeometry {
  const g = new ExtrudeGeometry(suitShape(s), { depth: 0.22, bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.07, bevelSegments: 4, curveSegments: 14 });
  g.translate(0, 0, -0.11);
  return g;
}

/** Pointed Persian arch as an extruded frame, standing on y = 0. */
export function makeArchGeometry(w: number, h: number): ExtrudeGeometry {
  const s = new Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(w / 2, 0);
  s.lineTo(w / 2, h);
  s.lineTo(-w / 2, h);
  s.closePath();
  const iw = w * 0.38;
  const spring = h * 0.52;
  const hole = new Shape();
  hole.moveTo(-iw, 0);
  hole.lineTo(-iw, spring);
  hole.bezierCurveTo(-iw, h * 0.72, -iw * 0.45, h * 0.8, 0, h * 0.88);
  hole.bezierCurveTo(iw * 0.45, h * 0.8, iw, h * 0.72, iw, spring);
  hole.lineTo(iw, 0);
  hole.closePath();
  s.holes.push(hole);
  const g = new ExtrudeGeometry(s, { depth: 0.8, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 1, curveSegments: 12 });
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 2.4, uv.getY(i) / 2.4);
  return g;
}

/** Points of a crown wall: a tapered ring whose top edge rises into spikes. */
export function makeCrownGeometry(spikes = 7): BufferGeometry {
  const seg = spikes * 8;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= seg; i++) {
    const t = (i / seg) * Math.PI * 2;
    const k = Math.abs(((i % 8) / 8) * 2 - 1);
    const top = 0.34 + 0.4 * k ** 1.7;
    const flare = 1 + 0.2 * k;
    for (const [r, y] of [[0.5, 0], [0.54, 0.14], [0.5 * flare, top], [0.46 * flare, top], [0.47, 0.14], [0.45, 0]] as const) pos.push(Math.cos(t) * r, y, Math.sin(t) * r);
  }
  for (let i = 0; i < seg; i++)
    for (let j = 0; j < 5; j++) {
      const p = i * 6 + j;
      idx.push(p, p + 1, p + 6, p + 6, p + 1, p + 7);
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export const lathe = (pts: [number, number][], seg = 24): LatheGeometry => new LatheGeometry(pts.map(([x, y]) => new Vector2(x, y)), seg);

export function makeStarGeometry(): ExtrudeGeometry {
  const s = new Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5 + Math.PI / 2;
    const r = i % 2 ? 0.42 : 1;
    if (i) s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath();
  return new ExtrudeGeometry(s, { depth: 0.18, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.1, bevelSegments: 2 });
}
