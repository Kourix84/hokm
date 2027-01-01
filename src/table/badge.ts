/**
 * Free Netlify sites carry a "Powered by Netlify" button in the bottom corner. It lies above
 * the page and takes every tap there, so the game measures it and keeps its own controls clear.
 */
export interface Badge {
  /** Pixels from its left edge to the right edge of the window, and from its top to the bottom. */
  w: number;
  h: number;
}
const NONE: Badge = { w: 0, h: 0 };
let now: Badge = NONE;
export const badge = (): Badge => now;

export function watchBadge(changed: () => void): void {
  const seen = new WeakSet<Element>();
  const measure = () => {
    const el = document.getElementById('nl-badge-frame');
    const r = el?.getBoundingClientRect();
    // While its own little menu is open the frame is taller; the game does not move for that.
    if (r && r.height > 100) return;
    const next = r && r.width > 0 && r.height > 0 && getComputedStyle(el!).visibility !== 'hidden' ? { w: Math.ceil(innerWidth - r.left), h: Math.ceil(innerHeight - r.top) } : NONE;
    if (next.w === now.w && next.h === now.h) return;
    now = next;
    document.documentElement.style.setProperty('--nb', `${next.h}px`);
    document.documentElement.style.setProperty('--nbw', `${next.w}px`);
    changed();
  };
  const resized = new ResizeObserver(measure);
  const look = () => {
    const el = document.getElementById('nl-badge-frame');
    if (el && !seen.has(el)) {
      seen.add(el);
      resized.observe(el);
    }
    measure();
  };
  new MutationObserver(look).observe(document.body, { childList: true });
  addEventListener('resize', measure);
  look();
}
