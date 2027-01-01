import { ArrowLeftRight, Check, Copy, Link2, LogOut, Pencil, Share2, Shuffle, SlidersHorizontal, SmilePlus, UserMinus, UserPlus, Users } from 'lucide-react';
import qrcode from 'qrcode-generator';
import { useEffect, useMemo, useRef, useState } from 'react';
import { sideOf, spotOf, type Players as Count, type Seat } from '@/game';
import { useT } from '@/i18n';
import type { HumanCount, RoomSnapshot } from '@/multiplayer/protocol';
import { room } from '@/session/controller';
import type { SeatInfo } from '@/session/players';
import { mySeat, useGame } from '@/stores/gameStore';
import { useUi } from '@/stores/uiStore';
import { lobbyLayout, lobbyShift } from '@/table/layout';
import { useLayout } from '@/table/useLayout';
import { shareText } from '../game/Results';
import { SIDES } from '../game/GameScreen';
import { Bubbles, medalAt } from '../game/Seats';
import { Throws } from '../game/Throws';
import { GameKind, HouseRulesPicker, useOptions } from '../menus/Setup';
import { Avatar, Btn, Choice, copyText, IconBtn, Toggle } from '../ui';

const TABS = [['players', Users], ['invite', UserPlus], ['rules', SlidersHorizontal]] as const;
type Tab = (typeof TABS)[number][0];

