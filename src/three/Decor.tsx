import { useEffect, useMemo, useRef } from 'react';
import { BufferAttribute, BufferGeometry, Color, IcosahedronGeometry, Object3D, Shape, ShapeGeometry, SphereGeometry, type InstancedMesh, type Matrix4 } from 'three';
import type { Layout } from '@/table/layout';
import { Baked } from './Baked';
import { lathe } from './geometry';
import { wake } from './pump';
import { canvasTexture } from './textures';
import type { TableTheme } from './theme';

const FLOOR = -2.6;
const RING = 15.5;
const ARCHES = 12;
const GLASS = ['#d2352f', '#1b8a83', '#f2bd45', '#2f62b8', '#e8752b', '#3f9a56'];
const dummy = new Object3D();

/** Along the arcade: coloured windows, a string of bulbs and geraniums. */
export function Surroundings({ phone }: { phone: boolean }) {
  return (
    <>
      <Windows />
      <Bulbs />
      <Geraniums phone={phone} />
    </>
  );
}

/** Teahouse things around the table: samovars and valve radios. */
export function Decor({ l, theme, phone, shadows }: { l: Layout; theme: TableTheme; phone: boolean; shadows: boolean }) {
  const side = l.a + 2.85;
  const how = { theme, phone, shadows };
  return (
    <>
      <Stand at={[side, -2.1]} {...how} cloth="#c42b2b"><Samovar /></Stand>
      <Stand at={[-side, -2]} {...how} cloth="#17717a" turn={0.62}><Radio /></Stand>
      <Stand at={[1.7, -(l.b + 4)]} {...how} cloth="#c42b2b" turn={0.2}><Samovar /></Stand>
      <Stand at={[-3.4, -(l.b + 4)]} {...how} cloth="#f2bd45" turn={0.3}><Radio /></Stand>
    </>
  );
}

