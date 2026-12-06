import { describe, expect, it } from 'vitest';
import { backlogRatio, redistribute, type BacklogItem } from '../domain/backlog';

const items = (minutes: number[]): BacklogItem[] =>
  minutes.map((m, i) => ({ id: i + 1, nodeId: `t${i}`, kind: 'revise', minutes: m }));

describe('backlog redistributor', () => {
  it('assigns every task exactly once', () => {
    const result = redistribute(items([30, 45, 20, 60, 25, 15]), {
      startDate: '2026-01-10',
      windowDays: 5,
      dailyCapacityMinutes: 120,
    });
    const ids = result.assignments.map((a) => a.taskId).sort((a, b) => a - b);
    expect(ids).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('respects daily capacity when the backlog fits', () => {
    const result = redistribute(items([30, 30, 30, 30]), {
      startDate: '2026-01-10',
      windowDays: 3,
      dailyCapacityMinutes: 60,
    });
    for (const minutes of Object.values(result.perDay)) {
      expect(minutes).toBeLessThanOrEqual(60);
    }
    expect(result.overloadedDates).toHaveLength(0);
  });

  it('spreads load across the window instead of dumping on day one', () => {
    const result = redistribute(items([40, 40, 40, 40, 40, 40]), {
      startDate: '2026-01-10',
      windowDays: 3,
      dailyCapacityMinutes: 100,
    });
    const used = Object.values(result.perDay).filter((m) => m > 0);
    expect(used.length).toBe(3);
  });

  it('counts minutes already booked on each day', () => {
    const result = redistribute(items([30, 30]), {
      startDate: '2026-01-10',
      windowDays: 3,
      dailyCapacityMinutes: 60,
      loadByDate: { '2026-01-10': 50 },
    });
    expect(result.perDay['2026-01-10']).toBeLessThanOrEqual(60);
  });

  it('flags overload instead of dropping work when nothing fits', () => {
    const result = redistribute(items([200, 200]), {
      startDate: '2026-01-10',
      windowDays: 3,
      dailyCapacityMinutes: 60,
    });
    expect(result.assignments).toHaveLength(2);
    expect(result.overloadedDates.length).toBeGreaterThan(0);
  });

  it('clamps the window to 3..7 days', () => {
    const short = redistribute(items([10]), { startDate: '2026-01-10', windowDays: 1, dailyCapacityMinutes: 60 });
    expect(Object.keys(short.perDay)).toHaveLength(3);
    const long = redistribute(items([10]), { startDate: '2026-01-10', windowDays: 30, dailyCapacityMinutes: 60 });
    expect(Object.keys(long.perDay)).toHaveLength(7);
  });

  it('computes backlog ratio safely', () => {
    expect(backlogRatio(0, 0)).toBe(0);
    expect(backlogRatio(10, 3)).toBeCloseTo(0.3);
  });
});
