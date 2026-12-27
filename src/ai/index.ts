import { beats, leadSuit, partnerOf, suitOf, winningPlay, type Card, type Difficulty, type PlayerView, type Rng, type Suit } from '@/game';
import { isBoss, remember } from './memory';
import { expertCard, expertTrump, type Budget } from './simulate';
import { heuristicCard } from './strategy';
import { pickTrump } from './trump';

export * from './memory';
export { pickTrump } from './trump';
export { heuristicCard } from './strategy';

export type AiRequest = { kind: 'trump' | 'card'; view: PlayerView; difficulty: Difficulty };
export type AiAnswer = { kind: 'trump'; suit: Suit } | { kind: 'card'; card: Card };

export const DEFAULT_BUDGET: Budget = { ms: 180, maxSamples: 140 };

/** One entry point for every difficulty. Input is a PlayerView, so hidden cards are out of reach by construction. */
export function decide(req: AiRequest, rng: Rng = Math.random, budget = DEFAULT_BUDGET): AiAnswer {
  const { view, difficulty } = req;
  if (req.kind === 'trump') {
    if (difficulty === 'expert') return { kind: 'trump', suit: expertTrump(view, budget, rng) };
    return { kind: 'trump', suit: pickTrump(view.hand, difficulty === 'easy', rng) };
  }
  switch (difficulty) {
    case 'easy':
      return { kind: 'card', card: rng() < 0.65 ? view.legal[Math.floor(rng() * view.legal.length)]! : heuristicCard(view, false) };
    case 'medium':
      return { kind: 'card', card: heuristicCard(view, false) };
    case 'hard':
      return { kind: 'card', card: heuristicCard(view, true) };
    case 'expert':
      return { kind: 'card', card: expertCard(view, budget, rng) };
  }
}

export type HintReason =
  | 'onlyLegal' | 'leadBoss' | 'leadTrump' | 'leadLow' | 'cut' | 'winLast' | 'winSure' | 'pressure' | 'partnerWins' | 'saveHigh' | 'discard';

/** Says in plain terms why a suggested card makes sense, from what the player can see. */
export function explain(v: PlayerView, card: Card): HintReason {
  if (v.legal.length === 1) return 'onlyLegal';
  const { unseen } = remember(v);
  const led = leadSuit(v.trick);
  if (!led) {
    if (suitOf(card) === v.trump) return 'leadTrump';
    return isBoss(card, unseen) ? 'leadBoss' : 'leadLow';
  }
  const best = winningPlay(v.trick.plays, v.trump)!;
  if (beats(card, best.card, v.trump, led)) {
    if (suitOf(card) === v.trump && led !== v.trump) return 'cut';
    if (v.trick.plays.length === 3) return 'winLast';
    return isBoss(card, unseen) ? 'winSure' : 'pressure';
  }
  if (best.seat === partnerOf(v.you)) return 'partnerWins';
  return suitOf(card) === led ? 'saveHigh' : 'discard';
}
