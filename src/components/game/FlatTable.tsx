import { AnimatePresence, motion } from 'motion/react';
import { useMemo } from 'react';
import { backUrl, faceUrl } from '@/art/cardPainter';
import { suitSvgPath } from '@/art/suits';
import { lastTrick, relativeSeat, winningPlay, type Seat } from '@/game';
import { useT } from '@/i18n';
import { speed } from '@/session/effects';
import { T } from '@/session/timing';
import { mySeat, useGame } from '@/stores/gameStore';
import { useSettings } from '@/stores/settingsStore';
import { useUi } from '@/stores/uiStore';
import { fanSpot, lobbyLayout, lobbyShift, medalSpot, project, rim, trickSpot, type Layout } from '@/table/layout';
import { useLayout } from '@/table/useLayout';
import { THEMES } from '@/three/theme';
import { Avatar, useFaceStyle } from '../ui';
import { medalAt } from './Seats';

const outline = (l: Layout, grow: number) =>
  Array.from({ length: 72 }, (_, i) => {
    const [x, z] = rim(l.a, l.b, (i / 72) * Math.PI * 2, grow);
    const p = project(l, x, 0, z);
    return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
  }).join(' ');

/** The same game without WebGL: plain images and SVG on the coordinates of the 3D table. */
export function FlatTable() {
  const base = useLayout((s) => s.l);
  const screen = useUi((s) => s.screen);
  const own = useSettings((s) => s.theme);
  const back = useSettings((s) => s.back);
  const theme = THEMES[useUi((s) => s.roomTheme) ?? own];
  const { rtl, seat: nameOf } = useT();
  const face = useFaceStyle();
  const view = useGame((s) => s.view);
  const seats = useGame((s) => s.seats);
  const you = useGame(mySeat);
  const lobby = screen === 'lobby';
  const l = lobby ? lobbyLayout(base) : base;
  const shift = lobby ? lobbyShift(base, rtl) : 0;
  const art = useMemo(() => ({ rail: outline(l, 0.62), edge: outline(l, 0.06), felt: outline(l, 0), line: outline(l, -0.35), c: project(l, 0, 0, 0) }), [l]);

  const f = Math.max(speed(), 0.05);
  const best = view && view.trick.plays.length > 0 ? winningPlay(view.trick.plays, view.trump) : null;
  const taker = view ? (lastTrick(view)?.winner ?? null) : null;
  const goal = taker === null ? { x: l.w / 2, y: 0 } : medalAt(l, relativeSeat(taker, you));
  const at = (x: number, z: number, scale: number) => {
    const p = project(l, x, 0, z);
    const w = p.scale * scale;
    return { w, x: p.x - w / 2, y: p.y - w * 0.7 };
  };

  return (
    <div className="flat2d" aria-hidden>
      <div className="room" style={{ background: `repeating-conic-gradient(from 0deg at 50% 38%, ${theme.sky[0]} 0 5.9deg, ${theme.sky[1]} 6deg 11.9deg, ${theme.sky[0]} 12deg)` }} />
      <div style={{ position: 'absolute', inset: 0, transform: `translateX(${shift}px)` }}>
        <svg viewBox={`0 0 ${l.w} ${l.h}`}>
          <polygon points={art.rail} fill={theme.wood[0]} stroke="#17303a" strokeWidth="6" strokeLinejoin="round" />
          <polygon points={art.edge} fill={theme.metal} stroke="#17303a" strokeWidth="3" />
          <polygon points={art.felt} fill={theme.felt} />
          <polygon points={art.line} fill="none" stroke={theme.line} strokeWidth="2.5" />
          <circle cx={art.c.x} cy={art.c.y} r={art.c.scale * 0.62} fill={theme.feltDark} stroke={theme.line} strokeWidth="2" />
          {view?.trump && <path d={suitSvgPath(view.trump)} fill={theme.line} transform={`translate(${art.c.x} ${art.c.y}) scale(${art.c.scale * 0.36})`} />}
        </svg>
        {view &&
          ([1, 2, 3] as const).map((rel) => {
            const count = view.counts[(you + rel) % 4]!;
            const spot = fanSpot(l, rel);
            return Array.from({ length: count }, (_, i) => {
              const k = (i - (count - 1) / 2) * 0.17;
              const p = at(spot.x + (rel === 2 ? k : 0), spot.z + (rel === 2 ? 0 : k), 0.62);
              return <img key={`${rel}-${i}`} src={backUrl(back)} alt="" style={{ width: p.w, transform: `translate(${p.x}px, ${p.y}px) rotate(${rel === 2 ? 0 : 90}deg)` }} />;
            });
          })}
        {view?.phase === 'hakemDraw' &&
          view.draw.map((d, i) => {
            const rel = relativeSeat(d.seat, you);
            const spot = fanSpot(l, rel);
            const p = at(spot.x * 0.68, spot.z * 0.66, 0.9);
            const c = at(0, 0, 0.9);
            return (
              <motion.img key={d.card} src={faceUrl(d.card, face)} alt="" style={{ width: p.w }} initial={{ x: c.x, y: c.y, opacity: 0 }} animate={{ x: p.x + (i % 3) * 4, y: p.y, opacity: 1 }} transition={{ delay: ((i + 1) * T.drawStep * f) / 1000, duration: 0.25 * f }} />
            );
          })}
        <AnimatePresence>
          {view?.trick.plays.map((p) => {
            const rel = relativeSeat(p.seat, you);
            const t = trickSpot(l, rel);
            const from = medalSpot(l, rel);
            const a = at(from.x, from.z, l.tableScale);
            const b = at(t.x, t.z, l.tableScale);
            return (
              <motion.img
                key={`${view.handNo}${p.card}`}
                className={view.phase === 'trickEnd' && best?.seat === p.seat ? 'win' : ''}
                src={faceUrl(p.card, face)}
                alt=""
                style={{ width: b.w }}
                initial={{ x: a.x, y: a.y, scale: 0.7 }}
                animate={{ x: b.x, y: b.y, scale: 1 }}
                exit={{ x: goal.x - b.w / 2, y: goal.y - b.w * 0.7, scale: 0.3, opacity: 0 }}
                transition={{ duration: 0.28 * Math.min(1, f + 0.1), ease: 'easeOut' }}
              />
            );
          })}
        </AnimatePresence>
        {seats.map((s) => {
          const m = medalAt(l, relativeSeat(s.seat, you as Seat));
          const lit = view && (view.phase === 'playing' || view.phase === 'chooseTrump') && view.turn === s.seat;
          return (
            <div key={s.seat} className={`medal2d ${lit ? 'turn' : ''}`} style={{ left: m.x, top: m.y, opacity: s.link === 'online' ? 1 : 0.5 }} title={nameOf(s)}>
              {s.kind === 'open' ? <span className="avatar" style={{ width: m.r * 1.9, height: m.r * 1.9, borderStyle: 'dashed' }} /> : <Avatar id={s.avatar} size={m.r * 1.9} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}
