import { describe, expect, it } from 'vitest';
import { INTERVAL_LADDER, MAX_EASE, MIN_EASE, initialState, isDue, ladderInterval, review } from '../domain/srs';

describe('spaced repetition ladder', () => {
  it('starts at step 0 with default ease', () => {
    const s = initialState();
    expect(s).toEqual({ step: 0, ease: 2.5, intervalDays: 0, reps: 0, lapses: 0 });
  });

  it('advances one rung on a confident correct answer', () => {
    const next = review(initialState(), { correct: true, confidence: 4 });
    expect(next.step).toBe(1);
    expect(next.reps).toBe(1);
    expect(next.lapses).toBe(0);
    expect(next.intervalDays).toBe(3); // ladder[1] = 3, ease 2.6/2.5
  });

  it('resets to the first rung after a wrong answer', () => {
    const state = { step: 3, ease: 2.5, intervalDays: 21, reps: 5, lapses: 0 };
    const next = review(state, { correct: false, confidence: 1 });
    expect(next.step).toBe(0);
    expect(next.intervalDays).toBe(1);
    expect(next.lapses).toBe(1);
    expect(next.ease).toBeLessThan(state.ease);
  });

  it('does not reward a lucky guess', () => {
    const state = { step: 2, ease: 2.5, intervalDays: 7, reps: 4, lapses: 1 };
    const next = review(state, { correct: true, guessed: true, confidence: 5 });
    expect(next.step).toBe(0);
    expect(next.intervalDays).toBe(1);
    expect(next.lapses).toBe(2);
  });

  it('keeps the rung but shortens the wait when confidence is low', () => {
    const state = { step: 2, ease: 2.5, intervalDays: 7, reps: 4, lapses: 0 };
    const strong = review(state, { correct: true, confidence: 5 });
    const weak = review(state, { correct: true, confidence: 2 });
    expect(weak.step).toBe(state.step);
    expect(weak.intervalDays).toBeLessThan(strong.intervalDays);
  });

  it('never exceeds the top rung', () => {
    let state = initialState();
    for (let i = 0; i < 12; i++) state = review(state, { correct: true, confidence: 5 });
    expect(state.step).toBe(INTERVAL_LADDER.length - 1);
    expect(state.ease).toBeLessThanOrEqual(MAX_EASE);
    expect(state.intervalDays).toBeLessThanOrEqual(Math.round(45 * (MAX_EASE / 2.5)));
  });

  it('clamps ease at the floor under repeated failure', () => {
    let state = initialState();
    for (let i = 0; i < 20; i++) state = review(state, { correct: false, confidence: 1 });
    expect(state.ease).toBe(MIN_EASE);
  });

  it('clamps the ladder index safely', () => {
    expect(ladderInterval(-3)).toBe(1);
    expect(ladderInterval(99)).toBe(45);
  });

  it('treats a missing due date as due now', () => {
    expect(isDue(null)).toBe(true);
    expect(isDue('2000-01-01')).toBe(true);
    expect(isDue('2999-01-01')).toBe(false);
  });
});
