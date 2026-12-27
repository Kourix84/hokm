import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, X } from 'lucide-react';
import { useEffect, useId, useRef, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from 'react';
import { avatarUrl } from '@/art/avatars';
import { backUrl, faceUrl, suitColor, type FaceStyle } from '@/art/cardPainter';
import { suitSvgPath } from '@/art/suits';
import { sound } from '@/audio/engine';
import type { Card, Suit } from '@/game';
import { useT, type Key } from '@/i18n';
import { AVATAR_IDS, type AvatarId } from '@/session/players';
import { BACK_IDS, THEME_IDS, useSettings, type BackId, type ThemeId } from '@/stores/settingsStore';
import { useUi } from '@/stores/uiStore';
import { THEMES } from '@/three/theme';

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'primary' | 'danger'; size?: 'small'; wide?: boolean };
export function Btn({ kind, size, wide, className = '', onClick, ...rest }: BtnProps) {
  return (
    <button
      type="button"
      className={`btn ${kind ?? ''} ${size ?? ''} ${wide ? 'wide' : ''} ${className}`}
      onClick={(e) => {
        sound('tap');
        onClick?.(e);
      }}
      {...rest}
    />
  );
}

export function IconBtn({ label, className = '', onClick, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      className={`icon ${className}`}
      aria-label={label}
      title={label}
      onClick={(e) => {
        sound('tap');
        onClick?.(e);
      }}
      {...rest}
    />
  );
}

