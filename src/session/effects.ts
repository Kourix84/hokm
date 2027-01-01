import { haptic, sound } from '@/audio/engine';
import { speak } from '@/audio/voice';
import { handSize, teamOf, type Team, type GameEvent, type PlayerView } from '@/game';
import { cardLabel, seatName, tNow, type Key } from '@/i18n';
import { useGame } from '@/stores/gameStore';
import { effectiveAnim, useSettings } from '@/stores/settingsStore';
import { recordHand, recordMatch, useStats } from '@/stores/statisticsStore';
import type { ThrowId } from './players';
import { PACE_FACTOR, T } from './timing';

/**
 * Turns confirmed game events into sound, celebration and statistics.
 * Purely a reaction: nothing here can influence the game.
 */
const seen = new Set<string>();
let reactionKey = 0;

export function resetEffects(): void {
  seen.clear();
}

export const speed = (): number => {
  const anim = effectiveAnim();
  return PACE_FACTOR[useGame.getState().pace] * (anim === 'instant' ? 0.05 : 1);
};

const nameOf = (seat: number) => seatName(useGame.getState().seats[seat], useSettings.getState().lang);

function announce(text: string) {
  if (useSettings.getState().speech) useGame.setState({ announcement: text });
}

export function celebrate(c: NonNullable<ReturnType<typeof useGame.getState>['celebration']>, ms: number) {
  useGame.setState({ celebration: c });
  setTimeout(() => {
    if (useGame.getState().celebration?.id === c.id) useGame.setState({ celebration: null });
  }, ms);
}

export function playEvents(events: readonly GameEvent[], v: PlayerView): void {
  const fresh = events.filter((e) => !seen.has(e.id));
  for (const e of fresh) seen.add(e.id);
  if (seen.size > 600) for (const id of [...seen].slice(0, 300)) seen.delete(id);

  const f = speed();
  const lang = useSettings.getState().lang;
  const team = teamOf(v.you, v.players);
  for (const e of fresh) {
    switch (e.type) {
      case 'HAKEM_SELECTED': {
        e.draw.forEach((_, i) => sound('flip', (i + 1) * T.drawStep * f));
        sound('crown', (e.draw.length * T.drawStep + 350) * f);
        const text = e.hakem === v.you ? tNow('youAreHakem') : tNow('hakemIs', { name: nameOf(e.hakem) });
        setTimeout(() => announce(text), e.draw.length * T.drawStep * f);
        break;
      }
      case 'INITIAL_CARDS_DEALT':
        if (f > 0.2) sound('shuffle');
        for (let i = 0; i < 5; i++) sound('deal', T.shuffle * f + i * T.dealStep * 2 * f);
        break;
      case 'TRUMP_SELECTED':
        sound('trump');
        haptic(20);
        announce(tNow('trumpIs', { suit: tNow(e.suit) }));
        // With two players nobody deals now: cards are drawn one by one.
        if (f > 0.2 && v.players > 2) for (let i = 0; i < (handSize(v.players) - 5) * v.players + 10; i += 2) sound('deal', (T.trumpShow + i * T.dealStep) * f);
        break;
      case 'CARDS_DISCARDED':
        for (let i = 0; i < 3; i++) sound('deal', i * 70 * f);
        break;
      case 'DRAFTED':
        sound('deal');
        sound('flip', 130 * f);
        break;
      case 'CARD_PLAYED':
        sound('throw');
        sound('land', 240 * Math.min(1, f));
        if (e.cut && e.winning === e.seat) sound('cut', 260 * Math.min(1, f));
        if (e.seat !== v.you) announce(`${nameOf(e.seat)}: ${cardLabel(lang, e.card)}`);
        break;
      case 'TURN_CHANGED':
        // Drawing alternates every second, so only the start of it is announced.
        if (v.phase === 'draft' && v.stock < 41) break;
        if (e.seat === v.you) {
          sound('yourTurn', 150);
          haptic(12);
          announce(tNow('yourTurn'));
        }
        break;
      case 'TRICK_COMPLETED':
        sound(e.team === team ? 'trickWon' : 'trickLost', 700 * f);
        announce(tNow('wonTrick', { name: nameOf(e.winner) }));
        break;
      case 'HAND_COMPLETED': {
        const { kind, winner } = e.result;
        const over = fresh.some((x) => x.type === 'MATCH_COMPLETED');
        const ms = Math.max(900, (kind === 'normal' ? T.handHold : T.specialHold) * Math.max(f, 0.5) - 200);
        celebrate({ id: e.id, kind: kind === 'normal' ? 'hand' : kind, team: winner, result: e.result }, over ? 2300 : ms);
        if (kind !== 'normal') {
          sound(kind === 'kot' ? 'kot' : 'hakemKoti');
          haptic([30, 40, 30, 40, 80]);
        }
        announce(kind === 'normal' ? winLine(v, winner, team) : tNow(kind));
        if (!useGame.getState().daily) track((s) => recordHand(s, v, e.result));
        break;
      }
      case 'MATCH_COMPLETED': {
        const hand = fresh.find((x) => x.type === 'HAND_COMPLETED');
        const wait = hand?.type === 'HAND_COMPLETED' && hand.result.kind !== 'normal' ? 2300 : 500;
        const won = e.winner === team;
        setTimeout(() => {
          if (useGame.getState().view?.matchId !== v.matchId) return;
          useGame.setState({ celebration: { id: e.id, kind: 'match', team: e.winner, result: null } });
          sound(won ? 'victory' : 'defeat');
          haptic(won ? [40, 50, 40, 50, 120] : 60);
          announce(tNow(won ? 'victory' : 'defeat'));
        }, wait);
        const g = useGame.getState();
        if (!g.daily) track((s) => recordMatch(s, v, g.seats, { online: g.mode !== 'solo', room: g.room?.code ?? 'solo', ms: g.elapsedMs }));
        break;
      }
    }
  }
}

