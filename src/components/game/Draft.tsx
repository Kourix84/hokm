import { motion } from 'motion/react';
import type { PlayerView } from '@/game';
import { useT } from '@/i18n';
import { decideDraft, mustDiscard, throwAway } from '@/session/controller';
import { speed } from '@/session/effects';
import { useGame } from '@/stores/gameStore';
import { CARD_H, offerSpot, project } from '@/table/layout';
import { useLayout } from '@/table/useLayout';
import { Btn } from '../ui';

/** Two players: first some of the five cards go, then the rest of the hand is drawn one by one. */
export function DiscardChoice({ view }: { view: PlayerView }) {
  const { t } = useT();
  const l = useLayout((s) => s.l);
  const picked = useGame((s) => s.picked.length);
  const pending = useGame((s) => s.pending);
  const n = mustDiscard(view);
  if (!n) return null;
  const mid = project(l, 0, 0, 0);
  return (
    <motion.div className="chooser" style={{ left: l.w / 2, top: mid.y, x: '-50%', y: '-50%' }} initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: view.hakem === view.you ? 0.9 * speed() : 0 }} role="group" aria-label={t('discardAsk', { n })}>
      <h2>{t('discardAsk', { n })}</h2>
      <p>{t('discardSub')}</p>
      <Btn kind="primary" disabled={picked !== n || !!pending} onClick={throwAway}>{picked === n || pending ? t('discardBtn') : t('discardMore', { n: n - picked })}</Btn>
    </motion.div>
  );
}

export function DraftChoice({ view }: { view: PlayerView }) {
  const { t, card } = useT();
  const l = useLayout((s) => s.l);
  const pending = useGame((s) => s.pending);
  const hint = useGame((s) => s.hint);
  if (view.turn !== view.you || !view.offer) return null;
  const at = offerSpot(l, true);
  const half = (CARD_H * at.scale) / 2;
  const top = project(l, 0, 0.3, at.z - half);
  const foot = project(l, 0, 0.3, at.z + half);
  const name = card(view.offer);
  // Explained once. After the first card the two buttons speak for themselves.
  const learning = view.hand.length <= 3;
  return (
    <div className="layer" style={{ pointerEvents: 'none' }} role="group" aria-label={`${t('draftAsk')} ${name}`}>
      <div className="callout" style={{ left: l.w / 2, top: top.y - Math.min(34, l.h * 0.045) }}><h2>{t('draftAsk')}</h2></div>
      <div className="draft-go" style={{ left: l.w / 2, top: Math.min(foot.y + 12, l.h - l.insets.bottom - l.handH - 54) }}>
        <div>
          <Btn kind="primary" className={hint?.keep === true ? 'tip' : ''} aria-label={`${t('keepIt')}: ${name}`} disabled={!!pending} onClick={() => decideDraft(true)}>{t('keepIt')}</Btn>
          <Btn className={hint?.keep === false ? 'tip' : ''} disabled={!!pending} onClick={() => decideDraft(false)}>{t('passIt')}</Btn>
        </div>
        {learning && l.h > 560 && <p>{t('draftSub')}</p>}
      </div>
    </div>
  );
}
