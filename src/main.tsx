import '@fontsource-variable/manrope';
import '@fontsource-variable/vazirmatn';
import '@fontsource/lalezar';
import './styles/base.css';
import './styles/menu.css';
import './styles/game.css';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { bootDone, bootStep } from './boot';
import { unlockAudio } from './audio/engine';
import { installPwa } from './components/menus/pwa';
import { codeFromText } from './multiplayer/protocol';
import { installLifecycle, reopenAfterReload } from './session/controller';
import { effectiveAnim, useSettings } from './stores/settingsStore';
import { safeStorage, storageBlocked } from './stores/storage';
import { useUi } from './stores/uiStore';
import { installLayout } from './table/useLayout';

function has3d(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}

bootStep(0.4);
// Whatever goes wrong, nobody is left in front of the loading screen for good.
setTimeout(bootDone, 25_000);
installLayout();
installLifecycle();
installPwa();
for (const e of ['pointerdown', 'keydown'] as const) addEventListener(e, unlockAudio, { capture: true, passive: true });

const ui = useUi.getState();
if (useSettings.getState().quality !== 'flat' && !has3d()) {
  ui.set({ flat: 'none' });
  ui.toast('webglNone');
}
if (effectiveAnim() !== 'full' || useUi.getState().flat || useSettings.getState().quality === 'flat') ui.set({ introDone: true });
safeStorage.setItem('hokm:probe', '1');
if (storageBlocked()) ui.toast('saveFailed', undefined, 'warn');

// An invitation link leads straight to its room.
const invited = new URLSearchParams(location.search).get('room');
if (reopenAfterReload(invited && codeFromText(invited))) {
  ui.set({ introDone: true });
} else if (invited) {
  ui.set({ code: codeFromText(invited), introDone: true });
  ui.go('join');
}

// Card faces are painted on canvas, so their font has to be there first.
const ready = Promise.allSettled([document.fonts.load('800 40px "Manrope Variable"'), document.fonts.load('400 40px "Lalezar"', 'حکم'), document.fonts.load('400 40px "Lalezar"')]);
void Promise.race([ready, new Promise((r) => setTimeout(r, 1500))]).then(() => {
  bootStep(0.5);
  createRoot(document.getElementById('root')!).render(<App />);
});
