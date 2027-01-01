import { create } from 'zustand';
import { useSettings } from '@/stores/settingsStore';
import { safeStorage } from '@/stores/storage';
import { useUi } from '@/stores/uiStore';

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
  medium: { ...ANY, dpr: 1.5, shadows: 1024, face: 320, felt: 1024, dust: 24, confetti: 80, scenery: true, post: false, idleFps: 30 },
  // Same textures as Ultra, so stepping down between the two only drops the glow and some shadow detail.
  high: { ...ANY, dpr: 2, shadows: 2048, face: 512, felt: 2048, dust: 110, confetti: 280, scenery: true, post: false, idleFps: 60 },
  ultra: { ...ANY, dpr: 2.5, shadows: 4096, face: 512, felt: 2048, dust: 110, confetti: 280, scenery: true, post: true, idleFps: 60 },
};
/**
 * A phone is held close and has three pixels where a monitor has one, so sharpness is what
 * people see first. It is the last thing to go; light and movement in the background go first.
 */
const HAND: Record<Level, Omit<Budget, 'level'>> = {
  low: { dpr: 2, pixels: 2.2e6, shadows: 0, face: 256, felt: 1024, rug: 1, dust: 0, confetti: 40, scenery: true, post: false, idleFps: 0, phone: true },
  medium: { dpr: 2.6, pixels: 3.4e6, shadows: 1024, face: 320, felt: 1536, rug: 2, dust: 0, confetti: 80, scenery: true, post: false, idleFps: 0, phone: true },
  high: { dpr: 3, pixels: 5e6, shadows: 2048, face: 400, felt: 2048, rug: 2, dust: 24, confetti: 130, scenery: true, post: false, idleFps: 30, phone: false },
  ultra: { dpr: 3, pixels: 7e6, shadows: 2048, face: 512, felt: 2048, rug: 2, dust: 60, confetti: 180, scenery: true, post: true, idleFps: 60, phone: false },
};
export const handheld = (): boolean => matchMedia('(pointer: coarse)').matches;

/** Drawn pixels per CSS pixel for a canvas of this size. */
export function sharpness(b: Budget, w: number, h: number, device: number, ease = 1): number {
  return Math.max(1, Math.min(device, b.dpr * ease, Math.sqrt(b.pixels / Math.max(1, w * h))));
}

const MEMORY = 'hokm:level';
/** A level this device could not keep up with is not tried again for three days. */
function remembered(): Level {
  try {
    const { level, at } = JSON.parse(safeStorage.getItem(MEMORY) ?? '') as { level: Level; at: number };
    if (LEVELS.includes(level) && Date.now() - at < 3 * 864e5) return level;
  } catch {
    /* nothing remembered */
  }
  return 'ultra';
}
const lower = (a: Level, b: Level): Level => (LEVELS.indexOf(a) < LEVELS.indexOf(b) ? a : b);

/** Starts as high as the device may manage. The frame monitor steps down if that was too much. */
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
  // On phones Ultra only adds a glow that costs half the frame, so High is the top there.
  if (handheld()) return lower(/apple/i.test(gpu) || (cores >= 6 && memory >= 4) ? 'high' : 'medium', remembered());
  if (cores <= 4 && memory <= 3) return 'low';
  // Built-in Intel chips manage Ultra only now and then, and High looks almost the same.
  return lower(cores < 6 || /intel.*(hd|uhd) graphics/i.test(gpu) ? 'high' : 'ultra', remembered());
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

/**
 * Steps the automatic level down when the picture averages too few frames for a few seconds.
 * An average, because a graphics chip under pressure often delivers fast and slow frames in turn.
 */
export function makeMonitor() {
  let skip = 1.5;
  let time = 0;
  let frames = 0;
  /** `full`: this frame was wanted as soon as possible, not at the lower rate of a resting table. */
  return (dt: number, full: boolean) => {
    // Gaps longer than a quarter second are idling or a hidden tab, not slow drawing.
    if (!full || !useUi.getState().loaded || useSettings.getState().quality !== 'auto' || dt > 0.25 || dt <= 0) return;
    // Right after a change the chip is still busy preparing it.
    if (skip > 0) return void (skip -= dt);
    time += dt;
    frames++;
    if (time < 3) return;
    const level = useAutoLevel.getState().level ?? 'medium';
    // Battery savers hold phones at 30 frames a second. That is steady, not slow.
    const slow = frames / time < (handheld() ? 26 : level === 'ultra' ? 42 : 33);
    time = frames = 0;
    if (!slow) return;
    skip = 1.5;
    const i = LEVELS.indexOf(level);
    if (i > 0) {
      useAutoLevel.setState({ level: LEVELS[i - 1]! });
      safeStorage.setItem(MEMORY, JSON.stringify({ level: LEVELS[i - 1], at: Date.now() }));
    } else if (handheld()) useAutoLevel.setState({ ease: 0.75 });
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
