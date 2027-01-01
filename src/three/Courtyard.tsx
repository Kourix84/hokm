import { useFrame } from '@react-three/fiber';
import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { AdditiveBlending, BackSide, type Group, type PerspectiveCamera, type Texture, Vector3, BufferAttribute, BufferGeometry, Color, Object3D, type InstancedMesh, type Points, type PointLight } from 'three';
import { effectiveAnim } from '@/stores/settingsStore';
import type { Layout } from '@/table/layout';
import { MATTE } from './Baked';
import { Decor, Surroundings } from './Decor';
import { lathe, makeArchGeometry } from './geometry';
import { wake } from './pump';
import type { Budget } from './quality';
import { glowTexture, rugTexture, tileTexture } from './textures';
import type { TableTheme } from './theme';

const FLOOR = -2.6;
const dummy = new Object3D();
const RING = 15.5;
const ARCHES = 12;

/** The courtyard around the table: arcade, lanterns, cypresses, rug and night sky. */
export function Courtyard({ l, theme, budget }: { l: Layout; theme: TableTheme; budget: Budget }) {
  const rug = useMemo(() => rugTexture(theme, budget.rug), [theme, budget.rug]);
  const tiles = useMemo(() => tileTexture(...theme.floor), [theme]);
  const wall = useMemo(() => tileTexture(...theme.wall), [theme]);
  const glow = useMemo(glowTexture, []);
  tiles.repeat.set(23.65, 23.65);
  useEffect(() => {
    wake(300);
    return () => [rug, tiles, wall].forEach((t) => t.dispose());
  }, [rug, tiles, wall]);

  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position-y={FLOOR} receiveShadow>
        <circleGeometry args={[34, 64]} />
        <Flat phone={budget.phone} map={tiles} roughness={0.8} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={FLOOR + 0.02} receiveShadow scale={l.portrait ? [0.78, 1.36, 1] : [1.18, 1.14, 1]}>
        <planeGeometry args={[17, 12.8]} />
        <Flat phone={budget.phone} map={rug} color="#b6b6b6" roughness={0.98} />
      </mesh>
      <Beyond l={l} radius={13.2}>
        <Sky theme={theme} />
        {budget.scenery && <Arcade wall={wall} theme={theme} phone={budget.phone} />}
        {budget.scenery && <Cypresses color={theme.tree} />}
        {budget.scenery && <Surroundings phone={budget.phone} />}
      </Beyond>
      {budget.scenery && <Decor l={l} theme={theme} phone={budget.phone} shadows={budget.shadows > 0 && !budget.phone} />}
      <Beyond l={l} radius={12}>
        <Lanterns theme={theme} glow={glow} count={budget.scenery ? 8 : 4} />
      </Beyond>
      {!budget.phone && <Glow theme={theme} />}
      <TeaGlasses l={l} theme={theme} />
      {budget.dust > 0 && <Dust key={budget.dust} count={budget.dust} glow={glow} color={theme.lantern} />}
    </group>
  );
}

/** Wide surfaces fill the screen, so on phones they get the cheapest material that still takes shadows. */
function Flat({ phone, map, color = '#ffffff', roughness }: { phone: boolean; map: Texture; color?: string; roughness: number }) {
  const tint = useMemo(() => new Color(color).multiplyScalar(MATTE), [color]);
  return phone ? <meshLambertMaterial key="l" map={map} color={tint} /> : <meshStandardMaterial key="s" map={map} color={color} roughness={roughness} />;
}

const ray = new Vector3();
/**
 * Everything standing at least `radius` away from the table. The seated camera looks down
 * and sees none of it, so it is only drawn when a corner of the picture reaches that far.
 */
function Beyond({ l, radius, children }: { l: Layout; radius: number; children: ReactNode }) {
  const g = useRef<Group>(null);
  useFrame(({ camera }) => {
    if (!g.current) return;
    const c = camera as PerspectiveCamera;
    c.updateMatrixWorld();
    // On phones the seated camera stands further back. Bits of wall in the corners would only look like mistakes.
    if ((l.portrait || l.h < 500) && c.position.y > l.camera.pos.y * 0.7) {
      g.current.visible = false;
      return;
    }
    g.current.visible = CORNERS.some(([x, y]) => {
      ray.set(x, y, 0.5).unproject(c).sub(c.position);
      if (ray.y >= -1e-4) return true;
      const k = (FLOOR - c.position.y) / ray.y;
      return Math.hypot(c.position.x + ray.x * k, c.position.z + ray.z * k) > radius;
    });
  });
  return <group ref={g}>{children}</group>;
}
const CORNERS = [[-1, 1], [1, 1], [-1, -1], [1, -1]] as const;

