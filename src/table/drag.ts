import type { Card } from '@/game';

/** Pointer-driven card position in screen pixels while a card is being dragged. */
export const drag: { card: Card | null; x: number; y: number } = { card: null, x: 0, y: 0 };
