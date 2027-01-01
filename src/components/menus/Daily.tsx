import { Share2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatDuration, useT, type Key } from '@/i18n';
import { playDaily } from '@/session/controller';
import { dailyNumber, loadDaily, squares, untilNext } from '@/session/daily';
import { shareText } from '../game/Results';
import { Btn, Sheet } from '../ui';

/** Before today's hand: what it is. Afterwards: how it went, and when the next one comes. */
export function DailyScreen({ onClose }: { onClose: () => void }) {
  const { t, n, lang } = useT();
  // Stays on the hand that was just played, even past midnight.
  const [no] = useState(() => dailyNumber());
  const [day] = useState(() => loadDaily(no));
  const [left, setLeft] = useState(() => untilNext());
  const over = dailyNumber() !== no;
  useEffect(() => {
    const id = setInterval(() => setLeft(untilNext()), 1000);
    return () => clearInterval(id);
  }, []);
  const r = day.result;
  const score = r && t('dailyScore', { x: r.ours, y: r.theirs });
  const share = () => r && void shareText(`${t('dailyShareText', { n: no })}\n${score}${r.kind === 'normal' ? '' : ` ${t(r.kind)}`}${r.won ? ' 🏆' : ''}\n${squares(r.marks)}`, location.origin);
  const fig = (k: Key, v: number) => <div className="figure"><b className="num">{n(v)}</b><span>{t(k)}</span></div>;
  return (
    <Sheet title={t('dailyTitle', { n: no })} size="narrow" back onClose={onClose}
      foot={r && !over ? <Btn kind="primary" onClick={share}><Share2 />{t('shareResult')}</Btn> : <Btn kind="primary" onClick={playDaily}>{t(day.run ? 'resume' : 'dailyPlay')}</Btn>}>
      {r ? (
        <div className={`daily ${r.won ? 'won' : 'lost'}`}>
          <h3 className="shout">{t(r.won ? 'dailyWon' : 'dailyLost')}</h3>
          <p className="nums num" dir="ltr">{n(r.ours)} : {n(r.theirs)}</p>
          {r.kind !== 'normal' && <p className="stamp">{t(r.kind)}</p>}
          <div className="squares" role="img" aria-label={`${t('dailyTricks')}: ${score}`}>{r.marks.map((m, i) => <i key={i} className={m ? 'won' : 'lost'} style={{ animationDelay: `${i * 0.07}s` }} />)}</div>
        </div>
      ) : (
        <p>{t('dailyInfo')}</p>
      )}
      {day.played > 0 && <div className="figures">{fig('dailyStreak', day.streak)}{fig('dailyBest', day.best)}{fig('dailyWins', day.won)}{fig('dailyPlayed', day.played)}</div>}
      {r && <p className="note num" role="timer">{over ? t('dailyOpen') : t('dailyNext', { time: formatDuration(left, lang) })}</p>}
    </Sheet>
  );
}
