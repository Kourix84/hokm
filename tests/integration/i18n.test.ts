import { describe, expect, it } from 'vitest';
import { cardLabel, formatDuration, formatNumber, translate } from '@/i18n';
import { en } from '@/i18n/en';
import { fa } from '@/i18n/fa';

const slots = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
/** The switch to the other language is written in that language on purpose. */
/** Keyboard keys, products and button captions that are Latin on the device itself. */
const NAMES = /Enter|Escape|Safari|Chrome|WebRTC|TURN|WebGL|Share|Add to Home Screen/g;
const LATIN_OK = new Set(['switchLanguage']);

describe('translations', () => {
  it('cover the same keys with the same placeholders', () => {
    expect(Object.keys(fa).sort()).toEqual(Object.keys(en).sort());
    for (const k of Object.keys(en) as (keyof typeof en)[]) {
      expect(fa[k].trim(), k).not.toBe('');
      expect(slots(fa[k]), k).toEqual(slots(en[k]));
    }
  });
  it('leave no English text in the Persian dictionary', () => {
    const left = (Object.keys(fa) as (keyof typeof fa)[]).filter((k) => !LATIN_OK.has(k) && /[A-Za-z]{3,}/.test(fa[k].replace(/\{\w+\}/g, '').replace(NAMES, '')));
    expect(left).toEqual([]);
  });
  it('format numbers, times and card names', () => {
    expect(formatNumber(1390, 'fa')).toBe('۱۳۹۰');
    expect(formatDuration(3_725_000, 'fa')).toBe('۱:۰۲:۰۵');
    expect(cardLabel('en', 'S14')).toBe('Ace of Spades');
    expect(cardLabel('fa', 'H10')).toMatch(/۱۰.*دل/);
  });
  it('isolates names so Latin and Persian do not reorder each other', () => {
    expect(translate('fa', 'invitedBy', { name: 'Ali' })).toContain('\u2068Ali\u2069');
  });
});
