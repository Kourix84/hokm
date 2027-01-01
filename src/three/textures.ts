import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, Texture, type WebGLRenderer } from 'three';
import { avatarSvg } from '@/art/avatars';
import { CARD_RATIO, paintBack, paintFace, type FaceStyle } from '@/art/cardPainter';
import { shamsa, star8, starBand, starCross } from '@/art/patterns';
import { createDeck, type Card } from '@/game';
import { EMOJI, type AvatarId, type ReactionId } from '@/session/players';
import type { BackId } from '@/stores/settingsStore';
import { rim } from '@/table/layout';
import type { TableTheme } from './theme';
import { wake } from './pump';

type Ctx = CanvasRenderingContext2D;

export function canvasTexture(w: number, h: number, paint: (ctx: Ctx) => void, srgb = true): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w);
  canvas.height = Math.round(h);
  const ctx = canvas.getContext('2d');
  if (ctx) paint(ctx);
  const t = new CanvasTexture(canvas);
  if (srgb) t.colorSpace = SRGBColorSpace;
  t.anisotropy = 16;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  return t;
}

// ---- cards -------------------------------------------------------------------

/**
 * One material per face, created on first use and shared by every match.
 * The faint self-illumination keeps cards readable in the darkest theme.
 */
export class CardSkins {
  private faces = new Map<Card, MeshStandardMaterial>();
  readonly blank = new MeshStandardMaterial({ color: '#efe6d2', roughness: 0.6 });
  readonly back = new MeshStandardMaterial({ roughness: 0.5, metalness: 0.05 });
  private key = '';
  private backKey = '';

  configure(style: FaceStyle, back: BackId, width: number): void {
    const key = JSON.stringify([style, width]);
    if (key !== this.key) {
      this.key = key;
      this.style = style;
      this.width = width;
      for (const [card, m] of this.faces) {
        m.map?.dispose();
        m.map = m.emissiveMap = this.paint(card);
      }
    }
    if (`${back}${width}` !== this.backKey) {
      this.backKey = `${back}${width}`;
      this.back.map?.dispose();
      this.back.map = canvasTexture(width, width * CARD_RATIO, (c) => paintBack(c, back, width));
      this.back.emissiveMap = this.back.map;
      this.back.emissive.set('#ffffff');
      this.back.emissiveIntensity = 0.1;
      this.back.needsUpdate = true;
    }
    wake();
  }
  private style: FaceStyle = { big: false, contrast: false };
  private width = 320;

  private paint(card: Card): Texture {
    return canvasTexture(this.width, this.width * CARD_RATIO, (c) => paintFace(c, card, this.width, this.style));
  }

  face(card: Card): MeshStandardMaterial {
    let m = this.faces.get(card);
    if (!m) {
      const map = this.paint(card);
      m = new MeshStandardMaterial({ map, emissiveMap: map, emissive: '#ffffff', emissiveIntensity: 0.3, color: '#d8d8d8', roughness: 0.5 });
      this.faces.set(card, m);
    }
    return m;
  }

  /** Paints and uploads every face during idle time, or right away in a `hurry`, so dealing never stutters. */
  warm(gl: WebGLRenderer, hurry = false, progress?: (share: number) => void): () => void {
    const todo = createDeck();
    const all = todo.length;
    let live = true;
    const idle = (fn: () => void) => (hurry ? setTimeout(fn, 0) : 'requestIdleCallback' in window ? requestIdleCallback(fn, { timeout: 400 }) : setTimeout(fn, 40));
    const step = () => {
      const card = todo.pop();
      if (!live || !card) return;
      const m = this.face(card);
      if (m.map) gl.initTexture(m.map);
      progress?.(1 - todo.length / all);
      idle(step);
    };
    idle(step);
    return () => void (live = false);
  }

  dispose(): void {
    for (const m of this.faces.values()) {
      m.map?.dispose();
      m.dispose();
    }
    this.faces.clear();
    this.back.map?.dispose();
    this.back.dispose();
    this.blank.dispose();
  }
}

// ---- table and room ------------------------------------------------------------

function speckle(ctx: Ctx, w: number, h: number, amount: number, size: number): void {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let y = 0; y < h; y += size)
    for (let x = 0; x < w; x += size) {
      const n = (Math.random() - 0.5) * amount;
      for (let yy = y; yy < Math.min(h, y + size); yy++)
        for (let xx = x; xx < Math.min(w, x + size); xx++) {
          const i = (yy * w + xx) * 4;
          d[i]! += n;
          d[i + 1]! += n;
          d[i + 2]! += n;
        }
    }
  ctx.putImageData(img, 0, 0);
}

