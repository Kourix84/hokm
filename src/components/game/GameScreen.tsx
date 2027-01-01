import { AnimatePresence, motion } from 'motion/react';
import { History, Lightbulb, LogOut, Pause, Settings as Cog, SmilePlus, Volume2, VolumeX, Wifi, WifiOff } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { sideOf, teamOf, teamsOf, type PlayerView, type Team } from '@/game';
import { useT, type Key } from '@/i18n';
import { askHint, callTrump, canHint, leave, skip } from '@/session/controller';
import { isDecider, speed, trickRun, winLine } from '@/session/effects';
import { T } from '@/session/timing';
import { useGame } from '@/stores/gameStore';
import { useSettings } from '@/stores/settingsStore';
import { useUi } from '@/stores/uiStore';
import { project, STOCK } from '@/table/layout';
import { SYMBOL_ORDER, symbolSpot } from '@/table/symbols';
import { useLayout } from '@/table/useLayout';
import { DailyScreen } from '../menus/Daily';
import { Btn, IconBtn, SuitIcon } from '../ui';
import { DiscardChoice, DraftChoice } from './Draft';
import { CardTip, Hand } from './Hand';
import { Results } from './Results';
import { Bubbles, medalAt, Seats } from './Seats';
import { Throws } from './Throws';

export function GameScreen({ flat, wake }: { flat: boolean; wake: () => void }) {
  const view = useGame((s) => s.view);
  const celebration = useGame((s) => s.celebration);
  const daily = useGame((s) => s.daily);
  const l = useLayout((s) => s.l);
  if (!view) return null;
  const over = view.phase === 'matchEnd' && (!celebration || celebration.kind === 'match');
  return (
    <div className="layer game">
      {/* A tap on the table puts a lifted card back. */}
      <div style={{ position: 'absolute', inset: 0 }} onPointerDown={() => useGame.setState({ selected: null, hint: null })} />
      <Hud view={view} />
      {!over && (
        <>
          <Seats l={l} />
          {!celebration && <Calls view={view} />}
          {view.hand.length > 0 && <Hand flat={flat} wake={wake} />}
          <CardTip />
          <Actions view={view} />
          <HintBox />
          {view.phase === 'chooseTrump' && view.hakem === view.you && <TrumpChoice key={view.handNo} flat={flat} />}
          {view.phase === 'discard' && <DiscardChoice view={view} />}
          {view.phase === 'draft' && <DraftChoice view={view} />}
        </>
      )}
      <Bubbles l={l} flat={flat} />
      <Throws l={l} />
      <AnimatePresence>{celebration && celebration.kind !== 'match' && <Party key={celebration.id} />}</AnimatePresence>
      {over && (daily ? <DailyScreen onClose={leave} /> : <Results />)}
    </div>
  );
}

function Hud({ view }: { view: PlayerView }) {
  const { t, n, seat: nameOf } = useT();
  const mode = useGame((s) => s.mode);
  const seats = useGame((s) => s.seats);
  const daily = useGame((s) => s.daily);
  const net = useGame((s) => s.net);
  const signal = useGame((s) => s.signal);
  const { muted, set } = useSettings();
  const wide = useLayout((s) => !s.l.portrait || s.l.w > 620);
  const roomy = useLayout((s) => s.l.w > 720);
  const low = useLayout((s) => s.l.h < 500);
  const spacious = useLayout((s) => s.l.w > 1000);
  const open = useUi((s) => s.open);
  const three = view.players === 3;
  const good = mode === 'guest' ? net?.step === 'joined' : signal;
  // A team at a table of four, otherwise a person. Three players have no fixed number of tricks to reach.
  const score = (team: Team) => {
    const side = sideOf(team, view.you, view.players);
    const name = view.players === 4 ? t(side ? 'opponents' : 'yourTeam') : side ? nameOf(seats[team]) : t('you');
    return (
      <section key={team} className={`score ${SIDES[side]}`} aria-label={`${name}: ${t('match')} ${view.score[team]}, ${t('tricks')} ${view.tricks[team]}`}>
        <h3><i className={`team t${side}`} /><bdi>{name}</bdi></h3>
        {!daily && <dl><dt>{t('match')}</dt><dd><Tick value={n(view.score[team])} />{!three && <small>/{n(view.target)}</small>}</dd></dl>}
        <dl><dt>{t('tricks')}</dt><dd><Tick value={n(view.tricks[team])} />{!three && <small>/{n(7)}</small>}</dd></dl>
        {view.target > 1 && view.score[team] === view.target - 1 && <span className="mp">{t('matchPoint')}</span>}
      </section>
    );
  };
  const order = teamsOf(view.players).slice().sort((a, b) => sideOf(a, view.you, view.players) - sideOf(b, view.you, view.players));
  return (
    <header className={`hud p${view.players}`}>
      {score(order[0]!)}
      {!wide && !three && <Trump view={view} />}
      {order.slice(1).map(score)}
      {!wide && three && <Trump view={view} />}
      {wide && <div className="center"><Trump view={view} /></div>}
      <div className="hud-side">
        {mode !== 'solo' && wide && (roomy || !good) && (
          <span className={`net ${good ? '' : 'bad'}`} style={{ alignSelf: 'center' }}>{good ? <Wifi /> : <WifiOff />}{roomy && !low && t(good ? 'online' : 'reconnecting')}</span>
        )}
        {roomy && wide && <IconBtn label={t(muted ? 'unmute' : 'mute')} onClick={() => set({ muted: !muted })}>{muted ? <VolumeX /> : <Volume2 />}</IconBtn>}
        {roomy && wide && <IconBtn label={t('settings')} onClick={() => open('settings')}><Cog /></IconBtn>}
        {mode === 'solo' ? <IconBtn label={t('pause')} onClick={() => open('menu')}><Pause /></IconBtn> : spacious
          ? <Btn size="small" aria-label={t('leaveRoom')} onClick={() => open('menu')}><LogOut className="flip" />{t('leave')}</Btn>
          : <IconBtn label={t('leaveRoom')} onClick={() => open('menu')}><LogOut className="flip" /></IconBtn>}
      </div>
    </header>
  );
}

