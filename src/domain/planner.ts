// Adaptive daily planner. Weakness repair goes into the high-energy morning
// block; strength and due-revision work goes into the low-energy evening block.

import type { TaskKind } from './types';

export interface PlannerTopic {
  nodeId: string;
  name: string;
  /** 1..5 */
  confidence: number;
  isWeakness: boolean;
  isStrength: boolean;
  dueInDays: number | null;
}

export interface PlannedBlock {
  nodeId: string;
  name: string;
  kind: TaskKind;
  minutes: number;
  slot: 'high_energy' | 'low_energy';
  reason: string;
}

export interface PlanOptions {
  capacityMinutes: number;
  minBlockMinutes?: number;
  maxBlockMinutes?: number;
}

export function generateDailyPlan(topics: PlannerTopic[], opts: PlanOptions): PlannedBlock[] {
  const capacity = Math.max(20, opts.capacityMinutes);
  const minBlock = opts.minBlockMinutes ?? 20;
  const maxBlock = opts.maxBlockMinutes ?? 45;
  const weaknessBudget = Math.round(capacity * 0.6);
  const revisionBudget = capacity - weaknessBudget;

  const weaknessFirst = [...topics]
    .filter((t) => t.isWeakness)
    .sort((a, b) => a.confidence - b.confidence);
  const revisionPool = [...topics]
    .filter((t) => !t.isWeakness && (t.isStrength || (t.dueInDays !== null && t.dueInDays <= 1)))
    .sort((a, b) => (a.dueInDays ?? 99) - (b.dueInDays ?? 99));

  const blocks: PlannedBlock[] = [];

  const fill = (
    pool: PlannerTopic[],
    budget: number,
    slot: 'high_energy' | 'low_energy',
    kind: TaskKind,
    reason: string,
  ) => {
    let left = budget;
    for (const topic of pool) {
      if (left < minBlock) break;
      const minutes = Math.min(maxBlock, left);
      blocks.push({ nodeId: topic.nodeId, name: topic.name, kind, minutes, slot, reason });
      left -= minutes;
    }
    return left;
  };

  const weakLeft = fill(weaknessFirst, weaknessBudget, 'high_energy', 'practice', 'Weakness repair');

  // Unused weakness budget rolls over to revision instead of vanishing.
  fill(revisionPool, revisionBudget + weakLeft, 'low_energy', 'revise', 'Revision / strength upkeep');

  return blocks;
}

/** Total planned minutes, used to warn when a plan exceeds the day. */
export function planMinutes(blocks: PlannedBlock[]): number {
  return blocks.reduce((sum, b) => sum + b.minutes, 0);
}
