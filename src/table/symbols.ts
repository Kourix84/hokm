import type { Suit } from '@/game';
import type { Layout } from './layout';

/** Resting spots of the four sculpted suits, shared by the 3D scene and the HTML buttons. */
export const SYMBOL_ORDER: readonly Suit[] = ['S', 'H', 'C', 'D'];
export const symbolSpot = (l: Layout, i: number): [number, number, number] =>
  l.portrait ? [(i % 2 ? 1 : -1) * 0.95, 0.85, i < 2 ? -1.05 : 0.85] : [(i - 1.5) * 1.85, 0.95, 0.55];
