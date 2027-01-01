import { useSettings } from '@/stores/settingsStore';
import { scheduleMusic, type MusicState } from './music';

/**
 * Every sound is synthesised in the browser: no samples to download or license,
 * and everything works offline. Nothing starts before the first user gesture.
 */
export type Bus = 'sfx' | 'notify' | 'music' | 'ambient';

let ctx: AudioContext | null = null;
let master: GainNode;
const buses = {} as Record<Bus, GainNode>;
let noise: AudioBuffer;
const strings = new Map<string, AudioBuffer>();
let music: MusicState | null = null;
let musicTimer: ReturnType<typeof setInterval> | null = null;
let ambience: AudioBufferSourceNode | null = null;

const AudioCtor = (): typeof AudioContext | undefined =>
  typeof window === 'undefined' ? undefined : (window.AudioContext ?? (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);

function applyVolumes() {
  if (!ctx) return;
  const s = useSettings.getState();
  const at = ctx.currentTime;
  master.gain.setTargetAtTime(s.muted ? 0 : s.master, at, 0.04);
  buses.sfx.gain.setTargetAtTime(s.sfx, at, 0.04);
  buses.notify.gain.setTargetAtTime(s.notify, at, 0.04);
  buses.music.gain.setTargetAtTime(s.musicOn ? s.music * 0.7 : 0, at, 0.25);
  buses.ambient.gain.setTargetAtTime(s.ambient * 0.5, at, 0.25);
  if (s.musicOn && !s.muted && s.music > 0) startMusic();
  else stopMusic();
}

/** Creates or resumes audio. Safe to call from any click or key press. */
export function unlockAudio(): void {
  const Ctor = AudioCtor();
  if (!Ctor) return;
  if (ctx) {
    if (ctx.state === 'suspended' && !document.hidden) void ctx.resume();
    return;
  }
  try {
    ctx = new Ctor({ latencyHint: 'interactive' });
  } catch {
    return;
  }
  master = ctx.createGain();
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -10;
  limiter.ratio.value = 6;
  master.connect(limiter).connect(ctx.destination);
  for (const b of ['sfx', 'notify', 'music', 'ambient'] as Bus[]) {
    buses[b] = ctx.createGain();
    buses[b].connect(master);
  }
  noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  startAmbience();
  applyVolumes();
  useSettings.subscribe(applyVolumes);
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) void ctx.suspend();
    else void ctx.resume();
  });
}

// ---- building blocks -------------------------------------------------------

interface NoiseOpts { at?: number; dur: number; freq: number; to?: number; q?: number; gain: number; type?: BiquadFilterType; attack?: number; bus?: Bus }
function hiss(o: NoiseOpts) {
  if (!ctx) return;
  const t = ctx.currentTime + (o.at ?? 0);
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = o.type ?? 'bandpass';
  f.Q.value = o.q ?? 0.9;
  f.frequency.setValueAtTime(o.freq, t);
  if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + o.dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(o.gain, t + (o.attack ?? 0.004));
  g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  src.connect(f).connect(g).connect(buses[o.bus ?? 'sfx']);
  src.start(t, Math.random() * 0.8, o.dur + 0.05);
}

interface ToneOpts { at?: number; freq: number; to?: number; dur: number; gain: number; type?: OscillatorType; attack?: number; bus?: Bus }
function tone(o: ToneOpts) {
  if (!ctx) return;
  const t = ctx.currentTime + (o.at ?? 0);
  const osc = ctx.createOscillator();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.freq, t);
  if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + o.dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(o.gain, t + (o.attack ?? 0.005));
  g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  osc.connect(g).connect(buses[o.bus ?? 'sfx']);
  osc.start(t);
  osc.stop(t + o.dur + 0.05);
}

