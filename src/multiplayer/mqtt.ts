/**
 * The few parts of MQTT 3.1.1 a room needs (connect, subscribe, publish at QoS 0, ping),
 * spoken over a secure WebSocket. Small enough that a client library would be ten times its size.
 */
const text = new TextEncoder();
const plain = new TextDecoder();
const KEEP_ALIVE = 30;

const str = (s: string): number[] => {
  const b = text.encode(s);
  return [b.length >> 8, b.length & 255, ...b];
};
function packet(head: number, ...parts: ArrayLike<number>[]): Uint8Array<ArrayBuffer> {
  let n = parts.reduce((sum, p) => sum + p.length, 0);
  const size: number[] = [];
  do {
    const rest = Math.floor(n / 128);
    size.push((n % 128) | (rest ? 128 : 0));
    n = rest;
  } while (n > 0);
  const out = new Uint8Array(1 + size.length + parts.reduce((sum, p) => sum + p.length, 0));
  out[0] = head;
  out.set(size, 1);
  let at = 1 + size.length;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export interface Mqtt {
  publish(topic: string, message: string): void;
  close(): void;
  onMessage: ((message: string) => void) | null;
  onClose: (() => void) | null;
}

/** Resolves once the broker has confirmed the subscription. */
export function connectMqtt(url: string, topic: string, clientId: string, timeout = 9000): Promise<Mqtt> {
  return new Promise((resolve, reject) => {
    let ws: WebSocket;
    try {
      ws = new WebSocket(url, 'mqtt');
    } catch (e) {
      return reject(e as Error);
    }
    ws.binaryType = 'arraybuffer';
    let ready = false;
    let over = false;
    let heard = Date.now();
    let beat: ReturnType<typeof setInterval> | undefined;
    let buffer = new Uint8Array(0);

    const end = () => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      clearInterval(beat);
      ws.onmessage = ws.onclose = ws.onerror = ws.onopen = null;
      try {
        ws.close();
      } catch {
        /* already closed */
      }
      if (ready) api.onClose?.();
      else reject(new Error('mqtt'));
    };
    const timer = setTimeout(end, timeout);
    const send = (p: Uint8Array<ArrayBuffer>) => ws.readyState === WebSocket.OPEN && ws.send(p);
    const api: Mqtt = {
      onMessage: null,
      onClose: null,
      publish: (to, message) => void send(packet(0x30, str(to), text.encode(message))),
      close() {
        api.onClose = null;
        send(packet(0xe0));
        end();
      },
    };

    const handle = (type: number, body: Uint8Array) => {
      if (type === 2) {
        if (body[1] !== 0) return end();
        send(packet(0x82, [0, 1], str(topic), [0]));
      } else if (type === 9) {
        if (body[2] === 0x80) return end();
        ready = true;
        clearTimeout(timer);
        beat = setInterval(() => {
          if (Date.now() - heard > KEEP_ALIVE * 1600) return end();
          send(packet(0xc0));
        }, KEEP_ALIVE * 500);
        resolve(api);
      } else if (type === 3) {
        const skip = 2 + ((body[0]! << 8) | body[1]!);
        api.onMessage?.(plain.decode(body.subarray(skip)));
      }
    };
    ws.onopen = () => send(packet(0x10, str('MQTT'), [4, 2, KEEP_ALIVE >> 8, KEEP_ALIVE], str(clientId)));
    ws.onclose = ws.onerror = end;
    ws.onmessage = (e: MessageEvent<ArrayBuffer>) => {
      heard = Date.now();
      // Packets may be split over, or share, WebSocket frames.
      const add = new Uint8Array(e.data);
      const all = new Uint8Array(buffer.length + add.length);
      all.set(buffer);
      all.set(add, buffer.length);
      buffer = all;
      for (;;) {
        let size = 0;
        let i = 1;
        let shift = 1;
        for (; ; i++) {
          if (i >= buffer.length) return;
          size += (buffer[i]! & 127) * shift;
          shift *= 128;
          if (!(buffer[i]! & 128)) break;
          if (i > 4) return end();
        }
        const stop = i + 1 + size;
        if (buffer.length < stop) return;
        const body = buffer.subarray(i + 1, stop);
        const type = buffer[0]! >> 4;
        buffer = buffer.slice(stop);
        handle(type, body);
        if (over) return;
      }
    };
  });
}
