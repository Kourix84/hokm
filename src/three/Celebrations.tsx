import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { AdditiveBlending, Color, DoubleSide, Object3D, ShapeGeometry, type Group, type InstancedMesh, type Mesh, type MeshBasicMaterial } from 'three';
import { SUITS, teamOf } from '@/game';
import { useGame } from '@/stores/gameStore';
import { effectiveAnim } from '@/stores/settingsStore';
import type { Layout } from '@/table/layout';
import { pulse } from './fx';
import { makeCrownGeometry, suitShape } from './geometry';
import { timeline, wake } from './pump';
import type { Budget } from './quality';
import { rosetteTexture } from './textures';
import type { TableTheme } from './theme';

/** Hand, Kot, Hakem Koti and match celebrations. Each one lasts about two seconds and can be skipped. */
export function Celebrations({ l, theme, budget }: { l: Layout; theme: TableTheme; budget: Budget }) {
  const c = useGame((s) => s.celebration);
  const you = useGame((s) => s.view?.you ?? 0);
  const players = useGame((s) => s.view?.players ?? 4);
  const won = c ? c.team === teamOf(you, players) : false;
  const anim = effectiveAnim();
  useEffect(() => {
    if (c?.kind === 'kot') pulse('bloom', '#ffcf7a');
    if (c?.kind === 'match') pulse('bloom', won ? '#ffcf7a' : '#5b7fa8');
    wake(500);
  }, [c, won]);
  if (!c || anim === 'instant') return null;
  return (
    <>
      {(c.kind === 'kot' || c.kind === 'match') && <Rosette key={`r${c.id}`} theme={theme} stay={c.kind === 'match'} />}
      {c.kind === 'match' && <VictoryCrown key={`v${c.id}`} />}
      {anim === 'full' && won && <Confetti key={`c${c.id}`} l={l} count={Math.round(budget.confetti * { hand: 0.35, kot: 0.8, hakemKoti: 1, match: 1 }[c.kind])} />}
    </>
  );
}

function Rosette({ theme, stay }: { theme: TableTheme; stay: boolean }) {
  const mesh = useRef<Mesh>(null);
  const tex = useMemo(() => rosetteTexture('#ffdf9e', theme.accent), [theme]);
  useEffect(() => () => tex.dispose(), [tex]);
  useEffect(() => {
    const m = mesh.current;
    if (!m) return;
    const mat = m.material as MeshBasicMaterial;
    const tl = timeline()
      .fromTo(m.scale, { x: 0.2, y: 0.2 }, { x: 6.4, y: 6.4, duration: 1.3, ease: 'power3.out' })
      .fromTo(m.rotation, { z: -1.2 }, { z: 0.4, duration: 2.4, ease: 'power2.out' }, 0)
      .fromTo(mat, { opacity: 0 }, { opacity: 0.85, duration: 0.4 }, 0)
      .to(mat, { opacity: stay ? 0.22 : 0, duration: 0.9 }, 1.2);
    return () => void tl.kill();
  }, [stay]);
  return (
    <mesh ref={mesh} rotation-x={-Math.PI / 2} position-y={0.22} renderOrder={3}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial map={tex} transparent opacity={0} blending={AdditiveBlending} depthWrite={false} side={DoubleSide} />
    </mesh>
  );
}

function VictoryCrown() {
  const g = useRef<Group>(null);
  const geo = useMemo(() => makeCrownGeometry(9), []);
  useEffect(() => {
    const o = g.current;
    if (!o) return;
    const tl = timeline()
      .fromTo(o.position, { y: -1 }, { y: 1.1, duration: 1.3, ease: 'power3.out' })
      .fromTo(o.scale, { x: 0.3, y: 0.3, z: 0.3 }, { x: 1.7, y: 1.7, z: 1.7, duration: 1.3, ease: 'back.out(1.3)' }, 0)
      .fromTo(o.rotation, { y: -4 }, { y: 0, duration: 2.2, ease: 'power2.out' }, 0);
    return () => void tl.kill();
  }, []);
  return (
    <group ref={g} position-y={-1}>
      <mesh geometry={geo} castShadow>
        <meshStandardMaterial color="#f2bd45" metalness={0.75} roughness={0.28} side={2} emissive="#c98a1e" emissiveIntensity={0.7} />
      </mesh>
      {Array.from({ length: 9 }, (_, i) => {
        const t = (i / 9) * Math.PI * 2;
        return (
          <mesh key={i} position={[Math.cos(t) * 0.61, 0.78, Math.sin(t) * 0.61]}>
            <sphereGeometry args={[0.055, 12, 10]} />
            <meshStandardMaterial color="#d2352f" emissive="#d2352f" emissiveIntensity={0.8} roughness={0.15} />
          </mesh>
        );
      })}
    </group>
  );
}

const dummy = new Object3D();
const PALETTE = ['#f2bd45', '#1d9a92', '#d2352f', '#fff6df'];

/** Suit-shaped confetti falling around the edge, never over the middle of the table. */
function Confetti({ l, count }: { l: Layout; count: number }) {
  const refs = useRef<(InstancedMesh | null)[]>([]);
  const per = Math.ceil(count / 4);
  const geos = useMemo(() => SUITS.map((s) => new ShapeGeometry(suitShape(s), 5)), []);
  const bits = useMemo(
    () =>
      SUITS.map(() =>
        Array.from({ length: per }, () => {
          const t = Math.random() * Math.PI * 2;
          const r = 0.85 + Math.random() * 0.75;
          return { x: Math.cos(t) * l.a * r, z: Math.sin(t) * l.b * r, y: 0.2, vy: 5.5 + Math.random() * 4.5, vx: Math.cos(t) * (0.3 + Math.random()), vz: Math.sin(t) * (0.3 + Math.random()), spin: Math.random() * 6, rate: 2 + Math.random() * 6, size: 0.07 + Math.random() * 0.08, wait: Math.random() * 0.7 };
        }),
      ),
    [per, l],
  );
  useEffect(() => {
    refs.current.forEach((m) => {
      for (let i = 0; m && i < per; i++) m.setColorAt(i, new Color(PALETTE[(i * 7) % 4]!));
      if (m?.instanceColor) m.instanceColor.needsUpdate = true;
    });
    wake(4200);
    return () => geos.forEach((g) => g.dispose());
  }, [per, geos]);
  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    bits.forEach((list, k) => {
      const m = refs.current[k];
      if (!m) return;
      list.forEach((b, i) => {
        if (b.wait > 0) b.wait -= dt;
        else {
          b.vy = Math.max(b.vy - 9.5 * dt, -1.7);
          b.y += b.vy * dt;
          b.x += (b.vx + Math.sin(b.spin) * 0.35) * dt;
          b.z += b.vz * dt;
          b.spin += b.rate * dt;
        }
        dummy.position.set(b.x, b.y, b.z);
        dummy.rotation.set(b.spin, b.spin * 0.7, b.spin * 0.4);
        dummy.scale.setScalar(b.wait > 0 || b.y < -2.4 ? 0 : b.size);
        dummy.updateMatrix();
        m.setMatrixAt(i, dummy.matrix);
      });
      m.instanceMatrix.needsUpdate = true;
    });
  });
  return (
    <>
      {geos.map((g, k) => (
        <instancedMesh key={k} ref={(m) => void (refs.current[k] = m)} args={[g, undefined, per]} frustumCulled={false}>
          <meshStandardMaterial side={DoubleSide} metalness={0.4} roughness={0.4} emissive="#ffffff" emissiveIntensity={0.08} />
        </instancedMesh>
      ))}
    </>
  );
}
