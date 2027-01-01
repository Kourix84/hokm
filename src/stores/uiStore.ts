import { create } from 'zustand';
import type { Key, Params } from '@/i18n';
import type { ThemeId } from './settingsStore';

export type Screen = 'howto' | 'menu' | 'solo' | 'create' | 'join' | 'daily' | 'stats' | 'customize' | 'settings' | 'lobby' | 'game';

export type Overlay = 'none' | 'settings' | 'lastTrick' | 'react' | 'menu' | 'restart' | 'install';

export interface Toast {
  id: number;
  key: Key;
  params?: Params;
  tone: 'info' | 'warn' | 'gold';
}

interface Ui {
  screen: Screen;
  /** Panels that open on top of a running game. */
  overlay: Overlay;
  toasts: Toast[];
  /** Why the 3D table is unavailable, if it is. */
  flat: null | 'none' | 'lost';
  introDone: boolean;
  /** The loading screen is gone and the table can be seen. */
  loaded: boolean;
  /** Room code found in the address bar or typed in. */
  code: string;
  online: boolean;
  /** Table the host picked, shown to guests until they choose their own. */
  roomTheme: ThemeId | null;
  go: (screen: Screen) => void;
  open: (overlay: Overlay) => void;
  toast: (key: Key, params?: Params, tone?: Toast['tone']) => void;
  dismiss: (id: number) => void;
  set: (p: Partial<Pick<Ui, 'flat' | 'introDone' | 'loaded' | 'code' | 'online' | 'roomTheme'>>) => void;
}

let toastId = 0;

export const useUi = create<Ui>((set, get) => ({
  screen: 'menu',
  overlay: 'none',
  toasts: [],
  flat: null,
  introDone: false,
  loaded: false,
  code: '',
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  roomTheme: null,
  go: (screen) => set({ screen, overlay: 'none' }),
  open: (overlay) => set({ overlay }),
  toast: (key, params, tone = 'info') => {
    const id = ++toastId;
    // Repeating the same message refreshes it instead of stacking copies.
    set((s) => ({ toasts: [...s.toasts.filter((t) => t.key !== key).slice(-2), { id, key, params, tone }] }));
    setTimeout(() => get().dismiss(id), 3600);
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  set: (p) => set(p),
}));
