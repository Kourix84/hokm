import { create } from 'zustand';

/** One-shot light effects on the table. A new `key` starts the effect again. */
export interface Pulse {
  key: number;
  /** ripple: from the centre outwards. rim: once around the inlay. bloom: a strong golden wave. */
  kind: 'ripple' | 'rim' | 'bloom';
  color: string;
}
let key = 0;
export const useFx = create<{ pulse: Pulse | null }>(() => ({ pulse: null }));
export const pulse = (kind: Pulse['kind'], color: string): void => useFx.setState({ pulse: { key: ++key, kind, color } });
