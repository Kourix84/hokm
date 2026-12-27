import { motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { LogOut, Play, RotateCcw, Settings as Cog, Box } from 'lucide-react';
import { lastTrick, leadSuit, rankOf, relativeSeat, suitOf, type CompletedTrick } from '@/game';
import { rankText } from '@/art/cardPainter';
import { useT, type Key } from '@/i18n';
import { leave, openRoom, react, restartSolo } from '@/session/controller';
import { EMOJI, MESSAGE_COUNT } from '@/session/players';
import { useGame } from '@/stores/gameStore';
import { useSettings } from '@/stores/settingsStore';
import { useUi, type Overlay } from '@/stores/uiStore';
import { InstallHelp, Settings } from '../menus/Pages';
import { Ask, Btn, CardImg, Sheet, SuitIcon } from '../ui';

const close = () => useUi.getState().open('none');

/** `kind` is fixed per instance, so a dialog that is fading out keeps its own content. */
export function Overlays({ kind }: { kind: Overlay }) {
  const { t } = useT();
  const mode = useGame((s) => s.mode);
  const room = useGame((s) => s.room);
  switch (kind) {
    case 'settings':
      return <Settings dim onClose={close} />;
    case 'install':
      return <InstallHelp onClose={close} />;
    case 'lastTrick':
      return <LastTrick />;
    case 'react':
      return <Reactions />;
    case 'restart':
      return <Ask danger text={t('restartAsk')} yes={t('restart')} no={t('cancel')} onNo={close} onYes={() => { close(); restartSolo(); }} />;
    case 'menu':
      if (mode === 'solo') return <PauseMenu />;
      return <Ask danger text={t(mode === 'host' ? 'leaveHostAsk' : 'leaveGuestAsk')} more={t(mode === 'host' ? 'leaveHostMore' : room?.status === 'lobby' ? 'leaveLobbyMore' : 'leaveGuestMore')} yes={t(mode === 'host' ? 'closeRoom' : 'leaveRoom')} no={t('stay')} onNo={close} onYes={leave} />;
    default:
      return null;
  }
}

/** Offered wherever the 2D table stands in for a crashed 3D one. */
export function Back3d() {
  const { t } = useT();
  const flat = useUi((s) => s.flat);
  if (flat !== 'lost') return null;
  return <Btn wide onClick={() => useUi.getState().set({ flat: null })}><Box />{t('back3d')}</Btn>;
}

function PauseMenu() {
  const { t } = useT();
  const open = useUi((s) => s.open);
  return (
    <Sheet title={t('paused')} size="narrow" dim onClose={close}>
      <Btn kind="primary" wide onClick={close}><Play />{t('resume')}</Btn>
      <Btn wide onClick={() => open('settings')}><Cog />{t('settings')}</Btn>
      <Btn wide onClick={() => open('restart')}><RotateCcw />{t('restart')}</Btn>
      <Back3d />
      <Btn wide onClick={leave}><LogOut className="flip" />{t('leaveGame')}</Btn>
      <p className="note">{t('leaveSoloNote')}</p>
    </Sheet>
  );
}

function Reactions() {
  const { t, lang } = useT();
  const send = (id: `e${number}` | `m${number}`) => {
    react(id);
    close();
  };
  const all = Array.from({ length: MESSAGE_COUNT }, (_, i) => i);
  // The phrases that sound natural in the chosen language come first; everyone reads them in their own.
  const list = lang === 'fa' ? all.slice(0, 15) : all.slice(15);
  return (
    <Sheet title={t('reactions')} size="narrow" dim onClose={close}>
      <div className="reactgrid">
        {EMOJI.map((e, i) => <button key={e} type="button" onClick={() => send(`e${i}`)}>{e}</button>)}
      </div>
      <div className="phrases">
        {list.map((i) => <button key={i} type="button" onClick={() => send(`m${i}`)}>{t(`m${i}` as Key)}</button>)}
      </div>
    </Sheet>
  );
}

const SIDE = [[0, 1], [1, 0], [0, -1], [-1, 0]] as const;

function LastTrick() {
  const { t, n, card, seat: nameOf } = useT();
  const view = useGame((s) => s.view);
  const seats = useGame((s) => s.seats);
  const history = useSettings((s) => s.history);
  const [run, setRun] = useState(0);
  const trick = view && lastTrick(view);
  // With a running turn clock the table clears itself when our turn starts. Without one, read on.
  const timed = useGame((s) => !!s.timer);
  const turn = timed && !!view && view.phase === 'playing' && view.turn === view.you;
  const was = useRef(turn);
  useEffect(() => {
    if (turn && !was.current) close();
    was.current = turn;
  }, [turn]);

  return (
    <Sheet title={t('lastTrick')} dim onClose={close} foot={trick ? <Btn size="small" onClick={() => setRun((r) => r + 1)}><RotateCcw />{t('replay')}</Btn> : undefined}>
      {!view || !trick ? (
        <p className="note">{t('noTrick')}</p>
      ) : (
        <>
          <Replay key={`${run}:${view.history.length}`} trick={trick} />
          <p>
            <b>{t('winnerLabel')}: <bdi>{nameOf(seats[trick.winner])}</bdi></b>
            <br />
            {why(trick)}
          </p>
          <p className="note">{t('ledSuit')}: {t(leadSuit(trick)!)}. {t('trump')}: {view.trump && t(view.trump)}.</p>
          {history && view.history.length > 1 && (
            <section>
              <h3 style={{ marginBottom: '.4rem' }}>{t('trickHistory')}</h3>
              <div className="history">
                {view.history.map((h, i) => (
                  <div key={i}>
                    <span className="num">{n(i + 1)}</span>
                    <span className="minis">
                      {h.plays.map((p) => <span key={p.card} className={`mini ${p.seat === h.winner ? 'win' : ''}`} title={`${nameOf(seats[p.seat])}: ${card(p.card)}`}>{rankText(p.card)}<SuitIcon suit={suitOf(p.card)} /></span>)}
                    </span>
                    <bdi>{nameOf(seats[h.winner])}</bdi>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </Sheet>
  );

  function why(h: CompletedTrick): string {
    const best = h.plays.find((p) => p.seat === h.winner)!.card;
    const lead = leadSuit(h)!;
    if (lead === view!.trump) return t('whyTrumpLed', { card: card(best) });
    if (suitOf(best) === view!.trump) return t('whyTrump', { card: card(best) });
    return t('whyLead', { suit: t(lead), card: card(best) });
  }
}

function Replay({ trick }: { trick: CompletedTrick }) {
  const { seat: nameOf } = useT();
  const seats = useGame((s) => s.seats);
  const you = useGame((s) => s.view?.you ?? 0);
  return (
    <div className="replay" dir="ltr">
      <div className="felt">
        {trick.plays.map((p, i) => {
          const [dx, dy] = SIDE[relativeSeat(p.seat, you)]!;
          const win = p.seat === trick.winner;
          return (
            <motion.div key={p.card} className={`c ${win ? 'win' : ''}`} data-rank={rankOf(p.card)} initial={{ x: dx * 170, y: dy * 110, opacity: 0, rotate: dx * 20 }} animate={{ x: dx * 62, y: dy * 34, opacity: 1, rotate: 0, scale: win ? [1, 1, 1.12] : 1 }} transition={{ delay: 0.25 + i * 0.45, duration: 0.3, scale: { delay: 2.2, duration: 0.4 } }}>
              <CardImg card={p.card} />
            </motion.div>
          );
        })}
        {trick.plays.map((p) => {
          const [dx, dy] = SIDE[relativeSeat(p.seat, you)]!;
          return <span key={p.seat} className="who" style={{ left: `${50 + dx * 38}%`, top: `${50 + dy * 56}%` }}><bdi>{nameOf(seats[p.seat])}</bdi></span>;
        })}
      </div>
    </div>
  );
}

/** Shown over a running room when our connection drops or ends. */
export function NetGuard() {
  const { t } = useT();
  const net = useGame((s) => s.net);
  const code = useUi((s) => s.code);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (net?.step !== 'reconnecting') return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [net]);
  if (net?.step === 'reconnecting') {
    return (
      <Sheet title={t('reconnecting')} size="narrow" dim foot={<Btn onClick={leave}>{t('leaveRoom')}</Btn>}>
        <p className="loading" role="status">{t('secondsLeft', { n: Math.max(0, Math.ceil((net.until - now) / 1000)) })}</p>
        <p className="note">{t('reconnectingSub')}</p>
      </Sheet>
    );
  }
  if (net?.step !== 'failed') return null;
  const again = net.reason !== 'removed' && net.reason !== 'hostLeft';
  return (
    <Sheet title={t(`e_${net.reason}` as Key)} size="narrow" dim foot={
      <>
        <Btn onClick={leave}>{t('returnHome')}</Btn>
        <Btn onClick={() => { leave(); useUi.getState().go('solo'); }}>{t('playSolo')}</Btn>
        {again && <Btn kind="primary" onClick={() => { useUi.getState().go('join'); openRoom(code); }}>{t('tryAgain')}</Btn>}
      </>
    }>
      <p role="alert">{t(`e_${net.reason}_d` as Key)}</p>
    </Sheet>
  );
}
