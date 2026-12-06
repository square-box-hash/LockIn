import { describe, expect, it } from 'vitest';
import { computeSwot, isLateNight, RULES, type SwotInput, type TopicRef } from '../domain/swot';

const now = new Date('2026-06-15T12:00:00Z');

function topic(id: string, chapterId: string, chapterName: string, weightage: number, subject = 'Physics'): TopicRef {
  return { id, name: `topic ${id}`, chapterId, chapterName, subject, weightage };
}

/** Local 23:30 on a given day, so the late-night rule is timezone-independent. */
function lateNight(daysAgo: number): string {
  const d = new Date(now.getTime() - daysAgo * 86_400_000);
  d.setHours(23, 30, 0, 0);
  return d.toISOString();
}

function baseInput(overrides: Partial<SwotInput> = {}): SwotInput {
  return {
    topics: [
      topic('t1', 'c1', 'Kinematics', 2),
      topic('t2', 'c1', 'Kinematics', 2),
      topic('t3', 'c2', 'Rotational Motion', 3),
      topic('t4', 'c2', 'Rotational Motion', 3),
      topic('t5', 'c3', 'Solid State', 1),
    ],
    progress: {
      t1: { status: 'mastered', confidence: 5 },
      t2: { status: 'in_progress', confidence: 2 },
      t3: { status: 'not_started', confidence: 1 },
      t4: { status: 'revised', confidence: 4 },
      t5: { status: 'revised', confidence: 3 },
    },
    stats: {
      t4: { attempts: 16, correct: 13, tagCounts: {} },
      t5: { attempts: 6, correct: 2, tagCounts: { 'Conceptual Gap': 3 } },
    },
    tasks: { total: 10, missed: 1 },
    sessions: [],
    now,
    ...overrides,
  };
}

describe('SWOT engine', () => {
  it('puts mastered topics and 80%+ accuracy topics in strengths', () => {
    const result = computeSwot(baseInput());
    const strengths = result.items.filter((i) => i.quadrant === 'strengths').map((i) => i.nodeId);
    expect(strengths).toContain('t1');
    expect(strengths).toContain('t4');
  });

  it('requires a real sample size before calling accuracy a strength', () => {
    const input = baseInput();
    input.stats = { ...input.stats, t4: { attempts: 10, correct: 9, tagCounts: {} } };
    input.progress = { ...input.progress, t4: { status: 'revised', confidence: 4 } };
    const result = computeSwot(input);
    expect(result.items.filter((i) => i.quadrant === 'strengths').map((i) => i.nodeId)).not.toContain('t4');
  });

  it('flags low confidence and low accuracy as weaknesses', () => {
    const result = computeSwot(baseInput());
    const weaknesses = result.items.filter((i) => i.quadrant === 'weaknesses').map((i) => i.nodeId);
    expect(weaknesses).toContain('t2');
    expect(weaknesses).toContain('t5');
  });

  it('does not call an untouched topic a weakness', () => {
    const result = computeSwot(baseInput());
    expect(result.items.filter((i) => i.quadrant === 'weaknesses').map((i) => i.nodeId)).not.toContain('t3');
  });

  it('raises an opportunity for a high-weightage chapter with open topics', () => {
    const result = computeSwot(baseInput());
    const opportunities = result.items.filter((i) => i.quadrant === 'opportunities');
    expect(opportunities.map((i) => i.nodeId)).toContain('c2');
    expect(opportunities.map((i) => i.nodeId)).not.toContain('c3');
  });

  it('raises threats from backlog, early exits and late nights', () => {
    const result = computeSwot(
      baseInput({
        tasks: { total: 10, missed: 4 },
        sessions: [
          { startedAt: now.toISOString(), endedAt: now.toISOString(), completed: false, emergencyExit: true },
          { startedAt: now.toISOString(), endedAt: now.toISOString(), completed: false, emergencyExit: true },
          { startedAt: lateNight(2), endedAt: lateNight(2), completed: true, emergencyExit: false },
          { startedAt: lateNight(4), endedAt: lateNight(4), completed: true, emergencyExit: false },
          { startedAt: lateNight(6), endedAt: lateNight(6), completed: true, emergencyExit: false },
        ],
      }),
    );
    const threats = result.items.filter((i) => i.quadrant === 'threats').map((i) => i.id);
    expect(threats).toContain('t-backlog');
    expect(threats).toContain('t-exits');
    expect(threats).toContain('t-late');
    expect(result.threats.earlyExits7d).toBe(2);
    expect(result.threats.lateNight14d).toBe(3);
  });

  it('stays quiet when the process signals are healthy', () => {
    const result = computeSwot(baseInput({ tasks: { total: 10, missed: 1 } }));
    expect(result.items.filter((i) => i.quadrant === 'threats')).toHaveLength(0);
  });

  it('ignores old sessions when counting threats', () => {
    const result = computeSwot(
      baseInput({
        sessions: [
          { startedAt: lateNight(40), endedAt: lateNight(40), completed: true, emergencyExit: false },
          { startedAt: lateNight(45), endedAt: lateNight(45), completed: true, emergencyExit: false },
          { startedAt: lateNight(50), endedAt: lateNight(50), completed: true, emergencyExit: false },
        ],
      }),
    );
    expect(result.threats.lateNight14d).toBe(0);
  });

  it('caps the number of items per quadrant', () => {
    const many: TopicRef[] = [];
    const progress: SwotInput['progress'] = {};
    for (let i = 0; i < 40; i++) {
      many.push(topic(`x${i}`, 'cx', 'Big Chapter', 3));
      progress[`x${i}`] = { status: 'in_progress', confidence: 1 };
    }
    const result = computeSwot({ ...baseInput(), topics: many, progress });
    expect(result.counts.weaknesses).toBeLessThanOrEqual(RULES.maxPerQuadrant);
  });

  it('classifies late-night start times', () => {
    const d = new Date(now);
    d.setHours(23, 45, 0, 0);
    expect(isLateNight(d.toISOString())).toBe(true);
    d.setHours(2, 0, 0, 0);
    expect(isLateNight(d.toISOString())).toBe(true);
    d.setHours(9, 0, 0, 0);
    expect(isLateNight(d.toISOString())).toBe(false);
  });
});
