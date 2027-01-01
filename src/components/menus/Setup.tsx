import { Bot, User, UserPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DEFAULT_RULES, type Difficulty, type HouseRules, type Players, type Seat, type Target } from '@/game';
import { useT, type Key } from '@/i18n';
import { CODE_LENGTH, DEFAULT_CONFIG, codeFromText, isRoomCode, type HumanCount, type RoomConfig, type TurnSeconds } from '@/multiplayer/protocol';
import { createRoom, leave, loadSolo, openRoom, sitDown, startSolo } from '@/session/controller';
import type { Pace } from '@/session/timing';
import { useGame } from '@/stores/gameStore';
import { useProfile } from '@/stores/profileStore';
import { useSettings } from '@/stores/settingsStore';
import { useUi } from '@/stores/uiStore';
import { Avatar, AvatarPicker, Btn, Choice, Sheet, ThemePicker, Toggle, type Option } from '../ui';

const toMenu = () => useUi.getState().go('menu');

export function useOptions() {
  const { t } = useT();
  return {
    difficulty: (['easy', 'medium', 'hard', 'expert'] as const).map((v) => ({ value: v, label: t(v) })),
    target: ([3, 5, 7] as const).map((v) => ({ value: v, label: t(v === 3 ? 'quick' : v === 5 ? 'mediumLen' : 'classic'), info: t('firstTo', { n: v }) })),
    pace: (['relaxed', 'normal', 'fast', 'instant'] as const).map((v) => ({ value: v, label: t(v) })),
    timer: ([0, 15, 30, 45, 60] as const).map((v) => ({ value: v, label: v ? t('seconds', { n: v }) : t('unlimited') })),
  } satisfies { difficulty: Option<Difficulty>[]; target: Option<Target>[]; pace: Option<Pace>[]; timer: Option<TurnSeconds>[] };
}

const sameAsUsual = (r: HouseRules) => (Object.keys(DEFAULT_RULES) as (keyof HouseRules)[]).every((k) => r[k] === DEFAULT_RULES[k]);

/** Folded away, because most tables play the usual way. */
export function HouseRulesPicker({ value, onChange }: { value: HouseRules; onChange: (r: HouseRules) => void }) {
  const { t } = useT();
  const set = (p: Partial<HouseRules>) => onChange({ ...value, ...p });
  return (
    <details className="house">
      <summary><span>{t('houseRules')}</span><small>{t(sameAsUsual(value) ? 'rulesOfficial' : 'rulesOwn')}</small></summary>
      <div>
        <Choice label={t('r_first')} value={value.firstHakem} onChange={(firstHakem) => set({ firstHakem })} options={(['ace', 'high', 'lot'] as const).map((v) => ({ value: v, label: t(`r_${v}`) }))} />
        <Choice label={t('r_koti')} value={value.hakemKoti} onChange={(hakemKoti) => set({ hakemKoti })} options={([3, 2] as const).map((v) => ({ value: v, label: t(`r_koti${v}`) }))} />
        <Choice label={t('r_crown')} value={value.crown} onChange={(crown) => set({ crown })} options={(['keep', 'rotate'] as const).map((v) => ({ value: v, label: t(`r_${v}`) }))} />
      </div>
    </details>
  );
}

const SOLO_SEATS = { 4: ['me', 'ai', 'ai', 'ai'], 3: ['me', 'ai', null, 'ai'], 2: ['me', null, 'ai', null] } satisfies Record<Players, (Kind | null)[]>;

export function SoloSetup() {
  const { t } = useT();
  const o = useOptions();
  const s = useSettings();
  const [saved] = useState(() => !!loadSolo());
  return (
    <Sheet title={t('soloTitle')} back onClose={toMenu} foot={<Btn kind="primary" onClick={() => startSolo({ difficulty: s.difficulty, target: s.target, pace: s.pace, players: s.players, rules: s.rules })}>{t('startGame')}</Btn>}>
      <div>
        <Choice label={t('tablePlayers')} className="table-pick" value={s.players} onChange={(players) => s.set({ players })}
          options={([4, 3, 2] as const).map((n) => ({ value: n, label: <><SeatMap seats={SOLO_SEATS[n]} />{t(`table${n}`)}</> }))} />
        <p className="note" style={{ marginTop: '.6rem' }}>{t(`table${s.players}Info`)}</p>
      </div>
      <div>
        <Choice label={t('difficulty')} value={s.difficulty} options={o.difficulty} onChange={(difficulty) => s.set({ difficulty })} />
        <p className="note" style={{ marginTop: '.6rem' }}>{t(`${s.difficulty}Info`)}</p>
      </div>
      <Choice label={t('matchLength')} value={s.target} options={o.target} onChange={(target) => s.set({ target })} />
      <Choice label={t('aiSpeed')} value={s.pace} options={o.pace} onChange={(pace) => s.set({ pace })} />
      <HouseRulesPicker value={s.rules} onChange={(rules) => s.set({ rules })} />
      {saved && <p className="note">{t('newGameReplaces')}</p>}
    </Sheet>
  );
}