/** Class names of the sides: our own, the next one, and the third of three. */
export const SIDES = ['us', 'them', 'third'] as const;

/** A figure that jumps when it changes. */
const Tick = ({ value }: { value: string | number }) => (
  <motion.b key={value} initial={{ scale: 1.9, rotate: -14 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 12 }}>{value}</motion.b>
);

function Trump({ view }: { view: PlayerView }) {
  const { t } = useT();
  const daily = useGame((s) => s.daily);
  return (
    <section className="trumpbox" aria-label={view.trump ? t('trumpIs', { suit: t(view.trump) }) : `${t('trump')}: ${t('noTrump')}`}>
      <p className="cap">{t('trump')}<small>{daily ? t('dailyHand') : t('hand', { n: view.handNo || 1 })}</small></p>
      <div className="body">
        <motion.span key={view.trump ?? 'none'} className={`suit ${view.trump ? '' : 'none'}`} initial={{ scale: 0.2, rotate: -40 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 13 }}>{view.trump && <SuitIcon suit={view.trump} />}</motion.span>
        <b>{view.trump ? t(view.trump) : '–'}</b>
      </div>
    </section>
  );
}

/** Short messages on and around the table. */
function Calls({ view }: { view: PlayerView }) {
  const { t, n, seat: nameOf } = useT();
  const l = useLayout((s) => s.l);
  const seats = useGame((s) => s.seats);
  const pending = useGame((s) => s.pending);
  const [drawn, setDrawn] = useState(false);
  const { phase, draw } = view;
  useEffect(() => {
    if (phase !== 'hakemDraw') return;
    setDrawn(false);
    const id = setTimeout(() => setDrawn(true), (draw.length * T.drawStep + 300) * speed());
    return () => clearTimeout(id);
  }, [phase, draw]);

  const me = medalAt(l, 0);
  const low = l.h - l.insets.bottom - l.handH * 0.45;
  const top = project(l, 0, 0, -l.b * 0.36);
  const hakem = nameOf(seats[view.hakem]);
  const run = trickRun(view);
  const mine = view.phase === 'playing' && view.turn === view.you && !pending;
  return (
    <>
      {phase === 'hakemDraw' && (
        <div className="callout" style={{ left: l.w / 2, top: low }}>
          <h2>{drawn ? (view.hakem === view.you ? t('youAreHakem') : t('hakemIs', { name: hakem })) : t(view.rules.firstHakem === 'high' ? 'drawingHigh' : view.rules.firstHakem === 'lot' ? 'drawingLot' : 'drawing')}</h2>
        </div>
      )}
      {phase === 'chooseTrump' && view.hakem !== view.you && (
        <div className="callout" style={{ left: l.w / 2, top: top.y + (l.portrait ? 60 : 40) }}><h2 className="dots">{t('waitingTrump', { name: hakem })}</h2></div>
      )}
      {(phase === 'discard' || phase === 'draft') && view.turn !== view.you && (
        <div className="callout" style={{ left: l.w / 2, top: project(l, 0, 0, -1.7).y }}><h2 className="dots">{t(phase === 'draft' ? 'draftWait' : 'discardWait', { name: nameOf(seats[view.turn]) })}</h2></div>
      )}
      {phase === 'draft' && <div className="stock" role="img" aria-label={t('stockLeft', { n: view.stock })} style={{ left: project(l, STOCK.x, 0.3, STOCK.z).x, top: project(l, STOCK.x, 0.3, STOCK.z).y }}>{n(view.stock)}</div>}
      {phase === 'dealing' && view.trump && <div className="callout soft" style={{ left: l.w / 2, top: project(l, 0, 0, l.b * 0.42).y }}><h2>{t('trumpIs', { suit: t(view.trump) })}</h2></div>}
      {phase === 'playing' && isDecider(view) && view.trick.plays.length === 0 && <div className="callout" style={{ left: l.w / 2, top: top.y }}><h2>{t('decider')}</h2></div>}
      {phase === 'trickEnd' && run && run.n >= 3 && <div className="callout" style={{ left: l.w / 2, top: project(l, 0, 0, l.b * 0.62).y }}><p>{t('streak', { n: run.n })}</p></div>}
      <AnimatePresence>
        {mine && (
          <motion.div key="turn" className="callout soft" style={l.portrait ? { left: 8 + l.insets.left, top: l.h - l.insets.bottom - l.handH + 6, x: 0, y: 0 } : { right: l.w - me.x + me.r + 8, top: me.y, x: 0, y: '-50%' }} initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
            {t('yourTurn')}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

function Actions({ view }: { view: PlayerView }) {
  const { t } = useT();
  const l = useLayout((s) => s.l);
  const solo = useGame((s) => s.mode === 'solo' && !s.daily);
  const allowed = useGame((s) => s.room?.config.reactions ?? true);
  const { hints, reactions } = useSettings();
  const { overlay, open } = useUi();
  const place = l.portrait
    ? l.beside
      ? { left: 8 + l.insets.left, bottom: Math.max(10, (l.insets.bottom - 46) / 2), gap: 5 }
      : { right: 8 + l.insets.right, top: l.h - l.insets.bottom - l.handH + 2 }
    : { right: 12 + l.insets.right, bottom: 12 + Math.max(l.insets.bottom, l.badge.h), flexDirection: 'column' as const };
  return (
    <div className="actions" style={place}>
      {solo && hints && (
        <IconBtn label={t('hint')} disabled={!canHint(view)} onClick={() => void askHint()}><Lightbulb /></IconBtn>
      )}
      <IconBtn label={t('lastTrick')} onClick={() => open('lastTrick')}><History /></IconBtn>
      {allowed && reactions && <IconBtn label={t('react')} className={overlay === 'react' ? 'on' : ''} aria-expanded={overlay === 'react'} onClick={() => open(overlay === 'react' ? 'none' : 'react')}><SmilePlus /></IconBtn>}
    </div>
  );
}

function HintBox() {
  const { t, card } = useT();
  const hint = useGame((s) => s.hint);
  const l = useLayout((s) => s.l);
  if (!hint) return null;
  const style = l.portrait ? { left: 12, right: 12, width: 'auto', bottom: l.insets.bottom + l.handH + 6 } : { left: 12 + l.insets.left, bottom: l.insets.bottom + l.handH + 34 };
  return (
    <div className="hint" style={style} role="status">
      <b>{hint.card ? t('hintTitle', { card: card(hint.card) }) : hint.suit ? t('hintTitle', { card: t(hint.suit) }) : t(hint.keep === undefined ? 'hintThrow' : hint.keep ? 'keepIt' : 'passIt')}</b>
      {t(hint.reason)}
    </div>
  );
}

/** Buttons over the four sculpted suits. First press lifts one, second press or Confirm calls it. */
function TrumpChoice({ flat }: { flat: boolean }) {
  const { t } = useT();
  const l = useLayout((s) => s.l);
  const pick = useGame((s) => s.trumpPick);
  const pending = useGame((s) => s.pending);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setReady(true), (T.shuffle + T.dealFirst) * speed());
    return () => clearTimeout(id);
  }, []);
  if (!ready) return null;
  const spots = SYMBOL_ORDER.map((s, i) => ({ s, ...project(l, ...symbolSpot(l, i)) }));
  const size = Math.max(46, spots[0]!.scale * (l.portrait ? 2.3 : 1.5));
  const head = Math.min(...spots.map((s) => s.y)) - size * (l.squat ? 0.5 : 0.6);
  const foot = Math.max(...spots.map((s) => s.y)) + size * 0.5 + 26;
  const choose = (s: (typeof SYMBOL_ORDER)[number]) => (pick === s ? callTrump(s) : useGame.setState({ trumpPick: s }));
  return (
    <motion.div className={`layer suits ${flat ? 'flat' : ''}`} style={{ pointerEvents: 'none' }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: flat ? 0 : 0.35 * speed() }}>
      <div className="callout" style={{ left: l.w / 2, top: head, y: '-100%' } as React.CSSProperties}>
        <h2>{t('chooseTrump')}</h2>
        {l.h > 500 && l.w > 500 && <p>{t('chooseTrumpSub')}</p>}
      </div>
      <div role="radiogroup" aria-label={t('chooseTrump')} dir="ltr">
        {spots.map(({ s, x, y }, i) => (
          <button
            key={s}
            type="button"
            role="radio"
            data-suit={s}
            aria-checked={pick === s}
            aria-label={t(s)}
            disabled={!!pending}
            style={{ left: x, top: y, width: size, height: size, pointerEvents: 'auto' }}
            onClick={() => choose(s)}
            onPointerEnter={() => useGame.setState({ trumpHover: s })}
            onPointerLeave={() => useGame.setState({ trumpHover: null })}
            onFocus={() => useGame.setState({ trumpHover: s })}
            onBlur={() => useGame.setState({ trumpHover: null })}
            onKeyDown={(e) => {
              const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
              if (!step) return;
              e.preventDefault();
              (e.currentTarget.parentElement!.children[(i + step + 4) % 4] as HTMLElement).focus();
            }}
          >
            {flat && <SuitIcon suit={s} />}
            <b>{t(s)}</b>
          </button>
        ))}
      </div>
      {pick && (
        <div className="go" style={{ left: l.w / 2, top: foot, pointerEvents: 'auto' }}>
          <Btn kind="primary" disabled={!!pending} onClick={() => callTrump(pick)}>{t('confirmTrump', { suit: t(pick) })}</Btn>
        </div>
      )}
    </motion.div>
  );
}

