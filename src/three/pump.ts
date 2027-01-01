import gsap from 'gsap';

/**
 * The canvas only draws when something moves. Anything that animates calls
 * wake(ms); between moves the scene idles at a low rate for lantern flicker.
 */
let busyUntil = 0;
let running = 0;
let stale = true;

export function wake(ms = 600): void {
  // Short calls are fades and glows. Longer ones announce a change in the scene itself.
  if (ms >= 200) stale = true;
  busyUntil = Math.max(busyUntil, performance.now() + ms);
}

/** Something that casts a shadow has moved. */
export function moved(): void {
  stale = true;
}
/** Whether the shadows have to be drawn again. Asking clears the flag. */
export function takeStale(): boolean {
  const was = stale;
  stale = false;
  return was;
}

/** Runs a GSAP timeline and keeps the canvas drawing for as long as it lasts. */
export function timeline(vars: gsap.TimelineVars = {}): gsap.core.Timeline {
  return gsap.timeline({ ...vars, onUpdate: () => {
    moved();
    wake(120);
  } });
}

/** Whether something is moving, so frames are wanted as fast as the screen shows them. */
export const busy = (): boolean => performance.now() < busyUntil;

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
