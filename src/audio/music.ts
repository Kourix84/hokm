/** Endless, quiet santur improvisation in Shur with a soft 6/8 tombak. */
export interface MusicState {
  /** Audio time of the next eighth note. */
  next: number;
  step: number;
  degree: number;
  phrase: number;
}

const CENTS = [-500, -400, -200, 0, 150, 300, 500, 700, 800, 1000, 1200, 1350];
const freq = (d: number) => 293.66 * 2 ** (CENTS[d]! / 1200);
const EIGHTH = 0.31;
/** Short melodic cells, as steps relative to the current degree. 9 is a rest. */
const CELLS = [
  [0, 9, 1, 0, 9, -1], [2, 1, 0, 9, 1, 9], [0, 1, 2, 1, 0, 9], [-1, 9, 0, 9, 1, 0], [0, 0, 9, 1, 2, 9], [3, 2, 1, 0, 9, 9], [0, 9, 9, -1, 0, 9],
];
const HOME = 3;

type Pluck = (freq: number, at: number, gain: number, bus: 'music') => void;
type Drum = (kind: 'dum' | 'tek', at: number, gain: number, bus: 'music') => void;

export function scheduleMusic(m: MusicState, now: number, pluck: Pluck, drum: Drum): void {
  if (m.next < now) m.next = now + 0.1;
  while (m.next < now + 0.6) {
    const at = m.next - now;
    const beat = m.step % 6;
    if (beat === 0) {
      // Drift through the mode and settle on the tonic every fourth bar.
      m.phrase = Math.floor(Math.random() * CELLS.length);
      const bar = Math.floor(m.step / 6);
      m.degree = bar % 4 === 3 ? HOME : Math.max(2, Math.min(8, m.degree + Math.floor(Math.random() * 5) - 2));
      if (bar % 2 === 0) pluck(freq(HOME) / 2, at, 0.13, 'music');
    }
    const rest = Math.floor(m.step / 6) % 8 === 7;
    const move = CELLS[m.phrase]![beat]!;
    if (move !== 9 && !rest) {
      const d = Math.max(0, Math.min(CENTS.length - 1, m.degree + move));
      pluck(freq(d), at, 0.12 + (beat === 0 ? 0.05 : 0) + Math.random() * 0.03, 'music');
      // Riz: the rapid tremolo that closes a santur phrase.
      if (beat === 3 && Math.random() < 0.16) for (let i = 1; i < 5; i++) pluck(freq(d), at + i * 0.07, 0.05, 'music');
    }
    if (beat === 0) drum('dum', at, 0.13, 'music');
    if (beat === 3 || (beat === 5 && m.step % 12 > 6)) drum('tek', at, 0.05, 'music');
    m.next += EIGHTH * (beat % 2 ? 0.96 : 1.04);
    m.step++;
  }
}
