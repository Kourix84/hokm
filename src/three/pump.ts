import gsap from 'gsap';

/**
 * The canvas only draws when something moves. Anything that animates calls
 * wake(ms); between moves the scene idles at a low rate for lantern flicker.
 */
let busyUntil = 0;
let running = 0;

export function wake(ms = 600): void {
  busyUntil = Math.max(busyUntil, performance.now() + ms);
}

/** Runs a GSAP timeline and keeps the canvas drawing for as long as it lasts. */
export function timeline(vars: gsap.TimelineVars = {}): gsap.core.Timeline {
  return gsap.timeline({ ...vars, onUpdate: () => wake(120) });
}

export function startPump(invalidate: () => void, idleFps: () => number): () => void {
  const me = ++running;
  let last = 0;
  const loop = (now: number) => {
    if (me !== running) return;
    requestAnimationFrame(loop);
    const fps = idleFps();
    if (now < busyUntil || (fps > 0 && now - last > 1000 / fps - 4)) {
      last = now;
      invalidate();
    }
  };
  requestAnimationFrame(loop);
  return () => void running++;
}
