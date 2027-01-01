import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { AdditiveBlending, Color, DoubleSide, MeshBasicMaterial, ShaderMaterial, type Group, type InstancedMesh, type Mesh, Object3D } from 'three';
import { SUITS, sideOf, teamsOf, type Players, type Suit } from '@/game';
import { isDecider } from '@/session/effects';
import { useGame } from '@/stores/gameStore';
import { effectiveAnim } from '@/stores/settingsStore';
import { RAIL, stoneSpots, type Layout } from '@/table/layout';
import { useFx } from './fx';
import { makeFeltGeometry, makeSuitGeometry, sweep } from './geometry';
import { timeline, wake } from './pump';
import type { Budget } from './quality';
import { feltTexture, woodTexture } from './textures';
import type { TableTheme } from './theme';

const WOOD: [number, number][] = [
  [-0.02, -0.02], [0.0, 0.09], [0.05, 0.15], [0.13, 0.185], [RAIL * 0.5, 0.2], [RAIL - 0.13, 0.185], [RAIL - 0.04, 0.13], [RAIL, 0.03], [RAIL - 0.02, -0.12], [RAIL - 0.12, -0.24], [RAIL - 0.4, -0.34], [0.05, -0.36],
];
const strip = (from: number, to: number, y: number): [number, number][] => [[from, y - 0.012], [from + 0.006, y + 0.008], [to - 0.006, y + 0.008], [to, y - 0.012]];

export function Table({ l, theme, budget }: { l: Layout; theme: TableTheme; budget: Budget }) {
  const { a, b } = l;
  const geo = useMemo(
    () => ({
      felt: makeFeltGeometry(a, b),
      wood: sweep(a, b, WOOD),
      brassIn: sweep(a, b, strip(-0.035, 0.03, 0.045)),
      brassOut: sweep(a, b, strip(RAIL - 0.17, RAIL - 0.125, 0.187)),
      brassMid: sweep(a, b, strip(0.115, 0.15, 0.186)),
      inlay: sweep(a, b, strip(0.15, 0.185, 0.191)),
      skirt: sweep(a, b, strip(RAIL - 0.13, RAIL - 0.07, -0.25)),
    }),
    [a, b],
  );
  useEffect(() => () => Object.values(geo).forEach((g) => g.dispose()), [geo]);
  const felt = useMemo(() => feltTexture(theme, a, b, budget.felt), [theme, a, b, budget.felt]);
  const wood = useMemo(() => woodTexture(theme), [theme]);
  useEffect(() => () => felt.dispose(), [felt]);
  useEffect(() => () => wood.dispose(), [wood]);
  useEffect(() => wake(400), [felt, wood, geo]);
  const metal = <meshStandardMaterial color={theme.metal} metalness={1} roughness={theme.metalRough} />;

  return (
    <group>
      <mesh geometry={geo.felt} receiveShadow>
        {budget.phone ? (
          <meshLambertMaterial key="flat" map={felt} emissive={theme.key} emissiveIntensity={0.035} />
        ) : budget.level === 'low' || budget.level === 'medium' ? (
          <meshStandardMaterial key="std" map={felt} roughness={0.96} />
        ) : (
          <meshPhysicalMaterial key="phys" map={felt} roughness={0.95} sheen={0.55} sheenRoughness={0.55} sheenColor={theme.felt} />
        )}
      </mesh>
      <mesh geometry={geo.wood} castShadow receiveShadow>
        {budget.phone ? <meshStandardMaterial key="std" map={wood} roughness={0.34} /> : <meshPhysicalMaterial key="phys" map={wood} roughness={0.42} clearcoat={budget.level === 'low' ? 0 : 0.6} clearcoatRoughness={0.28} />}
      </mesh>
      {(['brassIn', 'brassOut', 'brassMid', 'skirt'] as const).map((k) => (
        <mesh key={k} geometry={geo[k]}>{metal}</mesh>
      ))}
      <mesh geometry={geo.inlay}>
        <meshStandardMaterial color={theme.accent} emissive={theme.accent} emissiveIntensity={0.25} roughness={0.3} />
      </mesh>
      <mesh position={[0, -1.35, 0]} receiveShadow castShadow>
        <cylinderGeometry args={[0.7, 1.5, 2.2, 8]} />
        <meshStandardMaterial map={wood} roughness={0.5} />
      </mesh>
      <Stones l={l} theme={theme} />
      <PulsePlane l={l} />
      <TrumpStamp l={l} theme={theme} />
    </group>
  );
}

