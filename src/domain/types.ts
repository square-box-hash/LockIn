// Shared domain types. No imports from the DB or React layer: everything here
// must stay pure so it can be unit-tested and reused by the future Tauri shell.

export type Subject = 'Physics' | 'Chemistry' | 'Mathematics';
export type Level = 1 | 2 | 3;
export type Status = 'not_started' | 'in_progress' | 'revised' | 'mastered';

export const STATUSES: Status[] = ['not_started', 'in_progress', 'revised', 'mastered'];

export const STATUS_LABEL: Record<Status, string> = {
  not_started: 'Not started',
  in_progress: 'In progress',
  revised: 'Revised',
  mastered: 'Mastered',
};

export interface SyllabusNode {
  id: string;
  parentId: string | null;
  level: Level;
  name: string;
  subject: Subject | null; // only set on chapters and micro-topics
  weightage: number | null; // 1 low .. 3 high, chapters only
  sort: number;
}

export interface Progress {
  nodeId: string;
  status: Status;
  confidence: number; // 1..5
  step: number; // index into INTERVAL_LADDER
  ease: number; // SM-2 style ease factor
  intervalDays: number;
  reps: number;
  lapses: number;
  lastReviewedAt: string | null;
  dueAt: string | null;
}

export type Exam = 'main' | 'advanced' | 'archive' | 'demo';
export type QuestionType = 'single' | 'multi' | 'integer' | 'subjective';

export interface Question {
  id: string;
  subject: Subject;
  chapterId: string;
  topicId: string;
  exam: Exam;
  year: number | null;
  shift: string | null;
  difficulty: number; // 1..5
  qtype: QuestionType;
  stem: string; // LaTeX allowed inside $...$
  options: string[]; // empty for integer / subjective
  answer: string; // option index for single, comma list for multi, value for integer
  solution: string;
  /** Socratic level 1: the principle in play. */
  concept: string;
  /** Socratic level 2: the first setup step, no result. */
  hint: string;
  source: 'demo' | 'imported';
}

export type ErrorTag =
  | 'Conceptual Gap'
  | 'Silly Error'
  | 'Time Pressure'
  | 'Formula Forgotten';

export const ERROR_TAGS: ErrorTag[] = [
  'Conceptual Gap',
  'Silly Error',
  'Time Pressure',
  'Formula Forgotten',
];

export type PracticeMode = 'swot' | 'speed' | 'deep' | 'errors';

export interface Attempt {
  id: number;
  questionId: string;
  startedAt: string;
  endedAt: string;
  seconds: number;
  correct: boolean;
  guessed: boolean;
  chosen: string;
  errorTag: ErrorTag | null;
  mode: PracticeMode;
}

export type TaskKind = 'learn' | 'revise' | 'practice';
export type TaskStatus = 'pending' | 'done' | 'missed';

export interface Task {
  id: number;
  nodeId: string | null;
  date: string; // YYYY-MM-DD
  kind: TaskKind;
  minutes: number;
  status: TaskStatus;
  source: 'srs' | 'backlog' | 'swot' | 'manual';
  note: string | null;
}

export interface StudySession {
  id: number;
  startedAt: string;
  endedAt: string | null;
  plannedMinutes: number;
  completed: boolean;
  emergencyExit: boolean;
}

export type Quadrant = 'strengths' | 'weaknesses' | 'opportunities' | 'threats';

export interface SwotItem {
  id: string;
  quadrant: Quadrant;
  label: string;
  detail: string;
  nodeId: string | null;
  auto: boolean;
  metric: number | null;
}