const SKY = {
  vertex: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  /* A printed sky: sun rays, a flat sun and Mount Damavand with its snow cap. Everything sits towards -z, opposite the viewer. */
  fragment: /* glsl */ `
    varying vec3 vP; uniform vec3 a; uniform vec3 b; uniform vec3 sun; uniform vec3 rock;
    float edge(float d){ float w = fwidth(d); return smoothstep(-w, w, d); }
    void main(){
      vec2 p = vec2(vP.x, vP.y) / max(-vP.z, 0.12);
      vec2 q = p - vec2(-0.3, -0.055);
      float t = atan(q.y, q.x) * 12.0;
      vec3 c = mix(a, b, edge(sin(t)));
      c = mix(c, sun, edge(0.075 - length(q)));
      float m = 0.03 - abs(p.x + 0.63) * 0.55 + 0.006 * sin(p.x * 60.0);
      float n = -0.075 + 0.028 * sin(p.x * 9.0 + 1.0) + 0.008 * sin(p.x * 31.0);
      vec3 hill = mix(rock, vec3(0.97, 0.93, 0.82), edge(p.y + 0.045 - 0.02 * abs(fract(p.x * 20.0) * 2.0 - 1.0)));
      c = mix(c, hill, edge(m - p.y));
      c = mix(c, mix(rock, vec3(0.97, 0.93, 0.82), 0.4), edge(n - p.y));
      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
    }`,
};
function Sky({ theme }: { theme: TableTheme }) {
  const uniforms = useMemo(() => ({ a: { value: new Color(theme.sky[0]) }, b: { value: new Color(theme.sky[1]) }, sun: { value: new Color(theme.sun) }, rock: { value: new Color(theme.mountain) } }), [theme]);
  return (
    <mesh>
      <sphereGeometry args={[60, 24, 16]} />
      <shaderMaterial key={theme.sun + theme.mountain} side={BackSide} depthWrite={false} uniforms={uniforms} vertexShader={SKY.vertex} fragmentShader={SKY.fragment} />
    </mesh>
  );
}

