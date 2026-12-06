// Dynamic SWOT engine. Every quadrant is derived from live data on each render
// (plus optional manual notes), so it can never drift out of date like a static
// text box would. Pure: no DB, no React.

import type { Quadrant, Status, SwotItem } from './types';
import { backlogRatio } from './backlog';

export interface TopicStat {
  attempts: number;
  correct: number;
  tagCounts: Record<string, number>;
}

export interface TopicRef {
  id: string;
  name: string;
  chapterId: string;
  chapterName: string;
  subject: string;
  weightage: number | null;
}

export interface ProgressRef {
  status: Status;
  confidence: number;
}

export interface SessionRef {
  startedAt: string; // ISO
  endedAt: string | null;
  completed: boolean;
  emergencyExit: boolean;
}

export interface SwotInput {
  topics: TopicRef[];
  progress: Record<string, ProgressRef>;
  stats: Record<string, TopicStat>;
  tasks: { total: number; missed: number };
  sessions: SessionRef[];
  now: Date;
}

export interface SwotResult {
  items: SwotItem[];
  counts: Record<Quadrant, number>;
  /** Raw numbers behind the Threats quadrant, for the dashboard. */
  threats: {
    backlogRatio: number;
    earlyExits7d: number;
    lateNight14d: number;
  };
}

export const RULES = {
  strengthAccuracy: 0.8,
  strengthMinAttempts: 15,
  weaknessAccuracy: 0.5,
  weaknessMinAttempts: 5,
  weaknessConfidence: 2,
  recurringTagCount: 3,
  highWeightage: 3,
  backlogThreatRatio: 0.2,
  earlyExitThreatCount: 2,
  lateNightThreatCount: 3,
  maxPerQuadrant: 14,
};

const DAY = 86_400_000;

function accuracy(stat: TopicStat | undefined): number | null {
  if (!stat || stat.attempts === 0) return null;
  return stat.correct / stat.attempts;
}

function daysAgo(iso: string, now: Date): number {
  return (now.getTime() - new Date(iso).getTime()) / DAY;
}

/** A session is "late night" if it starts at 23:00 or later, or before 04:00. */
export function isLateNight(startedAt: string): boolean {
  const h = new Date(startedAt).getHours();
  return h >= 23 || h < 4;
}

