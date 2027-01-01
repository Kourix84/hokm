import { DICTS, type Key } from '@/i18n';
import { useSettings } from '@/stores/settingsStore';
import { murmur } from './engine';

/**
 * The spoken lines. They are always said in Persian, whichever language the player reads.
 * A recording from src/voices wins, then the Persian voice of the device, then a hummed melody.
 */
const files = import.meta.glob<string>('../voices/*.{mp3,m4a,ogg,wav}', { eager: true, query: '?url', import: 'default' });
const takes = (id: string): string[] => Object.entries(files).filter(([path]) => new RegExp(`/${id}[.-]`).test(path)).map(([, url]) => url);

const persian = (): SpeechSynthesisVoice | undefined =>
  typeof speechSynthesis === 'undefined' ? undefined : speechSynthesis.getVoices().find((v) => /^fa\b/i.test(v.lang) && v.localService);

/** `seat` gives every player a voice of their own. */
export function speak(id: `v${number}`, seat: number): void {
  const s = useSettings.getState();
  const volume = s.master * s.notify;
  if (s.muted || !s.voices || volume <= 0) return;
  const text = DICTS.fa[id as Key];
  const hum = () => murmur(text.split(/[^\p{L}\p{M}\u200c]+/u).filter(Boolean).length + 2, [1, 1.5, 0.84, 1.26][seat] ?? 1);
  const recorded = takes(id);
  if (recorded.length > 0) {
    const a = new Audio(recorded[Math.floor(Math.random() * recorded.length)]);
    a.volume = Math.min(1, volume);
    return void a.play().catch(hum);
  }
  const voice = persian();
  if (!voice) return hum();
  const u = new SpeechSynthesisUtterance(text);
  u.voice = voice;
  u.lang = voice.lang;
  u.volume = volume;
  u.pitch = [1, 1.35, 0.75, 1.15][seat] ?? 1;
  u.rate = 1.1;
  // Never a queue of old jokes.
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
}