type Kind = 'me' | 'friend' | 'ai';
/** Small plan of the table, with `null` where nobody sits. Sides differ by colour and by shape. */
function SeatMap({ seats }: { seats: readonly (Kind | null)[] }) {
  const three = seats.filter(Boolean).length === 3;
  const two = seats.filter(Boolean).length === 2;
  return (
    <span className="seatmap" aria-hidden>
      {(['bottom', 'right', 'top', 'left'] as const).map((p, i) => seats[i] && (
        <i key={p} className={`${p} t${three ? [0, 1, 1, 2][i] : two ? i / 2 : i % 2} ${seats[i] === 'friend' ? 'open' : ''}`}>{seats[i] === 'ai' ? <Bot /> : seats[i] === 'me' ? <User /> : <UserPlus />}</i>
      ))}
    </span>
  );
}

/** Two or three people: classic Hokm with computers in the free seats, or the game made for their number. */
export function GameKind({ humans, small, onChange }: { humans: HumanCount; small: boolean; onChange: (small: boolean) => void }) {
  const { t } = useT();
  return (
    <div>
      <Choice label={t('gameKind')} value={small ? 'small' : 'four'} onChange={(v) => onChange(v === 'small')} options={[{ value: 'four', label: t('withAi') }, { value: 'small', label: t(humans === 2 ? 'onlyTwo' : 'onlyThree') }]} />
      <p className="note" style={{ marginTop: '.6rem' }}>{t(small ? `table${humans}Info` : 'table4Info')}</p>
    </div>
  );
}

export function CreateRoom() {
  const { t } = useT();
  const o = useOptions();
  const { theme, difficulty, target, rules, set } = useSettings();
  const [cfg, setCfg] = useState<RoomConfig>({ ...DEFAULT_CONFIG, theme, difficulty, target, rules });
  // Two or three friends can fill a table of four with computers, or play the smaller game.
  const [small, setSmall] = useState(false);
  const [together, setTogether] = useState(true);
  const [aiSeat, setAiSeat] = useState<Seat>(1);
  // Friends see who invites them, so a host without a name is asked for one here.
  const [unnamed] = useState(() => !useProfile.getState().name.trim());
  const hosting = useGame((s) => s.hosting);
  const error = useGame((s) => s.hostError);
  const up = (p: Partial<RoomConfig>) => setCfg((c) => ({ ...c, ...p }));
  const layout = (n: HumanCount): (Kind | null)[] =>
    small && n === 2 ? ['me', null, 'friend', null] : small && n === 3 ? ['me', 'friend', null, 'friend'] : n === 4 ? ['me', 'friend', 'friend', 'friend'] : n === 3 ? ['me', aiSeat === 1 ? 'ai' : 'friend', aiSeat === 2 ? 'ai' : 'friend', aiSeat === 3 ? 'ai' : 'friend'] : together ? ['me', 'ai', 'friend', 'ai'] : ['me', 'friend', 'ai', 'ai'];
  const busy = hosting === 'opening';

  return (
    <Sheet title={t('createTitle')} back onClose={busy ? leave : toMenu} foot={busy ? <span className="loading" role="status">{t('makingRoom')}</span> : <Btn kind="primary" onClick={() => void createRoom({ ...cfg, players: small ? cfg.humans : 4 }, { together, aiSeatFor3: aiSeat })}>{t('makeRoom')}</Btn>}>
      {error && (
        <div role="alert">
          <p className="error">{t(`e_${error}` as Key)}</p>
          <p className="note">{t(`e_${error}_d` as Key)}</p>
        </div>
      )}
      {unnamed && <NameField />}
      <Choice label={t('howMany')} className="table-pick" value={cfg.humans} onChange={(humans) => up({ humans })}
        options={([2, 3, 4] as const).map((n) => ({ value: n, label: <><SeatMap seats={layout(n)} />{t(`players${n}`)}</>, info: t(small && n === 2 ? 'onlyTwo' : small && n === 3 ? 'onlyThree' : `players${n}Info`) }))} />
      {cfg.humans < 4 && <GameKind humans={cfg.humans} small={small} onChange={setSmall} />}
      {cfg.humans === 2 && !small && (
        <Choice label={t('teams')} value={together ? 'a' : 'b'} onChange={(v) => setTogether(v === 'a')} options={[{ value: 'a', label: t('together') }, { value: 'b', label: t('against') }]} />
      )}
      {cfg.humans === 3 && !small && (
        <Choice label={t('whoGetsAi')} value={aiSeat === 2 ? 'me' : 'friend'} onChange={(v) => setAiSeat(v === 'me' ? 2 : 1)} options={[{ value: 'friend', label: t('aiWithFriend') }, { value: 'me', label: t('aiWithYou') }]} />
      )}
      {cfg.humans < 4 && !small && <Choice label={t('difficulty')} value={cfg.difficulty} options={o.difficulty} onChange={(v) => up({ difficulty: v })} />}
      <Choice label={t('matchLength')} value={cfg.target} options={o.target} onChange={(v) => up({ target: v })} />
      <Choice label={t('turnTimer')} value={cfg.turnSeconds} options={o.timer} onChange={(turnSeconds) => up({ turnSeconds })} />
      <Choice label={t('aiSpeed')} value={cfg.pace} options={o.pace.slice(0, 3)} onChange={(pace) => up({ pace })} />
      <HouseRulesPicker value={cfg.rules} onChange={(v) => { up({ rules: v }); set({ rules: v }); }} />
      <ThemePicker value={cfg.theme} onChange={(v) => { up({ theme: v }); set({ theme: v }); }} />
      <Toggle label={t('allowReactions')} value={cfg.reactions} onChange={(reactions) => up({ reactions })} />
      <p className="note">{t('hostNote')}</p>
    </Sheet>
  );
}

