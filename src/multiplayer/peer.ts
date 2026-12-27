import type { DataConnection, Peer, PeerOptions } from 'peerjs';
import { PEER_PREFIX } from './protocol';
import { NetError, type HostTransport, type Link, type Network } from './transport';

/**
 * The public PeerServer Cloud introduces two browsers; STUN tells them their own address.
 * PeerJS also lists TURN relays by default, but those hosts no longer exist: pairs that
 * need one use relay.ts instead. A TURN server of your own can be added to `iceServers`.
 * Anything placed in this file ships to every browser: never use long-lived private credentials.
 */
const OPTIONS: PeerOptions = {
  debug: 0,
  config: { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }], sdpSemantics: 'unified-plan' },
};

const OPEN_TIMEOUT = 15_000;
const JOIN_TIMEOUT = 15_000;

async function createPeer(id?: string): Promise<Peer> {
  if (typeof RTCPeerConnection === 'undefined') throw new NetError('unsupported');
  if (!navigator.onLine) throw new NetError('network');
  let lib: typeof import('peerjs');
  try {
    lib = await import('peerjs');
  } catch {
    throw new NetError('network');
  }
  const peer = id ? new lib.Peer(id, OPTIONS) : new lib.Peer(OPTIONS);
  return new Promise((resolve, reject) => {
    const done = (err?: NetError) => {
      clearTimeout(timer);
      peer.off('open', onOpen);
      peer.off('error', onError);
      if (err) {
        peer.destroy();
        reject(err);
      } else resolve(peer);
    };
    const onOpen = () => done();
    const onError = (e: { type: string }) =>
      done(new NetError(e.type === 'unavailable-id' ? 'codeTaken' : e.type === 'browser-incompatible' ? 'unsupported' : 'network'));
    const timer = setTimeout(() => done(new NetError('timeout')), OPEN_TIMEOUT);
    peer.on('open', onOpen);
    peer.on('error', onError);
  });
}

function wrap(conn: DataConnection, onDone?: () => void): Link {
  let closed = false;
  const link: Link = {
    onMessage: null,
    onClose: null,
    send(m) {
      if (closed || !conn.open) return;
      try {
        conn.send(m);
      } catch {
        shut();
      }
    },
    close() {
      if (closed) return;
      closed = true;
      // Give a final message a moment to leave the buffer.
      setTimeout(() => {
        conn.close();
        onDone?.();
      }, 150);
    },
  };
  const shut = () => {
    if (closed) return;
    closed = true;
    conn.close();
    onDone?.();
    link.onClose?.();
  };
  conn.on('data', (d) => !closed && link.onMessage?.(d));
  conn.on('close', shut);
  conn.on('error', shut);
  conn.on('iceStateChanged', (s) => {
    if (s === 'failed' || s === 'closed') shut();
  });
  return link;
}

export const peerNetwork: Network = {
  async host(code) {
    const peer = await createPeer(PEER_PREFIX + code);
    let gone = false;
    let wait = 1000;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const reconnect = () => {
      clearTimeout(timer);
      if (!gone && !peer.destroyed && peer.disconnected) peer.reconnect();
    };
    const transport: HostTransport = {
      onLink: null,
      onSignal: null,
      wake: reconnect,
      destroy() {
        gone = true;
        setTimeout(() => peer.destroy(), 250);
      },
    };
    peer.on('connection', (conn) => {
      const link = wrap(conn);
      if (conn.open) transport.onLink?.(link);
      else conn.on('open', () => transport.onLink?.(link));
    });
    peer.on('open', () => {
      wait = 1000;
      transport.onSignal?.(true);
    });
    // Losing the signaling socket keeps running games alive but blocks (re)joining: get it back.
    peer.on('disconnected', () => {
      if (gone) return;
      transport.onSignal?.(false);
      clearTimeout(timer);
      timer = setTimeout(reconnect, wait);
      wait = Math.min(wait * 2, 15_000);
    });
    peer.on('error', () => undefined);
    return transport;
  },

  async join(code, signal) {
    const peer = await createPeer();
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        peer.destroy();
        return reject(new NetError('timeout'));
      }
      const conn = peer.connect(PEER_PREFIX + code, { reliable: true, serialization: 'json' });
      const fail = (kind: ConstructorParameters<typeof NetError>[0]) => {
        clearTimeout(timer);
        peer.destroy();
        reject(new NetError(kind));
      };
      const timer = setTimeout(() => fail('timeout'), JOIN_TIMEOUT);
      let open = false;
      signal?.addEventListener('abort', () => !open && fail('timeout'));
      peer.on('error', (e) => {
        if (!open) fail(e.type === 'peer-unavailable' ? 'notFound' : 'network');
      });
      conn.on('open', () => {
        open = true;
        clearTimeout(timer);
        resolve(wrap(conn, () => peer.destroy()));
      });
    });
  },
};
