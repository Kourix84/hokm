import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { AdditiveBlending, SphereGeometry, type Group, type Mesh, type MeshBasicMaterial } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { sideOf, spotOf, teamOf, type Players, type Seat, type Spot } from '@/game';
import { mySeat, useGame } from '@/stores/gameStore';
import { effectiveAnim } from '@/stores/settingsStore';
import type { SeatInfo } from '@/session/players';
import { medalSpot, pileSpot, type Layout } from '@/table/layout';
import { pulse } from './fx';
import { makeCrownGeometry, makeStarGeometry } from './geometry';
import { timeline, wake } from './pump';
import { avatarTexture, emojiTexture } from './textures';
import type { TableTheme } from './theme';

const SIZE = 0.5;

/** Avatar medallions sunk into the rail at each seat, plus the Hakem's crown. */
export function Medallions({ l, theme }: { l: Layout; theme: TableTheme }) {
  const seats = useGame((s) => s.seats);
  const you = useGame(mySeat);
  const turn = useGame((s) => (s.view && ['playing', 'chooseTrump', 'discard', 'draft'].includes(s.view.phase) ? s.view.turn : -1));
  const winner = useGame((s) => (s.celebration?.kind === 'match' ? s.celebration.team : -1));
  const n = seats.length as Players;
  if (n < 2) return null;
  return (
    <>
      {seats.map((s) => (
        <Medal key={s.seat} l={l} theme={theme} rel={spotOf(s.seat, you, n)} info={s} lit={turn === s.seat || winner === teamOf(s.seat, n)} ready={s.ready && turn < 0} />
      ))}
      <Crown l={l} theme={theme} you={you} n={n} />
      <Reactions l={l} you={you} n={n} />
    </>
  );
}

function Medal({ l, theme, rel, info, lit, ready }: { l: Layout; theme: TableTheme; rel: Spot; info: SeatInfo; lit: boolean; ready: boolean }) {
  const spot = medalSpot(l, rel);
  const body = useRef<Group>(null);
  const glow = useRef<Mesh>(null);
  const seated = info.kind !== 'open';
  const who = seated ? `${info.playerId ?? info.name}` : '';
  const before = useRef<string | null>(null);

  useEffect(() => {
    const g = body.current;
    const arrived = !!who && before.current !== null && before.current !== who;
    before.current = who;
    if (!g || !who) return wake(200);
    if (!arrived || effectiveAnim() !== 'full') return wake(300);
    const tl = timeline()
      .fromTo(g.position, { y: 3.4 }, { y: 0, duration: 0.75, ease: 'bounce.out' })
      .fromTo(g.rotation, { z: 1.1 }, { z: 0, duration: 0.6, ease: 'power2.out' }, 0)
      .call(() => pulse('ripple', '#d4af73'), [], 0.3);
    return () => void tl.progress(1);
  }, [who]);
  useEffect(() => wake(400), [lit, ready, info.link, info.avatar]);

  useFrame(({ clock }) => {
    if (!glow.current) return;
    const m = glow.current.material as MeshBasicMaterial;
    const beat = effectiveAnim() === 'full' ? Math.sin(clock.elapsedTime * 3) * 0.14 : 0;
    const want = lit ? 0.72 + beat : 0;
    m.opacity += (want - m.opacity) * 0.16;
    glow.current.visible = m.opacity > 0.01;
    const s = 1 + (lit ? beat * 0.16 : 0);
    glow.current.scale.setScalar(s);
    if (Math.abs(want - m.opacity) > 0.02 && !lit) wake(80);
  });

  const map = avatarTexture(info.avatar);
  return (
    <group position={[spot.x, 0.2, spot.z]} rotation-x={0.5}>
      {!seated && (
        <mesh rotation-x={-Math.PI / 2} position-y={0.004}>
          <circleGeometry args={[SIZE * 1.02, 36]} />
          <meshStandardMaterial color="#0c0f10" roughness={0.8} />
        </mesh>
      )}
      <mesh rotation-x={Math.PI / 2} castShadow>
        <torusGeometry args={[SIZE * 1.03, 0.055, 12, 44]} />
        <meshStandardMaterial
          color={theme.metal}
          metalness={1}
          roughness={theme.metalRough}
          emissive={ready || lit ? '#d4a24a' : '#000000'}
          emissiveIntensity={ready || lit ? 0.55 : 0}
        />
      </mesh>
      <mesh ref={glow} rotation-x={-Math.PI / 2} position-y={-0.02} visible={false}>
        <ringGeometry args={[SIZE * 1.05, SIZE * 1.42, 44]} />
        <meshBasicMaterial color="#ffcf7a" transparent opacity={0} blending={AdditiveBlending} depthWrite={false} />
      </mesh>
      <group ref={body} visible={seated}>
        <mesh position-y={0.045}>
          <cylinderGeometry args={[SIZE, SIZE, 0.09, 40]} />
          <meshStandardMaterial color={theme.metal} metalness={1} roughness={0.4} />
        </mesh>
        <mesh rotation-x={-Math.PI / 2} position-y={0.094}>
          <circleGeometry args={[SIZE * 0.96, 40]} />
          {/* Printed colours, whatever the light in the room does. */}
          <meshBasicMaterial map={map} color={info.link === 'online' ? '#ffffff' : '#666666'} toneMapped={false} />
        </mesh>
      </group>
    </group>
  );
}