const dummy = new Object3D();

/** Seven stones per side; one more lights up with every trick won. */
function Stones({ l, theme }: { l: Layout; theme: TableTheme }) {
  const tricks = useGame((s) => s.view?.tricks);
  const you = useGame((s) => s.view?.you ?? 0);
  const n = useGame((s) => (s.view?.players ?? s.room?.config.players ?? 4) as Players);
  return (
    <>
      {teamsOf(n).map((team) => {
        const side = sideOf(team, you, n);
        return <StoneRow key={`${n}-${side}`} l={l} side={side} n={n} count={Math.min(7, tricks?.[team] ?? 0)} theme={theme} />;
      })}
    </>
  );
}

function StoneRow({ l, side, n, count, theme }: { l: Layout; side: number; n: Players; count: number; theme: TableTheme }) {
  const spots = useMemo(() => stoneSpots(l, side, n), [l, side, n]);
  const sockets = useRef<InstancedMesh>(null);
  const wells = useRef<InstancedMesh>(null);
  const lit = useRef<Group>(null);
  useEffect(() => {
    const m = sockets.current;
    const w = wells.current;
    if (!m || !w) return;
    spots.forEach((s, i) => {
      dummy.position.set(s.x, 0.195, s.z);
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
      w.setMatrixAt(i, dummy.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
    w.instanceMatrix.needsUpdate = true;
    wake(300);
  }, [spots]);
  const before = useRef(0);
  useEffect(() => {
    const stone = lit.current?.children[count - 1];
    if (stone && count > before.current && effectiveAnim() !== 'instant') {
      const tl = timeline().fromTo(stone.scale, { x: 0.01, y: 0.01, z: 0.01 }, { x: 1, y: 1, z: 1, duration: 0.7, ease: 'elastic.out(1,0.5)' }, 0.45);
      before.current = count;
      return () => void tl.progress(1);
    }
    before.current = count;
    wake(300);
    return undefined;
  }, [count]);
  return (
    <>
      <instancedMesh ref={sockets} args={[undefined, undefined, 7]}>
        <torusGeometry args={[0.105, 0.022, 8, 20]} />
        <meshStandardMaterial color={theme.metal} metalness={1} roughness={0.35} />
      </instancedMesh>
      <instancedMesh ref={wells} args={[undefined, undefined, 7]}>
        <circleGeometry args={[0.095, 16]} />
        <meshStandardMaterial color="#0b1a1c" roughness={0.5} />
      </instancedMesh>
      <group ref={lit}>
        {spots.slice(0, count).map((s, i) => (
          <group key={i} position={[s.x, 0.2, s.z]}>
            <mesh scale={[1, 0.55, 1]}>
              <sphereGeometry args={[0.095, 18, 12]} />
              <meshStandardMaterial color="#28b8b1" emissive="#28e0d6" emissiveIntensity={1.5} roughness={0.2} />
            </mesh>
            <mesh rotation-x={-Math.PI / 2} position-y={0.012}>
              <circleGeometry args={[0.26, 20]} />
              <meshBasicMaterial color="#28d8cf" transparent opacity={0.16} blending={AdditiveBlending} depthWrite={false} />
            </mesh>
          </group>
        ))}
      </group>
    </>
  );
}

const PULSE = {
  vertex: /* glsl */ `varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragment: /* glsl */ `
    varying vec2 vP; uniform vec2 uHalf; uniform vec3 uColor; uniform float uT; uniform float uKind; uniform float uGlow;
    void main(){
      vec2 q = abs(vP) / uHalf;
      float r = pow(pow(q.x, 3.0) + pow(q.y, 3.0), 1.0 / 3.0);
      if (r > 1.09) discard;
      float a = 0.0;
      if (uKind < 0.5) {
        float ring = exp(-pow((r - uT * 1.15) * 9.0, 2.0));
        a = ring * (1.0 - uT) * 0.55;
      } else if (uKind < 1.5) {
        float rim = exp(-pow((r - 1.03) * 34.0, 2.0));
        float ang = atan(vP.y, vP.x) / 6.28318 + 0.5;
        float d = abs(fract(ang - uT * 1.3 + 0.5) - 0.5);
        a = rim * (exp(-d * d * 90.0) + 0.25) * sin(min(1.0, uT) * 3.1416) * 1.3;
      } else {
        float ring = exp(-pow((r - uT * 1.2) * 4.2, 2.0));
        a = (ring * 0.7 + exp(-r * 3.0) * 0.4) * (1.0 - uT);
      }
      // Standing glow for the deciding trick.
      a += uGlow * exp(-pow((r - 1.03) * 20.0, 2.0));
      gl_FragColor = vec4(uColor * a, a);
    }`,
};

function PulsePlane({ l }: { l: Layout }) {
  const mesh = useRef<Mesh>(null);
  const mat = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: PULSE.vertex, fragmentShader: PULSE.fragment, transparent: true, depthWrite: false, blending: AdditiveBlending,
        uniforms: { uHalf: { value: [1, 1] }, uColor: { value: new Color('#28b8b1') }, uT: { value: 1 }, uKind: { value: 0 }, uGlow: { value: 0 } },
      }),
    [],
  );
  useEffect(() => () => mat.dispose(), [mat]);
  mat.uniforms.uHalf!.value = [l.a, l.b];
  const p = useFx((s) => s.pulse);
  const decider = useGame((s) => !!s.view && isDecider(s.view));
  useEffect(() => {
    if (!p || effectiveAnim() === 'instant') return;
    mat.uniforms.uColor!.value.set(p.color);
    mat.uniforms.uKind!.value = p.kind === 'ripple' ? 0 : p.kind === 'rim' ? 1 : 2;
    const tl = timeline().fromTo(mat.uniforms.uT!, { value: 0 }, { value: 1, duration: p.kind === 'rim' ? 0.9 : 1.2, ease: 'power1.out' });
    return () => void tl.kill();
  }, [p, mat]);
  useFrame(({ clock }) => {
    const u = mat.uniforms.uGlow!;
    const want = decider ? 0.34 + (effectiveAnim() === 'full' ? Math.sin(clock.elapsedTime * 2.4) * 0.16 : 0) : 0;
    u.value += (want - u.value) * 0.08;
    if (decider) mat.uniforms.uColor!.value.set('#d4af73');
    if (mesh.current) mesh.current.visible = u.value > 0.004 || mat.uniforms.uT!.value < 1;
  });
  return (
    <mesh ref={mesh} material={mat} rotation-x={-Math.PI / 2} position-y={0.206} renderOrder={2}>
      <planeGeometry args={[l.a * 2.3, l.b * 2.3]} />
    </mesh>
  );
}

/** The called suit, stamped into the middle of the medallion for the whole hand. */
function TrumpStamp({ l, theme }: { l: Layout; theme: TableTheme }) {
  const trump = useGame((s) => s.view?.trump ?? null);
  const geos = useMemo(() => Object.fromEntries(SUITS.map((s) => [s, makeSuitGeometry(s)])) as Record<Suit, ReturnType<typeof makeSuitGeometry>>, []);
  const g = useRef<Mesh>(null);
  const halo = useRef<MeshBasicMaterial>(null);
  useEffect(() => {
    if (!g.current || !trump) return;
    const k = 0.46 * l.tableScale;
    const tl = timeline({ delay: effectiveAnim() === 'full' ? 0.95 : 0 });
    tl.fromTo(g.current.scale, { x: 0, y: 0 }, { x: k, y: k, duration: 0.45, ease: 'back.out(2)' });
    if (halo.current) tl.fromTo(halo.current, { opacity: 0.55 }, { opacity: 0.05, duration: 1.2 }, 0);
    return () => void tl.progress(1);
  }, [trump, l.tableScale]);
  if (!trump) return null;
  return (
    <group rotation-x={-Math.PI / 2} position-y={0.004}>
      <mesh>
        <circleGeometry args={[0.78 * l.tableScale, 40]} />
        <meshBasicMaterial ref={halo} color={theme.line} transparent opacity={0.05} blending={AdditiveBlending} depthWrite={false} side={DoubleSide} />
      </mesh>
      <mesh ref={g} geometry={geos[trump]} scale={[0.46 * l.tableScale, 0.46 * l.tableScale, 0.04]}>
        <meshStandardMaterial color={theme.metal} metalness={1} roughness={0.32} />
      </mesh>
    </group>
  );
}
