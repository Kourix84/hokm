import { Accessibility, Gamepad2, Monitor, Settings as Cog, Volume2 } from 'lucide-react';
import { animate } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { SUITS, type Card } from '@/game';
import { formatDuration, useT, type Key } from '@/i18n';
import { room, tuneSolo } from '@/session/controller';
import { useGame } from '@/stores/gameStore';
import { useProfile } from '@/stores/profileStore';
import { systemReducedMotion, useSettings, type AnimMode, type Lang, type Quality } from '@/stores/settingsStore';
import { ACHIEVEMENTS, progress, useStats, type AchievementId } from '@/stores/statisticsStore';
import { useUi } from '@/stores/uiStore';
import { Ask, AvatarPicker, BackPicker, Btn, CardImg, Choice, Sheet, Slider, SuitIcon, ThemePicker, Toggle } from '../ui';
import { LangSwitch } from './MainMenu';
import { isIos } from './pwa';
import { NameField, useOptions } from './Setup';

const toMenu = () => useUi.getState().go('menu');

/** First visit: one screen, sensible defaults, no account. */
export function Welcome() {
  const { t } = useT();
  const { avatar, set } = useProfile();
  const s = useSettings();
  const done = () => set({ seated: true, name: useProfile.getState().name.trim() || t('defaultName') });
  return (
    <Sheet title={t('welcome')} foot={<><span style={{ marginInlineEnd: 'auto' }}><LangSwitch /></span><Btn kind="primary" onClick={done}>{t('letsPlay')}</Btn></>}>
      <p className="note">{t('welcomeSub')}</p>
      <NameField onDone={done} />
      <AvatarPicker value={avatar} onChange={(a) => set({ avatar: a })} />
      <ThemePicker value={s.theme} onChange={(theme) => s.set({ theme })} />
      <BackPicker value={s.back} onChange={(back) => s.set({ back })} />
    </Sheet>
  );
}

export function Customize() {
  const { t } = useT();
  const { avatar, set } = useProfile();
  const s = useSettings();
  return (
    <Sheet title={t('customize')} back onClose={toMenu} foot={<Btn kind="primary" onClick={toMenu}>{t('done')}</Btn>}>
      <NameField onDone={toMenu} />
      <AvatarPicker value={avatar} onChange={(a) => set({ avatar: a })} />
      <ThemePicker value={s.theme} onChange={(theme) => s.set({ theme })} />
      <BackPicker value={s.back} onChange={(back) => s.set({ back })} />
    </Sheet>
  );
}

export function HowTo() {
  const { t, n } = useT();
  const rule = (h: Key, text: Key, extra?: React.ReactNode) => (
    <section className="rule">
      <h3>{t(h)}</h3>
      <p>{t(text)}</p>
      {extra}
    </section>
  );
  const example: Card[] = ['H10', 'H13', 'S2', 'H4'];
  return (
    <Sheet title={t('howToPlay')} back onClose={toMenu}>
      <div className="rules">
        {rule('h_goal', 'h_goal_t')}
        {rule('h_hakem', 'h_hakem_t')}
        {rule('h_play', 'h_play_t')}
        {rule('h_win', 'h_win_t', <>
          <div className="rule-cards" dir="ltr">{example.map((c) => <CardImg key={c} card={c} className={c === 'S2' ? 'win' : ''} />)}</div>
          <p className="note">{t('h_example')}</p>
        </>)}
        <section className="rule">
          <h3>{t('h_score')}</h3>
          <table className="points"><tbody>
            {([['h_score_1', 1], ['h_score_2', 2], ['h_score_3', 3]] as const).map(([k, p]) => <tr key={k}><td>{t(k)}</td><td>{n(p)}</td></tr>)}
          </tbody></table>
        </section>
        {rule('h_rotate', 'h_rotate_t')}
        {rule('h_controls', 'h_controls_t')}
      </div>
    </Sheet>
  );
}

