import { decide, type AiRequest } from './index';

self.onmessage = (e: MessageEvent<{ id: number; req: AiRequest }>) => {
  const { id, req } = e.data;
  self.postMessage({ id, answer: decide(req) });
};
