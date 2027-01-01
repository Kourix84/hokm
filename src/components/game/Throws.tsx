import { motion } from 'motion/react';
import type { CSSProperties } from 'react';
import { spotOf, type Players } from '@/game';
import { FLIGHT } from '@/session/effects';
import type { ThrowId } from '@/session/players';
import { mySeat, useGame, type Flying } from '@/stores/gameStore';
import { effectiveAnim } from '@/stores/settingsStore';
import type { Layout } from '@/table/layout';
import { medalAt } from './Seats';

const INK = { stroke: '#17303a', strokeWidth: 3, strokeLinejoin: 'round', strokeLinecap: 'round' } as const;

/** Drawn like everything else here: flat colour inside one thick ink line. */
export function ThrowIcon({ id }: { id: ThrowId }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden>
      {id === 'tomato' && <>
        <path d="M32 17c13-5 26 2 26 17S46 58 32 58 6 49 6 34s13-22 26-17z" fill="#d63a34" {...INK} />
        <path d="M14 32c1-5 4-8 8-9" fill="none" stroke="#fff9ea" strokeWidth="4" strokeLinecap="round" />
        <path d="M32 19l-11-3 8-3 1-8 5 7 9-3-4 8 7 4-9 1z" fill="#3f8a4a" {...INK} />
      </>}
      {id === 'slipper' && <g transform="rotate(-28 32 32)">
        <path d="M8 32c0-9 8-12 18-10 9 2 14 1 20-1 8-3 13 3 13 11s-5 14-13 11c-6-2-11-3-20-1C16 44 8 41 8 32z" fill="#2a8fa0" {...INK} />
        <path d="M12 32c0-6 6-8 14-7 9 2 15 1 21-1 6-2 8 3 8 8s-2 10-8 8c-6-2-12-3-21-1-8 1-14-1-14-7z" fill="#8fd0cf" />
        <path d="M33 21c8 3 12 7 13 11-1 4-5 8-13 11-3-7-3-15 0-22z" fill="#f2bd45" {...INK} />
      </g>}
      {id === 'tea' && <>
        <path d="M10 53c0-4 10-6 22-6s22 2 22 6-10 7-22 7-22-3-22-7z" fill="#fff9ea" {...INK} />
        <path d="M20 14h24c0 9-5 10-5 17s5 8 5 16c0 4-5 6-12 6s-12-2-12-6c0-8 5-9 5-16s-5-8-5-17z" fill="#fff9ea" {...INK} />
        <path d="M23 21h18c-1 4-4 6-4 10 0 7 5 8 5 15 0 3-4 5-10 5s-10-2-10-5c0-7 5-8 5-15 0-4-3-6-4-10z" fill="#c2561f" />
        <path d="M27 9c-3-3 2-4 0-7M36 9c-3-3 2-4 0-7" fill="none" stroke="#fff9ea" strokeWidth="3" strokeLinecap="round" />
      </>}
      {id === 'flower' && <>
        <path d="M32 34c2 10 1 18-2 27M31 50c-7 0-11-3-12-8 7-1 11 2 12 8z" fill="#3f8a4a" {...INK} />
        {[0, 72, 144, 216, 288].map((a) => <ellipse key={a} cx="32" cy="12" rx="8" ry="10" fill="#d63a34" transform={`rotate(${a} 32 24)`} {...INK} />)}
        <circle cx="32" cy="24" r="6.5" fill="#f2bd45" {...INK} />
      </>}
    </svg>
  );
}

const SPLASH = 'M50 8c6 10 10 14 20 10 8-3 12 4 8 11-4 8 0 11 10 13 8 2 8 10 0 13-10 3-11 8-6 16 4 8-3 13-11 9-9-4-13-1-16 8-3 9-11 9-14 0-3-10-8-11-17-6-8 4-14-2-10-10 5-9 2-13-7-16-8-3-8-11 1-13 10-3 12-7 7-15-4-8 3-13 11-9 10 5 14 2 17-8 2-8 5-10 7-3z';

/** Tomatoes, slippers, tea and flowers on their way from seat to seat. */
export function Throws({ l, shift = 0 }: { l: Layout; shift?: number }) {
  const list = useGame((s) => s.throws);
  const you = useGame(mySeat);
  const n = useGame((s) => s.seats.length) as Players;
  return <>{list.filter((t) => t.from < n && t.to < n).map((t) => <One key={t.key} t={t} from={medalAt(l, spotOf(t.from, you, n), shift)} to={medalAt(l, spotOf(t.to, you, n), shift)} />)}</>;
}

function One({ t, from, to }: { t: Flying; from: { x: number; y: number; r: number }; to: { x: number; y: number; r: number } }) {
  const still = effectiveAnim() !== 'full';
  const size = Math.max(46, to.r * 1.7);
  const s = still ? 0 : FLIGHT / 1000;
  const high = Math.min(from.y, to.y) - 90;
  const messy = t.item === 'tomato';
  const kind = t.item === 'tea' || t.item === 'flower';
  // A tomato is gone once it lands. The slipper bounces off, tea and flowers stay for a while.
  const after = messy ? { opacity: [1, 1, 0], scale: [0.8, 1.3, 1.5] } : kind ? { opacity: [1, 1, 1, 0], scale: [1.35, 1.1, 1.15, 1.1] } : { opacity: [1, 1, 0], y: [0, -38, 70], x: [0, 26, 46], rotate: [0, 160, 260] };
  const time = messy ? 0.14 : kind ? 2 : 0.75;
  return (
    <div className="thrown" style={{ '--size': `${size}px` } as CSSProperties} aria-hidden>
      <motion.div
        className="path"
        initial={{ x: from.x, y: from.y, scale: 0.5 }}
        animate={still ? { x: to.x, y: to.y, scale: 1 } : { x: to.x, y: [from.y, high, to.y], scale: [0.5, 1.5, 1], rotate: kind ? [0, -10, 0] : [0, 420, 720] }}
        transition={{ duration: s, ease: 'linear', y: { duration: s, times: [0, 0.48, 1], ease: ['easeOut', 'easeIn'] } }}
      >
        <motion.div initial={{ opacity: 1 }} animate={after} transition={{ delay: s, duration: time }}><ThrowIcon id={t.item} /></motion.div>
      </motion.div>
      {messy && (
        <motion.svg className="splash" viewBox="0 0 100 130" style={{ left: to.x, top: to.y }} initial={{ scale: 0, opacity: 1, x: '-50%', y: '-38%' }} animate={{ scale: [0, 1.25, 1.1, 1.1], opacity: [1, 1, 1, 0] }} transition={{ delay: s, duration: 2.1, times: [0, 0.08, 0.6, 1] }}>
          <motion.path d="M36 66v26a5 5 0 0 0 10 0V66zM58 70v38a5 5 0 0 0 10 0V70z" fill="#d63a34" {...INK} initial={{ scaleY: 0.3 }} animate={{ scaleY: 1 }} style={{ originY: 0 }} transition={{ delay: s + 0.15, duration: 1.4 }} />
          <path d={SPLASH} fill="#d63a34" {...INK} />
          <path d="M38 40c3-6 8-8 13-8" fill="none" stroke="#fff9ea" strokeWidth="4" strokeLinecap="round" />
          {[[44, 56], [60, 50], [56, 64]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="2.6" fill="#f2bd45" />)}
        </motion.svg>
      )}
    </div>
  );
}
