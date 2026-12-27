import { rankOf, suitOf, type Card } from '@/game';
import type { SeatInfo } from '@/session/players';
import { useSettings, type Lang } from '@/stores/settingsStore';
import { en, type Dict, type Key } from './en';
import { fa } from './fa';

export type { Key } from './en';
export const DICTS: Record<Lang, Dict> = { en, fa };
export type Params = Record<string, string | number>;

export function formatNumber(n: number | string, lang: Lang): string {
  return lang === 'fa' ? String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]!) : String(n);
}

/** First-strong isolation keeps Latin names intact inside Persian sentences and vice versa. */
const isolate = (s: string) => `\u2068${s}\u2069`;

export function translate(lang: Lang, key: Key, params?: Params): string {
  const text = DICTS[lang][key];
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = params[k];
    if (v === undefined) return '';
    return typeof v === 'number' ? formatNumber(v, lang) : isolate(v);
  });
}

export const rankLabel = (lang: Lang, card: Card): string => {
  const r = rankOf(card);
  return r >= 11 ? DICTS[lang][`r${r}` as Key] : formatNumber(r, lang);
};

export const cardLabel = (lang: Lang, card: Card): string =>
  DICTS[lang].cardName.replace('{rank}', rankLabel(lang, card)).replace('{suit}', DICTS[lang][suitOf(card)]);

export function formatDuration(ms: number, lang: Lang): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const text = h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
  return formatNumber(text, lang);
}

export const seatName = (s: SeatInfo | undefined, lang: Lang): string => (!s ? '' : lang === 'fa' && s.nameFa ? s.nameFa : s.name);

export function useT() {
  const lang = useSettings((s) => s.lang);
  return {
    lang,
    rtl: lang === 'fa',
    t: (key: Key, params?: Params) => translate(lang, key, params),
    n: (x: number | string) => formatNumber(x, lang),
    card: (c: Card) => cardLabel(lang, c),
    seat: (s: SeatInfo | undefined) => seatName(s, lang),
  };
}

/** For code outside React. */
export const tNow = (key: Key, params?: Params) => translate(useSettings.getState().lang, key, params);
