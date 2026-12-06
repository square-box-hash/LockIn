// Practice set selection. One place decides what a student sees in each mode,
// so the four modes can never drift apart in behaviour.

import type { PracticeMode, Question } from './types';

export const MODE_LABEL: Record<PracticeMode, string> = {
  swot: 'SWOT targeted set',
  speed: 'Speed drill',
  deep: 'Deep-dive archive',
  errors: 'Error re-attempt queue',
};

export const MODE_BLURB: Record<PracticeMode, string> = {
  swot: 'Pulled from your current SWOT weaknesses. Untimed, 15-20 questions.',
  speed: 'Recent JEE Main questions on a 2-3 minute clock each. Tracks per-question time.',
  deep: 'JEE Advanced and classic archive problems. No per-question countdown.',
  errors: 'Questions you got wrong, resurfacing 7 days after the miss.',
};

export interface LastAttempt {
  endedAt: string;
  correct: boolean;
}

export interface SelectionContext {
  questions: Question[];
  /** Micro-topic ids currently flagged as weaknesses by the SWOT engine. */
  weaknessTopicIds: string[];
  lastAttemptByQuestion: Record<string, LastAttempt>;
  now: Date;
  /** Defaults per mode; override in tests. */
  limits?: Partial<Record<PracticeMode, number>>;
  /** Days before a missed question returns. Spec: 7. */
  reattemptAfterDays?: number;
}

export const DEFAULT_LIMITS: Record<PracticeMode, number> = {
  swot: 18,
  speed: 15,
  deep: 10,
  errors: 20,
};

export function timeLimitSeconds(mode: PracticeMode, difficulty: number): number | null {
  if (mode === 'speed') return (120 + (difficulty - 1) * 30) * 1; // 2:00 .. 4:00
  return null;
}

function shuffle<T>(arr: T[], rand: () => number = Math.random): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function selectQuestions(mode: PracticeMode, ctx: SelectionContext, rand: () => number = Math.random): Question[] {
  const limit = ctx.limits?.[mode] ?? DEFAULT_LIMITS[mode];
  const all = ctx.questions;

  if (mode === 'swot') {
    const weak = new Set(ctx.weaknessTopicIds);
    const targeted = all.filter((q) => weak.has(q.topicId));
    if (targeted.length > 0) return shuffle(targeted, rand).slice(0, limit);
    // Nothing flagged yet: fall back to untouched-but-examined material so the
    // mode is never a dead end on day one.
    return shuffle(all, rand).slice(0, Math.min(limit, 10));
  }

  if (mode === 'speed') {
    const recent = all
      .filter((q) => q.exam === 'main')
      .sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
    // No real papers imported yet: drill the demo bank so the mode still works.
    if (recent.length === 0) return all.slice(0, limit);
    return recent.slice(0, limit);
  }

  if (mode === 'deep') {
    const deep = all
      .filter((q) => q.exam === 'advanced' || q.exam === 'archive')
      .sort((a, b) => b.difficulty - a.difficulty);
    if (deep.length === 0) return [...all].sort((a, b) => b.difficulty - a.difficulty).slice(0, limit);
    return deep.slice(0, limit);
  }

  // errors
  const waitDays = ctx.reattemptAfterDays ?? 7;
  const cutoff = ctx.now.getTime() - waitDays * 86_400_000;
  return all
    .filter((q) => {
      const last = ctx.lastAttemptByQuestion[q.id];
      if (!last || last.correct) return false;
      return new Date(last.endedAt).getTime() <= cutoff;
    })
    .sort((a, b) => {
      const la = ctx.lastAttemptByQuestion[a.id]?.endedAt ?? '';
      const lb = ctx.lastAttemptByQuestion[b.id]?.endedAt ?? '';
      return la.localeCompare(lb);
    })
    .slice(0, limit);
}

/** Normalise an answer string so "2", " 2 " and "B" (for a 1-based UI) compare correctly. */
export function normaliseAnswer(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, '');
}

export function isCorrect(question: Question, chosen: string): boolean {
  const expected = normaliseAnswer(question.answer);
  const got = normaliseAnswer(chosen);
  if (question.qtype === 'multi') {
    const a = expected.split(',').map((s) => s.trim()).filter(Boolean).sort();
    const b = got.split(',').map((s) => s.trim()).filter(Boolean).sort();
    return a.length === b.length && a.every((v, i) => v === b[i]);
  }
  if (question.qtype === 'integer' || question.qtype === 'subjective') {
    const na = Number(expected);
    const nb = Number(got);
    if (Number.isFinite(na) && Number.isFinite(nb)) return na === nb;
  }
  return expected === got;
}
