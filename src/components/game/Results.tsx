import { motion } from 'motion/react';
import { Home, RotateCcw, Share2, Shuffle, Users } from 'lucide-react';
import { useState } from 'react';
import { seatsOf, sideOf, teamOf, teamsOf, type Seat, type Team } from '@/game';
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
  const { players } = v;
  const us = teamOf(v.you, players);
  const won = v.winner === us;
  const round = seatsOf(players).map((i) => ((v.you + i) % players) as Seat);
  const sides = teamsOf(players).slice().sort((a, b) => sideOf(a, v.you, players) - sideOf(b, v.you, players));
  const them = sides[1]!;
  const names = (team: Team) => round.filter((s) => teamOf(s, players) === team).map((s) => seats[s]);
  const side = (team: Team) => (
    <div key={team} className={`side ${v.winner === team ? 'won' : ''}`}>
      <div className="faces">{names(team).map((s) => s && <Avatar key={s.seat} id={s.avatar} size={50} />)}</div>
      <span dir={lang === 'fa' ? 'rtl' : 'ltr'}>{names(team).map((s, i) => <span key={i}>{i > 0 && (lang === 'fa' ? ' و ' : ' & ')}<bdi>{nameOf(s)}</bdi></span>)}</span>
      {players === 3 && <div className="nums num">{n(v.score[team])}</div>}
    </div>
  );
  const joined = (team: Team) => names(team).map((s) => nameOf(s)).join(' + ');
  const share = () => void shareText(players === 3
    ? t('shareResultList', { list: sides.map((s) => `${joined(s)} ${n(v.score[s])}`).join(lang === 'fa' ? '، ' : ', ') })
    : t('shareResultText', { a: joined(us), x: v.score[us], y: v.score[them], b: joined(them) }));
  const figures = (x: readonly number[]) => sides.map((s) => n(x[s]!)).join(' : ');
  const waiting = seats.filter((s) => s.wantsRematch).map((s) => nameOf(s));

  return (
    <div className="results">
      <motion.section className={`panel ${won ? 'won' : 'lost'}`} role="dialog" aria-label={t(won ? 'victory' : 'defeat')} initial={{ y: 60, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 20, delay: 0.25 }}>
        <div className="verdict">
          <motion.h2 initial={{ scale: 0.4, rotate: -10 }} animate={{ scale: 1, rotate: won ? -2 : 0 }} transition={{ type: 'spring', stiffness: 320, damping: 11, delay: 0.5 }}>{t(won ? 'victory' : 'defeat')}</motion.h2>
          {players === 3 ? (
            <div className="versus three" dir="ltr" role="group" aria-label={t('finalScore')}>{sides.map(side)}</div>
          ) : (
            <div className="versus" dir="ltr">
              {side(us)}
              <div className="nums num" aria-label={t('finalScore')}>{figures(v.score)}</div>
              {side(them)}
            </div>
          )}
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
              {round.map((s) => (
                <tr key={s}><td><i className={`team t${sideOf(s, v.you, players)}`} /> <bdi>{nameOf(seats[s])}</bdi></td><td className="num" aria-label={t('tricksWon')}>{t('tricks')} {n(v.tally.tricksBySeat[s])}</td></tr>
              ))}
            </tbody></table>
            <table className="tally"><tbody>
              <tr><td>{t('handsPlayed')}</td><td className="num">{n(v.tally.handsPlayed)}</td></tr>
              <tr><td>{t('kots')}</td><td className="num" dir="ltr">{figures(v.tally.kots)}</td></tr>
              <tr><td>{t('hakemKotis')}</td><td className="num" dir="ltr">{figures(v.tally.hakemKotis)}</td></tr>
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
              {players === 4 && <Btn onClick={room.shuffleRematch}><Shuffle />{t('shuffleTeams')}</Btn>}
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
