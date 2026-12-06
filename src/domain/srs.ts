// Spaced repetition: fixed interval ladder (1, 3, 7, 21, 45 days) modulated by
// an SM-2 style ease factor, so confidence and accuracy both move the schedule.
// Pure functions only — the UI and the DB never compute dates themselves.

export const INTERVAL_LADDER = [1, 3, 7, 21, 45];
export const MIN_EASE = 1.3;
export const MAX_EASE = 2.8;
export const DEFAULT_EASE = 2.5;

export interface ReviewState {
  step: number;
  ease: number;
  intervalDays: number;
  reps: number;
  lapses: number;
}

export interface ReviewInput {
  correct: boolean;
  guessed?: boolean;
  /** Self-reported confidence 1..5. */
  confidence: number;
}

export function initialState(): ReviewState {
  return { step: 0, ease: DEFAULT_EASE, intervalDays: 0, reps: 0, lapses: 0 };
}

export function clampEase(ease: number): number {
  return Math.min(MAX_EASE, Math.max(MIN_EASE, ease));
}

/** Base ladder interval for a step, before the ease multiplier. */
export function ladderInterval(step: number): number {
  const i = Math.min(Math.max(step, 0), INTERVAL_LADDER.length - 1);
  return INTERVAL_LADDER[i];
}

export function review(state: ReviewState, input: ReviewInput): ReviewState {
  const confidence = Math.min(5, Math.max(1, Math.round(input.confidence)));
  const guessed = input.guessed ?? false;
  const reps = state.reps + 1;

  // A wrong answer, or a lucky guess, sends the topic back to the start of the
  // ladder. Guessing correctly must not inflate the interval.
  if (!input.correct || guessed) {
    const ease = clampEase(state.ease - 0.2);
    return {
      step: 0,
      ease,
      intervalDays: 1,
      reps,
      lapses: state.lapses + 1,
    };
  }

  const strong = confidence >= 4;
  const advance = confidence >= 3;
  const step = advance ? Math.min(state.step + 1, INTERVAL_LADDER.length - 1) : state.step;
  const ease = clampEase(state.ease + (strong ? 0.1 : -0.15));

  // Weak-but-correct answers keep the rung but shorten the wait.
  const weaknessFactor = advance ? 1 : 0.5;
  const intervalDays = Math.max(1, Math.round(ladderInterval(step) * (ease / DEFAULT_EASE) * weaknessFactor));

  return { step, ease, intervalDays, reps, lapses: state.lapses };
}

export function addDays(from: Date | string, days: number): Date {
  const d = typeof from === 'string' ? new Date(from) : new Date(from.getTime());
  d.setDate(d.getDate() + Math.round(days));
  return d;
}

export function isoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function nextDueDate(state: ReviewState, from: Date | string = new Date()): string {
  return isoDate(addDays(from, state.intervalDays || 1));
}

export function isDue(dueAt: string | null, now: Date = new Date()): boolean {
  if (!dueAt) return true;
  return dueAt.slice(0, 10) <= isoDate(now);
}

export function daysOverdue(dueAt: string | null, now: Date = new Date()): number {
  if (!dueAt) return 0;
  const a = new Date(dueAt.slice(0, 10)).getTime();
  const b = new Date(isoDate(now)).getTime();
  return Math.max(0, Math.round((b - a) / 86_400_000));
}
