import { peerNetwork } from './peer';
import { relayNetwork } from './relay';
import { NetError, type HostTransport, type Link, type Network } from './transport';

/** Head start for the direct route, which is faster and keeps the game off third-party servers. */
const HEAD_START = 2500;
const JOIN_TIMEOUT = 15_000;
/** How long a room may stay silent on the relay once the direct route says it does not exist. */
const NOT_FOUND_AFTER = 5000;

/** Direct browser-to-browser connections first, the encrypted relay whenever that fails. */
export function combine(direct: Network, relay: Network): Network {
  return {
    async host(code) {
      let gone = false;
      const parts: HostTransport[] = [];
      const up = new Map<HostTransport, boolean>();
      const transport: HostTransport = {
        onLink: null,
        onSignal: null,
        wake: () => parts.forEach((p) => p.wake?.()),
        destroy() {
          gone = true;
          parts.forEach((p) => p.destroy());
        },
      };
      let was = true;
      const add = (p: HostTransport) => {
        if (gone) return p.destroy();
        parts.push(p);
        up.set(p, true);
        p.onLink = (l) => (transport.onLink ? transport.onLink(l) : l.close());
        p.onSignal = (on) => {
          up.set(p, on);
          // Guests can still arrive while either route is open.
          const now = [...up.values()].some(Boolean);
          if (now !== was) transport.onSignal?.((was = now));
        };
      };
      const viaRelay = relay.host(code).then(add);
      viaRelay.catch(() => undefined);
      try {
        add(await direct.host(code));
      } catch (e) {
        const kind = e instanceof NetError ? e.kind : 'network';
        if (kind !== 'codeTaken') {
          try {
            await viaRelay;
            return transport;
          } catch {
            /* both routes are closed */
          }
        }
        transport.destroy();
        throw new NetError(kind);
      }
      return transport;
    },

    join(code) {
      return new Promise<Link>((resolve, reject) => {
        const stop = new AbortController();
        let settled = false;
        let directError: NetError | null = null;
        let relayError: NetError | null = null;
        let relayStarted = false;
        const win = (l: Link) => {
          if (settled) return l.close();
          settled = true;
          clearTimeout(limit);
          clearTimeout(head);
          resolve(l);
          stop.abort();
        };
        const fail = (e: NetError) => {
          if (settled) return;
          settled = true;
          clearTimeout(limit);
          clearTimeout(head);
          stop.abort();
          reject(e);
        };
        const tryRelay = () => {
          if (relayStarted || settled) return;
          relayStarted = true;
          relay.join(code, stop.signal).then(win, (e) => {
            relayError = e instanceof NetError ? e : new NetError('network');
            if (directError) fail(directError);
          });
        };
        const head = setTimeout(tryRelay, HEAD_START);
        const limit = setTimeout(() => fail(directError ?? new NetError('timeout')), JOIN_TIMEOUT);
        direct.join(code, stop.signal).then(win, (e) => {
          directError = e instanceof NetError ? e : new NetError('network');
          if (relayError) return fail(directError);
          tryRelay();
          if (directError.kind === 'notFound') setTimeout(() => fail(directError!), NOT_FOUND_AFTER);
        });
      });
    },
  };
}

export const network: Network = combine(peerNetwork, relayNetwork());