/** Karplus-Strong string pair, slightly detuned like the courses of a santur. */
function stringBuffer(freq: number): AudioBuffer {
  const key = freq.toFixed(1);
  const hit = strings.get(key);
  if (hit) return hit;
  const rate = ctx!.sampleRate;
  const len = Math.floor(rate * 1.8);
  const buf = ctx!.createBuffer(1, len, rate);
  const out = buf.getChannelData(0);
  for (const detune of [1, 1.0028]) {
    const n = Math.max(2, Math.round(rate / (freq * detune)));
    const ring = new Float32Array(n);
    for (let i = 0; i < n; i++) ring[i] = Math.random() * 2 - 1;
    const damp = 0.9975 - Math.min(0.004, freq / 400_000);
    for (let i = 0, p = 0; i < len; i++) {
      const q = p + 1 === n ? 0 : p + 1;
      const v = ring[p]!;
      ring[p] = (v * 0.5 + ring[q]! * 0.5) * damp;
      out[i]! += v * 0.35;
      p = q;
    }
  }
  const fade = Math.floor(rate * 0.2);
  for (let i = 0; i < fade; i++) out[len - 1 - i]! *= i / fade;
  strings.set(key, buf);
  return buf;
}

export function pluck(freq: number, at = 0, gain = 0.3, bus: Bus = 'sfx') {
  if (!ctx) return;
  const t = ctx.currentTime + at;
  const src = ctx.createBufferSource();
  src.buffer = stringBuffer(freq);
  const g = ctx.createGain();
  g.gain.value = gain;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 5200;
  src.connect(lp).connect(g).connect(buses[bus]);
  src.start(t);
}

export const drum = (kind: 'dum' | 'tek', at = 0, gain = 0.3, bus: Bus = 'sfx') => {
  if (kind === 'dum') {
    tone({ at, freq: 128, to: 62, dur: 0.32, gain, bus });
    hiss({ at, dur: 0.04, freq: 500, gain: gain * 0.3, bus });
  } else hiss({ at, dur: 0.07, freq: 2100, q: 3, gain: gain * 0.9, bus });
};

// ---- music and night ambience ----------------------------------------------

function startMusic() {
  if (musicTimer || !ctx) return;
  music = { next: ctx.currentTime + 0.4, step: 0, degree: 4, phrase: 0 };
  musicTimer = setInterval(() => {
    if (ctx && ctx.state === 'running' && music) scheduleMusic(music, ctx.currentTime, pluck, drum);
  }, 150);
}
function stopMusic() {
  if (musicTimer) clearInterval(musicTimer);
  musicTimer = null;
}

/** Fountain and crickets, rendered once into a seamless loop. */
function startAmbience() {
  if (!ctx || ambience) return;
  const rate = ctx.sampleRate;
  const len = rate * 8;
  const buf = ctx.createBuffer(1, len, rate);
  const d = buf.getChannelData(0);
  let low = 0;
  let band = 0;
  for (let i = 0; i < len; i++) {
    const t = i / rate;
    const w = Math.random() * 2 - 1;
    low += (w - low) * 0.06;
    band += (low - band) * 0.02;
    const water = (low - band) * (0.5 + 0.18 * Math.sin((2 * Math.PI * 3 * t) / 8) + 0.1 * Math.sin((2 * Math.PI * 7 * t) / 8));
    const chirpGate = (off: number) => ((t + off) % 2 < 0.55 ? Math.max(0, Math.sin(2 * Math.PI * 18 * t)) ** 3 : 0);
    d[i] = water * 0.5 + 0.018 * chirpGate(0) * Math.sin(2 * Math.PI * 4300 * t) + 0.01 * chirpGate(1.1) * Math.sin(2 * Math.PI * 3850 * t);
  }
  ambience = ctx.createBufferSource();
  ambience.buffer = buf;
  ambience.loop = true;
  ambience.connect(buses.ambient);
  ambience.start();
}

// ---- sound effects ---------------------------------------------------------

/** D Shur, the mode most Persian listeners recognise at once. Cents above D4. */
const D4 = 293.66;
const shur = [0, 150, 300, 500, 700, 800, 1000, 1200, 1350, 1500, 1700, 1900];
const note = (i: number) => D4 * 2 ** (shur[i]! / 1200);
const run = (degrees: number[], step: number, gain = 0.3, bus: Bus = 'sfx', from = 0) => degrees.forEach((d, i) => pluck(note(d), from + i * step, gain, bus));