const crownAt = (l: Layout, rel: number) => {
  const m = medalSpot(l, rel);
  // Beside the far medallion, where it neither leaves the screen nor covers the name.
  return rel === 2 ? { x: -0.98, y: 0.28, z: m.z + 0.05 } : { x: m.x, y: rel === 0 ? 0.62 : 0.72, z: m.z - 0.42 };
};

/** Seven stones around the crown as one shape. */
const ring = (r: number, y: number, turn: number, size: number) =>
  mergeGeometries(Array.from({ length: 7 }, (_, i) => new SphereGeometry(size, 10, 8).translate(Math.cos((i / 7) * Math.PI * 2 + turn) * r, y, Math.sin((i / 7) * Math.PI * 2 + turn) * r)));

function Crown({ l, theme, you, n }: { l: Layout; theme: TableTheme; you: Seat; n: Players }) {
  const hakem = useGame((s) => s.view?.hakem);
  const phase = useGame((s) => s.view?.phase);
  const draws = useGame((s) => s.view?.draw.length ?? 0);
  const fallen = useGame((s) => s.celebration?.kind === 'hakemKoti');
  const team = useGame((s) => s.celebration?.team);
  const g = useRef<Group>(null);
  const stars = useRef<Group>(null);
  const shown = useRef(false);
  const geo = useMemo(() => makeCrownGeometry(), []);
  const gems = useMemo(() => ({ top: ring(0.61, 0.78, 0, 0.058), base: ring(0.54, 0.16, 0.45, 0.048) }), []);
  const starGeo = useMemo(makeStarGeometry, []);
  const rel = hakem === undefined || hakem >= n ? 0 : spotOf(hakem, you, n);

  useEffect(() => {
    const c = g.current;
    if (!c) return;
    if (hakem === undefined) {
      c.visible = false;
      shown.current = false;
      return wake(100);
    }
    const p = crownAt(l, rel);
    const anim = effectiveAnim();
    if (phase === 'hakemDraw' && !shown.current && anim !== 'instant') {
      // The crown waits until the ace has actually been turned up.
      c.visible = false;
      shown.current = true;
      const tl = timeline({ delay: draws * 0.23 + 0.35 })
        .set(c, { visible: true })
        .fromTo(c.position, { x: 0, y: 0.1, z: 0 }, { y: 2.4, duration: 0.7, ease: 'power2.out' })
        .fromTo(c.scale, { x: 0.2, y: 0.2, z: 0.2 }, { x: 1.5, y: 1.5, z: 1.5, duration: 0.7, ease: 'back.out(1.6)' }, '<')
        .fromTo(c.rotation, { y: 0 }, { y: Math.PI * 3, duration: 1.5, ease: 'power1.out' }, '<')
        .to(c.position, { ...p, duration: 0.65, ease: 'power2.inOut' }, 0.8)
        .to(c.scale, { x: 0.62, y: 0.62, z: 0.62, duration: 0.65 }, 0.8);
      return () => void tl.progress(1);
    }
    c.visible = true;
    const was = shown.current;
    shown.current = true;
    c.scale.setScalar(0.62);
    if (!was || anim === 'instant') {
      c.position.set(p.x, p.y, p.z);
      return wake(100);
    }
    const tl = timeline()
      .to(c.position, { x: p.x, z: p.z, duration: 0.9, ease: 'power2.inOut' })
      .to(c.position, { y: 2, duration: 0.45, ease: 'power2.out' }, 0)
      .to(c.position, { y: p.y, duration: 0.45, ease: 'power2.in' }, 0.45);
    return () => void tl.progress(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hakem, rel, l, phase === 'hakemDraw']);

  // Hakem Koti: the crown tumbles to the middle and bursts into three stars.
  useEffect(() => {
    const c = g.current;
    const st = stars.current;
    if (!fallen || !c || !st || effectiveAnim() === 'instant') return;
    const home = crownAt(l, rel);
    const to = pileSpot(l, sideOf(team ?? 0, you, n), n);
    const tl = timeline()
      .to(c.position, { x: home.x * 0.45, y: 1.5, z: home.z * 0.45, duration: 0.3, ease: 'power1.out' })
      .to(c.rotation, { x: 5.4, z: 3.6, duration: 1, ease: 'power1.in' }, 0)
      .to(c.position, { x: 0, y: 0.35, z: 0.1, duration: 0.65, ease: 'bounce.out' }, 0.3)
      .to(c.scale, { x: 0.01, y: 0.01, z: 0.01, duration: 0.2 }, 1.05)
      .call(() => pulse('bloom', '#d4af73'), [], 1.02)
      .set(st, { visible: true }, 1.05);
    st.children.forEach((s, i) => {
      tl.fromTo(s.position, { x: 0, y: 0.4, z: 0 }, { x: (i - 1) * 1.05, y: 1.7, z: 0, duration: 0.4, ease: 'back.out(1.7)' }, 1.05 + i * 0.05)
        .fromTo(s.scale, { x: 0.05, y: 0.05, z: 0.05 }, { x: 0.34, y: 0.34, z: 0.34, duration: 0.4, ease: 'back.out(2)' }, 1.05 + i * 0.05)
        .fromTo(s.rotation, { y: -2 }, { y: 6, duration: 1.3, ease: 'power1.out' }, 1.05)
        .to(s.position, { x: to.x * 1.14, y: 0.7, z: to.z * 1.14, duration: 0.5, ease: 'power2.in' }, 1.85 + i * 0.09)
        .to(s.scale, { x: 0.02, y: 0.02, z: 0.02, duration: 0.18 }, 2.2 + i * 0.09);
    });
    return () => {
      tl.kill();
      st.visible = false;
      c.rotation.set(0, 0, 0);
      c.scale.setScalar(0.62);
      const p = crownAt(l, rel);
      c.position.set(p.x, p.y, p.z);
      wake(200);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fallen]);

  useFrame(({ clock }) => {
    if (g.current && effectiveAnim() === 'full' && !fallen && phase !== 'hakemDraw') g.current.rotation.y = clock.elapsedTime * 0.5;
  });

  const metal = <meshStandardMaterial color="#f0c270" metalness={0.72} roughness={0.26} side={2} emissive="#a8701c" emissiveIntensity={0.55} />;
  return (
    <>
      <group ref={g} visible={false}>
        <mesh geometry={geo} castShadow>{metal}</mesh>
        <mesh geometry={gems.top}><meshStandardMaterial color={theme.accent} emissive={theme.accent} emissiveIntensity={0.6} roughness={0.2} /></mesh>
        <mesh geometry={gems.base}><meshStandardMaterial color="#a3182f" emissive="#a3182f" emissiveIntensity={0.4} roughness={0.2} /></mesh>
      </group>
      <group ref={stars} visible={false}>
        {[0, 1, 2].map((i) => (
          <mesh key={i} geometry={starGeo}>{metal}</mesh>
        ))}
      </group>
    </>
  );
}

/** Emoji pop above the sender's medallion, bounce once and fade. */
function Reactions({ l, you, n }: { l: Layout; you: Seat; n: Players }) {
  const list = useGame((s) => s.reactions);
  return (
    <>
      {list.filter((r) => r.id[0] === 'e').map((r) => (
        <Pop key={r.key} l={l} rel={spotOf(r.seat, you, n)} id={r.id as `e${number}`} />
      ))}
    </>
  );
}

function Pop({ l, rel, id }: { l: Layout; rel: Spot; id: `e${number}` }) {
  const g = useRef<Group>(null);
  const m = medalSpot(l, rel);
  useEffect(() => {
    const o = g.current;
    if (!o) return;
    const mat = (o.children[0] as unknown as { material: { opacity: number } }).material;
    const y = o.position.y;
    const tl = timeline()
      .fromTo(o.scale, { x: 0, y: 0, z: 0 }, { x: 1.15, y: 1.15, z: 1.15, duration: 0.35, ease: 'back.out(2.4)' })
      .fromTo(o.position, { y }, { y: y + 1.05, duration: 0.4, ease: 'power2.out' }, 0)
      .to(o.position, { y: y + 0.6, duration: 0.55, ease: 'bounce.out' }, 0.4)
      .to(mat, { opacity: 0, duration: 0.45 }, 2)
      .to(o.position, { y: y + 1.2, duration: 0.45 }, 2);
    return () => void tl.kill();
  }, []);
  return (
    <group ref={g} position={[m.x * 0.94, 0.8, m.z + (rel === 0 ? -0.9 : rel === 2 ? 0.3 : -0.4)]}>
      <sprite renderOrder={5}>
        <spriteMaterial map={emojiTexture(id)} transparent depthTest={false} />
      </sprite>
    </group>
  );
}
