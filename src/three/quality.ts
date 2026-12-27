import { create } from 'zustand';
import { useSettings } from '@/stores/settingsStore';

export type Level = 'low' | 'medium' | 'high' | 'ultra';
const LEVELS: readonly Level[] = ['low', 'medium', 'high', 'ultra'];

export interface Budget {
  level: Level;
  /** Sharpness: drawn pixels per CSS pixel, and the most pixels one frame may have. */
  dpr: number;
  pixels: number;
  shadows: number;
  /** Card face texture width in pixels. */
  face: number;
  felt: number;
  rug: 1 | 2;
  dust: number;
  confetti: number;
  scenery: boolean;
  post: boolean;
  idleFps: number;
  /** Phones: cheap matt materials and fewer lights pay for a sharp picture. */
  phone: boolean;
}
const ANY = { pixels: 16e6, rug: 2, phone: false } as const;
const DESK: Record<Level, Omit<Budget, 'level'>> = {
  low: { ...ANY, dpr: 1, shadows: 0, face: 256, felt: 1024, rug: 1, dust: 0, confetti: 40, scenery: false, post: false, idleFps: 0 },
  medium: { ...ANY, dpr: 1.5, shadows: 1024, face: 320, felt: 1024, dust: 24, confetti: 80, scenery: true, post: false, idleFps: 15 },
  high: { ...ANY, dpr: 2, shadows: 2048, face: 400, felt: 2048, dust: 60, confetti: 140, scenery: true, post: false, idleFps: 30 },
  ultra: { ...ANY, dpr: 2.5, shadows: 4096, face: 512, felt: 2048, dust: 110, confetti: 200, scenery: true, post: true, idleFps: 60 },
};
/**
 * A phone is held close and has three pixels where a monitor has one, so sharpness is what
 * people see first. It is the last thing to go; light and movement in the background go first.
 */
const HAND: Record<Level, Omit<Budget, 'level'>> = {
  low: { dpr: 2, pixels: 2.2e6, shadows: 0, face: 256, felt: 1024, rug: 1, dust: 0, confetti: 40, scenery: true, post: false, idleFps: 0, phone: true },
  medium: { dpr: 2.6, pixels: 3.4e6, shadows: 1024, face: 320, felt: 1536, rug: 2, dust: 0, confetti: 80, scenery: true, post: false, idleFps: 0, phone: true },
  high: { dpr: 3, pixels: 5e6, shadows: 2048, face: 400, felt: 2048, rug: 2, dust: 24, confetti: 120, scenery: true, post: false, idleFps: 15, phone: false },
  ultra: { dpr: 3, pixels: 7e6, shadows: 2048, face: 512, felt: 2048, rug: 2, dust: 60, confetti: 160, scenery: true, post: true, idleFps: 30, phone: false },
};
export const handheld = (): boolean => matchMedia('(pointer: coarse)').matches;

/** Drawn pixels per CSS pixel for a canvas of this size. */
export function sharpness(b: Budget, w: number, h: number, device: number, ease = 1): number {
  return Math.max(1, Math.min(device, b.dpr * ease, Math.sqrt(b.pixels / Math.max(1, w * h))));
}

/** First guess from what the device tells us; the frame monitor corrects it later. */
export function guessLevel(): Level {
  const cores = navigator.hardwareConcurrency ?? 4;
  const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 4;
  let gpu = '';
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    gpu = String(gl?.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    /* keep the default */
  }
  if (/swiftshader|llvmpipe|software|basic render/i.test(gpu)) {
    useAutoLevel.setState({ software: true });
    return 'low';
  }
  // Safari tells neither memory nor the true number of cores, but iPhones draw fast.
  if (handheld()) return /apple/i.test(gpu) || (cores >= 6 && memory >= 4) ? 'medium' : 'low';
  if (cores <= 4 && memory <= 3) return 'low';
  return cores >= 8 && !/intel.*(hd|uhd) graphics/i.test(gpu) ? 'high' : 'medium';
}

interface Auto {
  level: Level | null;
  /** Below 1 once even the lowest level is too slow for full sharpness. */
  ease: number;
  /** No graphics chip at all: every pixel counts. */
  software: boolean;
}
export const useAutoLevel = create<Auto>(() => ({ level: null, ease: 1, software: false }));

export function useBudget(): Budget {
  const wanted = useSettings((s) => s.quality);
  const auto = useAutoLevel((s) => s.level);
  const level = wanted === 'auto' || wanted === 'flat' ? (auto ?? 'medium') : wanted;
  const software = useAutoLevel((s) => s.software);
  return { level, ...(handheld() && !software ? HAND : DESK)[level] };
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
    // Battery savers hold phones at 30 frames a second. That is steady, not slow.
    slow = dt > 1 / (handheld() ? 26 : 32) ? slow + 1 : Math.max(0, slow - 2);
    if (slow > 45) {
      slow = 0;
      seen = 0;
      const { level } = useAutoLevel.getState();
      const i = LEVELS.indexOf(level ?? 'medium');
      if (i > 0) useAutoLevel.setState({ level: LEVELS[i - 1]! });
      else if (handheld()) useAutoLevel.setState({ ease: 0.75 });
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