const SOUNDS = {
  tap: () => hiss({ dur: 0.035, freq: 1700, q: 2, gain: 0.16 }),
  navigate: () => {
    hiss({ dur: 0.09, freq: 900, to: 2200, gain: 0.08 });
    pluck(note(4), 0.01, 0.08);
  },
  hover: () => hiss({ dur: 0.03, freq: 4200, q: 1.4, gain: 0.03 }),
  select: () => hiss({ dur: 0.06, freq: 2600, to: 3600, gain: 0.1 }),
  deny: () => {
    tone({ freq: 170, to: 130, dur: 0.12, gain: 0.16, type: 'triangle' });
  },
  shuffle: () => {
    for (let i = 0; i < 26; i++) hiss({ at: 0.12 + (i / 26) ** 0.9 * 0.55 + Math.random() * 0.01, dur: 0.022, freq: 2800 + Math.random() * 1400, q: 1.6, gain: 0.09 + Math.random() * 0.05 });
    hiss({ at: 0.78, dur: 0.22, freq: 900, to: 2600, gain: 0.07, attack: 0.08 });
    for (const at of [1.08, 1.2]) {
      hiss({ at, dur: 0.04, freq: 1300, gain: 0.22 });
      tone({ at, freq: 190, to: 110, dur: 0.06, gain: 0.16 });
    }
  },
  deal: () => hiss({ dur: 0.055, freq: 3300, to: 1900, gain: 0.07 + Math.random() * 0.03 }),
  flip: () => {
    hiss({ dur: 0.05, freq: 2300, to: 4300, gain: 0.1 });
    hiss({ at: 0.06, dur: 0.035, freq: 1500, gain: 0.1 });
  },
  throw: () => hiss({ dur: 0.15, freq: 1300, to: 3200, gain: 0.1, attack: 0.05 }),
  land: () => {
    hiss({ dur: 0.045, freq: 1100 + Math.random() * 300, gain: 0.26 });
    tone({ freq: 165, to: 88, dur: 0.07, gain: 0.2 });
  },
  trump: () => {
    tone({ freq: 73.4, dur: 1.4, gain: 0.22, attack: 0.02 });
    run([0, 4, 7], 0.09, 0.3);
    drum('dum', 0, 0.4);
  },
  cut: () => {
    drum('dum', 0, 0.42);
    drum('tek', 0.06, 0.3);
    pluck(note(7), 0.02, 0.24);
    hiss({ dur: 0.3, freq: 5200, to: 1400, gain: 0.07 });
  },
  trickWon: () => run([4, 7, 9], 0.075, 0.24),
  trickLost: () => run([3, 1], 0.11, 0.14),
  crown: () => {
    run([0, 2, 4, 7, 9], 0.1, 0.27);
    drum('dum', 0, 0.35);
    drum('dum', 0.4, 0.4);
    drum('tek', 0.5, 0.25);
  },
  kot: () => {
    run([0, 2, 4, 7, 4, 7, 9, 11], 0.09, 0.32);
    [0, 0.18, 0.36, 0.54, 0.72].forEach((at, i) => drum(i % 2 ? 'tek' : 'dum', at, 0.42));
    tone({ at: 0.7, freq: note(0) / 2, dur: 1.3, gain: 0.13, type: 'triangle' });
  },
  hakemKoti: () => {
    run([9, 7, 5, 4, 2, 1, 0], 0.075, 0.28);
    drum('dum', 0.55, 0.6);
    hiss({ at: 0.55, dur: 0.5, freq: 3000, to: 500, gain: 0.12 });
    run([0, 4, 7, 11], 0.1, 0.34, 'sfx', 0.95);
    for (let i = 0; i < 6; i++) drum(i % 3 ? 'tek' : 'dum', 0.95 + i * 0.1, 0.38);
  },
  victory: () => {
    run([0, 2, 4, 7, 4, 7, 9, 11, 9, 11], 0.14, 0.32);
    run([0, 4, 7], 0.02, 0.3, 'sfx', 1.55);
    for (let i = 0; i < 12; i++) drum(i % 3 === 0 ? 'dum' : 'tek', i * 0.14, 0.34);
    tone({ at: 1.5, freq: note(0) / 2, dur: 2.2, gain: 0.14, type: 'triangle', attack: 0.1 });
  },
  defeat: () => {
    run([7, 5, 4, 2, 1, 0], 0.2, 0.2);
    tone({ at: 0.9, freq: note(0) / 2, dur: 1.6, gain: 0.1, type: 'triangle', attack: 0.15 });
  },
  join: () => run([4, 7], 0.1, 0.28, 'notify'),
  leave: () => run([4, 1], 0.12, 0.2, 'notify'),
  lost: () => run([5, 3, 1], 0.12, 0.22, 'notify'),
  returned: () => run([1, 4, 7], 0.09, 0.26, 'notify'),
  yourTurn: () => pluck(note(7), 0, 0.2, 'notify'),
  timer: () => {
    hiss({ dur: 0.04, freq: 2400, q: 6, gain: 0.24, bus: 'notify' });
  },
  reaction: () => {
    tone({ freq: 420, to: 880, dur: 0.12, gain: 0.1, bus: 'notify' });
  },
  toss: () => hiss({ dur: 0.42, freq: 700, to: 2600, gain: 0.12, attack: 0.16 }),
  splat: () => {
    hiss({ dur: 0.16, freq: 900, to: 260, q: 0.6, gain: 0.5 });
    tone({ freq: 190, to: 60, dur: 0.14, gain: 0.25 });
    hiss({ at: 0.09, dur: 0.1, freq: 1600, to: 500, q: 2, gain: 0.14 });
  },
  slap: () => {
    hiss({ dur: 0.06, freq: 1900, q: 0.7, gain: 0.5 });
    tone({ freq: 240, to: 120, dur: 0.08, gain: 0.25, type: 'triangle' });
    hiss({ at: 0.3, dur: 0.05, freq: 900, gain: 0.16 });
  },
  clink: () => {
    for (const [at, f] of [[0, 2350], [0.07, 2780], [0.17, 2520]] as const) tone({ at, freq: f, dur: 0.35, gain: 0.07 });
    hiss({ dur: 0.05, freq: 3600, q: 4, gain: 0.12 });
  },
  blossom: () => run([4, 7, 9, 11], 0.06, 0.2),
  achievement: () => run([0, 4, 7, 11], 0.08, 0.26, 'notify'),
};

