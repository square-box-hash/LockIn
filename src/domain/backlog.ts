// Backlog Redistributor. Missed daily tasks are spread across the next 3-7 days
// without overloading any single day. Pure function: the caller supplies the
// missed tasks and how many minutes are already booked on each day.

import { isoDate, addDays } from './srs';
import type { TaskKind } from './types';

export interface BacklogItem {
  id: number;
  nodeId: string | null;
  kind: TaskKind;
  minutes: number;
}

export interface RedistributeOptions {
  /** First day tasks may be moved to (default: tomorrow). */
  startDate?: string;
  /** 3..7, clamped. */
  windowDays: number;
  /** Minutes of new work allowed per day. */
  dailyCapacityMinutes: number;
  /** Minutes already committed per YYYY-MM-DD. */
  loadByDate?: Record<string, number>;
}

export interface Assignment {
  taskId: number;
  date: string;
  minutes: number;
}

export interface RedistributeResult {
  assignments: Assignment[];
  /** Days that received more than the daily capacity because the backlog did not fit. */
  overloadedDates: string[];
  perDay: Record<string, number>;
}

export function redistribute(items: BacklogItem[], opts: RedistributeOptions): RedistributeResult {
  const windowDays = Math.min(7, Math.max(3, Math.round(opts.windowDays)));
  const capacity = Math.max(10, Math.round(opts.dailyCapacityMinutes));
  const start = opts.startDate ?? isoDate(addDays(new Date(), 1));
  const load = { ...(opts.loadByDate ?? {}) };

  const dates: string[] = [];
  for (let i = 0; i < windowDays; i++) {
    dates.push(isoDate(addDays(new Date(`${start}T00:00:00`), i)));
  }

  // Heaviest first: big blocks are the hardest to place later.
  const queue = [...items].sort((a, b) => b.minutes - a.minutes);

  const assignments: Assignment[] = [];
  const perDay: Record<string, number> = Object.fromEntries(dates.map((d) => [d, load[d] ?? 0]));
  const overloadedDates = new Set<string>();

  let cursor = 0;
  for (const item of queue) {
    let placed = false;
    for (let tries = 0; tries < dates.length; tries++) {
      const date = dates[(cursor + tries) % dates.length];
      const used = perDay[date] ?? 0;
      if (used + item.minutes <= capacity) {
        perDay[date] = used + item.minutes;
        assignments.push({ taskId: item.id, date, minutes: item.minutes });
        cursor = (cursor + tries + 1) % dates.length;
        placed = true;
        break;
      }
    }
    if (!placed) {
      // Nothing fits: add to the lightest day and record the overload rather
      // than silently dropping work.
      const date = dates.reduce((best, d) => ((perDay[d] ?? 0) < (perDay[best] ?? 0) ? d : best), dates[0]);
      perDay[date] = (perDay[date] ?? 0) + item.minutes;
      overloadedDates.add(date);
      assignments.push({ taskId: item.id, date, minutes: item.minutes });
    }
  }

  return {
    assignments,
    overloadedDates: [...overloadedDates],
    perDay,
  };
}

/** Share of tasks that were missed. Drives the "Threats" quadrant. */
export function backlogRatio(total: number, missed: number): number {
  if (total <= 0) return 0;
  return missed / total;
}
