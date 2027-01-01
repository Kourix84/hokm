import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import { Suspense, lazy, useEffect, useMemo, useRef } from 'react';
import { ACESFilmicToneMapping, AdditiveBlending, Color, PCFShadowMap, type HemisphereLight, type Mesh, type MeshBasicMaterial, type SpotLight } from 'three';
import { isDecider } from '@/session/effects';
import { useGame } from '@/stores/gameStore';
import { useSettings } from '@/stores/settingsStore';
import { useUi } from '@/stores/uiStore';
import { useLayout } from '@/table/useLayout';
import { bootDone, bootStep } from '@/boot';
import { Ambience } from './Ambience';
import { CameraRig } from './CameraRig';
import { CardField } from './cardField';
import { Celebrations } from './Celebrations';
import { Courtyard } from './Courtyard';
import { pulse } from './fx';
import { Medallions } from './Medallions';
import { busy, startPump, takeStale, wake } from './pump';
import { guessLevel, handheld, makeMonitor, sharpness, useAutoLevel, useBudget, type Budget } from './quality';
import { Table } from './Table';
import { CardSkins, frameTexture } from './textures';
import { THEMES, type TableTheme } from './theme';
import { TrumpSymbols } from './TrumpSymbols';

const Post = lazy(() => import('./Post'));
bootStep(0.6);

/** The single 3D canvas, alive from the menu to the last trick. */
export default function Scene() {
  const l = useLayout((s) => s.l);
  const own = useSettings((s) => s.theme);
  const themeId = useUi((s) => s.roomTheme) ?? own;
  const theme = THEMES[themeId];
  if (useAutoLevel.getState().level === null) useAutoLevel.setState({ level: guessLevel() });
  const budget = useBudget();
  const { ease, software } = useAutoLevel();

  return (
    <Canvas
      className="scene"
      frameloop="demand"
      dpr={sharpness(budget, l.w, l.h, devicePixelRatio, ease)}
      shadows={budget.shadows > 0 ? { type: PCFShadowMap, autoUpdate: false } : false}
      camera={{ fov: 36, near: 0.5, far: 120, position: [-3.6, 1.15, 2.6] }}
      gl={{ antialias: !software, powerPreference: 'high-performance', toneMapping: ACESFilmicToneMapping, toneMappingExposure: 1.12 }}
      onCreated={({ gl }) => {
        gl.domElement.addEventListener('webglcontextlost', (e) => {
          e.preventDefault();
          useUi.getState().set({ flat: 'lost' });
          useUi.getState().toast('webglLost', undefined, 'warn');
        });
      }}
      aria-hidden
    >
      <color attach="background" args={[theme.sky[1]]} />
      <fog attach="fog" args={[theme.sky[0], l.camera.pos.length() + 6, l.camera.pos.length() + 40]} />
      <Pump budget={budget} />
      <CameraRig l={l} />
      <Lights theme={theme} budget={budget} />
      <Suspense fallback={null}>
        <Environment resolution={budget.phone || budget.level === 'low' ? 128 : 256} frames={1} key={themeId}>
          <Lightformer intensity={2.4} color={theme.key} position={[0, 7, 0]} rotation-x={Math.PI / 2} scale={[9, 5, 1]} />
          <Lightformer intensity={3} color={theme.lantern} position={[-8, 3, -5]} scale={[2, 4, 1]} />
          <Lightformer intensity={2.4} color={theme.lantern} position={[8, 3, -5]} scale={[2, 4, 1]} />
          <Lightformer intensity={0.9} color={theme.fill} position={[0, 2, 9]} scale={[12, 3, 1]} />
        </Environment>
      </Suspense>
      <Table l={l} theme={theme} budget={budget} />
      <Courtyard l={l} theme={theme} budget={budget} />
      <Medallions l={l} theme={theme} />
      <Ambience l={l} budget={budget} />
      <Cards budget={budget} />
      <TrumpSymbols l={l} />
      <Celebrations l={l} theme={theme} budget={budget} />
      {budget.post && (
        <Suspense fallback={null}>
          <Post shade={!handheld()} />
        </Suspense>
      )}
    </Canvas>
  );
}

function Pump({ budget }: { budget: Budget }) {
  const invalidate = useThree((s) => s.invalidate);
  const fps = useRef(budget.idleFps);
  fps.current = budget.idleFps;
  const monitor = useMemo(makeMonitor, []);
  const resting = () => {
    const { screen } = useUi.getState();
    return screen === 'game' || screen === 'lobby' ? fps.current : fps.current === 0 ? 30 : 60;
  };
  useEffect(() => {
    wake(1500);
    // In the menu the camera drifts, so it always gets a smooth rate.
    return startPump(invalidate, resting);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invalidate]);
  useEffect(() => wake(600), [budget.level, budget.shadows]);
  useFrame(({ gl }, dt) => {
    monitor(dt, busy() || resting() >= 60);
    // Shadows are half of the work, and most frames only move a light or the camera.
    if (takeStale()) gl.shadowMap.needsUpdate = true;
  }, -1);
  return null;
}