export function JoinRoom() {
  const { t } = useT();
  const code = useUi((s) => s.code);
  const net = useGame((s) => s.net);
  const [text, setText] = useState(code);
  const [bad, setBad] = useState(false);
  const { name, avatar, set } = useProfile();
  const [needName, setNeedName] = useState(false);
  const [sitting, setSitting] = useState(false);
  const online = useUi((s) => s.online);

  // An invitation link goes straight to the room, no code to type.
  useEffect(() => {
    if (code && isRoomCode(code) && !useGame.getState().net) openRoom(code);
  }, [code]);

  const connect = () => {
    const c = codeFromText(text);
    if (!isRoomCode(c)) return setBad(true);
    useUi.getState().set({ code: c });
    openRoom(c);
  };
  const retry = () => {
    setSitting(false);
    openRoom(useUi.getState().code);
  };
  const sit = () => {
    if (!name.trim()) return setNeedName(true);
    setSitting(true);
    sitDown();
  };

  if (net?.step === 'failed') {
    return (
      <Sheet title={t(`e_${net.reason}` as Key)} size="narrow" back onClose={leave}
        foot={<><Btn onClick={leave}>{t('returnHome')}</Btn>{net.reason !== 'removed' && net.reason !== 'hostLeft' && <Btn kind="primary" onClick={retry}>{t('tryAgain')}</Btn>}</>}>
        <p role="alert">{t(`e_${net.reason}_d` as Key)}</p>
        {!online && <p className="note">{t('offlineSolo')}</p>}
      </Sheet>
    );
  }
  if (net?.step === 'greeting') {
    const i = net.info;
    return (
      <Sheet title={t('joinTitle')} size="narrow" back onClose={leave} foot={<Btn kind="primary" onClick={sit} disabled={sitting}>{t('sitDown')}</Btn>}>
        <div className="invited">
          <Avatar id={i.hostAvatar} size={60} />
          <div>
            <b>{t('invitedBy', { name: i.hostName })}</b>
            <span className="note">{t('roomLine', { n: i.connected, max: i.humans, target: i.target })}</span>
          </div>
        </div>
        <NameField error={needName} />
        <AvatarPicker value={avatar} onChange={(a) => set({ avatar: a })} />
      </Sheet>
    );
  }
  if (net) {
    return (
      <Sheet title={t(net.step === 'waiting' ? 'waitTitle' : 'joinTitle')} size="narrow" back onClose={leave} {...(net.step === 'waiting' ? { foot: <Btn onClick={leave}>{t('returnHome')}</Btn> } : {})}>
        <p className="loading" role="status">{t(net.step === 'waiting' ? 'waitLine' : 'connecting', { code: useUi.getState().code })}</p>
        {net.step === 'waiting' && <p className="note">{t('waitHelp')}</p>}
      </Sheet>
    );
  }
  return (
    <Sheet title={t('joinTitle')} size="narrow" back onClose={toMenu} foot={<Btn kind="primary" onClick={connect}>{t('join')}</Btn>}>
      <label className="field">
        <span className="label">{t('roomCode')}</span>
        <input className="text code-input" value={text} autoFocus autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} inputMode="text" aria-invalid={bad}
          onChange={(e) => { setBad(false); setText(codeFromText(e.target.value).slice(0, CODE_LENGTH)); }} onKeyDown={(e) => e.key === 'Enter' && connect()} />
      </label>
      {bad ? <p className="error" role="alert">{t('badCode')}</p> : <p className="note">{t('codeHint')}</p>}
      {!online && <p className="note">{t('offlineSolo')}</p>}
    </Sheet>
  );
}

export function NameField({ error = false, onDone }: { error?: boolean; onDone?: () => void }) {
  const { t } = useT();
  const { name, set } = useProfile();
  return (
    <label className="field">
      <span className="label">{t('nickname')}</span>
      <input className="text" value={name} dir="auto" maxLength={16} placeholder={t('nicknamePlaceholder')} aria-invalid={error} autoComplete="nickname" onChange={(e) => set({ name: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && onDone?.()} />
      {error && !name.trim() && <span className="error" role="alert">{t('nameNeeded')}</span>}
    </label>
  );
}
