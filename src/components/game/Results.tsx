import { motion } from 'motion/react';
import { Home, RotateCcw, Share2, Shuffle, Users } from 'lucide-react';
import { useState } from 'react';
import { otherTeam, partnerOf, SEATS, teamOf } from '@/game';
import { formatDuration, useT } from '@/i18n';
import { leave, restartSolo, room } from '@/session/controller';
import { useGame } from '@/stores/gameStore';
import { useUi } from '@/stores/uiStore';
import { Avatar, Btn, copyText } from '../ui';
import { Badge } from '../menus/Pages';

export async function shareText(text: string, url?: string): Promise<void> {
  if (navigator.share) {
    try {
      return await navigator.share(url ? { text, url } : { text });
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
  }
  await copyText(url ? `${text}\n${url}` : text);
}

export function Results() {
  const { t, n, lang, seat: nameOf } = useT();
  const { view: v, seats, mode, room: snap, unlocked, elapsedMs } = useGame();
  const [asked, setAsked] = useState(false);
  if (!v) return null;
  const us = teamOf(v.you);
  const them = otherTeam(us);
  const won = v.winner === us;
  const names = (team: 0 | 1) => {
    const a = team === us ? v.you : (((v.you + 1) % 4) as 0 | 1 | 2 | 3);
    return [seats[a], seats[partnerOf(a)]];
  };
  const side = (team: 0 | 1) => (
    <div className={`side ${v.winner === team ? 'won' : ''}`}>
      <div className="faces">{names(team).map((s) => s && <Avatar key={s.seat} id={s.avatar} size={50} />)}</div>
      <span dir={lang === 'fa' ? 'rtl' : 'ltr'}><bdi>{nameOf(names(team)[0])}</bdi>{lang === 'fa' ? ' و ' : ' & '}<bdi>{nameOf(names(team)[1])}</bdi></span>
    </div>
  );
  const share = () => void shareText(t('shareResultText', { a: names(us).map((s) => nameOf(s)).join(' + '), x: v.score[us], y: v.score[them], b: names(them).map((s) => nameOf(s)).join(' + ') }));
  const waiting = seats.filter((s) => s.wantsRematch).map((s) => nameOf(s));

  return (
    <div className="results">
      <motion.section className={`panel ${won ? 'won' : 'lost'}`} role="dialog" aria-label={t(won ? 'victory' : 'defeat')} initial={{ y: 60, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 20, delay: 0.25 }}>
        <div className="verdict">
          <motion.h2 initial={{ scale: 0.4, rotate: -10 }} animate={{ scale: 1, rotate: won ? -2 : 0 }} transition={{ type: 'spring', stiffness: 320, damping: 11, delay: 0.5 }}>{t(won ? 'victory' : 'defeat')}</motion.h2>
          <div className="versus" dir="ltr">
            {side(us)}
            <div className="nums num" aria-label={t('finalScore')}>{n(v.score[us])} : {n(v.score[them])}</div>
            {side(them)}
          </div>
        </div>
        <div className="sheet-body">
          <p className="note" style={{ textAlign: 'center', justifySelf: 'center' }}>{t(won ? 'victorySub' : 'defeatSub')}</p>
          {unlocked.length > 0 && (
            <div>
              <h3>{t('unlocked')}</h3>
              {unlocked.map((a) => (
                <motion.div key={a} className="ach got" style={{ marginTop: '.5rem' }} initial={{ scale: 0.6 }} animate={{ scale: 1 }} transition={{ type: 'spring', delay: 1.1 }}>
                  <Badge id={a} />
                  <div><h3>{t(`ach_${a}`)}</h3><p>{t(`ach_${a}_d`)}</p></div>
                </motion.div>
              ))}
            </div>
          )}
          <div className="two">
            <table className="tally"><tbody>
              {SEATS.map((i) => ((v.you + i) % 4) as 0 | 1 | 2 | 3).map((s) => (
                <tr key={s}><td><i className={`team t${s % 2 === v.you % 2 ? 0 : 1}`} /> <bdi>{nameOf(seats[s])}</bdi></td><td className="num" aria-label={t('tricksWon')}>{t('tricks')} {n(v.tally.tricksBySeat[s])}</td></tr>
              ))}
            </tbody></table>
            <table className="tally"><tbody>
              <tr><td>{t('handsPlayed')}</td><td className="num">{n(v.tally.handsPlayed)}</td></tr>
              <tr><td>{t('kots')}</td><td className="num" dir="ltr">{n(v.tally.kots[us])} : {n(v.tally.kots[them])}</td></tr>
              <tr><td>{t('hakemKotis')}</td><td className="num" dir="ltr">{n(v.tally.hakemKotis[us])} : {n(v.tally.hakemKotis[them])}</td></tr>
              <tr><td>{t('duration')}</td><td className="num" dir="ltr">{formatDuration(elapsedMs, lang)}</td></tr>
            </tbody></table>
          </div>
          {snap && snap.session.players.length > 0 && (
            <div>
              <h3>{t('sessionScore')}</h3>
              <table className="tally"><tbody>
                {snap.session.players.map((p) => <tr key={p.name}><td><bdi>{p.name}</bdi></td><td>{p.wins === 1 ? t('wins1') : t('wins', { n: p.wins })}</td></tr>)}
              </tbody></table>
            </div>
          )}
          {waiting.length > 0 && <p className="note" role="status">{t('wantsRematch')}: {waiting.join(lang === 'fa' ? '، ' : ', ')}</p>}
        </div>
        <div className="sheet-foot" style={{ justifyContent: 'center' }}>
          {mode === 'solo' && <Btn kind="primary" onClick={restartSolo}><RotateCcw />{t('playAgain')}</Btn>}
          {mode === 'host' && (
            <>
              <Btn kind="primary" onClick={() => room.rematch()}><RotateCcw />{t('rematch')}</Btn>
              <Btn onClick={room.shuffleRematch}><Shuffle />{t('shuffleTeams')}</Btn>
              <Btn onClick={() => room.toLobby()}><Users />{t('toLobby')}</Btn>
            </>
          )}
          {mode === 'guest' && <Btn kind="primary" disabled={asked} onClick={() => { setAsked(true); room.rematch(); }}><RotateCcw />{t(asked ? 'rematchSent' : 'rematch')}</Btn>}
          <Btn onClick={share}><Share2 />{t('shareResult')}</Btn>
          <Btn onClick={() => (mode === 'solo' ? leave() : useUi.getState().open('menu'))}><Home />{t(mode === 'solo' ? 'leaveGame' : 'leaveRoom')}</Btn>
        </div>
      </motion.section>
    </div>
  );
}