function Lights({ theme, budget }: { theme: TableTheme; budget: Budget }) {
  const key = useRef<SpotLight>(null);
  const hemi = useRef<HemisphereLight>(null);
  const target = useMemo(() => new Color(theme.key), [theme]);
  useFrame(() => {
    const { view: v, celebration } = useGame.getState();
    // The room dims a little when the table should have everyone's attention.
    const mood = celebration?.kind === 'match' ? 0.62 : celebration?.kind === 'hakemKoti' ? 0.5 : v?.phase === 'chooseTrump' ? 0.62 : v && isDecider(v) ? 0.8 : 1;
    const k = key.current;
    if (!k || !hemi.current) return;
    const want = 330 * mood;
    k.intensity += (want - k.intensity) * 0.07;
    hemi.current.intensity += (theme.day * mood - hemi.current.intensity) * 0.07;
    k.color.lerp(target, 0.1);
    if (Math.abs(want - k.intensity) > 2) wake(80);
  });
  return (
    <>
      <hemisphereLight ref={hemi} args={[theme.key, theme.fill, theme.day]} />
      <spotLight
        key={budget.shadows}
        ref={key}
        position={[-2.6, 11.5, -2.2]}
        angle={0.72}
        penumbra={0.75}
        intensity={330}
        color={theme.key}
        castShadow={budget.shadows > 0}
        shadow-mapSize={[budget.shadows || 512, budget.shadows || 512]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.015}
        shadow-camera-near={5}
        shadow-camera-far={18}
      />
    </>
  );
}

function Cards({ budget }: { budget: Budget }) {
  const gl = useThree((s) => s.gl);
  const skins = useMemo(() => new CardSkins(), []);
  const field = useMemo(() => new CardField(skins), [skins]);
  const frame = useRef<Mesh>(null);
  const frameMap = useMemo(frameTexture, []);

  useEffect(() => {
    const configure = () => {
      const s = useSettings.getState();
      skins.configure({ big: s.bigSymbols, contrast: s.highContrast }, s.back, budget.face);
    };
    configure();
    // While the loading screen is up every face is painted at once, so nothing stutters later.
    const stopWarm = skins.warm(gl, !useUi.getState().loaded, (share) => {
      bootStep(0.65 + share * 0.3);
      if (share < 1) return;
      wake(400);
      // Two frames later the finished picture is on the screen.
      requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(bootDone, 60)));
    });
    const sync = () => field.sync(useLayout.getState().l);
    sync();
    let queued = false;
    const later = () => {
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        sync();
      });
    };
    const offs = [
      useGame.subscribe((a, b) => {
        if (a.view !== b.view || a.selected !== b.selected || a.hovered !== b.hovered || a.pending !== b.pending || a.hint !== b.hint || a.resetKey !== b.resetKey) later();
        const last = a.view?.trick.plays.at(-1);
        const was = b.view?.trick.plays.length ?? 0;
        if (last && a.view!.trick.plays.length > was && was > 0 && last.card[0] === a.view!.trump && a.view!.trick.plays[0]!.card[0] !== a.view!.trump) setTimeout(() => pulse('rim', '#28d8cf'), 220);
      }),
      useLayout.subscribe(later),
      useSettings.subscribe((a, b) => {
        if (a.bigSymbols !== b.bigSymbols || a.highContrast !== b.highContrast || a.back !== b.back) configure();
        if (a.sort !== b.sort || a.highlight !== b.highlight) later();
      }),
    ];
    return () => {
      offs.forEach((o) => o());
      stopWarm();
    };
  }, [field, skins, gl, budget.face]);
  // StrictMode mounts twice; only release GPU memory when the canvas really goes away.
  useEffect(
    () => () => {
      setTimeout(() => {
        if (field.group.parent) return;
        field.dispose();
        skins.dispose();
      }, 0);
    },
    [field, skins],
  );

  useFrame((_, dt) => {
    field.tick(dt);
    const f = frame.current;
    if (!f) return;
    const w = field.winning;
    const m = f.material as MeshBasicMaterial;
    const want = !w ? 0 : w.gold ? 0.95 : w.trump ? 0.75 : 0.28;
    m.opacity += (want - m.opacity) * 0.2;
    f.visible = m.opacity > 0.01;
    if (w) {
      m.color.set(w.trump && !w.gold ? '#28e0d6' : '#ffcf7a');
      f.position.copy(w.mesh.position);
      f.position.y += 0.012;
      f.quaternion.copy(w.mesh.quaternion);
      f.scale.setScalar(w.mesh.scale.x);
    }
    if (Math.abs(want - m.opacity) > 0.02) wake(80);
  });

  return (
    <>
      <primitive object={field.group} />
      <mesh ref={frame} visible={false} renderOrder={4}>
        <planeGeometry args={[1.333, 1.728]} />
        <meshBasicMaterial map={frameMap} transparent opacity={0} blending={AdditiveBlending} depthWrite={false} />
      </mesh>
    </>
  );
}
