import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { PerspectiveCamera, Vector3 } from 'three';
import { isDecider } from '@/session/effects';
import { useGame } from '@/stores/gameStore';
import { effectiveAnim, useSettings } from '@/stores/settingsStore';
import { useUi } from '@/stores/uiStore';
import { lobbyLayout, lobbyShift, type Layout } from '@/table/layout';
import { wake } from './pump';

const ease = (t: number) => t * t * (3 - 2 * t);

/**
 * Slow drift in the menu, a fixed seat during play, and brief, gentle
 * emphasis for trump calls and match-winning moments. No shake, no free orbit.
 */
export function CameraRig({ l }: { l: Layout }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const size = useThree((s) => s.size);
  const look = useRef(new Vector3());
  const goal = useMemo(() => ({ p: new Vector3(), t: new Vector3(), fov: 34 }), []);
  const born = useRef(0);
  const shift = useRef({ x: 0, y: 0 });
  const placed = useRef(false);
  const rtl = useSettings((s) => s.lang === 'fa');

  useEffect(() => {
    wake(1800);
    return useUi.subscribe((a, b) => a.screen !== b.screen && wake(2200));
  }, [l]);

  useFrame(({ clock }, delta) => {
    const { screen, introDone, loaded } = useUi.getState();
    const g = useGame.getState();
    const anim = effectiveAnim();
    const full = anim === 'full';
    const now = clock.elapsedTime;
    // The opening flight waits behind the loading screen.
    if (!born.current || !loaded) born.current = now;
    const seated = screen === 'game' || screen === 'lobby';
    let rate = 3.4;
    let sx = 0;
    let sy = 0;

    if (seated) {
      goal.p.copy(l.camera.pos);
      goal.t.copy(l.camera.target);
      goal.fov = l.camera.fov;
      const v = g.view;
      if (screen === 'lobby') {
        const { camera: c } = lobbyLayout(l);
        goal.p.copy(c.pos);
        goal.t.copy(c.target);
        sx = lobbyShift(l, rtl);
      } else if (full && v) {
        // Everything below nudges the camera along its own line of sight, so labels stay put.
        const push = v.phase === 'trickEnd' && (isDecider(v) || (v.score.some((x) => x === v.target - 1) && v.tricks.some((x) => x === 6))) ? 0.035 : 0;
        if (push) goal.p.lerp(goal.t, push);
        if (g.celebration?.kind === 'match') {
          goal.p.set(Math.sin(now * 0.18) * 2.2, l.camera.pos.y * 0.8, l.camera.pos.z * 1.02);
          rate = 1.2;
        }
      }
    } else {
      const t = full ? now * 0.06 : 0.6;
      const far = l.portrait ? 1.5 : 1;
      const swing = Math.sin(t) * 0.5 + 0.25;
      goal.p.set(Math.sin(swing) * 9.4 * far, 3.35 * far + Math.sin(t * 1.7) * 0.25, Math.cos(swing) * 9.4 * far);
      goal.t.set(0, l.portrait ? 0.3 : 1.35, 0);
      goal.fov = 36;
      if (l.portrait) sy = -l.h * 0.17;
      else sx = (rtl ? -1 : 1) * l.w * 0.19;
      if (full && !introDone) {
        // Past the deck, then back to the chair.
        const k = ease(Math.min(1, (now - born.current) / 3.6));
        const a = new Vector3(-3.6 * far, 1.15, 2.6 * far);
        goal.p.lerpVectors(a, goal.p.clone(), k);
        goal.t.lerpVectors(new Vector3(-0.7, 0.35, -0.4), goal.t.clone(), k);
        rate = 60;
        wake(80);
        if (k >= 1) useUi.getState().set({ introDone: true });
      }
    }

    const dt = Math.min(delta, 0.1);
    const k = !placed.current || anim === 'instant' ? 1 : 1 - Math.exp(-rate * dt * (anim === 'reduced' ? 6 : 1));
    placed.current = true;
    camera.position.lerp(goal.p, k);
    look.current.lerp(goal.t, k);
    camera.lookAt(look.current);
    camera.fov += (goal.fov - camera.fov) * k;
    shift.current.x += (sx - shift.current.x) * k;
    shift.current.y += (sy - shift.current.y) * k;
    camera.aspect = size.width / size.height;
    camera.setViewOffset(size.width, size.height, -shift.current.x, -shift.current.y, size.width, size.height);
    if (seated && camera.position.distanceToSquared(goal.p) > 1e-4) wake(80);
  });
  return null;
}
