import { motion } from 'motion/react';
import { BarChart3, BookOpen, CalendarDays, DoorOpen, Download, Maximize, Music, Palette, Play, RotateCcw, Settings as Cog, Users, Volume2, VolumeX } from 'lucide-react';
import { useMemo } from 'react';
import { sound } from '@/audio/engine';
import { useT } from '@/i18n';
import { loadRoom, loadSolo, reopenRoom, resumeSolo } from '@/session/controller';
import { loadDaily } from '@/session/daily';
import { useProfile } from '@/stores/profileStore';
import { useSettings } from '@/stores/settingsStore';
import { titleOf, useStats } from '@/stores/statisticsStore';
import { useUi, type Screen } from '@/stores/uiStore';
import { Avatar, Btn, IconBtn } from '../ui';
import { askInstall, isInstalled, toggleFullscreen, usePwa } from './pwa';

const LINKS = [
  ['howto', 'howToPlay', BookOpen],
  ['stats', 'statistics', BarChart3],
  ['customize', 'customize', Palette],
  ['settings', 'settings', Cog],
] as const;

export function MainMenu() {
  const { t, n, lang } = useT();
  const go = useUi((s) => s.go);
  const introDone = useUi((s) => s.introDone);
  const loaded = useUi((s) => s.loaded);
  const update = usePwa((s) => s.update);
  const saved = useMemo(loadSolo, []);
  const ours = useMemo(loadRoom, []);
  const today = useMemo(() => loadDaily(), []);
  const open = (s: Screen) => {
    sound('navigate');
    go(s);
  };
  const item = (i: number) => ({ initial: { opacity: 0, y: 12 }, animate: loaded ? { opacity: 1, y: 0 } : { opacity: 0, y: 12 }, transition: { delay: introDone ? 0 : 0.25 + i * 0.07, duration: 0.35 } });

  return (
    <div className="menu">
      <main className="menu-main">
        <motion.h1 className="brand" {...item(0)} style={{ margin: 0 }}>
          <span className="mark" lang="fa">حکم دورهمی</span>
          <span className="latin" lang="en">Hokm Dorehami</span>
        </motion.h1>
        <motion.div className="menu-play" {...item(1)}>
          {ours && (
            <Btn className="resume" onClick={reopenRoom}>
              <span><RotateCcw />{t('backToRoom')}</span>
              <small className="num">{ours.code}</small>
            </Btn>
          )}
          {saved && (
            <Btn className="resume" onClick={() => resumeSolo()}>
              <span>{t('resumeGame')}</span>
              <small>{saved.state.players === 3
                ? `${t('hand', { n: Math.max(1, saved.state.handNo) })}${lang === 'fa' ? '،' : ','} ${saved.state.score.map((x) => n(x)).join(lang === 'fa' ? '، ' : ', ')}`
                : t('resumeDetail', { hand: Math.max(1, saved.state.handNo), us: saved.state.score[0], them: saved.state.score[1] })}</small>
            </Btn>
          )}
          <Btn kind="primary" onClick={() => open('solo')}><Play />{t('playSolo')}</Btn>
          <Btn onClick={() => open('create')}><Users />{t('createRoom')}</Btn>
          <Btn onClick={() => open('join')}><DoorOpen className="flip" />{t('joinRoom')}</Btn>
          <Btn className="today" onClick={() => open('daily')}>
            <span><CalendarDays />{t('dailyHand')}</span>
            <small>{today.result ? t('dailyDone', { n: today.no, x: today.result.ours, y: today.result.theirs }) : t(today.run ? 'dailyGoOn' : 'dailyNew', { n: today.no })}</small>
          </Btn>
        </motion.div>
        <motion.ul className="menu-list" {...item(2)}>
          {LINKS.map(([screen, key, Icon]) => (
            <li key={screen}>
              <button type="button" onClick={() => open(screen)}><Icon />{t(key)}</button>
            </li>
          ))}
        </motion.ul>
        {update && (
          <Btn size="small" onClick={update}>{t('updateReady')} {t('updateNow')}</Btn>
        )}
      </main>
      <TopBar />
      {loaded && !introDone && (
        <button type="button" className="btn small skip-intro" onClick={() => useUi.getState().set({ introDone: true })}>{t('skipIntro')}</button>
      )}
    </div>
  );
}

export function LangSwitch() {
  const { t, lang } = useT();
  return (
    <button type="button" className="lang" lang={lang === 'fa' ? 'en' : 'fa'} aria-label={`${t('language')}: ${t('switchLanguage')}`} onClick={() => { sound('tap'); useSettings.getState().set({ lang: lang === 'fa' ? 'en' : 'fa' }); }}>
      {t('switchLanguage')}
    </button>
  );
}

function TopBar() {
  const { t } = useT();
  const { name, avatar } = useProfile();
  const { muted, musicOn, set } = useSettings();
  const title = titleOf(useStats((s) => s.stats));
  usePwa((s) => s.prompt);
  return (
    <div className="menu-top">
      <button type="button" className="whoami" aria-label={t('editProfile')} onClick={() => useUi.getState().go('customize')}>
        <Avatar id={avatar} size={40} />
        <span>
          <b>{name || t('defaultName')}</b>
          {title && <motion.small initial={{ opacity: 0 }} animate={{ opacity: 1 }}>{t(`ach_${title}`)}</motion.small>}
        </span>
      </button>
      {!isInstalled() && <IconBtn className="extra" label={t('install')} onClick={() => void askInstall()}><Download /></IconBtn>}
      {document.fullscreenEnabled && (
        <IconBtn className="extra" label={t('fullscreen')} onClick={toggleFullscreen}><Maximize /></IconBtn>
      )}
      <IconBtn className="extra" label={t(musicOn ? 'musicOff' : 'musicOn')} aria-pressed={musicOn} style={musicOn ? undefined : { opacity: 0.5 }} onClick={() => set({ musicOn: !musicOn })}><Music /></IconBtn>
      <IconBtn label={t(muted ? 'unmute' : 'mute')} aria-pressed={!muted} onClick={() => set({ muted: !muted })}>{muted ? <VolumeX /> : <Volume2 />}</IconBtn>
      <LangSwitch />
    </div>
  );
}
