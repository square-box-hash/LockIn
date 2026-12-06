import { describe, expect, it } from 'vitest';
import { generateDailyPlan, planMinutes, type PlannerTopic } from '../domain/planner';

const t = (id: string, confidence: number, isWeakness: boolean, dueInDays: number | null = 0): PlannerTopic => ({
  nodeId: id,
  name: `topic ${id}`,
  confidence,
  isWeakness,
  isStrength: confidence >= 4,
  dueInDays,
});

describe('adaptive daily planner', () => {
  it('puts weakness repair in the high-energy block', () => {
    const blocks = generateDailyPlan([t('w1', 1, true), t('s1', 5, false)], { capacityMinutes: 180 });
    const weak = blocks.filter((b) => b.kind === 'practice');
    expect(weak.length).toBeGreaterThan(0);
    expect(weak.every((b) => b.slot === 'high_energy')).toBe(true);
  });

  it('never exceeds the daily capacity', () => {
    const topics = [t('w1', 1, true), t('w2', 2, true), t('s1', 5, false), t('s2', 4, false)];
    const blocks = generateDailyPlan(topics, { capacityMinutes: 120 });
    expect(planMinutes(blocks)).toBeLessThanOrEqual(120);
  });

  it('orders weakness blocks by lowest confidence first', () => {
    const blocks = generateDailyPlan([t('a', 3, true), t('b', 1, true), t('c', 2, true)], { capacityMinutes: 90 });
    const ids = blocks.filter((b) => b.kind === 'practice').map((b) => b.nodeId);
    expect(ids[0]).toBe('b');
  });

  it('rolls unused weakness budget into revision', () => {
    const blocks = generateDailyPlan([t('s1', 5, false), t('s2', 4, false)], { capacityMinutes: 120 });
    expect(blocks.every((b) => b.slot === 'low_energy')).toBe(true);
    expect(planMinutes(blocks)).toBeGreaterThan(0);
  });

  it('returns nothing when there is nothing to plan', () => {
    expect(generateDailyPlan([], { capacityMinutes: 120 })).toEqual([]);
  });
});
