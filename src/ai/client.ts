import { decide, type AiAnswer, type AiRequest } from './index';

/** Runs expert calculations off the main thread, falling back to a smaller inline search. */
export type Thinker = (req: AiRequest) => Promise<AiAnswer>;

let worker: Worker | null | undefined;
let seq = 0;
const waiting = new Map<number, { req: AiRequest; resolve: (a: AiAnswer) => void }>();

const inline = (req: AiRequest): AiAnswer => decide(req, Math.random, { ms: 30, maxSamples: 24 });

function dropWorker() {
  worker?.terminate();
  worker = null;
  for (const { req, resolve } of waiting.values()) resolve(inline(req));
  waiting.clear();
}

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL('./ai.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; answer: AiAnswer }>) => {
      waiting.get(e.data.id)?.resolve(e.data.answer);
      waiting.delete(e.data.id);
    };
    worker.onerror = dropWorker;
  } catch {
    worker = null;
  }
  return worker;
}

export const think: Thinker = (req) => {
  if (req.difficulty !== 'expert') return Promise.resolve(decide(req));
  const w = getWorker();
  if (!w) return Promise.resolve(inline(req));
  return new Promise((resolve) => {
    const id = ++seq;
    waiting.set(id, { req, resolve });
    w.postMessage({ id, req });
    // A stalled worker must never stall the game.
    setTimeout(() => {
      if (waiting.delete(id)) resolve(inline(req));
    }, 3000);
  });
};
