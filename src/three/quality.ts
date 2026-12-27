import { create } from 'zustand';
import { useSettings } from '@/stores/settingsStore';

export type Level = 'low' | 'medium' | 'high' | 'ultra';
const LEVELS: readonly Level[] = ['low', 'medium', 'high', 'ultra'];

export interface Budget {
  level: Level;
  dpr: number;
  shadows: number;
  /** Card face texture width in pixels. */
  face: number;
  felt: number;
  dust: number;
  confetti: number;
  scenery: boolean;
  post: boolean;
  idleFps: number;
}
const BUDGETS: Record<Level, Omit<Budget, 'level'>> = {
  low: { dpr: 1, shadows: 0, face: 256, felt: 1024, dust: 0, confetti: 40, scenery: false, post: false, idleFps: 0 },
  medium: { dpr: 1.5, shadows: 1024, face: 320, felt: 1024, dust: 24, confetti: 80, scenery: true, post: false, idleFps: 15 },
  high: { dpr: 2, shadows: 2048, face: 400, felt: 2048, dust: 60, confetti: 140, scenery: true, post: false, idleFps: 30 },
  ultra: { dpr: 2.5, shadows: 4096, face: 512, felt: 2048, dust: 110, confetti: 200, scenery: true, post: true, idleFps: 60 },
};

/** First guess from what the device tells us; the frame monitor corrects it later. */
export function guessLevel(): Level {
  const cores = navigator.hardwareConcurrency ?? 4;
  const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 4;
  const touch = matchMedia('(pointer: coarse)').matches;
  let gpu = '';
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    gpu = String(gl?.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    /* keep the default */
  }
  if (/swiftshader|llvmpipe|software|basic render/i.test(gpu)) return 'low';
  if (cores <= 4 && memory <= 3) return 'low';
  if (touch) return cores >= 6 && memory >= 4 ? 'medium' : 'low';
  return cores >= 8 && !/intel.*(hd|uhd) graphics/i.test(gpu) ? 'high' : 'medium';
}

export const useAutoLevel = create<{ level: Level | null }>(() => ({ level: null }));

export function useBudget(): Budget {
  const wanted = useSettings((s) => s.quality);
  const auto = useAutoLevel((s) => s.level);
  const level = wanted === 'auto' || wanted === 'flat' ? (auto ?? 'medium') : wanted;
  return { level, ...BUDGETS[level] };
}

/** Steps the automatic level down after a sustained run of slow frames. */
export function makeMonitor() {
  let slow = 0;
  let seen = 0;
  return (dt: number) => {
    // Gaps longer than a quarter second are idling or a hidden tab, not slow drawing.
    if (useSettings.getState().quality !== 'auto' || dt > 0.25 || dt <= 0) return;
    seen++;
    if (seen < 60) return;
    slow = dt > 1 / 32 ? slow + 1 : Math.max(0, slow - 2);
    if (slow > 45) {
      slow = 0;
      seen = 0;
      const { level } = useAutoLevel.getState();
      const i = LEVELS.indexOf(level ?? 'medium');
      if (i > 0) useAutoLevel.setState({ level: LEVELS[i - 1]! });
    }
  };
}

export function hasWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}
