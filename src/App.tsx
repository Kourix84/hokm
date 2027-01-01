import { AnimatePresence, MotionConfig } from 'motion/react';
import { Suspense, lazy, useEffect } from 'react';
import { Boundary } from './components/Boundary';
import { FlatTable } from './components/game/FlatTable';
import { GameScreen } from './components/game/GameScreen';
import { NetGuard, Overlays } from './components/game/Overlays';
import { Lobby } from './components/lobby/Lobby';
import { MainMenu } from './components/menus/MainMenu';
import { DailyScreen } from './components/menus/Daily';
import { Customize, HowTo, Settings, Statistics } from './components/menus/Pages';
import { CreateRoom, JoinRoom, SoloSetup } from './components/menus/Setup';
import { Toasts } from './components/ui';
import { useT } from './i18n';
import { leave, setPaused } from './session/controller';
import { useGame } from './stores/gameStore';
import { effectiveAnim, useSettings } from './stores/settingsStore';
import { useUi } from './stores/uiStore';
import { bootDone } from './boot';
import { wake } from './three/pump';

const Scene = lazy(() => import('./three/Scene'));
const nudge = () => wake(200);

export function App() {
  const { lang, rtl, t } = useT();
  const screen = useUi((s) => s.screen);
  const overlay = useUi((s) => s.overlay);
  const lost = useUi((s) => s.flat);
  const quality = useSettings((s) => s.quality);
  const contrast = useSettings((s) => s.highContrast);
  const anim = useSettings((s) => effectiveAnim(s.anim));
  const mode = useGame((s) => s.mode);
  const announcement = useGame((s) => s.announcement);
  const flat = quality === 'flat' || lost !== null;

  // The 3D scene reports by itself when it is ready; the 2D table is ready at once.
  useEffect(() => {
    if (flat) bootDone();
  }, [flat]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = rtl ? 'rtl' : 'ltr';
    document.title = t('appName');
  }, [lang, rtl, t]);

  // Menus on top of a Solo match hold the clock. Online the game goes on.
  const hold = mode === 'solo' && (overlay === 'menu' || overlay === 'settings' || overlay === 'restart');
  useEffect(() => {
    if (mode === 'solo') setPaused(hold);
  }, [hold, mode]);

  // The system back button closes things instead of leaving the site.
  useEffect(() => {
    if (screen !== 'menu' && !(history.state as { deep?: boolean } | null)?.deep) history.pushState({ deep: true }, '');
  }, [screen]);
  useEffect(() => {
    const back = () => {
      const ui = useUi.getState();
      if (ui.screen === 'menu') return;
      if (ui.screen === 'game' || ui.screen === 'lobby') {
        ui.open(ui.overlay === 'none' ? 'menu' : 'none');
        history.pushState({ deep: true }, '');
      } else if (useGame.getState().mode) leave();
      else ui.go('menu');
    };
    addEventListener('popstate', back);
    return () => removeEventListener('popstate', back);
  }, []);

  const toMenu = () => useUi.getState().go('menu');
  return (
    <MotionConfig reducedMotion={anim === 'full' ? 'never' : 'always'}>
      <div className={`app ${contrast ? 'contrast' : ''} ${anim === 'full' ? '' : 'still'}`}>
        <Boundary>
          {flat ? (
            <FlatTable />
          ) : (
            <Boundary onError={() => useUi.getState().set({ flat: 'lost' })}>
              <Suspense fallback={null}><Scene /></Suspense>
            </Boundary>
          )}
          {screen === 'menu' && <MainMenu />}
          {screen === 'solo' && <SoloSetup />}
          {screen === 'create' && <CreateRoom />}
          {screen === 'join' && <JoinRoom />}
          {screen === 'daily' && <DailyScreen onClose={toMenu} />}
          {screen === 'stats' && <Statistics />}
          {screen === 'howto' && <HowTo />}
          {screen === 'customize' && <Customize />}
          {screen === 'settings' && <Settings onClose={toMenu} />}
          {screen === 'lobby' && <Lobby flat={flat} />}
          {screen === 'game' && <GameScreen flat={flat} wake={nudge} />}
          <AnimatePresence mode="wait">{overlay !== 'none' && <Overlays key={overlay} kind={overlay} />}</AnimatePresence>
          <NetGuard />
          <Toasts />
          <div className="sr" aria-live="assertive">{announcement}</div>
        </Boundary>
      </div>
    </MotionConfig>
  );
}