/** Somebody talking behind a wall: the melody of a short exclamation without words. */
export function murmur(syllables: number, pitch: number): void {
  if (!ctx || ctx.state !== 'running') return;
  const base = 150 * pitch;
  for (let i = 0; i < syllables; i++) {
    const t = ctx.currentTime + i * 0.13;
    const last = i === syllables - 1;
    const dur = last ? 0.3 : 0.12;
    const f = base * (last ? 1.5 : 1 + ((i * 5) % 3) * 0.12);
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(f, t);
    osc.frequency.linearRampToValueAtTime(last ? f * 0.72 : f * 1.06, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.5, t + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    // Two resonances make it sound like a mouth instead of a buzzer.
    for (const [freq, q] of [[620 + (i % 3) * 130, 7], [1250 + (i % 2) * 420, 9]] as const) {
      const mouth = ctx.createBiquadFilter();
      mouth.type = 'bandpass';
      mouth.frequency.value = freq * (0.85 + pitch * 0.15);
      mouth.Q.value = q;
      osc.connect(mouth).connect(g);
    }
    g.connect(buses.notify);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }
}

export type SoundName = keyof typeof SOUNDS;

const lastPlayed = new Map<SoundName, number>();
/** Plays a sound now or after `delay` ms. Identical sounds within 25 ms collapse into one. */
export function sound(name: SoundName, delay = 0): void {
  if (delay > 0) {
    setTimeout(() => sound(name), delay);
    return;
  }
  if (!ctx || ctx.state !== 'running' || useSettings.getState().muted) return;
  const now = performance.now();
  if (now - (lastPlayed.get(name) ?? -1000) < 25) return;
  lastPlayed.set(name, now);
  SOUNDS[name]();
}

export function haptic(pattern: number | number[]): void {
  if (!useSettings.getState().haptics) return;
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* unsupported: the game does not depend on it */
  }
}
