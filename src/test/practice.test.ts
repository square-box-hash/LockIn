import { describe, expect, it } from 'vitest';
import { isCorrect, normaliseAnswer, selectQuestions, timeLimitSeconds } from '../domain/practice';
import type { Question } from '../domain/types';

const now = new Date('2026-06-15T12:00:00Z');

function q(id: string, topicId: string, overrides: Partial<Question> = {}): Question {
  return {
    id,
    subject: 'Physics',
    chapterId: 'c1',
    topicId,
    exam: 'main',
    year: 2023,
    shift: 'S1',
    difficulty: 3,
    qtype: 'single',
    stem: 'stem',
    options: ['a', 'b'],
    answer: '0',
    solution: '',
    concept: '',
    hint: '',
    source: 'imported',
    ...overrides,
  };
}

describe('practice set selection', () => {
  it('pulls only weakness topics for the SWOT set', () => {
    const questions = [q('1', 'weak'), q('2', 'strong'), q('3', 'weak')];
    const picked = selectQuestions('swot', {
      questions,
      weaknessTopicIds: ['weak'],
      lastAttemptByQuestion: {},
      now,
    });
    expect(picked.map((p) => p.id).sort()).toEqual(['1', '3']);
  });

  it('falls back to the whole bank when nothing is flagged', () => {
    const questions = [q('1', 'a'), q('2', 'b')];
    const picked = selectQuestions('swot', { questions, weaknessTopicIds: [], lastAttemptByQuestion: {}, now });
    expect(picked.length).toBe(2);
  });

  it('returns a missed question only after the 7-day wait', () => {
    const questions = [q('old', 'a'), q('recent', 'a')];
    const lastAttemptByQuestion = {
      old: { endedAt: '2026-06-01T10:00:00Z', correct: false },
      recent: { endedAt: '2026-06-13T10:00:00Z', correct: false },
    };
    const picked = selectQuestions('errors', { questions, weaknessTopicIds: [], lastAttemptByQuestion, now });
    expect(picked.map((p) => p.id)).toEqual(['old']);
  });

  it('never re-queues a question that was later answered correctly', () => {
    const questions = [q('1', 'a')];
    const picked = selectQuestions('errors', {
      questions,
      weaknessTopicIds: [],
      lastAttemptByQuestion: { 1: { endedAt: '2026-05-01T10:00:00Z', correct: true } },
      now,
    });
    expect(picked).toHaveLength(0);
  });

  it('orders the speed drill by most recent paper', () => {
    const questions = [q('2019', 'a', { year: 2019 }), q('2024', 'a', { year: 2024 }), q('2021', 'a', { year: 2021 })];
    const picked = selectQuestions('speed', { questions, weaknessTopicIds: [], lastAttemptByQuestion: {}, now });
    expect(picked.map((p) => p.id)).toEqual(['2024', '2021', '2019']);
  });

  it('keeps the deep dive to advanced and archive questions', () => {
    const questions = [
      q('m', 'a', { exam: 'main' }),
      q('adv', 'a', { exam: 'advanced', difficulty: 5 }),
      q('arc', 'a', { exam: 'archive', difficulty: 4 }),
    ];
    const picked = selectQuestions('deep', { questions, weaknessTopicIds: [], lastAttemptByQuestion: {}, now });
    expect(picked.map((p) => p.id).sort()).toEqual(['adv', 'arc']);
  });

  it('gives the speed drill a per-question clock and nothing else', () => {
    expect(timeLimitSeconds('speed', 1)).toBe(120);
    expect(timeLimitSeconds('speed', 3)).toBe(180);
    expect(timeLimitSeconds('deep', 3)).toBeNull();
  });
});

describe('answer checking', () => {
  it('normalises whitespace and case', () => {
    expect(normaliseAnswer(' 2 ')).toBe('2');
    expect(normaliseAnswer('A B')).toBe('ab');
  });

  it('compares multi-correct answers as sets', () => {
    const question = q('1', 'a', { qtype: 'multi', answer: '0,2' });
    expect(isCorrect(question, '2,0')).toBe(true);
    expect(isCorrect(question, '0')).toBe(false);
  });

  it('compares numeric answers by value', () => {
    const question = q('1', 'a', { qtype: 'integer', answer: '-2' });
    expect(isCorrect(question, '-2')).toBe(true);
    expect(isCorrect(question, ' -2 ')).toBe(true);
    expect(isCorrect(question, '-3')).toBe(false);
  });
});
