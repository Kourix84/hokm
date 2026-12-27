import type { Thinker } from '@/ai/client';
import { heuristicCard, pickTrump } from '@/ai';
import {
  beginHand, chooseTrump, collectTrick, createMatch, playCard, startPlay, viewFor,
  type Card, type Difficulty, type GameEvent, type GameState, type Rng, type RuleError, type Seat, type StepResult, type Suit, type Target,
} from '@/game';
import { PACE_FACTOR, T, type Pace } from './timing';

export interface TurnTimer {
  seat: Seat;
  remainingMs: number;
  totalMs: number;
}

export interface DriverOptions {
  target: Target;
  difficulty: Difficulty;
  pace: Pace;
  /** 0 disables the turn timer. */
  turnSeconds: number;
  /** Whether a seat is currently played by the computer. */
  isAuto: (seat: Seat) => boolean;
  think: Thinker;
  rng: Rng;
  onUpdate: (events: GameEvent[]) => void;
  resume?: GameState;
}

/**
 * Owns the one true GameState and moves it forward. Solo play and the
 * multiplayer host both run exactly this class.
 */
export class MatchDriver {
  state: GameState;
  private timers: ReturnType<typeof setTimeout>[] = [];
  /** Changes whenever pending work must be ignored. */
  private ticket = 0;
  private paused = false;
  private stopped = false;
  private turnKey = '';
  private turnEndsAt = 0;

  constructor(private opts: DriverOptions) {
    if (opts.resume) {
      this.state = opts.resume;
    } else {
      const first = createMatch(opts.target, opts.rng);
      this.state = first.state;
      queueMicrotask(() => !this.stopped && opts.onUpdate(first.events));
    }
    this.schedule();
  }

  configure(patch: Partial<Pick<DriverOptions, 'difficulty' | 'pace' | 'turnSeconds'>>): void {
    Object.assign(this.opts, patch);
    this.schedule();
  }

  play(seat: Seat, card: Card): RuleError | null {
    return this.apply(playCard(this.state, seat, card));
  }

  callTrump(seat: Seat, suit: Suit): RuleError | null {
    return this.apply(chooseTrump(this.state, seat, suit));
  }

  /** Re-evaluates who is in control; call after a seat changes hands. */
  refresh(): void {
    this.schedule();
  }

  /** Jumps over a pause that only exists for show. */
  skip(): void {
    if (this.paused || this.stopped) return;
    const { phase } = this.state;
    if (phase === 'hakemDraw' || phase === 'dealing' || phase === 'trickEnd' || phase === 'handEnd') this.advance();
  }

  pause(): void {
    this.paused = true;
    this.clear();
  }

  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    this.turnKey = '';
    this.schedule();
  }

  stop(): void {
    this.stopped = true;
    this.clear();
  }

  timer(): TurnTimer | null {
    if (!this.turnEndsAt || this.paused) return null;
    return { seat: this.state.turn, remainingMs: Math.max(0, this.turnEndsAt - Date.now()), totalMs: this.opts.turnSeconds * 1000 };
  }

  private apply(r: StepResult): RuleError | null {
    if (this.stopped) return 'wrongPhase';
    if (!r.ok) return r.error;
    this.state = r.state;
    this.schedule();
    this.opts.onUpdate(r.events);
    return null;
  }

  private clear(): void {
    this.ticket++;
    this.timers.forEach(clearTimeout);
    this.timers = [];
  }

  private after(ms: number, fn: () => void): void {
    this.timers.push(setTimeout(fn, ms));
  }

  private advance(): void {
    const { state, opts } = this;
    switch (state.phase) {
      case 'hakemDraw':
      case 'handEnd':
        this.apply(beginHand(state, opts.rng));
        break;
      case 'dealing':
        this.apply(startPlay(state));
        break;
      case 'trickEnd':
        this.apply(collectTrick(state));
        break;
    }
  }

  private schedule(): void {
    this.clear();
    if (this.paused || this.stopped) return;
    const { state, opts } = this;
    const f = PACE_FACTOR[opts.pace];
    const next = (ms: number) => this.after(ms * f, () => this.advance());
    this.turnEndsAt = 0;
    switch (state.phase) {
      case 'hakemDraw':
        return next(state.draw.length * T.drawStep + T.drawHold);
      case 'dealing':
        return next(T.trumpShow + T.dealRest);
      case 'trickEnd':
        return next(T.trickHold);
      case 'handEnd':
        return next(state.handResult?.kind === 'normal' ? T.handHold : T.specialHold);
      case 'chooseTrump':
      case 'playing':
        return this.awaitDecision(f);
      case 'matchEnd':
        return;
    }
  }

  private awaitDecision(f: number): void {
    const { state, opts } = this;
    const seat = state.turn;
    const trump = state.phase === 'chooseTrump';
    // Nobody can act before the first five cards have landed.
    const lead = trump ? (T.shuffle + T.dealFirst) * f : 0;

    if (opts.isAuto(seat)) {
      const ticket = this.ticket;
      const delay = lead + (T.thinkMin + Math.random() * (T.thinkMax - T.thinkMin)) * f;
      const started = Date.now();
      void opts.think({ kind: trump ? 'trump' : 'card', view: viewFor(state, seat), difficulty: opts.difficulty }).then((a) => {
        if (ticket !== this.ticket) return;
        this.after(Math.max(0, delay - (Date.now() - started)), () => {
          if (ticket !== this.ticket) return;
          if (a.kind === 'trump') this.callTrump(seat, a.suit);
          else this.play(seat, a.card);
        });
      });
      return;
    }

    if (opts.turnSeconds <= 0) return;
    const key = `${state.matchId}:${state.rev}`;
    // Rescheduling the same turn (for example after somebody reconnects) keeps the original deadline.
    if (this.turnKey !== key) {
      this.turnKey = key;
      this.keptDeadline = Date.now() + lead + opts.turnSeconds * 1000;
    }
    this.turnEndsAt = this.keptDeadline;
    this.after(Math.max(0, this.turnEndsAt - Date.now()), () => this.actFor(seat));
  }
  private keptDeadline = 0;

  /** Time ran out: make a simple legal decision for the player. */
  private actFor(seat: Seat): void {
    const view = viewFor(this.state, seat);
    if (this.state.phase === 'chooseTrump') this.callTrump(seat, pickTrump(view.hand));
    else if (this.state.phase === 'playing') this.play(seat, heuristicCard(view, false));
  }
}