function Count({ to, text }: { to: number; text?: (n: number) => string }) {
  const { n } = useT();
  const ref = useRef<HTMLElement>(null);
  const show = text ?? ((x: number) => n(Math.round(x)));
  const fn = useRef(show);
  fn.current = show;
  useEffect(() => {
    if (!ref.current) return;
    if (systemReducedMotion()) {
      ref.current.textContent = fn.current(to);
      return;
    }
    const c = animate(0, to, { duration: 0.8, ease: 'easeOut', onUpdate: (v) => ref.current && (ref.current.textContent = fn.current(v)) });
    return () => c.stop();
  }, [to, n]);
  return <b ref={ref} className="num">{show(to)}</b>;
}

/** Eight-pointed achievement seal with a suit or symbol inside. */
export function Badge({ id }: { id: AchievementId }) {
  const glyph: Record<AchievementId, string> = { first: '♠', commander: '♛', untouchable: '7', kingslayer: '♚', fire: '5', master: '100', partners: '♥', comeback: '↻' };
  return (
    <svg className="badge" viewBox="0 0 60 60" aria-hidden>
      <g fill="#17303a"><rect x="10" y="10" width="40" height="40" /><rect x="10" y="10" width="40" height="40" transform="rotate(45 30 30)" /></g>
      <g fill="#f2bd45"><rect x="13" y="13" width="34" height="34" /><rect x="13" y="13" width="34" height="34" transform="rotate(45 30 30)" /></g>
      <circle cx="30" cy="30" r="15.5" fill="#c22a2a" stroke="#17303a" strokeWidth="2.4" />
      <text x="30" y="30.8" fill="#fff9ea" fontSize={glyph[id].length > 2 ? 12 : 18} fontWeight="800" textAnchor="middle" dominantBaseline="central" fontFamily="Manrope Variable, sans-serif">{glyph[id]}</text>
    </svg>
  );
}