const PAPER = ['#c22a2a', '#17717a', '#f2bd45', '#fff9ea', '#e8752b'];

/** A handful of coloured paper, thrown once from the middle of the screen. */
function Scraps({ count, delay }: { count: number; delay: number }) {
  const bits = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => {
        const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
        const r = 26 + Math.random() * 38;
        return {
          '--x': `${(Math.cos(a) * r * 1.25).toFixed(1)}vmax`, '--y': `${(Math.sin(a) * r * 0.8 + 6).toFixed(1)}vmax`, '--spin': `${Math.round(Math.random() * 1400 - 700)}deg`,
          '--w': `${(0.5 + Math.random() * 0.7).toFixed(2)}rem`, '--c': PAPER[i % PAPER.length], '--t': `${(1.5 + Math.random() * 1.1).toFixed(2)}s`, '--wait': `${(delay + Math.random() * 0.15).toFixed(2)}s`,
          ...(i % 3 === 0 ? { borderRadius: '50%', height: 'var(--w)' } : {}),
        } as React.CSSProperties;
      }),
    [count, delay],
  );
  return <span className="scraps" aria-hidden>{bits.map((style, i) => <i key={i} style={style} />)}</span>;
}

function Party() {
  const { t } = useT();
  const c = useGame((s) => s.celebration);
  const view = useGame((s) => s.view);
  // Hakem Koti waits for the crown to hit the table.
  const delay = c?.kind === 'hakemKoti' ? 0.9 : 0;
  if (!c || c.kind === 'match' || !view) return null;
  const mine = teamOf(view.you, view.players);
  const won = c.team === mine;
  const handNo = view.handNo;
  // At a table of three somebody can watch a Hakem fall without having won or lost it.
  const pleased = won || (c.kind === 'hakemKoti' && c.result && teamOf(c.result.hakem, view.players) !== mine);
  const points = c.result?.points ?? 1;
  return (
    <motion.button type="button" className={`party ${c.kind} ${won ? 'won' : 'lost'}`} aria-label={t('skip')} onClick={skip} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
      <motion.span className="wheel" aria-hidden initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 130, damping: 16, delay }} />
      {won && <Scraps count={c.kind === 'hand' ? 26 : 54} delay={delay} />}
      <motion.div initial={{ scale: 0.2, y: 20, rotate: -8 }} animate={{ scale: 1, y: 0, rotate: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 12, delay }}>
        {c.kind !== 'hand' && <div className={`big ${c.kind === 'hakemKoti' ? 'long' : ''}`}>{t(c.kind)}</div>}
        {c.kind !== 'hand' && <p>{t(`${c.kind}${pleased ? 'Sub' : 'Lost'}` as Key)}</p>}
        <div className="plain">{winLine(view, c.team, mine)}</div>
        {c.kind === 'hand' && <p>{t(`${won ? 'cheer' : 'tease'}${handNo % 4}` as Key)}</p>}
        <p className="pts">{points === 1 ? t('points1') : t('pointsN', { n: points })}</p>
      </motion.div>
    </motion.button>
  );
}
