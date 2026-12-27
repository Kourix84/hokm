/** Minimal message pipe, so room logic can be tested without a network. */
export interface Link {
  send(message: unknown): void;
  close(): void;
  onMessage: ((message: unknown) => void) | null;
  onClose: (() => void) | null;
}

export interface HostTransport {
  onLink: ((link: Link) => void) | null;
  /** Signaling is only needed for new arrivals; existing links survive without it. */
  onSignal: ((online: boolean) => void) | null;
  /** Reconnect right now, for example when a sleeping phone wakes up. */
  wake?(): void;
  destroy(): void;
}

export type NetErrorKind = 'codeTaken' | 'notFound' | 'timeout' | 'network' | 'unsupported';
export class NetError extends Error {
  constructor(public kind: NetErrorKind) {
    super(kind);
  }
}

export interface Network {
  host(code: string): Promise<HostTransport>;
  /** Aborting gives up a connection that is still being made. */
  join(code: string, signal?: AbortSignal): Promise<Link>;
}