export function Lobby({ flat }: { flat: boolean }) {
  const { t, n, rtl, seat: nameOf } = useT();
  const { room: snap, seats, mode } = useGame();
  const you = useGame(mySeat);
  const base = useLayout((s) => s.l);
  const host = mode === 'host';
  const count = seats.filter((s) => s.kind === 'human').length;
  const [tab, setTab] = useState<Tab>(host && snap && count < snap.config.humans ? 'invite' : 'players');
  // Whoever is still inviting gets to see the friend sit down.
  const before = useRef(count);
  useEffect(() => {
    if (count > before.current) setTab((was) => (was === 'invite' ? 'players' : was));
    before.current = count;
  }, [count]);

  if (!snap) return null;
  const me = seats[you];
  const cfg = snap.config;
  const humans = seats.filter((s) => s.kind === 'human');
  const full = humans.length === cfg.humans;
  const slow = humans.filter((s) => !s.ready || s.link !== 'online');
  const canStart = full && !slow.length;
  const l = lobbyLayout(base);
  const shift = lobbyShift(base, rtl);

  return (
    <div className="layer">
      {seats.map((s) => {
        const m = medalAt(l, spotOf(s.seat, you, cfg.players), shift);
        const side = sideOf(s.seat, you, cfg.players);
        return (
          <div key={s.seat} className={`plate ${SIDES[side]}`} style={{ left: m.x, top: m.y + m.r + 4 }}>
            <div className="name"><i className={`team t${side}`} /><span>{s.kind === 'open' ? t('emptySeat') : <bdi>{nameOf(s)}</bdi>}</span></div>
          </div>
        );
      })}
      <Bubbles l={l} flat={flat} shift={shift} />
      <Throws l={l} shift={shift} />
      <aside className="lobby">
        <div className="panel">
          <header>
            <button type="button" className="codebox" aria-label={`${t('copyCode')}: ${snap.code}`} title={t('copyCode')} onClick={() => void copyText(snap.code)}>
              <small>{t('roomCode')}</small>
              <span><b data-testid="code">{snap.code}</b><Copy /></span>
            </button>
            <Btn size="small" onClick={() => useUi.getState().open('menu')}><LogOut className="flip" />{t(host ? 'closeRoom' : 'leaveRoom')}</Btn>
          </header>
          <nav role="tablist" aria-label={t('lobby')}>
            {TABS.map(([id, Icon]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
                <Icon />{t(`tab_${id}`)}{id === 'players' && <span className="num">{n(humans.length)}/{n(cfg.humans)}</span>}
              </button>
            ))}
          </nav>
          <SwapRequest snap={snap} host={host} you={you} />
          <div className="sheet-body" role="tabpanel">
            {tab === 'players' && <Players snap={snap} host={host} you={you} />}
            {tab === 'invite' && <Invite code={snap.code} full={full} />}
            {tab === 'rules' && (host ? <HostRules snap={snap} humans={humans.length} /> : <Rules snap={snap} />)}
          </div>
          <div className="sheet-foot">
            <span className="status-line" role="status">{!full ? t('waitingPlayers') : slow.length === 1 && slow[0]!.seat !== you ? t('waitingFor', { name: nameOf(slow[0]!) }) : t(!canStart ? 'waitingReady' : host ? 'allReady' : 'waitingHost')}</span>
            {cfg.reactions && <IconBtn label={t('react')} onClick={() => useUi.getState().open('react')}><SmilePlus /></IconBtn>}
            {!host ? (
              <Btn {...(me?.ready ? {} : { kind: 'primary' as const })} onClick={() => room.ready(!me?.ready)}>{t(me?.ready ? 'waitUp' : 'imReady')}</Btn>
            ) : full ? (
              <Btn kind="primary" disabled={!canStart} onClick={() => room.start()}>{t('startGame')}</Btn>
            ) : (
              tab !== 'invite' && <Btn kind="primary" onClick={() => setTab('invite')}><UserPlus />{t('invite')}</Btn>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}

/** Stays in view whichever tab is open. */
function SwapRequest({ snap, host, you }: { snap: RoomSnapshot; host: boolean; you: Seat }) {
  const { t, seat: nameOf } = useT();
  const { swap, seats } = snap;
  if (!swap) return null;
  const target = seats[swap.to];
  if (!target) return null;
  if (target.kind === 'human' ? swap.to === you : host) {
    return (
      <div className="ask" role="alert">
        <p>{t(target.kind === 'human' ? 'swapAsk' : 'swapAskHost', { name: nameOf(seats[swap.from]) })}</p>
        <Btn size="small" kind="primary" onClick={() => room.answerSwap(true)}>{t('accept')}</Btn>
        <Btn size="small" onClick={() => room.answerSwap(false)}>{t('decline')}</Btn>
      </div>
    );
  }
  if (swap.from !== you) return null;
  return <div className="ask" role="alert"><p>{t('swapSent')}</p><Btn size="small" onClick={() => room.answerSwap(false)}>{t('cancel')}</Btn></div>;
}

function Players({ snap, host, you }: { snap: RoomSnapshot; host: boolean; you: Seat }) {
  const { t, rtl, seat: nameOf } = useT();
  const { seats, swap, config } = snap;
  // Seat buttons only appear while somebody wants to move, so the list stays calm.
  const [moving, setMoving] = useState(false);
  const [from, setFrom] = useState<Seat | null>(null);
  const stop = () => {
    setMoving(false);
    setFrom(null);
  };
  const pick = (s: Seat) => {
    if (from === null) return setFrom(s);
    if (from !== s) room.swap(from, s);
    stop();
  };

  const row = (s: SeatInfo) => {
    const mine = s.seat === you;
    const human = s.kind === 'human';
    return (
      <div key={s.seat} className={`seatrow ${from === s.seat ? 'picked' : ''}`} data-seat={s.seat}>
        {s.kind === 'open' ? <span className="void" /> : <Avatar id={s.avatar} size={46} />}
        <div>
          <b>{s.kind === 'open' ? t('emptySeat') : <bdi>{nameOf(s)}</bdi>}{s.host && <span className="tag">{t('host')}</span>}</b>
          {!human && <small>{s.kind === 'ai' ? `${t('ai')}${rtl ? '،' : ','} ${t(config.difficulty)}` : t('waitingFriend')}</small>}
          {human && <small className={s.link !== 'online' ? 'off' : s.ready ? 'yes' : ''}>{s.link === 'online' && s.ready && <Check />}{t(s.link !== 'online' ? 'lost' : s.ready ? 'ready' : 'notReady')}</small>}
        </div>
        <div className="tools">
          {moving && host && <Btn size="small" aria-pressed={from === s.seat} onClick={() => pick(s.seat)}>{t(from === s.seat ? 'chosen' : 'choose')}</Btn>}
          {moving && !host && !mine && (s.kind === 'open'
            ? <Btn size="small" onClick={() => { room.takeSeat(s.seat); stop(); }}>{t('takeSeat')}</Btn>
            : <Btn size="small" disabled={!!swap} onClick={() => { room.askSwap(s.seat); stop(); }}>{t('askSwap')}</Btn>)}
          {!moving && mine && <IconBtn label={t('editProfile')} onClick={() => useUi.getState().open('settings')}><Pencil /></IconBtn>}
          {!moving && host && human && !mine && <IconBtn label={`${t('removePlayer')} ${nameOf(s)}`} onClick={() => s.playerId && room.kick(s.playerId)}><UserMinus /></IconBtn>}
        </div>
      </div>
    );
  };

  // Nobody has a partner at the smaller tables, so there is nothing to arrange.
  if (config.players !== 4) {
    return (
      <section className="team-list">
        <h3 className="teamhead">{t(config.players === 2 ? 'aloneTwo' : 'alone')}</h3>
        {seats.map(row)}
      </section>
    );
  }
  return (
    <>
      {([0, 1] as const).map((team) => (
        <section key={team} className="team-list">
          <h3 className="teamhead"><i className={`team t${team === you % 2 ? 0 : 1}`} />{t(team === you % 2 ? 'yourTeam' : 'opponents')}</h3>
          {seats.filter((s) => s.seat % 2 === team).map(row)}
        </section>
      ))}
      <div className="moves">
        {moving && host && <p className="note">{t(from === null ? 'swapFirst' : 'swapPick')}</p>}
        <Btn size="small" onClick={() => (moving ? stop() : setMoving(true))}>{!moving && <ArrowLeftRight />}{t(moving ? 'cancel' : 'changeSeats')}</Btn>
        {host && !moving && <Btn size="small" onClick={room.shuffleTeams}><Shuffle />{t('shuffleTeams')}</Btn>}
      </div>
    </>
  );
}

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

function Invite({ code, full }: { code: string; full: boolean }) {
  const { t } = useT();
  const url = `${location.origin}/?room=${code}`;
  return (
    <div className="invite">
      <Qr text={url} label={t('scanToJoin')} />
      <div>
        <p>{t(full ? 'inviteFull' : 'inviteHow')}</p>
        <Btn kind="primary" onClick={() => void shareText(t('shareText', { code }), url)}><Share2 />{t('shareLink')}</Btn>
        <Btn onClick={() => void copyText(url)}><Link2 />{t('copyLink')}</Btn>
      </div>
      <div className="link" data-testid="link">{url}</div>
    </div>
  );
}

function HostRules({ snap, humans }: { snap: RoomSnapshot; humans: number }) {
  const { t } = useT();
  const o = useOptions();
  const cfg = snap.config;
  const small = cfg.players < 4;
  const table = (n: HumanCount, only: boolean) => void room.setTable(only ? (n as Count) : 4, n);
  return (
    <>
      <Choice<HumanCount> label={t('humanPlayers')} value={cfg.humans} onChange={(v) => table(v, small)} options={([2, 3, 4] as const).map((v) => ({ value: v, label: t(`players${v}`), disabled: v < humans }))} />
      {cfg.humans < 4 && <GameKind humans={cfg.humans} small={small} onChange={(only) => table(cfg.humans, only)} />}
      {cfg.humans < cfg.players && <Choice label={t('difficulty')} value={cfg.difficulty} options={o.difficulty} onChange={(difficulty) => room.configure({ difficulty })} />}
      <Choice label={t('matchLength')} value={cfg.target} options={o.target} onChange={(target) => room.configure({ target })} />
      <Choice label={t('turnTimer')} value={cfg.turnSeconds} options={o.timer} onChange={(turnSeconds) => room.configure({ turnSeconds })} />
      <Choice label={t('aiSpeed')} value={cfg.pace} options={o.pace.slice(0, 3)} onChange={(pace) => room.configure({ pace })} />
      <HouseRulesPicker value={cfg.rules} onChange={(rules) => room.configure({ rules })} />
      <Toggle label={t('allowReactions')} value={cfg.reactions} onChange={(reactions) => room.configure({ reactions })} />
      <p className="note">{t('hostNote')}</p>
    </>
  );
}

function Rules({ snap }: { snap: RoomSnapshot }) {
  const { t } = useT();
  const { players, rules, humans, difficulty, target, turnSeconds, pace, reactions } = snap.config;
  const lines: [string, string][] = [
    [t('humanPlayers'), t(`players${humans}`)],
    [t('gameKind'), t(players === 4 ? 'table4' : players === 3 ? 'table3' : 'table2')],
    ...(humans < players ? [[t('difficulty'), t(difficulty)] as [string, string]] : []),
    [t('matchLength'), t('firstTo', { n: target })],
    [t('turnTimer'), turnSeconds ? t('seconds', { n: turnSeconds }) : t('unlimited')],
    [t('aiSpeed'), t(pace)],
    [t('r_first'), t(`r_${rules.firstHakem}`)],
    [t('r_koti'), t(`r_koti${rules.hakemKoti}`)],
    [t('r_crown'), t(`r_${rules.crown}`)],
    [t('reactions'), t(reactions ? 'on' : 'off')],
  ];
  return (
    <>
      <dl className="rules">{lines.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <p className="note">{t('hostSets')}</p>
    </>
  );
}