export function Statistics() {
  const { t, n, lang } = useT();
  const { stats: s, reset } = useStats();
  const [asking, setAsking] = useState(false);
  const p = progress(s);
  const calls = Math.max(1, ...Object.values(s.trumps));
  const favourite = SUITS.reduce((a, b) => (s.trumps[b] > s.trumps[a] ? b : a));
  const rivals = Object.entries(s.rivals).sort((a, b) => Object.values(b[1]).reduce((x, y) => x + y) - Object.values(a[1]).reduce((x, y) => x + y)).slice(0, 8);
  const fig = (k: Key, v: number) => <div className="figure" key={k}><Count to={v} /><span>{t(k)}</span></div>;
  return (
    <Sheet title={t('statistics')} size="wide" back onClose={toMenu} foot={s.matches + s.hands > 0 ? <Btn kind="danger" size="small" onClick={() => setAsking(true)}>{t('resetStats')}</Btn> : undefined}>
      {s.matches + s.hands === 0 && <p className="note">{t('noStats')}</p>}
      <div className="two">
        <div>
          <div className="figure"><Count to={s.matches ? (s.wins / s.matches) * 100 : 0} text={(x) => `${n(Math.round(x))}${lang === 'fa' ? '٪' : '%'}`} /><span>{t('winRate')}</span></div>
          {s.matches > 0 && (
            <div className="ratebar" aria-hidden>
              <i style={{ flex: s.wins }} />
              <i style={{ flex: s.losses }} />
            </div>
          )}
          <p className="note" style={{ marginTop: '.35rem' }}>{t('winLoss', { w: s.wins, l: s.losses })}</p>
        </div>
        <div>
          <p className="label" style={{ marginBottom: '.5rem' }}>{t('trumpCalls')}</p>
          <div className="trumpbars">
            {SUITS.map((x) => <div key={x}><span><SuitIcon suit={x} />{t(x)}</span><i style={{ width: `${(s.trumps[x] / calls) * 100}%` }} /><span className="num">{n(s.trumps[x])}</span></div>)}
          </div>
        </div>
      </div>
      <div className="figures">
        {fig('matchesPlayed', s.matches)}{fig('soloMatches', s.solo)}{fig('onlineMatches', s.online)}{fig('handsPlayed', s.hands)}{fig('tricksWon', s.tricks)}{fig('timesHakem', s.hakemTimes)}
        {fig('kots', s.kots)}{fig('hakemKotis', s.hakemKotis)}{fig('currentStreak', s.streak)}{fig('bestStreak', s.bestStreak)}
        <div className="figure"><b>{s.trumps[favourite] ? t(favourite) : '–'}</b><span>{t('favTrump')}</span></div>
        <div className="figure"><b className="num" dir="ltr">{formatDuration(s.playMs, lang)}</b><span>{t('playTime')}</span></div>
      </div>
      <section>
        <h3 style={{ marginBottom: '.8rem' }}>{t('achievements')}</h3>
        <div className="achs">
          {ACHIEVEMENTS.map((a) => (
            <div key={a} className={`ach ${s.unlocked[a] ? 'got' : ''}`}>
              <Badge id={a} />
              <div>
                <h3>{t(`ach_${a}`)}</h3>
                <p>{t(`ach_${a}_d`)}</p>
                {!s.unlocked[a] && p[a][1] > 1 && <progress value={p[a][0]} max={p[a][1]} aria-label={`${p[a][0]} / ${p[a][1]}`} />}
              </div>
            </div>
          ))}
        </div>
      </section>
      {rivals.length > 0 && (
        <section>
          <h3 style={{ marginBottom: '.5rem' }}>{t('rivals')}</h3>
          <table className="rivals">
            <thead><tr><th>{t('nickname')}</th><th>{t('withYou')}</th><th>{t('againstYou')}</th></tr></thead>
            <tbody>{rivals.map(([name, r]) => <tr key={name}><td><bdi>{name}</bdi></td><td>{t('winLoss', { w: r.withW, l: r.withL })}</td><td>{t('winLoss', { w: r.vsW, l: r.vsL })}</td></tr>)}</tbody>
          </table>
        </section>
      )}
      {asking && <Ask danger text={t('resetAsk')} yes={t('reset')} no={t('cancel')} onNo={() => setAsking(false)} onYes={() => { reset(); setAsking(false); }} />}
    </Sheet>
  );
}

const TABS = [['general', Cog], ['graphics', Monitor], ['audio', Volume2], ['gameplay', Gamepad2], ['accessibility', Accessibility]] as const;