function Arcade({ wall, theme, phone }: { wall: ReturnType<typeof tileTexture>; theme: TableTheme; phone: boolean }) {
  const ref = useRef<InstancedMesh>(null);
  const w = 2 * RING * Math.tan(Math.PI / ARCHES);
  const geo = useMemo(() => makeArchGeometry(w, 8.4), [w]);
  useEffect(() => {
    for (let i = 0; i < ARCHES; i++) {
      const t = ((i + 0.5) / ARCHES) * Math.PI * 2;
      dummy.position.set(Math.sin(t) * RING, FLOOR, Math.cos(t) * RING);
      dummy.rotation.set(0, t + Math.PI, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      ref.current?.setMatrixAt(i, dummy.matrix);
    }
    if (ref.current) ref.current.instanceMatrix.needsUpdate = true;
  }, []);
  return (
    <>
      <instancedMesh ref={ref} args={[geo, undefined, ARCHES]} frustumCulled={false}>
        {phone ? <meshLambertMaterial key="l" attach="material-0" map={wall} /> : <meshStandardMaterial key="s" attach="material-0" map={wall} roughness={0.42} />}
        <meshStandardMaterial attach="material-1" color={theme.trim} roughness={0.75} />
      </instancedMesh>
      <mesh position-y={FLOOR + 8.6} rotation-x={Math.PI / 2}>
        <torusGeometry args={[RING + 0.5, 0.22, 6, ARCHES]} />
        <meshStandardMaterial color={theme.metal} metalness={0.9} roughness={0.4} />
      </mesh>
    </>
  );
}

function Cypresses({ color }: { color: string }) {
  const ref = useRef<InstancedMesh>(null);
  const geo = useMemo(() => lathe([[0.02, 6.4], [0.35, 5.2], [0.72, 3.4], [0.86, 1.8], [0.6, 0.5], [0.12, 0.2], [0.12, 0]], 9), []);
  useEffect(() => {
    for (let i = 0; i < ARCHES; i++) {
      const t = (i / ARCHES) * Math.PI * 2;
      dummy.position.set(Math.sin(t) * (RING + 5), FLOOR, Math.cos(t) * (RING + 5));
      dummy.rotation.set(0, i, 0);
      dummy.scale.set(1.3, 1.5 + (i % 3) * 0.22, 1.3);
      dummy.updateMatrix();
      ref.current?.setMatrixAt(i, dummy.matrix);
    }
    if (ref.current) ref.current.instanceMatrix.needsUpdate = true;
  }, []);
  return (
    <instancedMesh ref={ref} args={[geo, undefined, ARCHES]} frustumCulled={false}>
      <meshStandardMaterial color={color} roughness={1} flatShading />
    </instancedMesh>
  );
}

function Lanterns({ theme, glow, count }: { theme: TableTheme; glow: ReturnType<typeof glowTexture>; count: number }) {
  const cage = useRef<InstancedMesh>(null);
  const core = useRef<InstancedMesh>(null);
  const spots = useMemo(() => Array.from({ length: count }, (_, i) => {
    // Only around the far side: none hang between the viewer and the table.
    const t = Math.PI + (i / (count - 1) - 0.5) * 3.5;
    return [Math.sin(t) * 12.4, 2.5 + (i % 3) * 0.8, Math.cos(t) * 12.4] as const;
  }), [count]);
  const cageGeo = useMemo(() => lathe([[0.02, 0.95], [0.05, 0.8], [0.2, 0.68], [0.3, 0.6], [0.3, 0.55], [0.27, 0.54]], 8), []);
  const coreGeo = useMemo(() => lathe([[0.24, 0.54], [0.33, 0.25], [0.3, 0], [0.16, -0.24], [0.02, -0.32]], 8), []);
  const hang = useCallback((t: number) => {
    spots.forEach(([x, y, z], i) => {
      // They swing from a hook one and a half units up.
      const sx = Math.sin(t * 0.9 + i * 1.7) * 0.07;
      const sz = Math.sin(t * 0.7 + i * 2.3) * 0.09;
      dummy.position.set(x + Math.sin(sz) * 1.5, y, z - Math.sin(sx) * 1.5);
      dummy.rotation.set(sx, i, sz);
      dummy.scale.setScalar(1.2);
      dummy.updateMatrix();
      cage.current?.setMatrixAt(i, dummy.matrix);
      core.current?.setMatrixAt(i, dummy.matrix);
    });
    for (const m of [cage.current, core.current]) if (m) m.instanceMatrix.needsUpdate = true;
  }, [spots]);
  useEffect(() => hang(0), [hang]);
  useFrame(({ clock }) => {
    if (cage.current?.parent?.visible && effectiveAnim() === 'full') hang(clock.elapsedTime);
  });
  useEffect(() => {
    // Hand-blown glass: every lantern has its own colour.
    const tint = ['#e2483f', '#2aa9a2', '#f7b733', '#3f6fd0'];
    spots.forEach((_, i) => core.current?.setColorAt(i, new Color(tint[i % 4]!)));
    if (core.current?.instanceColor) core.current.instanceColor.needsUpdate = true;
  }, [spots]);
  return (
    <>
      <instancedMesh key={`c${count}`} ref={cage} args={[cageGeo, undefined, count]} frustumCulled={false}>
        <meshStandardMaterial color={theme.metal} metalness={1} roughness={0.35} side={2} />
      </instancedMesh>
      <instancedMesh key={`g${count}`} ref={core} args={[coreGeo, undefined, count]} frustumCulled={false}>
        <meshBasicMaterial />
      </instancedMesh>
      {spots.map((s, i) => (
        <sprite key={i} position={[s[0], s[1] + 0.2, s[2]]} scale={3.6}>
          <spriteMaterial map={glow} color={theme.lantern} transparent opacity={0.42} blending={AdditiveBlending} depthWrite={false} />
        </sprite>
      ))}
    </>
  );
}

/** The warm light the lanterns throw on the table. */
function Glow({ theme }: { theme: TableTheme }) {
  const a = useRef<PointLight>(null);
  const b = useRef<PointLight>(null);
  useFrame(({ clock }) => {
    if (effectiveAnim() !== 'full') return;
    const t = clock.elapsedTime;
    if (a.current) a.current.intensity = 58 + Math.sin(t * 5.1) * 3 + Math.sin(t * 13.7) * 2.4;
    if (b.current) b.current.intensity = 52 + Math.sin(t * 6.3 + 2) * 3 + Math.sin(t * 11.1) * 2.4;
  });
  return (
    <>
      <pointLight ref={a} position={[-8.5, 4.2, -6]} color={theme.lantern} intensity={58} distance={26} />
      <pointLight ref={b} position={[8.8, 4, -4.5]} color={theme.lantern} intensity={52} distance={26} />
    </>
  );
}

/** Two estekan of tea on the rail, out of the way of the cards. */
function TeaGlasses({ l, theme }: { l: Layout; theme: TableTheme }) {
  const glass = useMemo(() => lathe([[0.001, 0.02], [0.1, 0.02], [0.13, 0.08], [0.085, 0.2], [0.12, 0.34], [0.125, 0.36], [0.112, 0.34], [0.078, 0.2], [0.12, 0.08]], 20), []);
  const tea = useMemo(() => lathe([[0.001, 0.035], [0.096, 0.035], [0.118, 0.085], [0.078, 0.2], [0.098, 0.27], [0.001, 0.27]], 20), []);
  const saucer = useMemo(() => lathe([[0.001, 0.012], [0.12, 0.012], [0.22, 0.045], [0.225, 0.055], [0.12, 0.024], [0.001, 0.024]], 24), []);
  const k = l.portrait ? 0.84 : 0.9;
  return (
    <>
      {[[l.a * k + 0.32, -l.b * k - 0.12], [-l.a * k - 0.32, l.b * k + 0.12]].map(([x, z], i) => (
        <group key={i} position={[x!, 0.185, z!]} scale={0.95}>
          <mesh geometry={saucer} castShadow>
            <meshStandardMaterial color="#f3ecdc" roughness={0.3} side={2} />
          </mesh>
          <mesh position-y={0.05} rotation-x={-Math.PI / 2}>
            <ringGeometry args={[0.19, 0.205, 28]} />
            <meshStandardMaterial color={theme.metal} metalness={1} roughness={0.3} />
          </mesh>
          <mesh geometry={tea} position-y={0.02}>
            <meshStandardMaterial color="#9c3a0c" emissive="#7a2606" emissiveIntensity={0.35} roughness={0.15} />
          </mesh>
          <mesh geometry={glass} position-y={0.02}>
            <meshStandardMaterial color="#ffffff" transparent opacity={0.26} roughness={0.05} metalness={0.2} side={2} depthWrite={false} />
          </mesh>
        </group>
      ))}
    </>
  );
}

function Dust({ count, glow, color }: { count: number; glow: ReturnType<typeof glowTexture>; color: string }) {
  const ref = useRef<Points>(null);
  const geo = useMemo(() => {
    const g = new BufferGeometry();
    const p = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      p[i * 3] = (Math.random() - 0.5) * 15;
      p[i * 3 + 1] = Math.random() * 5.5 + 0.3;
      p[i * 3 + 2] = (Math.random() - 0.5) * 11;
    }
    g.setAttribute('position', new BufferAttribute(p, 3));
    return g;
  }, [count]);
  useEffect(() => () => geo.dispose(), [geo]);
  useFrame(({ clock }) => {
    if (!ref.current || effectiveAnim() !== 'full') return;
    const t = clock.elapsedTime;
    ref.current.position.set(Math.sin(t * 0.07) * 0.8, Math.sin(t * 0.11) * 0.35, Math.cos(t * 0.05) * 0.8);
    ref.current.rotation.y = t * 0.008;
  });
  return (
    <points ref={ref} geometry={geo}>
      <pointsMaterial map={glow} size={0.07} color={color} transparent opacity={0.5} depthWrite={false} blending={AdditiveBlending} />
    </points>
  );
}
