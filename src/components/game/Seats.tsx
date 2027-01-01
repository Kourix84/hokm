import { Bot, Copy, Crown, Volume2, WifiOff } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { sideOf, spotOf, type Players } from '@/game';
import { sound } from '@/audio/engine';
import { useT, type Key } from '@/i18n';
import { EMOJI, type SeatInfo } from '@/session/players';
import { mySeat, useGame } from '@/stores/gameStore';
import { medalSpot, project, type Layout } from '@/table/layout';

/** Screen position and radius of a seat's medallion. */
export function medalAt(l: Layout, rel: number, shift = 0) {
  const m = medalSpot(l, rel);
  const p = project(l, m.x, 0.25, m.z);
  return { x: p.x + shift, y: p.y, r: p.scale * 0.56 };
}

/** Seconds left on the current turn, with a soft tick for our own last five. */
export function useClock(): { left: number; share: number } | null {
  const timer = useGame((s) => s.timer);
  const mine = useGame((s) => s.view?.turn === s.view?.you);
  const [now, setNow] = useState(Date.now);
  const last = useRef(99);
  useEffect(() => {
    if (!timer) return;
    setNow(Date.now());
    last.current = 99;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      const s = Math.ceil((timer.endsAt - t) / 1000);
      if (mine && s <= 5 && s > 0 && s < last.current) sound('timer');
      last.current = s;
    }, 250);
    return () => clearInterval(id);
  }, [timer, mine]);
  if (!timer) return null;
  const ms = Math.max(0, timer.endsAt - now);
  return { left: Math.ceil(ms / 1000), share: Math.min(1, ms / timer.totalMs) };
}

function Lost({ info }: { info: SeatInfo }) {
  const { t } = useT();
  const [end] = useState(() => Date.now() + (info.lostMs ?? 0));
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((x) => x + 1), 500);
    return () => clearInterval(id);
  }, []);
  const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
  return (
    <span className="status bad">
      <WifiOff size={12} aria-hidden /> {t('lost')} {t('secondsLeft', { n: left })}
    </span>
  );
}

export function Seats({ l }: { l: Layout }) {
  const { t, n, seat: nameOf } = useT();
  const view = useGame((s) => s.view);
  const seats = useGame((s) => s.seats);
  const you = useGame(mySeat);
  const clock = useClock();
  const online = useGame((s) => s.mode !== 'solo');
  if (!view) return null;
  const mine = medalAt(l, 0);
  const players = view.players;
  const acting = ['playing', 'chooseTrump', 'discard', 'draft'].includes(view.phase);
  return (
    <>
      {seats.map((s) => {
        const rel = spotOf(s.seat, you, players);
        const mate = sideOf(s.seat, you, players);
        const m = medalAt(l, rel);
        const turn = acting && view.turn === s.seat;
        const known = view.phase !== 'hakemDraw';
        // In landscape and on very short phones the top plate sits beside its medallion, clear of the score.
        const side = rel === 0 || (rel === 2 && (!l.portrait || l.squat));
        // Width taken by the buttons and, in a room, the connection status in the corner.
        const corner = l.w > 720 ? (online ? (l.h < 500 ? 208 : 290) : 168) : online ? 104 : 66;
        // Lying down, the small buttons stand along the right edge.
        const edge = rel === 1 && !l.portrait ? 68 + l.insets.right : 5;
        // Space from the inner edge of a side medallion to the edge of the screen.
        const room = m.r + (rel === 1 ? l.w - edge - m.x : m.x - edge);
        const hang = room > 120;
        // On a small table the side plates stay above our own.
        const under = Math.min(m.y + m.r + 26, mine.y - 60);
        const style =
          side
            ? { left: m.x + m.r + 8, top: m.y, maxWidth: Math.min(170, l.w - (m.x + m.r + 8) - (rel === 2 && !l.portrait ? corner : 8)) }
            : rel === 2
              ? { left: m.x, bottom: l.h - m.y + m.r + 4 }
              : // Beside the table the plate hangs outwards, on phones it slides below the cards.
                {
                  top: l.portrait ? under : m.y + m.r + 5,
                  transform: 'none',
                  maxWidth: Math.min(170, hang ? room : l.w / 2 - 8),
                  ...((rel === 1) === hang ? { left: rel === 1 ? m.x - m.r : edge } : { right: rel === 1 ? edge : l.w - m.x - m.r }),
                };
        // Upright, the four suits need the space next to the side players while you choose trump.
        const aside = rel % 2 === 1 && l.portrait && view.phase === 'chooseTrump' && view.hakem === you;
        return (
          <div key={s.seat} data-seat={rel} className={`plate ${aside ? 'aside' : ''} ${['us', 'them', 'third'][mate]} ${side ? 'side' : ''} ${turn ? 'turn' : ''}`} style={style}>
            <div className="name">
              <i className={`team t${mate}`} aria-hidden />
              <bdi>{nameOf(s)}</bdi>
              {known && view.hakem === s.seat && <Crown className="crown" aria-label={t('hakem')} />}
              {s.kind === 'ai' && <Bot className="bot" aria-label={t('ai')} />}
            </div>
            {s.link === 'lost' ? (
              <Lost info={s} />
            ) : s.link === 'takenOver' ? (
              <span className="status bad">{t('takenOver')}</span>
            ) : (
              rel !== 0 && (
                <div className="meta">
                  <Copy aria-hidden />
                  <span className="num" aria-label={t('cardsLeft', { n: view.counts[s.seat] })}>{n(view.counts[s.seat])}</span>
                  {turn && <span className="dots" aria-label={t('turnOf', { name: nameOf(s) })} />}
                  {clock && turn && <span className="num">{t('secondsLeft', { n: clock.left })}</span>}
                </div>
              )
            )}
            {clock && turn && (
              <>
                {rel === 0 && <span className="status num" role="timer">{t('secondsLeft', { n: clock.left })}</span>}
                <div className={`clock ${clock.left <= 5 ? 'low' : ''}`}><i style={{ transform: `scaleX(${clock.share})` }} /></div>
              </>
            )}
          </div>
        );
      })}
    </>
  );
}

/** Quick messages next to the sender. Emoji are drawn by the 3D scene, or here on the 2D table. */
export function Bubbles({ l, flat, shift = 0 }: { l: Layout; flat: boolean; shift?: number }) {
  const { t } = useT();
  const list = useGame((s) => s.reactions);
  const you = useGame(mySeat);
  const n = useGame((s) => s.seats.length) as Players;
  return (
    <>
      {list
        .filter((r) => r.seat < n && (r.id[0] !== 'e' || flat))
        .map((r) => {
          const rel = spotOf(r.seat, you, n);
          const m = medalAt(l, rel, shift);
          const emoji = r.id[0] === 'e';
          const y = rel === 2 ? m.y + m.r + 10 : m.y - m.r - 44;
          const at = rel === 1 ? { right: Math.max(6, l.w - m.x - m.r) } : rel === 3 ? { left: Math.max(6, m.x - m.r) } : { left: m.x, x: '-50%' };
          return (
            <motion.div key={r.key} className={`bubble ${emoji ? 'big' : r.id[0] === 'v' ? 'loud' : ''}`} style={{ ...at, top: y }} dir="auto" initial={{ scale: 0.3, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 520, damping: 16 }}>
              {r.id[0] === 'v' && <Volume2 aria-hidden />}
              {emoji ? EMOJI[Number(r.id.slice(1))] : t(r.id as Key)}
            </motion.div>
          );
        })}
    </>
  );
}
