import type { Suit } from '@/game';
import type { Layout } from './layout';

/** Resting spots of the four sculpted suits, shared by the 3D scene and the HTML buttons. */
export const SYMBOL_ORDER: readonly Suit[] = ['S', 'H', 'C', 'D'];
export const symbolSpot = (l: Layout, i: number): [number, number, number] =>
  // Upright, they stand between the name plates of the other team; on short phones those hang lower.
  l.portrait ? [(i % 2 ? 1 : -1) * (l.squat ? 2.1 : 1.65), 0.85, l.squat ? (i < 2 ? -1.2 : 2.6) : i < 2 ? -1.6 : 1.8] : [(i - 1.5) * 1.85, 0.95, 0.55];
