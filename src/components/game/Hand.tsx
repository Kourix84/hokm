import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { sortHand, type Card } from '@/game';
import { faceUrl } from '@/art/cardPainter';
import { sound } from '@/audio/engine';
import { useT } from '@/i18n';
import { mustDiscard, pickDiscard, playCard, whyNot } from '@/session/controller';
import { useGame } from '@/stores/gameStore';
import { useSettings } from '@/stores/settingsStore';
import { useUi } from '@/stores/uiStore';
import { drag } from '@/table/drag';
import { handSlots } from '@/table/layout';
import { useLayout } from '@/table/useLayout';
import { useFaceStyle } from '../ui';

const drop = () => useGame.setState({ selected: null, hovered: null });

/**
 * One real button per card, lying exactly over the 3D (or 2D) card it stands for.
 * Hover raises, a tap lifts, a second tap or a swipe towards the table plays.
 */
export function Hand({ flat, wake }: { flat: boolean; wake: () => void }) {
  const { t, card: nameOf } = useT();
  const l = useLayout((s) => s.l);
  const view = useGame((s) => s.view)!;
  const { selected, hovered, pending, hint, picked } = useGame();
  const { sort, confirm, highlight } = useSettings();
  const style = useFaceStyle();
  const hand = sortHand(view.hand, view.trump, sort);
  const press = useRef<{ card: Card; x: number; y: number; t: number; dragging: boolean } | null>(null);
  const swallow = useRef(false);
  const [pull, setPull] = useState<{ card: Card; dx: number; dy: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState(0);

  const myTurn = view.phase === 'playing' && view.turn === view.you;
  const choosing = mustDiscard(view) > 0;
  const active = selected ? hand.indexOf(selected) : hovered ? hand.indexOf(hovered) : -1;
  const slots = handSlots(l, hand.length, active);
  const w = l.cardW;
  const h = w * 1.4;

  // Arrow keys reach the hand from anywhere in the game.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (useUi.getState().overlay !== 'none' || document.activeElement?.closest('.hand, [role=dialog], .suits')) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') (box.current?.querySelector('[tabindex="0"]') as HTMLElement | null)?.focus();
      if (e.key === 'Escape') drop();
    };
    addEventListener('keydown', onKey);
    return () => {
      removeEventListener('keydown', onKey);
      drag.card = null;
    };
  }, []);

  const tap = (card: Card) => {
    if (swallow.current) {
      swallow.current = false;
      return;
    }
    if (choosing) return pickDiscard(card);
    const reason = whyNot(card);
    if (reason === 'wrongPhase' && view.phase !== 'trickEnd') return;
    if (selected === card || (!confirm && !reason) || reason === 'mustFollowSuit') return void playCard(card);
    sound('select');
    useGame.setState({ selected: card });
  };

  const down = (e: PointerEvent, card: Card) => {
    if (e.button !== 0) return;
    swallow.current = false;
    press.current = { card, x: e.clientX, y: e.clientY, t: e.timeStamp, dragging: false };
  };
  const move = (e: PointerEvent<HTMLButtonElement>) => {
    const p = press.current;
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    if (!p.dragging) {
      if (Math.hypot(dx, dy) < 12 || whyNot(p.card)) return;
      p.dragging = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      useGame.setState({ selected: p.card });
    }
    drag.card = p.card;
    drag.x = e.clientX;
    drag.y = e.clientY - h * 0.12;
    if (flat) setPull({ card: p.card, dx, dy });
    else wake();
  };
  const up = (e: PointerEvent) => {
    const p = press.current;
    press.current = null;
    setPull(null);
    if (!p) return;
    const dy = e.clientY - p.y;
    const quick = e.timeStamp - p.t < 350 && dy < -36;
    drag.card = null;
    if (!p.dragging) {
      // A swipe on a card that cannot be played still deserves the explanation.
      if (quick && choosing) {
        swallow.current = true;
        pickDiscard(p.card);
      } else if (quick) {
        swallow.current = true;
        playCard(p.card);
      }
      return;
    }
    swallow.current = true;
    if (e.type === 'pointerup' && (quick || dy < -h * 0.45)) playCard(p.card);
    else drop();
  };

  const key = (e: KeyboardEvent, i: number) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (step) {
      e.preventDefault();
      const next = (i + step + hand.length) % hand.length;
      setFocus(next);
      (box.current?.children[next] as HTMLElement | undefined)?.focus();
      sound('hover');
    } else if (e.key === 'ArrowUp') useGame.setState({ selected: hand[i]! });
    else if (e.key === 'Escape' || e.key === 'ArrowDown') drop();
  };

  return (
    <div className={`hand ${flat ? 'flat' : ''}`} ref={box} role="group" aria-label={t('yourHand')} dir="ltr">
      {hand.map((card, i) => {
        const s = slots[i]!;
        const legal = !myTurn || view.legal.includes(card);
        const lift = card === selected || card === pending || picked.includes(card) || (hint?.card === card && !selected) ? 0.24 : card === hovered ? 0.13 : 0;
        const p = pull?.card === card ? pull : null;
        const css: CSSProperties = {
          width: w,
          height: h,
          transform: `translate(${s.x - w / 2 + (p?.dx ?? 0)}px, ${s.y - h / 2 - (flat || lift > 0.2 ? lift * h : 0) + (p?.dy ?? 0)}px) rotate(${p ? 0 : s.rot}rad)`,
          ...(p ? { zIndex: 3 } : {}),
        };
        return (
          <button
            key={card}
            type="button"
            data-card={card}
            className={`${flat && !legal && highlight ? 'dim' : ''} ${p ? 'drag' : ''}`}
            style={css}
            tabIndex={i === Math.min(focus, hand.length - 1) ? 0 : -1}
            aria-label={myTurn && legal ? t('playCard', { card: nameOf(card) }) : nameOf(card)}
            aria-pressed={card === selected || picked.includes(card)}
            aria-disabled={!choosing && (!myTurn || !legal)}
            onClick={() => tap(card)}
            onPointerDown={(e) => down(e, card)}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
            onPointerEnter={(e) => {
              if (e.pointerType !== 'mouse' || press.current?.dragging) return;
              useGame.setState({ hovered: card });
              if (myTurn) sound('hover');
            }}
            onPointerLeave={(e) => e.pointerType === 'mouse' && useGame.getState().hovered === card && useGame.setState({ hovered: null })}
            onFocus={(e) => {
              setFocus(i);
              if (e.currentTarget.matches(':focus-visible')) useGame.setState({ hovered: card });
            }}
            onBlur={() => useGame.getState().hovered === card && useGame.setState({ hovered: null })}
            onKeyDown={(e) => key(e, i)}
          >
            {flat && <img src={faceUrl(card, style)} alt="" draggable={false} />}
          </button>
        );
      })}
    </div>
  );
}

/** Name of the lifted card, just above it. */
export function CardTip() {
  const { t, card: nameOf } = useT();
  const l = useLayout((s) => s.l);
  const view = useGame((s) => s.view);
  const selected = useGame((s) => s.selected);
  const sort = useSettings((s) => s.sort);
  if (!view || !selected || drag.card) return null;
  const hand = sortHand(view.hand, view.trump, sort);
  const i = hand.indexOf(selected);
  if (i < 0) return null;
  const s = handSlots(l, hand.length, i)[i]!;
  const learning = view.handNo === 1 && view.history.length < 2 && view.legal.includes(selected);
  const text = learning ? t('selected') : nameOf(selected);
  const half = text.length * 3.9 + 16;
  return (
    <div className="cardtip" style={{ left: Math.min(l.w - half, Math.max(half, s.x)), top: s.y - l.cardW * 1.08 }}>
      {text}
    </div>
  );
}
