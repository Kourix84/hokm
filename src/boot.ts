import { useUi } from './stores/uiStore';

/**
 * The loading screen is plain HTML in index.html, so it shows before any script has arrived.
 * These two functions move its bar and take it away once the table has really been drawn.
 */
let at = 0;
export function bootStep(share: number): void {
  if (share <= at) return;
  at = share;
  document.getElementById('boot')?.style.setProperty('--p', share.toFixed(3));
}

export function bootDone(): void {
  if (useUi.getState().loaded) return;
  bootStep(1);
  useUi.getState().set({ loaded: true });
  const el = document.getElementById('boot');
  if (!el) return;
  el.classList.add('gone');
  setTimeout(() => el.remove(), 700);
}
