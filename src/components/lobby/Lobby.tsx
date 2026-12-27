import { ArrowLeftRight, Copy, Link2, LogOut, Pencil, Share2, Shuffle, SmilePlus, UserMinus } from 'lucide-react';
import qrcode from 'qrcode-generator';
import { useMemo, useState } from 'react';
import type { Seat } from '@/game';
import { useT } from '@/i18n';
import type { HumanCount } from '@/multiplayer/protocol';
import { room } from '@/session/controller';
import type { SeatInfo } from '@/session/players';
import { mySeat, useGame } from '@/stores/gameStore';
import { useUi } from '@/stores/uiStore';
import { lobbyLayout, lobbyShift } from '@/table/layout';
import { useLayout } from '@/table/useLayout';
import { shareText } from '../game/Results';
import { Bubbles, medalAt } from '../game/Seats';
import { useOptions } from '../menus/Setup';
import { Avatar, Btn, Choice, copyText, IconBtn, Toggle } from '../ui';

function Qr({ text, label }: { text: string; label: string }) {
  const [path, size] = useMemo(() => {
    const q = qrcode(0, 'M');
    q.addData(text);
    q.make();
    const k = q.getModuleCount();
    let d = '';
    for (let y = 0; y < k; y++) for (let x = 0; x < k; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
    return [d, k] as const;
  }, [text]);
  return <svg className="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges"><path d={path} fill="#17303a" /></svg>;
}

export function Lobby({ flat }: { flat: boolean }) {
  const { t, rtl, seat: nameOf } = useT();
  const { room: snap, seats, mode } = useGame();
  const you = useGame(mySeat);
  const base = useLayout((s) => s.l);
  const [from, setFrom] = useState<Seat | null>(null);
  const o = useOptions();
  if (!snap) return null;
  const host = mode === 'host';
  const me = seats[you];
  const cfg = snap.config;
  const url = `${location.origin}/?room=${snap.code}`;
  const humans = seats.filter((s) => s.kind === 'human');
  const here = humans.filter((s) => s.link === 'online').length;
  const ais = 4 - cfg.humans;
  const full = humans.length === cfg.humans;
  const canStart = full && humans.every((s) => s.ready && s.link === 'online');
  const l = lobbyLayout(base);
  const shift = lobbyShift(base, rtl);

  const pickSwap = (s: Seat) => {
    if (from === null) return setFrom(s);
    if (from !== s) room.swap(from, s);
    setFrom(null);
  };

  const swap = snap.swap;
  const target = swap && seats[swap.to];
  const decides = swap && (target?.kind === 'human' ? swap.to === you : host);

  const row = (s: SeatInfo) => {
    const mine = s.seat === you;
    return (
      <div key={s.seat} className={`seatrow ${s.ready ? 'ready' : ''} ${from === s.seat ? 'picked' : ''}`} data-seat={s.seat}>
        {s.kind === 'open' ? <span className="void" /> : <Avatar id={s.avatar} size={46} />}
        <div>
          <b>
            {s.kind === 'open' ? t('emptySeat') : <bdi>{nameOf(s)}</bdi>}
            {s.host && <span className="tag">{t('host')}</span>}
            {s.kind === 'ai' && <span className="tag">{t('ai')}</span>}
          </b>
          <small>{s.kind === 'ai' ? t(cfg.difficulty) : s.kind === 'open' ? t('waitingPlayers') : s.link !== 'online' ? t('lost') : t(s.ready ? 'ready' : 'notReady')}</small>
        </div>
        <div className="tools">
          {host && <IconBtn label={t('swap')} aria-pressed={from === s.seat} onClick={() => pickSwap(s.seat)}><ArrowLeftRight /></IconBtn>}
          {host && s.kind === 'human' && !mine && <IconBtn label={`${t('removePlayer')} ${nameOf(s)}`} onClick={() => s.playerId && room.kick(s.playerId)}><UserMinus /></IconBtn>}
          {!host && !mine && (s.kind === 'open' ? <Btn size="small" onClick={() => room.takeSeat(s.seat)}>{t('takeSeat')}</Btn> : <Btn size="small" disabled={!!swap} onClick={() => room.askSwap(s.seat)}>{t('askSwap')}</Btn>)}
          {mine && <IconBtn label={t('editProfile')} onClick={() => useUi.getState().open('settings')}><Pencil /></IconBtn>}
        </div>
      </div>
    );
  };

  return (
    <div className="layer">
      {seats.map((s) => {
        const m = medalAt(l, (s.seat - you + 4) % 4, shift);
        return (
          <div key={s.seat} className={`plate ${s.seat % 2 === you % 2 ? 'us' : 'them'}`} style={{ left: m.x, top: m.y + m.r + 4 }}>
            <div className="name"><i className={`team t${s.seat % 2 === you % 2 ? 0 : 1}`} /><span>{s.kind === 'open' ? t('emptySeat') : <bdi>{nameOf(s)}</bdi>}</span></div>
          </div>
        );
      })}
      <Bubbles l={l} flat={flat} shift={shift} />
      <aside className="lobby">
        <div className="panel">
          <div className="sheet-body" style={{ flex: 1 }}>
            <div className="invite">
              <div>
                <span className="note">{t('roomCode')}</span>
                <div className="code" data-testid="code">{snap.code}</div>
                <div className="link" data-testid="link">{url}</div>
              </div>
              {host && <Qr text={url} label={t('scanToJoin')} />}
              <div className="row">
                {host && <Btn size="small" onClick={() => void copyText(snap.code)}><Copy />{t('copyCode')}</Btn>}
                <Btn size="small" onClick={() => void copyText(url)}><Link2 />{t('copyLink')}</Btn>
                <Btn size="small" onClick={() => void shareText(t('shareText', { code: snap.code }), url)}><Share2 />{t('share')}</Btn>
              </div>
            </div>
            {swap && (
              <div role="alert">
                {decides ? (
                  <>
                    <p>{t(target?.kind === 'human' ? 'swapAsk' : 'swapAskHost', { name: nameOf(seats[swap.from]) })}</p>
                    <div className="choices" style={{ marginTop: '.5rem' }}>
                      <Btn size="small" kind="primary" onClick={() => room.answerSwap(true)}>{t('accept')}</Btn>
                      <Btn size="small" onClick={() => room.answerSwap(false)}>{t('decline')}</Btn>
                    </div>
                  </>
                ) : swap.from === you ? (
                  <p>{t('swapSent')} <Btn size="small" onClick={() => room.answerSwap(false)}>{t('cancel')}</Btn></p>
                ) : null}
              </div>
            )}
            <section>
              <p className="label">{t('connectedLine', { n: here, max: cfg.humans })}{ais > 0 && (rtl ? '، ' : ', ') + (ais === 1 ? t('aiLine1') : t('aiLine', { n: ais }))}</p>
              {from !== null && <p className="note">{t('swapPick')}</p>}
              {([0, 1] as const).map((team) => (
                <div key={team}>
                  <div className="teamhead"><i className={`team t${team === you % 2 ? 0 : 1}`} />{t(team === 0 ? 'teamA' : 'teamB')}</div>
                  {seats.filter((s) => s.seat % 2 === team).map(row)}
                </div>
              ))}
              {host && <Btn size="small" onClick={room.shuffleTeams}><Shuffle />{t('shuffleTeams')}</Btn>}
            </section>
            {host ? (
              <>
                <Choice<HumanCount> label={t('humanPlayers')} value={cfg.humans} onChange={(v) => void room.setHumans(v)} options={([2, 3, 4] as const).map((v) => ({ value: v, label: t(`players${v}`), disabled: v < humans.length }))} />
                {ais > 0 && <Choice label={t('difficulty')} value={cfg.difficulty} options={o.difficulty} onChange={(difficulty) => room.configure({ difficulty })} />}
                <Choice label={t('matchLength')} value={cfg.target} options={o.target} onChange={(v) => room.configure({ target: v })} />
                <Choice label={t('turnTimer')} value={cfg.turnSeconds} options={o.timer} onChange={(turnSeconds) => room.configure({ turnSeconds })} />
                <Choice label={t('aiSpeed')} value={cfg.pace} options={o.pace.slice(0, 3)} onChange={(pace) => room.configure({ pace })} />
                <Toggle label={t('allowReactions')} value={cfg.reactions} onChange={(reactions) => room.configure({ reactions })} />
                <p className="note">{t('hostNote')}</p>
              </>
            ) : (
              <p className="note">{t('firstTo', { n: cfg.target })}. {t('turnTimer')}: {cfg.turnSeconds ? t('seconds', { n: cfg.turnSeconds }) : t('unlimited')}.</p>
            )}
          </div>
          <div className="sheet-foot" style={{ alignItems: 'center' }}>
            <IconBtn label={t(host ? 'closeRoom' : 'leaveRoom')} onClick={() => useUi.getState().open('menu')}><LogOut className="flip" /></IconBtn>
            {cfg.reactions && <IconBtn label={t('react')} onClick={() => useUi.getState().open('react')}><SmilePlus /></IconBtn>}
            <span className="note status-line" role="status">{!full ? t('waitingPlayers') : !canStart ? t('waitingReady') : host ? '' : t('waitingHost')}</span>
            <span style={{ flex: 1 }} />
            {host ? (
              <Btn kind="primary" disabled={!canStart} onClick={() => room.start()}>{t('startGame')}</Btn>
            ) : (
              <Btn {...(me?.ready ? {} : { kind: 'primary' as const })} onClick={() => room.ready(!me?.ready)}>{t(me?.ready ? 'waitUp' : 'imReady')}</Btn>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
