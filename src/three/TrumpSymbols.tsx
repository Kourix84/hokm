import { useFrame } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AdditiveBlending, MeshPhysicalMaterial, MeshStandardMaterial, type Group, type MeshBasicMaterial } from 'three';
import { SUITS, type Suit } from '@/game';
import { speed } from '@/session/effects';
import { T } from '@/session/timing';
import { useGame } from '@/stores/gameStore';
import { effectiveAnim, useSettings } from '@/stores/settingsStore';
import type { Layout } from '@/table/layout';
import { SYMBOL_ORDER, symbolSpot } from '@/table/symbols';
import { pulse } from './fx';
import { makeSuitGeometry } from './geometry';
import { timeline, moved, wake } from './pump';
import { glowTexture } from './textures';

const symbolScale = (l: Layout) => (l.portrait ? 0.62 : 0.58);

export function TrumpSymbols({ l }: { l: Layout }) {
  const phase = useGame((s) => s.view?.phase);
  const trump = useGame((s) => s.view?.trump ?? null);
  const mine = useGame((s) => !!s.view && s.view.hakem === s.view.you);
  const handKey = useGame((s) => `${s.view?.matchId}:${s.view?.handNo}`);
  const four = useSettings((s) => s.colorBlind);
  const [stage, setStage] = useState<null | 'rise' | 'stamp'>(null);
  const refs = useRef<Partial<Record<Suit, Group>>>({});
  const halos = useRef<Partial<Record<Suit, MeshBasicMaterial>>>({});
  const busy = useRef(false);
  const geos = useMemo(() => Object.fromEntries(SUITS.map((s) => [s, makeSuitGeometry(s)])) as Record<Suit, ReturnType<typeof makeSuitGeometry>>, []);
  const glow = useMemo(glowTexture, []);
  const mats = useMemo(() => {
    const enamel = (color: string) => new MeshPhysicalMaterial({ color, roughness: 0.2, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.12, emissive: color, emissiveIntensity: 0.22 });
    const gold = new MeshStandardMaterial({ color: '#e0b566', metalness: 1, roughness: 0.24 });
    const face = { S: enamel('#1d2733'), H: enamel('#b01c36'), C: enamel(four ? '#0f7a48' : '#1d2733'), D: enamel(four ? '#1a63ba' : '#b01c36') };
    return Object.fromEntries(SUITS.map((s) => [s, [face[s], gold]])) as Record<Suit, [MeshPhysicalMaterial, MeshStandardMaterial]>;
  }, [four]);

  // Rise out of the table once the five cards have landed.
  useEffect(() => {
    if (phase !== 'chooseTrump' || !mine) return;
    const timer = setTimeout(() => setStage('rise'), (T.shuffle + T.dealFirst) * speed());
    return () => clearTimeout(timer);
  }, [phase, mine, handKey]);

  useEffect(() => {
    if (!trump || phase !== 'dealing') return;
    pulse('ripple', '#28b8b1');
    setStage(effectiveAnim() !== 'full' || speed() < 0.2 ? null : 'stamp');
    return () => setStage(null);
  }, [trump, phase]);

  // Runs once the symbols are mounted, however long that took, so none can miss its cue.
  useLayoutEffect(() => {
    if (!stage) return;
    const each = (f: (g: Group, s: Suit, i: number) => void) => SYMBOL_ORDER.forEach((s, i) => refs.current[s] && f(refs.current[s], s, i));
    busy.current = true;
    const tl = timeline({
      onComplete: () => {
        busy.current = false;
        if (stage === 'stamp') setStage(null);
      },
    });
    if (stage === 'rise') {
      const quick = effectiveAnim() !== 'full';
      each((g, _, i) => {
        const [x, y, z] = symbolSpot(l, i);
        tl.fromTo(g.position, { x, y: -0.9, z }, { x, y, z, duration: quick ? 0.05 : 0.7, ease: 'back.out(1.5)' }, quick ? 0 : i * 0.08);
        tl.fromTo(g.rotation, { y: quick ? 0 : -2.4 }, { y: 0, duration: quick ? 0.05 : 0.9, ease: 'power3.out' }, quick ? 0 : i * 0.08);
      });
    } else {
      // The called suit floats up, the others sink, then it stamps itself into the medallion.
      const k = symbolScale(l);
      each((g, s) => {
        if (s !== trump) {
          if (mine) tl.to(g.position, { y: -1, duration: 0.4, ease: 'power2.in' }, 0);
          else g.position.y = -2;
          return;
        }
        if (!mine) tl.fromTo(g.position, { x: 0, y: -0.8, z: 0 }, { x: 0, y: 1.9, z: 0, duration: 0.5, ease: 'back.out(1.4)' }, 0);
        else tl.to(g.position, { x: 0, y: 1.9, z: 0, duration: 0.5, ease: 'power2.out' }, 0);
        tl.to(g.scale, { x: k * 1.5, y: k * 1.5, z: k * 1.5, duration: 0.5, ease: 'back.out(1.4)' }, 0)
          .to(g.rotation, { y: Math.PI * 2, duration: 0.7, ease: 'power2.inOut' }, 0)
          .to(g.rotation, { x: -Math.PI / 2 + 0.55, duration: 0.25 }, 0.72)
          .to(g.position, { y: 0.02, duration: 0.24, ease: 'power3.in' }, 0.76)
          .to(g.scale, { x: k * 0.85, y: k * 0.85, z: 0.05, duration: 0.24, ease: 'power3.in' }, 0.76)
          .call(() => pulse('bloom', '#d4af73'), [], 1)
          .to(g.position, { y: -0.2, duration: 0.15 }, 1.12);
      });
    }
    wake(200);
    return () => {
      tl.kill();
      busy.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, l]);

  useFrame(({ clock }) => {
    if (!stage) return;
    const { trumpHover, trumpPick } = useGame.getState();
    const full = effectiveAnim() === 'full';
    let moving = false;
    for (const s of SYMBOL_ORDER) {
      const g = refs.current[s];
      if (!g) continue;
      const hot = trumpPick === s || trumpHover === s;
      const halo = halos.current[s];
      if (halo) halo.opacity += ((trumpPick === s ? 0.75 : hot ? 0.45 : 0.1) - halo.opacity) * 0.18;
      if (busy.current) continue;
      const k = symbolScale(l) * (trumpPick === s ? 1.28 : hot ? 1.14 : 1);
      const next = g.scale.x + (k - g.scale.x) * 0.2;
      moving ||= Math.abs(next - k) > 0.002;
      g.scale.setScalar(next);
      const turn = hot && full ? Math.sin(clock.elapsedTime * 2.2) * 0.5 : 0;
      g.rotation.y += (turn - g.rotation.y) * 0.12;
      moving ||= hot && full;
    }
    if (!moving) return;
    moved();
    wake(100);
  });

  if (!stage) return null;
  return (
    <group>
      {SYMBOL_ORDER.map((s, i) => (
        <group
          key={s}
          ref={(g) => {
            if (g) refs.current[s] = g;
          }}
          position={[symbolSpot(l, i)[0], -2, symbolSpot(l, i)[2]]}
          rotation-x={-0.55}
          rotation-order="YXZ"
          scale={symbolScale(l)}
        >
          <mesh geometry={geos[s]} material={mats[s]} castShadow />
          <sprite scale={4.2} position-z={-0.5}>
            <spriteMaterial
              ref={(m) => {
                if (m) halos.current[s] = m as unknown as MeshBasicMaterial;
              }}
              map={glow}
              color="#ffd58a"
              transparent
              opacity={0.1}
              blending={AdditiveBlending}
              depthWrite={false}
            />
          </sprite>
        </group>
      ))}
    </group>
  );
}
