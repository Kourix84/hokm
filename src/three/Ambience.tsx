import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, NormalBlending, Object3D, ShaderMaterial, Shape, ShapeGeometry, Vector2, type InstancedMesh, type PerspectiveCamera, type Points } from 'three';
import { sideOf, spotOf } from '@/game';
import { speed } from '@/session/effects';
import { useGame } from '@/stores/gameStore';
import { effectiveAnim } from '@/stores/settingsStore';
import { trickSpot, type Layout } from '@/table/layout';
import { pulse } from './fx';
import { wake } from './pump';
import type { Budget } from './quality';

const FLOOR = -2.6;

/** Small living things: steam over the tea, blossom in the air, sparks for a won trick. */
export function Ambience({ l, budget }: { l: Layout; budget: Budget }) {
  return (
    <>
      {budget.idleFps > 0 && budget.scenery && <Steam l={l} />}
      {budget.dust > 0 && <Blossom key={budget.dust} l={l} count={Math.round(10 + budget.dust / 4)} />}
      <Sparks l={l} count={budget.level === 'low' ? 14 : 34} />
    </>
  );
}

/** Points whose size is given in world units, with their movement worked out by the graphics chip. */
function puffs(vertex: string, fragment: string, additive: boolean): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: additive ? AdditiveBlending : NormalBlending,
    uniforms: { uT: { value: 0 }, uPx: { value: 1 }, uColor: { value: new Color('#fff3da') } },
    vertexShader: `attribute vec3 seed; uniform float uT; uniform float uPx; varying float vA; varying float vS;
      void main(){ vec3 p = position; float size = 0.0; ${vertex}
        vec4 m = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * m; gl_PointSize = uPx * size / -m.z; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uT; varying float vA; varying float vS;
      void main(){ vec2 q = gl_PointCoord - 0.5; float d = length(q) * 2.0; float a = 0.0; ${fragment}
        gl_FragColor = vec4(uColor, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
const buffer = new Vector2();
function cloud(n: number, at: (i: number) => [number, number, number]): BufferGeometry {
  const p = new Float32Array(n * 3);
  const s = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    p.set(at(i), i * 3);
    s.set([Math.random(), Math.random(), Math.random()], i * 3);
  }
  return new BufferGeometry().setAttribute('position', new BufferAttribute(p, 3)).setAttribute('seed', new BufferAttribute(s, 3));
}

const PER = 7;
function Steam({ l }: { l: Layout }) {
  const ref = useRef<Points>(null);
  const k = l.portrait ? 0.84 : 0.9;
  const geo = useMemo(() => {
    const spots: [number, number, number][] = [
      [l.a * k + 0.32, 0.48, -l.b * k - 0.12],
      [-l.a * k - 0.32, 0.48, l.b * k + 0.12],
      [l.a + 2.85, FLOOR + 4.3, -2.1],
      [1.7, FLOOR + 4.3, -(l.b + 4)],
    ];
    const g = cloud(spots.length * PER, (i) => spots[Math.floor(i / PER)]!);
    const s = g.getAttribute('seed') as BufferAttribute;
    // Evenly spaced in time; the samovars steam more than a small glass.
    for (let i = 0; i < s.count; i++) s.setXYZ(i, (i % PER) / PER, s.getY(i), i < 2 * PER ? 0.55 : 1.15);
    return g;
  }, [l, k]);
  const mat = useMemo(
    () =>
      puffs(
        `float t = fract(uT * 0.22 + seed.x); vS = seed.y;
         p += vec3(sin(t * 5.0 + seed.y * 6.3) * 0.11, t * 1.25, cos(t * 4.0 + seed.y * 9.0) * 0.07) * seed.z;
         size = (0.16 + t * 0.55) * seed.z; vA = sin(t * 3.1416) * (1.0 - t * 0.5);`,
        'float w = sin(q.x * 9.0 + vS * 20.0 + uT) * sin(q.y * 7.0 + vS * 11.0 - uT * 0.8); a = pow(max(0.0, 1.0 - d), 1.6) * (0.75 + 0.25 * w) * vA * 0.34;',
        false,
      ),
    [],
  );
  useEffect(() => () => geo.dispose(), [geo]);
  useEffect(() => () => mat.dispose(), [mat]);
  useFrame(({ clock, gl, camera }) => {
    if (!ref.current) return;
    ref.current.visible = effectiveAnim() === 'full';
    mat.uniforms.uT!.value = clock.elapsedTime;
    mat.uniforms.uPx!.value = (gl.getDrawingBufferSize(buffer).y / 2) * (camera as PerspectiveCamera).projectionMatrix.elements[5]!;
  });
  return <points ref={ref} geometry={geo} material={mat} frustumCulled={false} renderOrder={5} />;
}

const petal = new Object3D();
/** Orange blossom drifting down around the table. It never crosses the cards. */
function Blossom({ l, count }: { l: Layout; count: number }) {
  const ref = useRef<InstancedMesh>(null);
  const geo = useMemo(() => {
    const s = new Shape();
    s.moveTo(0, -0.5);
    s.bezierCurveTo(0.5, -0.2, 0.42, 0.42, 0.06, 0.5);
    s.lineTo(0, 0.4);
    s.lineTo(-0.06, 0.5);
    s.bezierCurveTo(-0.42, 0.42, -0.5, -0.2, 0, -0.5);
    return new ShapeGeometry(s, 6);
  }, []);
  const bits = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => {
        const t = (i / count) * Math.PI * 2 + Math.random();
        const out = 1.9 + Math.random() * 3.6;
        return { x: Math.cos(t) * (l.a + out), z: Math.sin(t) * (l.b + out), phase: Math.random() * 20, fall: 0.3 + Math.random() * 0.25, size: 0.13 + Math.random() * 0.08, tint: ['#fff4ea', '#ffd9dd', '#ffe9c4'][i % 3]! };
      }),
    [l, count],
  );
  useEffect(() => {
    bits.forEach((b, i) => ref.current?.setColorAt(i, new Color(b.tint)));
    if (ref.current?.instanceColor) ref.current.instanceColor.needsUpdate = true;
  }, [bits]);
  useEffect(() => () => geo.dispose(), [geo]);
  useFrame(({ clock }) => {
    const m = ref.current;
    if (!m) return;
    m.visible = effectiveAnim() === 'full';
    if (!m.visible) return;
    const now = clock.elapsedTime;
    bits.forEach((b, i) => {
      const t = now + b.phase;
      const way = 7.5;
      const y = way - ((t * b.fall) % way);
      // Grows in at the top and melts away on the ground.
      const k = Math.min(1, (way - y) * 2, y * 3);
      petal.position.set(b.x + Math.sin(t * 0.7) * 0.45, FLOOR + 0.05 + y, b.z + Math.cos(t * 0.5) * 0.4);
      petal.rotation.set(t * 0.9, t * 0.6, Math.sin(t) * 0.8);
      petal.scale.setScalar(b.size * k);
      petal.updateMatrix();
      m.setMatrixAt(i, petal.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[geo, undefined, count]} frustumCulled={false}>
      <meshLambertMaterial side={DoubleSide} emissive="#ffffff" emissiveIntensity={0.18} />
    </instancedMesh>
  );
}

const LIFE = 0.85;
/** A handful of gold thrown up by the card that takes the trick. */
function Sparks({ l, count }: { l: Layout; count: number }) {
  const ref = useRef<Points>(null);
  const born = useRef(-9);
  const geo = useMemo(() => cloud(count, () => [0, 0, 0]), [count]);
  const mat = useMemo(
    () =>
      puffs(
        `float g = seed.x * 6.2832; float go = 1.0 - pow(1.0 - uT, 2.4); vS = seed.y;
         p += vec3(cos(g) * (0.55 + seed.y * 1.15) * go, (0.25 + seed.z * 0.9) * sin(min(1.0, uT * 1.15) * 3.1416), sin(g) * (0.7 + seed.y * 1.15) * go);
         size = (0.1 + seed.z * 0.13) * (1.0 - uT * 0.55); vA = 1.0 - uT * uT;`,
        'float star = max(0.0, 1.0 - abs(q.x * q.y) * 90.0) * max(0.0, 1.0 - d); a = (star * 0.9 + pow(max(0.0, 1.0 - d), 3.0)) * vA;',
        true,
      ),
    [],
  );
  useEffect(() => () => geo.dispose(), [geo]);
  useEffect(() => () => mat.dispose(), [mat]);
  useEffect(
    () =>
      useGame.subscribe((a, b) => {
        const v = a.view;
        if (!v || v.phase !== 'trickEnd' || b.view?.phase === 'trickEnd' || b.view?.matchId !== v.matchId || effectiveAnim() !== 'full') return;
        const won = v.history.at(-1);
        if (!won) return;
        const mine = sideOf(won.winner, v.you, v.players) === 0;
        // Together with the card rising from the table.
        setTimeout(() => {
          const at = trickSpot(l, spotOf(won.winner, v.you, v.players));
          ref.current?.position.set(at.x, 0.3, at.z);
          mat.uniforms.uColor!.value.set(mine ? '#ffc94f' : '#ffb08a');
          born.current = performance.now();
          if (mine) pulse('ripple', '#d4af73');
          wake(LIFE * 1000 + 100);
        }, 780 * speed());
      }),
    [l, mat],
  );
  useFrame(({ gl, camera }) => {
    const p = ref.current;
    if (!p) return;
    const t = (performance.now() - born.current) / 1000 / LIFE;
    p.visible = born.current > 0 && t < 1;
    if (!p.visible) return;
    mat.uniforms.uT!.value = t;
    mat.uniforms.uPx!.value = (gl.getDrawingBufferSize(buffer).y / 2) * (camera as PerspectiveCamera).projectionMatrix.elements[5]!;
  });
  return <points ref={ref} geometry={geo} material={mat} frustumCulled={false} visible={false} renderOrder={6} />;
}