function track(fn: (s: ReturnType<typeof useStats.getState>['stats']) => { stats: ReturnType<typeof useStats.getState>['stats']; fresh: ReturnType<typeof useGame.getState>['unlocked'] }) {
  const { stats, fresh } = fn(useStats.getState().stats);
  useStats.getState().set(stats);
  if (fresh.length > 0) {
    useGame.setState((s) => ({ unlocked: [...s.unlocked, ...fresh] }));
    sound('achievement', 2600);
  }
}

export function showReaction(seat: number, id: ReturnType<typeof useGame.getState>['reactions'][number]['id']): void {
  if (!useSettings.getState().reactions) return;
  const key = ++reactionKey;
  sound('reaction');
  useGame.setState((s) => ({ reactions: [...s.reactions.filter((r) => r.seat !== seat), { key, seat: seat as 0 | 1 | 2 | 3, id }] }));
  if (id[0] === 'v') speak(id as `v${number}`, seat);
  if (id[0] !== 'e') announce(`${nameOf(seat)}: ${tNow(id as Key)}`);
  setTimeout(() => useGame.setState((s) => ({ reactions: s.reactions.filter((r) => r.key !== key) })), 2600);
}

const LANDING = { tomato: 'splat', slipper: 'slap', tea: 'clink', flower: 'blossom' } as const;
/** How long something flies, and how long it is seen after landing. */
export const FLIGHT = 620;

export function showThrow(from: number, to: number, item: ThrowId): void {
  if (!useSettings.getState().reactions) return;
  const key = ++reactionKey;
  const still = effectiveAnim() !== 'full';
  if (!still) sound('toss');
  sound(LANDING[item], still ? 0 : FLIGHT);
  const me = useGame.getState().view?.you;
  if (to === me) setTimeout(() => haptic(item === 'tea' || item === 'flower' ? 15 : [40, 30, 40]), FLIGHT);
  announce(tNow(`threw_${item}`, { a: nameOf(from), b: nameOf(to) }));
  useGame.setState((s) => ({ throws: [...s.throws.slice(-5), { key, from: from as 0, to: to as 0, item }] }));
  setTimeout(() => useGame.setState((s) => ({ throws: s.throws.filter((t) => t.key !== key) })), FLIGHT + 2200);
}

/** Who won the hand, in words: a team at a table of four, otherwise a person. */
export const winLine = (v: PlayerView, winner: Team, mine: Team): string =>
  v.players === 4 ? tNow(winner === mine ? 'handWon' : 'handLost') : winner === mine ? tNow('handWonAlone') : tNow('handLostTo', { name: nameOf(winner) });

/** Consecutive tricks by the team that took the last one. */
export function trickRun(v: PlayerView): { team: Team; n: number } | null {
  const last = v.history.at(-1);
  if (!last) return null;
  const team = teamOf(last.winner, v.players);
  let n = 0;
  for (let i = v.history.length - 1; i >= 0 && teamOf(v.history[i]!.winner, v.players) === team; i--) n++;
  return { team, n };
}

export const isDecider = (v: PlayerView): boolean => v.players !== 3 && v.tricks[0] === 6 && v.tricks[1] === 6 && v.phase !== 'handEnd' && v.phase !== 'matchEnd';
