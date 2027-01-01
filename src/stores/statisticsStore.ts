import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { partnerOf, teamOf, type HandResult, type PlayerView, type Suit } from '@/game';
import type { SeatInfo } from '@/session/players';
import { jsonStorage } from './storage';

export const ACHIEVEMENTS = ['first', 'commander', 'untouchable', 'kingslayer', 'fire', 'master', 'partners', 'comeback'] as const;
export type AchievementId = (typeof ACHIEVEMENTS)[number];

export interface Rival {
  withW: number;
  withL: number;
  vsW: number;
  vsL: number;
}

export interface Stats {
  matches: number;
  wins: number;
  losses: number;
  solo: number;
  online: number;
  hands: number;
  tricks: number;
  hakemTimes: number;
  hakemWins: number;
  kots: number;
  hakemKotis: number;
  streak: number;
  bestStreak: number;
  trumps: Record<Suit, number>;
  playMs: number;
  rivals: Record<string, Rival>;
  unlocked: Partial<Record<AchievementId, number>>;
  /** Consecutive wins next to one teammate in one room. */
  partnerRun: { key: string; wins: number };
}

export const EMPTY_STATS: Stats = {
  matches: 0, wins: 0, losses: 0, solo: 0, online: 0, hands: 0, tricks: 0, hakemTimes: 0, hakemWins: 0, kots: 0, hakemKotis: 0,
  streak: 0, bestStreak: 0, trumps: { S: 0, H: 0, D: 0, C: 0 }, playMs: 0, rivals: {}, unlocked: {}, partnerRun: { key: '', wins: 0 },
};

/** Current value and goal for each achievement, for progress bars. */
export const progress = (s: Stats): Record<AchievementId, [number, number]> => ({
  first: [Math.min(s.wins, 1), 1],
  commander: [Math.min(s.hakemWins, 10), 10],
  untouchable: [Math.min(s.kots + s.hakemKotis, 1), 1],
  kingslayer: [Math.min(s.hakemKotis, 1), 1],
  fire: [Math.min(s.bestStreak, 5), 5],
  master: [Math.min(s.wins, 100), 100],
  partners: [s.unlocked.partners ? 3 : Math.min(s.partnerRun.wins, 3), 3],
  comeback: [s.unlocked.comeback ? 1 : 0, 1],
});

function unlock(s: Stats, extra: AchievementId[] = []): { stats: Stats; fresh: AchievementId[] } {
  const p = progress(s);
  const fresh = ACHIEVEMENTS.filter((a) => !s.unlocked[a] && (extra.includes(a) || p[a][0] >= p[a][1]));
  if (fresh.length === 0) return { stats: s, fresh };
  return { stats: { ...s, unlocked: { ...s.unlocked, ...Object.fromEntries(fresh.map((a) => [a, Date.now()])) } }, fresh };
}

export function recordHand(s: Stats, v: PlayerView, r: HandResult) {
  const won = teamOf(v.you, v.players) === r.winner;
  const hakem = r.hakem === v.you;
  return unlock({
    ...s,
    hands: s.hands + 1,
    tricks: s.tricks + v.tricksBySeat[v.you],
    hakemTimes: s.hakemTimes + (hakem ? 1 : 0),
    hakemWins: s.hakemWins + (hakem && won ? 1 : 0),
    kots: s.kots + (won && r.kind === 'kot' ? 1 : 0),
    hakemKotis: s.hakemKotis + (won && r.kind === 'hakemKoti' ? 1 : 0),
    trumps: hakem ? { ...s.trumps, [r.trump]: s.trumps[r.trump] + 1 } : s.trumps,
  });
}

export function recordMatch(s: Stats, v: PlayerView, seats: readonly SeatInfo[], opts: { online: boolean; room: string; ms: number }) {
  const team = teamOf(v.you, v.players);
  const won = v.winner === team;
  const streak = won ? s.streak + 1 : 0;
  const beside = partnerOf(v.you, v.players);
  const mate = beside === null ? null : seats[beside]!;
  const key = mate ? `${opts.room}:${mate.playerId ?? mate.name}` : '';
  // Matches without a partner leave the run as it is.
  const partnerRun = !mate ? s.partnerRun : !won ? { key: '', wins: 0 } : { key, wins: s.partnerRun.key === key ? s.partnerRun.wins + 1 : 1 };
  const comeback = won && v.target === 7 && v.tally.scoreLog.some((x) => x[team] <= 3 && x.some((other, i) => i !== team && other >= 6));

  const rivals = { ...s.rivals };
  for (const p of seats) {
    if (p.kind !== 'human' || p.seat === v.you) continue;
    const r = { ...(rivals[p.name] ?? { withW: 0, withL: 0, vsW: 0, vsL: 0 }) };
    const side = teamOf(p.seat, v.players) === team ? 'with' : 'vs';
    r[`${side}${won ? 'W' : 'L'}`]++;
    rivals[p.name] = r;
  }
  return unlock(
    {
      ...s,
      matches: s.matches + 1,
      wins: s.wins + (won ? 1 : 0),
      losses: s.losses + (won ? 0 : 1),
      solo: s.solo + (opts.online ? 0 : 1),
      online: s.online + (opts.online ? 1 : 0),
      streak,
      bestStreak: Math.max(s.bestStreak, streak),
      playMs: s.playMs + opts.ms,
      partnerRun,
      rivals,
    },
    comeback ? ['comeback'] : [],
  );
}

/** The most impressive unlocked achievement doubles as the player's title. */
export const titleOf = (s: Stats): AchievementId | null =>
  (['master', 'comeback', 'partners', 'fire', 'kingslayer', 'commander', 'untouchable', 'first'] as const).find((a) => s.unlocked[a]) ?? null;

export const useStats = create<{ stats: Stats; set: (s: Stats) => void; reset: () => void }>()(
  persist((set) => ({ stats: EMPTY_STATS, set: (stats) => set({ stats }), reset: () => set({ stats: EMPTY_STATS }) }), {
    name: 'hokm:stats',
    version: 1,
    storage: jsonStorage,
    partialize: ({ stats }) => ({ stats }),
    merge: (saved, current) => ({ ...current, stats: { ...EMPTY_STATS, ...((saved as { stats?: Partial<Stats> } | undefined)?.stats ?? {}) } }),
  }),
);
