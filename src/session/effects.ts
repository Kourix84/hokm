import { haptic, sound } from '@/audio/engine';
import { teamOf, type GameEvent, type PlayerView } from '@/game';
import { cardLabel, seatName, tNow, type Key } from '@/i18n';
import { useGame } from '@/stores/gameStore';
import { effectiveAnim, useSettings } from '@/stores/settingsStore';
import { recordHand, recordMatch, useStats } from '@/stores/statisticsStore';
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
  const team = teamOf(v.you);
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
        if (f > 0.2) for (let i = 0; i < 47; i += 2) sound('deal', (T.trumpShow + i * T.dealStep) * f);
        break;
      case 'CARD_PLAYED':
        sound('throw');
        sound('land', 240 * Math.min(1, f));
        if (e.cut && e.winning === e.seat) sound('cut', 260 * Math.min(1, f));
        if (e.seat !== v.you) announce(`${nameOf(e.seat)}: ${cardLabel(lang, e.card)}`);
        break;
      case 'TURN_CHANGED':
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
        announce(kind === 'normal' ? tNow(winner === team ? 'handWon' : 'handLost') : tNow(kind));
        track((s) => recordHand(s, v, e.result));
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
        track((s) => recordMatch(s, v, g.seats, { online: g.mode !== 'solo', room: g.room?.code ?? 'solo', ms: g.elapsedMs }));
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
  if (id[0] === 'm') announce(`${nameOf(seat)}: ${tNow(id as Key)}`);
  setTimeout(() => useGame.setState((s) => ({ reactions: s.reactions.filter((r) => r.key !== key) })), 2600);
}

/** Consecutive tricks by the team that took the last one. */
export function trickRun(v: PlayerView): { team: 0 | 1; n: number } | null {
  const last = v.history.at(-1);
  if (!last) return null;
  const team = teamOf(last.winner);
  let n = 0;
  for (let i = v.history.length - 1; i >= 0 && teamOf(v.history[i]!.winner) === team; i--) n++;
  return { team, n };
}

export const isDecider = (v: PlayerView): boolean => v.tricks[0] === 6 && v.tricks[1] === 6 && v.phase !== 'handEnd' && v.phase !== 'matchEnd';