/** Copies one matrix per item into an instanced mesh. */
function useInstances(count: number, place: (i: number) => Matrix4, color?: (i: number) => string) {
  const ref = useRef<InstancedMesh>(null);
  useEffect(() => {
    const m = ref.current;
    if (!m) return;
    for (let i = 0; i < count; i++) {
      m.setMatrixAt(i, place(i));
      if (color) m.setColorAt(i, new Color(color(i)));
    }
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    wake(200);
    // The callbacks only read constants.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count]);
  return ref;
}
const put = (x: number, y: number, z: number, ry = 0, k: number | [number, number, number] = 1) => {
  dummy.position.set(x, y, z);
  dummy.rotation.set(0, ry, 0);
  if (typeof k === 'number') dummy.scale.setScalar(k);
  else dummy.scale.set(...k);
  dummy.updateMatrix();
  return dummy.matrix;
};

/** Orosi: fan-shaped stained glass in the head of every arch. */
function Windows() {
  const w = 2 * RING * Math.tan(Math.PI / ARCHES);
  const geo = useMemo(() => {
    const h = 8.4;
    const iw = w * 0.38;
    // Only the pointed head is glazed, so the sky stays open underneath.
    const y = h * 0.655;
    const arch = new Shape();
    arch.moveTo(-iw, h * 0.52);
    arch.bezierCurveTo(-iw, h * 0.72, -iw * 0.45, h * 0.8, 0, h * 0.88);
    arch.bezierCurveTo(iw * 0.45, h * 0.8, iw, h * 0.72, iw, h * 0.52);
    const g = new ShapeGeometry(new Shape(arch.getPoints(24).filter((p) => p.y >= y)), 1);
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / (2 * iw) + 0.5, (uv.getY(i) - y) / (h * 0.24));
    return g;
  }, [w]);
  const map = useMemo(
    () =>
      canvasTexture(512, 384, (c) => {
        c.lineWidth = 9;
        c.strokeStyle = '#4a2412';
        c.lineJoin = 'round';
        const rings = [0, 78, 170, 262, 420];
        for (let r = 1; r < rings.length; r++) {
          const n = 4 + r * 2;
          for (let i = 0; i < n; i++) {
            c.beginPath();
            c.arc(256, 384, rings[r]!, Math.PI + (i / n) * Math.PI, Math.PI + ((i + 1) / n) * Math.PI);
            c.arc(256, 384, rings[r - 1]!, Math.PI + ((i + 1) / n) * Math.PI, Math.PI + (i / n) * Math.PI, true);
            c.closePath();
            c.fillStyle = GLASS[(i * (r % 2 ? 1 : 5) + r * 2) % 6]!;
            c.fill();
            c.stroke();
          }
        }
        c.lineWidth = 26;
        c.strokeRect(0, 0, 512, 384);
      }),
    [],
  );
  const ref = useInstances(ARCHES, (i) => {
    const t = ((i + 0.5) / ARCHES) * Math.PI * 2;
    return put(Math.sin(t) * (RING - 0.3), FLOOR, Math.cos(t) * (RING - 0.3), t + Math.PI);
  });
  return (
    <instancedMesh ref={ref} args={[geo, undefined, ARCHES]} frustumCulled={false}>
      <meshBasicMaterial map={map} side={2} color="#f4ecdc" />
    </instancedMesh>
  );
}

const PER = 9;
const bulbAt = (n: number): [number, number, number] => {
  const arch = Math.floor(n / PER);
  const k = (n % PER) / PER;
  const p = [arch, arch + 1].map((i) => [Math.sin((i / ARCHES) * Math.PI * 2) * 14.4, Math.cos((i / ARCHES) * Math.PI * 2) * 14.4]);
  return [p[0]![0]! + (p[1]![0]! - p[0]![0]!) * k, 4.1 - Math.sin(k * Math.PI) * 1.25, p[0]![1]! + (p[1]![1]! - p[0]![1]!) * k];
};

/** Coloured bulbs on a sagging wire, the way streets are dressed for a wedding. */
function Bulbs() {
  const count = ARCHES * PER;
  const geo = useMemo(() => new SphereGeometry(0.13, 10, 8), []);
  const wire = useMemo(() => {
    const p = new Float32Array((count + 1) * 3);
    for (let i = 0; i <= count; i++) p.set([bulbAt(i % count)[0], bulbAt(i % count)[1] + 0.13, bulbAt(i % count)[2]], i * 3);
    return new BufferGeometry().setAttribute('position', new BufferAttribute(p, 3));
  }, [count]);
  const ref = useInstances(count, (i) => put(...bulbAt(i), 0, [1, 1.25, 1]), (i) => ['#ff5a4d', '#ffd45e', '#3fc7bd', '#fff2c9', '#ff9a3d'][i % 5]!);
  return (
    <>
      <instancedMesh ref={ref} args={[geo, undefined, count]} frustumCulled={false}>
        <meshBasicMaterial />
      </instancedMesh>
      <lineLoop geometry={wire} frustumCulled={false}>
        <lineBasicMaterial color="#17303a" />
      </lineLoop>
    </>
  );
}

const POTS = 24;
const potAt = (i: number): [number, number, number] => {
  const t = (Math.floor(i / 2) / ARCHES) * Math.PI * 2 + (i % 2 ? 0.075 : -0.075);
  return [Math.sin(t) * 13.9, i % 2 ? 0.86 : 1.06, Math.cos(t) * 13.9];
};

/** Geranium pots at the foot of every pillar. */
function Geraniums({ phone }: { phone: boolean }) {
  const pot = useMemo(() => lathe([[0.001, 0], [0.34, 0], [0.46, 0.66], [0.54, 0.66], [0.55, 0.86], [0.46, 0.86], [0.44, 0.72], [0.001, 0.72]], 14), []);
  const leaf = useMemo(() => new IcosahedronGeometry(0.6, 1), []);
  const bloom = useMemo(() => new IcosahedronGeometry(0.16, 0), []);
  const pots = useInstances(POTS, (i) => { const [x, k, z] = potAt(i); return put(x, FLOOR, z, i, k); }, (i) => ['#c9592f', '#d98a3c', '#2f7f8c'][i % 3]!);
  const leaves = useInstances(POTS, (i) => { const [x, k, z] = potAt(i); return put(x, FLOOR + 1.18 * k, z, i * 1.7, [k, k * 0.78, k]); }, (i) => (i % 2 ? '#3a8a4c' : '#2f7a45'));
  const blooms = useInstances(POTS * 7, (n) => {
    const [x, k, z] = potAt(Math.floor(n / 7));
    const a = n * 2.4;
    const r = n % 7 === 0 ? 0 : 0.42;
    return put(x + Math.cos(a) * r * k, FLOOR + (n % 7 === 0 ? 1.68 : 1.42 + ((n * 7) % 5) * 0.045) * k, z + Math.sin(a) * r * k, n, k);
  }, (n) => (Math.floor(n / 7) % 3 === 1 ? '#f28aa0' : '#d8302c'));
  return (
    <>
      <instancedMesh ref={pots} args={[pot, undefined, POTS]} frustumCulled={false}>{phone ? <meshLambertMaterial /> : <meshStandardMaterial roughness={0.85} />}</instancedMesh>
      <instancedMesh ref={leaves} args={[leaf, undefined, POTS]} frustumCulled={false}>{phone ? <meshLambertMaterial flatShading /> : <meshStandardMaterial roughness={0.9} flatShading />}</instancedMesh>
      <instancedMesh ref={blooms} args={[bloom, undefined, POTS * 7]} frustumCulled={false}>{phone ? <meshLambertMaterial flatShading /> : <meshStandardMaterial roughness={0.7} flatShading />}</instancedMesh>
    </>
  );
}

/** Low eight-sided table with a cloth, to put things on. */
function Stand({ at, theme, phone, shadows, cloth, turn = 0, children }: { at: [number, number]; theme: TableTheme; phone: boolean; shadows: boolean; cloth: string; turn?: number; children: React.ReactNode }) {
  return (
    <group position={[at[0], FLOOR, at[1]]} rotation-y={turn}>
      <Baked key={theme.wood[2]} shadows={shadows} matte={phone}>
      <mesh position-y={0.8} castShadow>
        <cylinderGeometry args={[1.02, 0.86, 1.6, 8]} />
        <meshStandardMaterial color={theme.wood[2]} roughness={0.7} flatShading />
      </mesh>
      <mesh position-y={1.66} receiveShadow castShadow>
        <cylinderGeometry args={[1.22, 1.22, 0.12, 8]} />
        <meshStandardMaterial color={cloth} roughness={0.95} flatShading />
      </mesh>
      <mesh position-y={1.725} rotation-x={-Math.PI / 2}>
        <ringGeometry args={[0.98, 1.08, 8, 1, Math.PI / 8]} />
        <meshStandardMaterial color="#fbf0d6" roughness={0.95} />
      </mesh>
      <group position-y={1.72}>{children}</group>
      </Baked>
    </group>
  );
}

const Brass = ({ color = '#efb94e' }: { color?: string }) => <meshStandardMaterial color={color} metalness={0.82} roughness={0.27} emissive={color} emissiveIntensity={0.14} />;

function Samovar() {
  const geo = useMemo(
    () => ({
      body: lathe([[0.001, 0], [0.5, 0], [0.52, 0.08], [0.34, 0.16], [0.2, 0.3], [0.24, 0.42], [0.46, 0.62], [0.58, 0.9], [0.6, 1.2], [0.5, 1.42], [0.34, 1.5], [0.4, 1.56], [0.4, 1.62], [0.24, 1.66], [0.2, 1.82], [0.3, 1.88], [0.001, 1.88]], 28),
      band: lathe([[0.585, 0.98], [0.615, 1.0], [0.62, 1.14], [0.59, 1.16]], 28),
      pot: lathe([[0.001, 0], [0.2, 0], [0.34, 0.16], [0.36, 0.3], [0.24, 0.46], [0.14, 0.5], [0.15, 0.54], [0.05, 0.6], [0.06, 0.66], [0.001, 0.7]], 22),
      tray: lathe([[0.001, 0], [0.84, 0], [0.92, 0.07], [0.9, 0.08], [0.82, 0.025], [0.001, 0.025]], 28),
    }),
    [],
  );
  return (
    <group>
      <mesh geometry={geo.tray} receiveShadow><Brass color="#d9a441" /></mesh>
      <group position-y={0.03}>
        <mesh geometry={geo.body} castShadow><Brass /></mesh>
        <mesh geometry={geo.band}><meshStandardMaterial color="#17717a" roughness={0.4} side={2} /></mesh>
        {[-1, 1].map((k) => (
          <mesh key={k} position={[k * 0.68, 1.12, 0]} rotation-y={0}>
            <torusGeometry args={[0.17, 0.045, 8, 18]} />
            <meshStandardMaterial color="#5a2a14" roughness={0.6} />
          </mesh>
        ))}
        <mesh position={[0, 0.62, 0.55]} rotation-x={Math.PI / 2}>
          <cylinderGeometry args={[0.045, 0.06, 0.34, 10]} />
          <Brass />
        </mesh>
        <mesh position={[0, 0.76, 0.64]}>
          <boxGeometry args={[0.22, 0.07, 0.07]} />
          <meshStandardMaterial color="#c42b2b" roughness={0.5} />
        </mesh>
        {/* The teapot keeps warm on top. */}
        <group position-y={1.88}>
          <mesh geometry={geo.pot} castShadow><meshStandardMaterial color="#fbf0d6" roughness={0.35} /></mesh>
          <mesh position-y={0.2}><cylinderGeometry args={[0.365, 0.355, 0.1, 22, 1, true]} /><meshStandardMaterial color="#c42b2b" roughness={0.4} /></mesh>
          <mesh position={[0.42, 0.28, 0]} rotation-z={-0.8}><cylinderGeometry args={[0.04, 0.075, 0.34, 8]} /><meshStandardMaterial color="#fbf0d6" roughness={0.35} /></mesh>
          <mesh position={[-0.37, 0.26, 0]}><torusGeometry args={[0.13, 0.032, 8, 14]} /><meshStandardMaterial color="#fbf0d6" roughness={0.35} /></mesh>
        </group>
      </group>
    </group>
  );
}

/** Valve radio with a cloth front, a glowing dial and two knobs. */
function Radio() {
  const front = useMemo(
    () =>
      canvasTexture(512, 320, (c) => {
        c.fillStyle = '#b5622b';
        c.fillRect(0, 0, 512, 320);
        c.fillStyle = '#e9cf94';
        c.beginPath();
        c.roundRect(26, 24, 460, 180, 26);
        c.fill();
        c.strokeStyle = '#c9a45e';
        c.lineWidth = 3;
        for (let x = 34; x < 484; x += 10) {
          c.beginPath();
          c.moveTo(x, 28);
          c.lineTo(x, 200);
          c.stroke();
        }
        c.lineWidth = 9;
        c.strokeStyle = '#5a2a14';
        c.beginPath();
        c.roundRect(26, 24, 460, 180, 26);
        c.stroke();
        c.fillStyle = '#ffe7a3';
        c.beginPath();
        c.roundRect(120, 226, 272, 70, 10);
        c.fill();
        c.lineWidth = 6;
        c.stroke();
        c.fillStyle = '#17404a';
        for (let i = 0; i < 17; i++) c.fillRect(138 + i * 14.5, 240, 3, i % 4 ? 12 : 22);
        c.font = '400 34px Lalezar, sans-serif';
        c.textAlign = 'center';
        c.fillText('رادیو تهران', 256, 290);
        c.fillStyle = '#c42b2b';
        c.fillRect(300, 232, 5, 58);
      }),
    [],
  );
  return (
    <group position-y={0.62}>
      <mesh castShadow>
        <boxGeometry args={[1.75, 1.1, 0.72]} />
        <meshStandardMaterial color="#8f4520" roughness={0.45} />
      </mesh>
      <mesh position={[0, 0.58, 0]} castShadow>
        <boxGeometry args={[1.55, 0.1, 0.62]} />
        <meshStandardMaterial color="#a8562a" roughness={0.45} />
      </mesh>
      <mesh position-z={0.365}>
        <planeGeometry args={[1.66, 1.02]} />
        <meshStandardMaterial map={front} emissiveMap={front} emissive="#ffffff" emissiveIntensity={0.25} roughness={0.7} />
      </mesh>
      {[-0.62, 0.62].map((x) => (
        <mesh key={x} position={[x, -0.32, 0.42]} rotation-x={Math.PI / 2}>
          <cylinderGeometry args={[0.13, 0.14, 0.12, 16]} />
          <Brass />
        </mesh>
      ))}
      <mesh position={[0.6, 1.1, -0.2]} rotation-z={-0.35}>
        <cylinderGeometry args={[0.012, 0.02, 1.2, 6]} />
        <Brass />
      </mesh>
      {/* A doily and a bowl of pomegranates, because the top of a radio is never empty. */}
      <mesh position-y={0.645}><cylinderGeometry args={[0.44, 0.44, 0.02, 20]} /><meshStandardMaterial color="#fff6df" roughness={0.95} /></mesh>
      {[[-0.16, 0.1], [0.17, 0.08], [0, -0.16]].map(([x, z], i) => (
        <mesh key={i} position={[x!, 0.82, z!]} castShadow>
          <sphereGeometry args={[0.17, 14, 12]} />
          <meshStandardMaterial color="#c22a2a" roughness={0.35} />
        </mesh>
      ))}
    </group>
  );
}