export function feltTexture(t: TableTheme, a: number, b: number, size: number): CanvasTexture {
  const w = a >= b ? size : Math.round((size * a) / b);
  const h = a >= b ? Math.round((size * b) / a) : size;
  const u = w / (2 * a);
  return canvasTexture(w, h, (ctx) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * 0.56);
    g.addColorStop(0, t.felt);
    g.addColorStop(1, t.feltDark);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // Fibres: short random strokes, then fine noise.
    ctx.globalAlpha = 0.05;
    for (let i = 0; i < size * 5; i++) {
      ctx.strokeStyle = i % 2 ? '#ffffff' : '#000000';
      const x = Math.random() * w;
      const y = Math.random() * h;
      const r = Math.random() * 6.3;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(r) * 5, y + Math.sin(r) * 5);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    speckle(ctx, w, h, 16, 1);
    const at = (tt: number, inset: number): [number, number] => {
      const [x, z] = rim(a, b, tt, -inset);
      return [w / 2 + x * u, h / 2 + z * u];
    };
    const loop = (inset: number, width: number, alpha: number) => {
      ctx.globalAlpha = alpha;
      ctx.lineWidth = width * u;
      ctx.strokeStyle = t.line;
      ctx.beginPath();
      for (let i = 0; i <= 160; i++) ctx.lineTo(...at((i / 160) * Math.PI * 2, inset));
      ctx.stroke();
    };
    loop(0.2, 0.022, 0.85);
    loop(0.47, 0.012, 0.65);
    ctx.globalAlpha = 0.7;
    // Star band between the two rules, spaced by arc length so corners stay even.
    let px = at(0, 0.335);
    let acc = 0;
    let n = 0;
    for (let i = 1; i <= 2400; i++) {
      const q = at((i / 2400) * Math.PI * 2, 0.335);
      acc += Math.hypot(q[0] - px[0], q[1] - px[1]);
      px = q;
      if (acc > 0.27 * u) {
        acc = 0;
        star8(ctx, q[0], q[1], (n++ % 2 ? 0.05 : 0.085) * u);
        ctx.fillStyle = n % 2 ? t.accent : t.line;
        ctx.fill();
      }
    }
    ctx.globalAlpha = 0.5;
    shamsa(ctx, w / 2, h / 2, Math.min(a, b) * 0.44 * u, { line: t.line, accent: t.accent, width: 0.016 * u }, 20);
    ctx.globalAlpha = 1;
  });
}

export function woodTexture(t: TableTheme): CanvasTexture {
  const tex = canvasTexture(1024, 256, (ctx) => {
    ctx.fillStyle = t.wood[0];
    ctx.fillRect(0, 0, 1024, 256);
    for (let i = 0; i < 190; i++) {
      const y = Math.random() * 256;
      const amp = 3 + Math.random() * 9;
      const phase = Math.random() * 6.3;
      ctx.strokeStyle = i % 3 ? t.wood[1] : t.wood[2];
      ctx.globalAlpha = 0.12 + Math.random() * 0.3;
      ctx.lineWidth = 0.6 + Math.random() * 2.2;
      ctx.beginPath();
      // Whole periods across the width keep the grain seamless.
      for (let x = 0; x <= 1024; x += 16) ctx.lineTo(x, y + Math.sin((x / 1024) * Math.PI * 4 + phase) * amp + Math.sin((x / 1024) * Math.PI * 10 + phase * 2) * amp * 0.3);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  });
  tex.wrapS = tex.wrapT = RepeatWrapping;
  return tex;
}

export function rugTexture(t: TableTheme, fine: 1 | 2): CanvasTexture {
  return canvasTexture(1024 * fine, 768 * fine, (ctx) => {
    ctx.scale(fine, fine);
    const [main, dark, gold] = t.rug;
    ctx.fillStyle = dark;
    ctx.fillRect(0, 0, 1024, 768);
    ctx.strokeStyle = gold;
    ctx.lineWidth = 4;
    ctx.strokeRect(26, 26, 972, 716);
    for (const [x0, y0, x1, y1] of [[62, 62, 962, 62], [62, 706, 962, 706], [62, 62, 62, 706], [962, 62, 962, 706]] as const) {
      starBand(ctx, x0, y0, x1, y1, 38, gold);
      starBand(ctx, x0, y0, x1, y1, 22, main);
    }
    ctx.strokeRect(98, 98, 828, 572);
    starCross(ctx, 102, 102, 820, 564, 68, { star: main, cross: dark, strap: gold, core: dark, width: 2 });
    speckle(ctx, 1024 * fine, 768 * fine, 18, 2);
  });
}

export function tileTexture(star: string, cross: string, strap: string, core: string): CanvasTexture {
  const tex = canvasTexture(512, 512, (ctx) => {
    starCross(ctx, 0, 0, 512, 512, 128, { star, cross, strap, core, width: 3 });
    speckle(ctx, 512, 512, 12, 2);
  });
  tex.wrapS = tex.wrapT = RepeatWrapping;
  return tex;
}

export const glowTexture = (): CanvasTexture =>
  canvasTexture(128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,255,255,.45)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });

/** Soft light around a card: transparent middle, bright rim. */
export const frameTexture = (): CanvasTexture =>
  canvasTexture(256, 336, (ctx) => {
    ctx.strokeStyle = '#fff';
    ctx.lineJoin = 'round';
    for (let i = 14; i > 0; i--) {
      ctx.globalAlpha = 0.055;
      ctx.lineWidth = i * 3.4;
      ctx.beginPath();
      ctx.roundRect(32, 32, 192, 272, 14);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.lineWidth = 5;
    ctx.stroke();
  });

export const rosetteTexture = (line: string, accent: string): CanvasTexture =>
  canvasTexture(1024, 1024, (ctx) => {
    shamsa(ctx, 512, 512, 500, { line, accent, width: 6 }, 24);
  });

// ---- avatars and reactions -------------------------------------------------------

const avatars = new Map<AvatarId, Texture>();
export function avatarTexture(id: AvatarId): Texture {
  const hit = avatars.get(id);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  const img = new Image();
  img.onload = () => {
    canvas.getContext('2d')?.drawImage(img, 0, 0, 256, 256);
    tex.needsUpdate = true;
    wake();
  };
  img.src = `data:image/svg+xml,${encodeURIComponent(avatarSvg(id))}`;
  avatars.set(id, tex);
  return tex;
}

const emoji = new Map<string, Texture>();
export function emojiTexture(id: ReactionId): Texture {
  const hit = emoji.get(id);
  if (hit) return hit;
  const tex = canvasTexture(160, 160, (ctx) => {
    ctx.font = '118px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(EMOJI[Number(id.slice(1))]!, 80, 88);
  });
  emoji.set(id, tex);
  return tex;
}
