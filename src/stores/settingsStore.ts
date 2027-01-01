import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { DEFAULT_RULES, isRules, type Difficulty, type HouseRules, type Players, type SortMode, type Target } from '@/game';
import type { RoomTheme } from '@/multiplayer/protocol';
import type { Pace } from '@/session/timing';
import { jsonStorage } from './storage';

export type Lang = 'en' | 'fa';
export type ThemeId = RoomTheme;
export const THEME_IDS: readonly ThemeId[] = ['royal', 'midnight', 'burgundy', 'onyx'];
export const BACK_IDS = ['girih', 'emerald', 'noir', 'burgundy', 'midnight', 'ivory', 'turquoise'] as const;
export type BackId = (typeof BACK_IDS)[number];
export type Quality = 'auto' | 'low' | 'medium' | 'high' | 'ultra' | 'flat';
export type AnimMode = 'auto' | 'full' | 'reduced' | 'instant';

export interface Settings {
  lang: Lang;
  theme: ThemeId;
  back: BackId;
  sort: SortMode;
  quality: Quality;
  anim: AnimMode;
  muted: boolean;
  musicOn: boolean;
  master: number;
  music: number;
  sfx: number;
  ambient: number;
  notify: number;
  difficulty: Difficulty;
  target: Target;
  /** People at the table in Solo, and the rules used there and for new rooms. */
  players: Players;
  rules: HouseRules;
  pace: Pace;
  confirm: boolean;
  highlight: boolean;
  hints: boolean;
  history: boolean;
  reactions: boolean;
  /** Hear the spoken lines, not only read them. */
  voices: boolean;
  haptics: boolean;
  bigSymbols: boolean;
  highContrast: boolean;
  speech: boolean;
}

const browserLang = (): Lang =>
  typeof navigator !== 'undefined' && /^fa\b/i.test(navigator.language ?? '') ? 'fa' : 'en';

export const DEFAULT_SETTINGS: Settings = {
  lang: browserLang(), theme: 'royal', back: 'girih', sort: 'suit', quality: 'auto', anim: 'auto',
  muted: false, musicOn: true, master: 0.8, music: 0.4, sfx: 0.8, ambient: 0.35, notify: 0.8,
  difficulty: 'medium', target: 7, players: 4, rules: DEFAULT_RULES, pace: 'normal', confirm: true, highlight: true, hints: true, history: true, reactions: true, voices: true, haptics: true,
  bigSymbols: false, highContrast: false, speech: true,
};

const ALLOWED: Partial<Record<keyof Settings, readonly unknown[]>> = {
  lang: ['en', 'fa'], theme: THEME_IDS, back: BACK_IDS, quality: ['auto', 'low', 'medium', 'high', 'ultra', 'flat'], anim: ['auto', 'full', 'reduced', 'instant'],
  difficulty: ['easy', 'medium', 'hard', 'expert'], target: [3, 5, 7], players: [2, 3, 4], pace: ['relaxed', 'normal', 'fast', 'instant'],
};

/** Keeps only saved values this version understands, so an edited or old save cannot break the app. */
export function cleanSettings(saved: unknown): Partial<Settings> {
  if (!saved || typeof saved !== 'object') return {};
  return Object.fromEntries(
    Object.entries(saved).filter(([k, v]) => {
      const key = k as keyof Settings;
      return key in DEFAULT_SETTINGS && typeof v === typeof DEFAULT_SETTINGS[key] && (key === 'rules' ? isRules(v) : (ALLOWED[key]?.includes(v) ?? true));
    }),
  );
}

export const useSettings = create<Settings & { set: (p: Partial<Settings>) => void }>()(
  persist((set) => ({ ...DEFAULT_SETTINGS, set: (p) => set(p) }), {
    name: 'hokm:settings',
    version: 1,
    storage: jsonStorage,
    partialize: ({ set: _set, ...rest }) => rest,
    merge: (saved, current) => ({ ...current, ...cleanSettings(saved) }),
  }),
);

export const systemReducedMotion = (): boolean =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function effectiveAnim(mode = useSettings.getState().anim): 'full' | 'reduced' | 'instant' {
  return mode === 'auto' ? (systemReducedMotion() ? 'reduced' : 'full') : mode;
}
