/** Persian geometric ornament drawn straight onto a canvas. */
type Ctx = CanvasRenderingContext2D;

/** Khatam: the eight-pointed star made of two overlapping squares. */
export function star8(ctx: Ctx, x: number, y: number, r: number, turn = 0): void {
  const inner = r * 0.7654;
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = turn + (i * Math.PI) / 8;
    const k = i % 2 ? inner : r;
    ctx.lineTo(x + Math.cos(a) * k, y + Math.sin(a) * k);
  }
  ctx.closePath();
}

export interface LatticeStyle {
  star: string;
  cross: string;
  strap: string;
  core: string;
  width: number;
}

/** Star-and-cross tiling, the classic Kashan lustre-tile arrangement, centred in the given box. */
export function starCross(ctx: Ctx, x: number, y: number, w: number, h: number, cell: number, s: LatticeStyle): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = s.cross;
  ctx.fillRect(x, y, w, h);
  const cx = x + w / 2;
  const cy = y + h / 2;
  const nx = Math.ceil(w / cell / 2) + 1;
  const ny = Math.ceil(h / cell / 2) + 1;
  for (let i = -nx; i <= nx; i++)
    for (let j = -ny; j <= ny; j++) {
      const px = cx + i * cell;
      const py = cy + j * cell;
      star8(ctx, px, py, cell / 2);
      ctx.fillStyle = s.star;
      ctx.fill();
      ctx.lineWidth = s.width;
      ctx.strokeStyle = s.strap;
      ctx.stroke();
      star8(ctx, px, py, cell * 0.2, Math.PI / 8);
      ctx.fillStyle = s.core;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(px, py, cell * 0.055, 0, 7);
      ctx.fillStyle = s.strap;
      ctx.fill();
      // Small lozenge in the heart of every cross.
      const gx = px + cell / 2;
      const gy = py + cell / 2;
      ctx.beginPath();
      ctx.moveTo(gx, gy - cell * 0.12);
      ctx.lineTo(gx + cell * 0.12, gy);
      ctx.lineTo(gx, gy + cell * 0.12);
      ctx.lineTo(gx - cell * 0.12, gy);
      ctx.closePath();
      ctx.lineWidth = s.width * 0.7;
      ctx.stroke();
    }
  ctx.restore();
}

/** Shamsa: the sunburst medallion of manuscript frontispieces. */
export function shamsa(ctx: Ctx, x: number, y: number, r: number, c: { line: string; fill?: string; accent: string; width: number }, folds = 16): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.lineJoin = 'round';
  const petals = (r0: number, r1: number, n: number, off: number, fill?: string) => {
    const half = Math.PI / n;
    for (let i = 0; i < n; i++) {
      ctx.save();
      ctx.rotate(((i + off) * 2 * Math.PI) / n);
      const w = Math.sin(half) * r0;
      const b = Math.cos(half) * r0;
      ctx.beginPath();
      ctx.moveTo(b, -w);
      ctx.bezierCurveTo(b + (r1 - r0) * 0.6, -w * 1.25, r1 - (r1 - r0) * 0.22, -w * 0.5, r1, 0);
      ctx.bezierCurveTo(r1 - (r1 - r0) * 0.22, w * 0.5, b + (r1 - r0) * 0.6, w * 1.25, b, w);
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      }
      ctx.stroke();
      ctx.restore();
    }
  };
  ctx.strokeStyle = c.line;
  ctx.lineWidth = c.width;
  petals(r * 0.76, r, folds, 0, c.fill);
  petals(r * 0.56, r * 0.84, folds, 0.5, c.fill);
  ctx.strokeStyle = c.accent;
  petals(r * 0.36, r * 0.62, folds / 2, 0, c.fill);
  ctx.strokeStyle = c.line;
  petals(r * 0.2, r * 0.42, folds / 2, 0.5, c.fill);
  for (const k of [0.76, 0.2]) {
    ctx.beginPath();
    ctx.arc(0, 0, r * k * 0.985, 0, 7);
    ctx.stroke();
  }
  star8(ctx, 0, 0, r * 0.17);
  ctx.fillStyle = c.accent;
  ctx.fill();
  ctx.restore();
}

/** Repeating border of small stars between two rules. */
export function starBand(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, size: number, color: string): void {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const n = Math.max(1, Math.round(len / (size * 1.7)));
  ctx.fillStyle = color;
  for (let i = 0; i <= n; i++) {
    star8(ctx, x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, size * 0.5, i % 2 ? Math.PI / 8 : 0);
    ctx.fill();
  }
}
