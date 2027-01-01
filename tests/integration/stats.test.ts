import { describe, expect, it } from 'vitest';
import type { HandResult, PlayerView, Seat } from '@/game';
import type { SeatInfo } from '@/session/players';
import { cleanSettings } from '@/stores/settingsStore';
import { EMPTY_STATS, recordHand, recordMatch, titleOf, type Stats } from '@/stores/statisticsStore';

const hand = (p: Partial<HandResult>): HandResult => ({ winner: 0, kind: 'normal', points: 1, hakem: 0, trump: 'S', tricks: [7, 3], ...p }) as HandResult;
const view = (p: Record<string, unknown> = {}): PlayerView => ({ you: 0, players: 4, target: 7, winner: 0, tricksBySeat: [4, 2, 3, 1], tally: { scoreLog: [] }, ...p }) as unknown as PlayerView;
const seats = (mate = 'Mina', kind = 'human'): SeatInfo[] =>
  [0, 1, 2, 3].map((s) => ({ seat: s as Seat, kind: s === 0 ? 'human' : s === 2 ? kind : 'ai', name: s === 2 ? mate : `P${s}`, avatar: 'lion', playerId: s === 2 ? mate : null })) as unknown as SeatInfo[];
const match = (s: Stats, v = view(), room = 'R', who = seats()) => recordMatch(s, v, who, { online: true, room, ms: 1000 });

describe('statistics', () => {
  it('counts hands, tricks, hakem turns and chosen trumps', () => {
    let s = recordHand(EMPTY_STATS, view(), hand({ hakem: 0, trump: 'H' })).stats;
    s = recordHand(s, view(), hand({ hakem: 1, winner: 1, trump: 'C' })).stats;
    expect(s).toMatchObject({ hands: 2, tricks: 8, hakemTimes: 1, hakemWins: 1, trumps: { S: 0, H: 1, D: 0, C: 0 } });
    expect(EMPTY_STATS.hands).toBe(0);
  });
  it('unlocks Kot and Hakem Koti achievements only for the winners', () => {
    expect(recordHand(EMPTY_STATS, view(), hand({ kind: 'kot' })).fresh).toEqual(['untouchable']);
    expect(recordHand(EMPTY_STATS, view(), hand({ kind: 'hakemKoti', hakem: 1 })).fresh).toEqual(['untouchable', 'kingslayer']);
    expect(recordHand(EMPTY_STATS, view(), hand({ kind: 'kot', winner: 1 })).fresh).toEqual([]);
  });
  it('tracks streaks, partner runs and the title', () => {
    let s: Stats = EMPTY_STATS;
    const fresh: string[] = [];
    for (let i = 0; i < 5; i++) {
      const r = match(s);
      s = r.stats;
      fresh.push(...r.fresh);
    }
    expect(fresh).toEqual(['first', 'partners', 'fire']);
    expect(s).toMatchObject({ matches: 5, wins: 5, streak: 5, bestStreak: 5, online: 5, playMs: 5000 });
    expect(s.rivals.Mina).toEqual({ withW: 5, withL: 0, vsW: 0, vsL: 0 });
    expect(titleOf(s)).toBe('partners');
    s = match(s, view({ winner: 1 })).stats;
    expect(s).toMatchObject({ losses: 1, streak: 0, bestStreak: 5, partnerRun: { wins: 0 } });
  });
  it('starts the partner run again in another room', () => {
    const s = match(match(EMPTY_STATS).stats).stats;
    expect(match(s, view(), 'OTHER').stats.partnerRun.wins).toBe(1);
  });
  it('recognises a comeback in a Classic match only', () => {
    const tally = { scoreLog: [[3, 6], [7, 6]] };
    expect(match(EMPTY_STATS, view({ tally })).fresh).toContain('comeback');
    expect(match(EMPTY_STATS, view({ tally, target: 5 })).fresh).not.toContain('comeback');
  });
});

describe('saved settings', () => {
  it('drops unknown, mistyped and out-of-range values', () => {
    expect(cleanSettings({ lang: 'xx', theme: 'midnight', target: 4, muted: 'yes', volume: 3, pace: 'fast', master: 0.2 })).toEqual({ theme: 'midnight', pace: 'fast', master: 0.2 });
    expect(cleanSettings(null)).toEqual({});
    expect(cleanSettings('text')).toEqual({});
  });
});