export function Settings({ onClose, dim }: { onClose: () => void; dim?: boolean }) {
  const { t } = useT();
  const s = useSettings();
  const { set } = s;
  const o = useOptions();
  const profile = useProfile();
  const mode = useGame((x) => x.mode);
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('general');
  const close = () => {
    if (mode === 'host' || mode === 'guest') room.syncProfile();
    onClose();
  };
  return (
    <Sheet title={t('settings')} size="wide" back={!dim} dim={dim} onClose={close}>
      <div className="settings">
        <nav role="tablist" aria-label={t('settings')}>
          {TABS.map(([id, Icon]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}><Icon />{t(id)}</button>)}
        </nav>
        <div className="settings-page" role="tabpanel">
          {tab === 'general' && <>
            <Choice<Lang> label={t('language')} value={s.lang} onChange={(lang) => set({ lang })} options={[{ value: 'en', label: 'English' }, { value: 'fa', label: 'فارسی' }]} />
            <NameField />
            <AvatarPicker value={profile.avatar} onChange={(a) => profile.set({ avatar: a })} />
            <ThemePicker value={s.theme} onChange={(theme) => { set({ theme }); useUi.getState().set({ roomTheme: null }); }} />
            <BackPicker value={s.back} onChange={(back) => set({ back })} />
            <Choice label={t('sorting')} value={s.sort} onChange={(sort) => set({ sort })} options={(['suit', 'trumpFirst', 'rank'] as const).map((v) => ({ value: v, label: t(`sort_${v}`) }))} />
          </>}
          {tab === 'graphics' && <>
            <Choice<Quality> label={t('quality')} value={s.quality} onChange={(quality) => { set({ quality }); useUi.getState().set({ flat: null }); }} options={(['auto', 'low', 'medium', 'high', 'ultra', 'flat'] as const).map((v) => ({ value: v, label: t(v) }))} />
            <Choice<AnimMode> label={t('animations')} value={s.anim} onChange={(anim) => set({ anim })} options={([['auto', 'auto'], ['full', 'full'], ['reduced', 'reduced'], ['instant', 'instantAnim']] as const).map(([v, k]) => ({ value: v, label: t(k) }))} />
            {systemReducedMotion() && <p className="note">{t('systemReduced')}</p>}
          </>}
          {tab === 'audio' && <>
            <Toggle label={t('muteAll')} value={s.muted} onChange={(muted) => set({ muted })} />
            <Toggle label={t('music')} value={s.musicOn} onChange={(musicOn) => set({ musicOn })} />
            {([['master', 'master'], ['music', 'musicVol'], ['sfx', 'sfxVol'], ['ambient', 'ambientVol'], ['notify', 'notifyVol']] as const).map(([k, l]) => <Slider key={k} label={t(l)} value={s[k]} onChange={(v) => set({ [k]: v })} />)}
          </>}
          {tab === 'gameplay' && <>
            {(mode === null || mode === 'solo') && <>
              <Choice label={t('difficulty')} value={s.difficulty} options={o.difficulty} onChange={(difficulty) => { set({ difficulty }); tuneSolo({ difficulty }); }} />
              <Choice label={t('aiSpeed')} value={s.pace} options={o.pace} onChange={(pace) => { set({ pace }); tuneSolo({ pace }); }} />
            </>}
            <Toggle label={t('confirmCard')} info={t('confirmCardInfo')} value={s.confirm} onChange={(confirm) => set({ confirm })} />
            <Toggle label={t('highlightLegal')} value={s.highlight} onChange={(highlight) => set({ highlight })} />
            <Toggle label={t('showHints')} value={s.hints} onChange={(hints) => set({ hints })} />
            <Toggle label={t('showHistory')} value={s.history} onChange={(history) => set({ history })} />
            <Toggle label={t('showReactions')} value={s.reactions} onChange={(reactions) => set({ reactions })} />
            <Toggle label={t('haptics')} value={s.haptics} onChange={(haptics) => set({ haptics })} />
          </>}
          {tab === 'accessibility' && <>
            <Toggle label={t('bigSymbols')} value={s.bigSymbols} onChange={(bigSymbols) => set({ bigSymbols })} />
            <Toggle label={t('highContrast')} value={s.highContrast} onChange={(highContrast) => set({ highContrast })} />
            <Toggle label={t('colorBlind')} info={t('colorBlindInfo')} value={s.colorBlind} onChange={(colorBlind) => set({ colorBlind })} />
            <Toggle label={t('speech')} info={t('speechInfo')} value={s.speech} onChange={(speech) => set({ speech })} />
            <Choice<AnimMode> label={t('animations')} value={s.anim} onChange={(anim) => set({ anim })} options={([['auto', 'auto'], ['full', 'full'], ['reduced', 'reduced'], ['instant', 'instantAnim']] as const).map(([v, k]) => ({ value: v, label: t(k) }))} />
          </>}
        </div>
      </div>
    </Sheet>
  );
}

export function InstallHelp({ onClose }: { onClose: () => void }) {
  const { t } = useT();
  return <Sheet title={t('installTitle')} size="narrow" dim onClose={onClose}><p>{t(isIos() ? 'installIos' : 'installOther')}</p></Sheet>;
}

