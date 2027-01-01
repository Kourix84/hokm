import { create } from 'zustand';
import { registerSW } from 'virtual:pwa-register';
import { useUi } from '@/stores/uiStore';

interface InstallEvent extends Event {
  prompt(): Promise<void>;
}
export const usePwa = create<{ prompt: InstallEvent | null; update: (() => void) | null }>(() => ({ prompt: null, update: null }));

export const isInstalled = (): boolean => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
export const isIos = (): boolean => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export function installPwa(): void {
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    usePwa.setState({ prompt: e as InstallEvent });
  });
  addEventListener('appinstalled', () => usePwa.setState({ prompt: null }));
  // The new version waits; it is only offered in the menu, never during a match.
  const apply = registerSW({
    onNeedRefresh: () => usePwa.setState({ update: () => void apply(true) }),
  });
}

export async function askInstall(): Promise<void> {
  const { prompt } = usePwa.getState();
  if (prompt) {
    await prompt.prompt();
    usePwa.setState({ prompt: null });
  } else useUi.getState().open('install');
}

export const toggleFullscreen = (): void =>
  void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => undefined);