/** Panel over the table with a title, scrolling body and optional footer. Traps focus and closes on Escape. */
export function Sheet({ title, onClose, back, children, foot, size = '', dim = false }: {
  title: string; onClose?: () => void; back?: boolean; children: ReactNode; foot?: ReactNode; size?: '' | 'narrow' | 'wide'; dim?: boolean;
}) {
  const { t } = useT();
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const el = ref.current;
    const before = document.activeElement as HTMLElement | null;
    el?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && close.current) {
        e.stopPropagation();
        close.current();
      }
      if (e.key !== 'Tab' || !el) return;
      const items = [...el.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),a[href]')].filter((x) => x.tabIndex >= 0);
      const first = items[0];
      const last = items.at(-1);
      if (!first || !last) return;
      if (e.shiftKey && (document.activeElement === first || document.activeElement === el)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    el?.addEventListener('keydown', onKey);
    return () => {
      el?.removeEventListener('keydown', onKey);
      before?.focus?.({ preventScroll: true });
    };
  }, []);
  return (
    <motion.div className={`sheet-wrap ${dim ? 'dim' : ''}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }} onPointerDown={(e) => dim && e.target === e.currentTarget && onClose?.()}>
      <motion.div ref={ref} tabIndex={-1} role="dialog" aria-modal={dim} aria-labelledby={id} className={`panel sheet ${size}`} style={{ outline: 'none' }} initial={{ y: 26, scale: 0.92, rotate: -1.2 }} animate={{ y: 0, scale: 1, rotate: 0 }} exit={{ y: 14, scale: 0.97 }} transition={{ type: 'spring', stiffness: 460, damping: 21 }}>
        <div className="sheet-head">
          {back && onClose && (
            <IconBtn label={t('back')} className="plain" onClick={onClose}>
              <ArrowLeft className="flip" />
            </IconBtn>
          )}
          <h2 id={id}>{title}</h2>
          {!back && onClose && (
            <IconBtn label={t('close')} className="plain" onClick={onClose}>
              <X />
            </IconBtn>
          )}
        </div>
        <div className="sheet-body">{children}</div>
        {foot && <div className="sheet-foot">{foot}</div>}
      </motion.div>
    </motion.div>
  );
}

export function Ask({ text, more, yes, no, danger, onYes, onNo }: { text: string; more?: string; yes: string; no: string; danger?: boolean; onYes: () => void; onNo: () => void }) {
  return (
    <Sheet title={text} size="narrow" dim onClose={onNo} foot={<><Btn onClick={onNo}>{no}</Btn><Btn kind={danger ? 'danger' : 'primary'} onClick={onYes}>{yes}</Btn></>}>
      {more ? <p>{more}</p> : <span />}
    </Sheet>
  );
}

export interface Option<T> {
  value: T;
  label: ReactNode;
  info?: string;
  disabled?: boolean;
}
export function Choice<T extends string | number>({ label, value, options, onChange, className = 'choices' }: { label: string; value: T; options: readonly Option<T>[]; onChange: (v: T) => void; className?: string }) {
  const name = useId();
  return (
    <fieldset className="field">
      <legend>{label}</legend>
      <div className={className}>
        {options.map((o) => (
          <label key={String(o.value)} className="choice">
            <input type="radio" name={name} checked={o.value === value} disabled={o.disabled} onChange={() => { sound('tap'); onChange(o.value); }} />
            <span>
              {o.label}
              {o.info && <small>{o.info}</small>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Toggle({ label, info, value, onChange }: { label: string; info?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="toggle">
      <span>
        <span className="label">{label}</span>
        {info && <small>{info}</small>}
      </span>
      <input type="checkbox" role="switch" checked={value} onChange={(e) => { sound('tap'); onChange(e.target.checked); }} />
      <span className="switch" aria-hidden />
    </label>
  );
}

export function Slider({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const { n } = useT();
  const id = useId();
  return (
    <div className="slider">
      <label htmlFor={id} className="label">{label}</label>
      <span className="num">{n(Math.round(value * 100))}</span>
      <input id={id} type="range" min={0} max={100} step={5} style={{ '--v': `${Math.round(value * 100)}%` } as CSSProperties} value={Math.round(value * 100)} onChange={(e) => onChange(Number(e.target.value) / 100)} onPointerUp={() => sound('land')} />
    </div>
  );
}

export const Avatar = ({ id, size = 48 }: { id: AvatarId; size?: number }) => <img className="avatar" src={avatarUrl(id)} width={size} height={size} alt="" draggable={false} />;

/** Arrow keys move through a radiogroup made of pictures. */
function PickGroup<T extends string>({ label, items, value, onChange, className, name, children }: { label: string; items: readonly T[]; value: T; onChange: (v: T) => void; className: string; name: (v: T) => string; children: (v: T) => ReactNode }) {
  const id = useId();
  return (
    <div className="field">
      <span className="label" id={id}>{label}</span>
      <div
        role="radiogroup"
        aria-labelledby={id}
        className={className}
        onKeyDown={(e) => {
          const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
          if (!step) return;
          e.preventDefault();
          const next = (items.indexOf(value) + step + items.length) % items.length;
          onChange(items[next]!);
          (e.currentTarget.children[next] as HTMLElement).focus();
        }}
      >
        {items.map((v) => (
          <button key={v} type="button" role="radio" aria-checked={v === value} aria-label={name(v)} title={name(v)} tabIndex={v === value ? 0 : -1} onClick={() => { sound('select'); onChange(v); }}>
            {children(v)}
          </button>
        ))}
      </div>
    </div>
  );
}

export function AvatarPicker({ value, onChange }: { value: AvatarId; onChange: (v: AvatarId) => void }) {
  const { t } = useT();
  return <PickGroup label={t('avatar')} className="pick" items={AVATAR_IDS} value={value} onChange={onChange} name={(v) => t(`a_${v}`)}>{(v) => <Avatar id={v} />}</PickGroup>;
}

export function BackPicker({ value, onChange }: { value: BackId; onChange: (v: BackId) => void }) {
  const { t } = useT();
  return (
    <PickGroup label={t('cardBack')} className="backs" items={BACK_IDS} value={value} onChange={onChange} name={(v) => t(`back_${v}`)}>
      {(v) => (<><img src={backUrl(v)} alt="" draggable={false} />{t(`back_${v}`)}</>)}
    </PickGroup>
  );
}

export function ThemePicker({ value, onChange }: { value: ThemeId; onChange: (v: ThemeId) => void }) {
  const { t } = useT();
  return (
    <PickGroup label={t('tableTheme')} className="themes" items={THEME_IDS} value={value} onChange={onChange} name={(v) => t(v)}>
      {(v) => (<><span className="swatch" style={{ background: THEMES[v].felt, borderColor: THEMES[v].wood[0], color: THEMES[v].line }} />{t(v)}</>)}
    </PickGroup>
  );
}

export const useFaceStyle = (): FaceStyle => {
  const big = useSettings((s) => s.bigSymbols);
  const fourColour = useSettings((s) => s.colorBlind);
  const contrast = useSettings((s) => s.highContrast);
  return { big, fourColour, contrast };
};
export function CardImg({ card, className }: { card: Card; className?: string }) {
  const style = useFaceStyle();
  const { card: name } = useT();
  return <img className={className} src={faceUrl(card, style)} alt={name(card)} draggable={false} />;
}
export function SuitIcon({ suit }: { suit: Suit }) {
  const four = useSettings((s) => s.colorBlind);
  return (
    <svg viewBox="-1.05 -1.05 2.1 2.1" aria-hidden width="16" height="16">
      <path d={suitSvgPath(suit)} fill={suitColor(suit, four)} />
    </svg>
  );
}

export function Toasts() {
  const { t } = useT();
  const toasts = useUi((s) => s.toasts);
  return (
    <div className="toasts" role="status" aria-live="polite">
      <AnimatePresence>
        {toasts.map((x) => (
          <motion.div key={x.id} layout className={`toast ${x.tone}`} initial={{ opacity: 0, y: -18, scale: 0.8 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -8 }} transition={{ type: 'spring', stiffness: 520, damping: 20 }}>
            {t(x.key as Key, x.params)}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    useUi.getState().toast('copied', undefined, 'gold');
  } catch {
    useUi.getState().toast('copyFailed', undefined, 'warn');
  }
}