export function computeSwot(input: SwotInput): SwotResult {
  const items: SwotItem[] = [];

  for (const topic of input.topics) {
    const prog = input.progress[topic.id];
    const stat = input.stats[topic.id];
    const acc = accuracy(stat);
    const started = prog ? prog.status !== 'not_started' : false;
    const label = `${topic.chapterName} → ${topic.name}`;

    // Strengths: mastered, or genuinely high accuracy over a real sample.
    if (prog?.status === 'mastered') {
      items.push({
        id: `s-${topic.id}`,
        quadrant: 'strengths',
        label,
        detail: `Mastered · confidence ${prog.confidence}/5${acc !== null ? ` · ${Math.round(acc * 100)}% accuracy` : ''}`,
        nodeId: topic.id,
        auto: true,
        metric: acc !== null ? acc * 100 : prog.confidence * 20,
      });
    } else if (stat && stat.attempts >= RULES.strengthMinAttempts && acc !== null && acc >= RULES.strengthAccuracy) {
      items.push({
        id: `s-${topic.id}`,
        quadrant: 'strengths',
        label,
        detail: `${Math.round(acc * 100)}% accuracy over ${stat.attempts} attempts`,
        nodeId: topic.id,
        auto: true,
        metric: acc * 100,
      });
    }

    // Weaknesses: low accuracy, low confidence, or a repeating error pattern.
    if (started) {
      const reasons: string[] = [];
      let severity = 0;
      if (stat && stat.attempts >= RULES.weaknessMinAttempts && acc !== null && acc < RULES.weaknessAccuracy) {
        reasons.push(`${Math.round(acc * 100)}% accuracy over ${stat.attempts} attempts`);
        severity = Math.max(severity, (1 - acc) * 100);
      }
      if (prog && prog.confidence <= RULES.weaknessConfidence) {
        reasons.push(`confidence ${prog.confidence}/5`);
        severity = Math.max(severity, (6 - prog.confidence) * 15);
      }
      if (stat) {
        const worst = Object.entries(stat.tagCounts).sort((a, b) => b[1] - a[1])[0];
        if (worst && worst[1] >= RULES.recurringTagCount) {
          reasons.push(`${worst[1]}× ${worst[0]}`);
          severity = Math.max(severity, 40 + worst[1] * 5);
        }
      }
      if (reasons.length > 0) {
        items.push({
          id: `w-${topic.id}`,
          quadrant: 'weaknesses',
          label,
          detail: reasons.join(' · '),
          nodeId: topic.id,
          auto: true,
          metric: severity,
        });
      }
    }
  }

  // Opportunities: high-weightage chapters with untouched or shaky coverage.
  const byChapter = new Map<string, { ref: TopicRef; open: number; total: number; reasons: string[] }>();
  for (const topic of input.topics) {
    const entry = byChapter.get(topic.chapterId) ?? { ref: topic, open: 0, total: 0, reasons: [] };
    entry.total += 1;
    const prog = input.progress[topic.id];
    const status = prog?.status ?? 'not_started';
    if (status === 'not_started') {
      entry.open += 1;
      entry.reasons.push(`${topic.name} not started`);
    } else if (status === 'revised' || (prog && prog.confidence <= 3 && status !== 'mastered')) {
      entry.open += 1;
      entry.reasons.push(`${topic.name} needs revision`);
    }
    byChapter.set(topic.chapterId, entry);
  }
  for (const [chapterId, entry] of byChapter) {
    const weight = entry.ref.weightage ?? 1;
    if (weight < RULES.highWeightage || entry.open === 0) continue;
    items.push({
      id: `o-${chapterId}`,
      quadrant: 'opportunities',
      label: `${entry.ref.subject} → ${entry.ref.chapterName}`,
      detail: `High weightage · ${entry.open}/${entry.total} micro-topics open · ${entry.reasons.slice(0, 2).join(', ')}`,
      nodeId: chapterId,
      auto: true,
      metric: weight * 100 + (entry.open / entry.total) * 50,
    });
  }

  // Threats: process signals, not content signals.
  const ratio = backlogRatio(input.tasks.total, input.tasks.missed);
  const earlyExits7d = input.sessions.filter(
    (s) => s.emergencyExit && daysAgo(s.startedAt, input.now) <= 7,
  ).length;
  const lateNight14d = input.sessions.filter(
    (s) => daysAgo(s.startedAt, input.now) <= 14 && isLateNight(s.startedAt),
  ).length;

  if (ratio > RULES.backlogThreatRatio) {
    items.push({
      id: 't-backlog',
      quadrant: 'threats',
      label: 'Backlog is outgrowing capacity',
      detail: `${input.tasks.missed} of ${input.tasks.total} tasks missed (${Math.round(ratio * 100)}%). Run the Backlog Redistributor.`,
      nodeId: null,
      auto: true,
      metric: ratio * 100,
    });
  }
  if (earlyExits7d >= RULES.earlyExitThreatCount) {
    items.push({
      id: 't-exits',
      quadrant: 'threats',
      label: 'Repeated early exits from Study Mode',
      detail: `${earlyExits7d} emergency exits in the last 7 days. Focus endurance is the bottleneck, not content.`,
      nodeId: null,
      auto: true,
      metric: earlyExits7d * 20,
    });
  }
  if (lateNight14d >= RULES.lateNightThreatCount) {
    items.push({
      id: 't-late',
      quadrant: 'threats',
      label: 'Late-night fatigue pattern',
      detail: `${lateNight14d} sessions started after 23:00 in the last 14 days. Move heavy repair work to morning hours.`,
      nodeId: null,
      auto: true,
      metric: lateNight14d * 15,
    });
  }

  const order: Quadrant[] = ['strengths', 'weaknesses', 'opportunities', 'threats'];
  const trimmed = order.flatMap((q) =>
    items
      .filter((i) => i.quadrant === q)
      .sort((a, b) => (b.metric ?? 0) - (a.metric ?? 0))
      .slice(0, RULES.maxPerQuadrant),
  );

  const counts = {
    strengths: trimmed.filter((i) => i.quadrant === 'strengths').length,
    weaknesses: trimmed.filter((i) => i.quadrant === 'weaknesses').length,
    opportunities: trimmed.filter((i) => i.quadrant === 'opportunities').length,
    threats: trimmed.filter((i) => i.quadrant === 'threats').length,
  } as Record<Quadrant, number>;

  return { items: trimmed, counts, threats: { backlogRatio: ratio, earlyExits7d, lateNight14d } };
}
