// SQLite (via sql.js / WASM) data layer.
//
// Why sql.js: the app has to run in a browser today and inside a Tauri shell
// later. sql.js gives real SQLite with the same schema in both places; when the
// Tauri build lands, this module is swapped for the tauri-plugin-sql driver and
// nothing above it changes. See docs/tauri-roadmap.md.

import initSqlJs, { type Database } from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';

import { SYLLABUS } from '../seed/syllabus';
import { DEMO_ROWS, demoQuestionId } from '../seed/questions';
import { chapterId, subjectId, topicId } from '../seed/ids';
import type {
  Attempt,
  ErrorTag,
  PracticeMode,
  Progress,
  Question,
  StudySession,
  SyllabusNode,
  Task,
  TaskKind,
  TaskStatus,
  Status,
} from '../domain/types';
import { isDue, isoDate, nextDueDate, review, type ReviewState } from '../domain/srs';
import { computeSwot, type SwotInput, type TopicStat } from '../domain/swot';
import type { BacklogItem, RedistributeResult } from '../domain/backlog';
import { redistribute } from '../domain/backlog';

const STORAGE_KEY = 'lockin.sqlite.v1';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS nodes (
  id TEXT PRIMARY KEY,
  parent_id TEXT,
  level INTEGER NOT NULL,
  name TEXT NOT NULL,
  subject TEXT,
  weightage INTEGER,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS progress (
  node_id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'not_started',
  confidence INTEGER NOT NULL DEFAULT 3,
  step INTEGER NOT NULL DEFAULT 0,
  ease REAL NOT NULL DEFAULT 2.5,
  interval_days REAL NOT NULL DEFAULT 0,
  reps INTEGER NOT NULL DEFAULT 0,
  lapses INTEGER NOT NULL DEFAULT 0,
  last_reviewed_at TEXT,
  due_at TEXT
);

CREATE TABLE IF NOT EXISTS questions (
  id TEXT PRIMARY KEY,
  subject TEXT NOT NULL,
  chapter_id TEXT NOT NULL,
  topic_id TEXT NOT NULL,
  exam TEXT NOT NULL,
  year INTEGER,
  shift TEXT,
  difficulty INTEGER NOT NULL DEFAULT 3,
  qtype TEXT NOT NULL,
  stem TEXT NOT NULL,
  options TEXT NOT NULL DEFAULT '[]',
  answer TEXT NOT NULL,
  solution TEXT NOT NULL DEFAULT '',
  concept TEXT NOT NULL DEFAULT '',
  hint TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'imported'
);

CREATE TABLE IF NOT EXISTS attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question_id TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT NOT NULL,
  seconds INTEGER NOT NULL DEFAULT 0,
  correct INTEGER NOT NULL DEFAULT 0,
  guessed INTEGER NOT NULL DEFAULT 0,
  chosen TEXT NOT NULL DEFAULT '',
  error_tag TEXT,
  mode TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  node_id TEXT,
  date TEXT NOT NULL,
  kind TEXT NOT NULL,
  minutes INTEGER NOT NULL DEFAULT 30,
  status TEXT NOT NULL DEFAULT 'pending',
  source TEXT NOT NULL DEFAULT 'manual',
  note TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  planned_minutes INTEGER NOT NULL,
  completed INTEGER NOT NULL DEFAULT 0,
  emergency_exit INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS swot_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quadrant TEXT NOT NULL,
  text TEXT NOT NULL,
  node_id TEXT,
  created_at TEXT NOT NULL,
  resolved INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_attempts_question ON attempts(question_id);
CREATE INDEX IF NOT EXISTS idx_tasks_date ON tasks(date);
CREATE INDEX IF NOT EXISTS idx_questions_topic ON questions(topic_id);
`;

let db: Database | null = null;

function b64encode(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function b64decode(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function persist(): void {
  if (!db) return;
  try {
    const bytes = db.export();
    localStorage.setItem(STORAGE_KEY, b64encode(bytes));
  } catch (err) {
    console.error('[lockin] could not persist database', err);
  }
}

function handle(): Database {
  if (!db) throw new Error('Database not initialised. Call initDatabase() first.');
  return db;
}

function rows<T>(sql: string, params: (string | number | null)[] = []): T[] {
  const stmt = handle().prepare(sql);
  stmt.bind(params);
  const out: T[] = [];
  while (stmt.step()) out.push(stmt.getAsObject() as T);
  stmt.free();
  return out;
}

function run(sql: string, params: (string | number | null)[] = []): void {
  handle().run(sql, params);
}

// ---------------------------------------------------------------- bootstrap

export async function initDatabase(): Promise<void> {
  const SQL = await initSqlJs({ locateFile: () => wasmUrl });
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved) {
    db = new SQL.Database(b64decode(saved));
    db.run(SCHEMA);
    const seeded = rows<{ value: string }>("SELECT value FROM meta WHERE key = 'seed_version'");
    if (seeded[0]?.value !== '1') seedContent();
  } else {
    db = new SQL.Database();
    db.run(SCHEMA);
    seedContent();
  }
  persist();
}

function seedContent(): void {
  const insertNode = (n: SyllabusNode) =>
    run(
      `INSERT OR REPLACE INTO nodes (id, parent_id, level, name, subject, weightage, sort)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [n.id, n.parentId, n.level, n.name, n.subject, n.weightage, n.sort],
    );

  let subjectSort = 0;
  for (const subject of SYLLABUS) {
    const sid = subjectId(subject.subject);
    insertNode({ id: sid, parentId: null, level: 1, name: subject.subject, subject: null, weightage: null, sort: subjectSort++ });

    let chapterSort = 0;
    for (const chapter of subject.chapters) {
      const cid = chapterId(subject.subject, chapter.name);
      insertNode({
        id: cid,
        parentId: sid,
        level: 2,
        name: chapter.name,
        subject: subject.subject,
        weightage: chapter.weightage,
        sort: chapterSort++,
      });
      let topicSort = 0;
      for (const topic of chapter.topics) {
        const tid = topicId(subject.subject, chapter.name, topic);
        insertNode({
          id: tid,
          parentId: cid,
          level: 3,
          name: topic,
          subject: subject.subject,
          weightage: null,
          sort: topicSort++,
        });
        run(
          `INSERT OR IGNORE INTO progress (node_id, status, confidence, step, ease, interval_days, reps, lapses)
           VALUES (?, 'not_started', 3, 0, 2.5, 0, 0, 0)`,
          [tid],
        );
      }
    }
  }

  DEMO_ROWS.forEach((row, index) => {
    const cid = chapterId(row.subject, row.chapter);
    const tid = topicId(row.subject, row.chapter, row.topic);
    run(
      `INSERT OR REPLACE INTO questions
       (id, subject, chapter_id, topic_id, exam, year, shift, difficulty, qtype, stem, options, answer, solution, concept, hint, source)
       VALUES (?, ?, ?, ?, 'demo', NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 'demo')`,
      [
        demoQuestionId(index),
        row.subject,
        cid,
        tid,
        row.difficulty,
        row.qtype,
        row.stem,
        JSON.stringify(row.options),
        row.answer,
        row.solution,
        row.concept,
        row.hint,
      ],
    );
  });

  run("INSERT OR REPLACE INTO meta (key, value) VALUES ('seed_version', '1')");
  run("INSERT OR REPLACE INTO meta (key, value) VALUES ('created_at', ?)", [new Date().toISOString()]);
}

// ------------------------------------------------------------------ syllabus

export function allNodes(): SyllabusNode[] {
  return rows<{
    id: string;
    parent_id: string | null;
    level: number;
    name: string;
    subject: string | null;
    weightage: number | null;
    sort: number;
  }>('SELECT * FROM nodes ORDER BY level, sort, name').map((r) => ({
    id: r.id,
    parentId: r.parent_id,
    level: r.level as 1 | 2 | 3,
    name: r.name,
    subject: r.subject as SyllabusNode['subject'],
    weightage: r.weightage,
    sort: r.sort,
  }));
}

export function progressMap(): Record<string, Progress> {
  return Object.fromEntries(
    rows<{
      node_id: string;
      status: string;
      confidence: number;
      step: number;
      ease: number;
      interval_days: number;
      reps: number;
      lapses: number;
      last_reviewed_at: string | null;
      due_at: string | null;
    }>('SELECT * FROM progress').map((r) => [
      r.node_id,
      {
        nodeId: r.node_id,
        status: r.status as Status,
        confidence: r.confidence,
        step: r.step,
        ease: r.ease,
        intervalDays: r.interval_days,
        reps: r.reps,
        lapses: r.lapses,
        lastReviewedAt: r.last_reviewed_at,
        dueAt: r.due_at,
      },
    ]),
  );
}

export function setTopicStatus(nodeId: string, status: Status): void {
  run('UPDATE progress SET status = ? WHERE node_id = ?', [status, nodeId]);
  persist();
}

export function setConfidence(nodeId: string, confidence: number): void {
  run('UPDATE progress SET confidence = ? WHERE node_id = ?', [Math.min(5, Math.max(1, confidence)), nodeId]);
  persist();
}

/**
 * Grade a review. Drives the ladder from confidence + correctness and writes the
 * next due date. Confidence is also stored on the topic itself.
 */
export function gradeReview(
  nodeId: string,
  outcome: { correct: boolean; guessed?: boolean; confidence: number },
): Progress {
  const current = progressMap()[nodeId];
  const state: ReviewState = current
    ? { step: current.step, ease: current.ease, intervalDays: current.intervalDays, reps: current.reps, lapses: current.lapses }
    : { step: 0, ease: 2.5, intervalDays: 0, reps: 0, lapses: 0 };
  const next = review(state, outcome);
  const due = nextDueDate(next);
  const now = new Date().toISOString();
  const status: Status = outcome.correct && outcome.confidence >= 4 ? 'mastered' : 'revised';

  run(
    `UPDATE progress SET status = ?, confidence = ?, step = ?, ease = ?, interval_days = ?,
       reps = ?, lapses = ?, last_reviewed_at = ?, due_at = ? WHERE node_id = ?`,
    [status, outcome.confidence, next.step, next.ease, next.intervalDays, next.reps, next.lapses, now, due, nodeId],
  );
  persist();
  return {
    nodeId,
    status,
    confidence: outcome.confidence,
    step: next.step,
    ease: next.ease,
    intervalDays: next.intervalDays,
    reps: next.reps,
    lapses: next.lapses,
    lastReviewedAt: now,
    dueAt: due,
  };
}

export function dueTopics(now: Date = new Date()): SyllabusNode[] {
  const progress = progressMap();
  return allNodes()
    .filter((n) => n.level === 3)
    .filter((n) => {
      const p = progress[n.id];
      if (!p) return false;
      if (p.status === 'not_started') return false;
      return isDue(p.dueAt, now);
    });
}

export function untouchedTopics(): SyllabusNode[] {
  const progress = progressMap();
  return allNodes()
    .filter((n) => n.level === 3)
    .filter((n) => (progress[n.id]?.status ?? 'not_started') === 'not_started');
}

// --------------------------------------------------------------------- tasks

export function createTask(input: {
  nodeId: string | null;
  date: string;
  kind: TaskKind;
  minutes: number;
  source: Task['source'];
  note?: string | null;
}): void {
  run(
    `INSERT INTO tasks (node_id, date, kind, minutes, status, source, note)
     VALUES (?, ?, ?, ?, 'pending', ?, ?)`,
    [input.nodeId, input.date, input.kind, input.minutes, input.source, input.note ?? null],
  );
  persist();
}

export function tasksByDate(date: string): Task[] {
  return rows<{
    id: number;
    node_id: string | null;
    date: string;
    kind: string;
    minutes: number;
    status: string;
    source: string;
    note: string | null;
  }>('SELECT * FROM tasks WHERE date = ? ORDER BY id', [date]).map((r) => ({
    id: r.id,
    nodeId: r.node_id,
    date: r.date,
    kind: r.kind as TaskKind,
    minutes: r.minutes,
    status: r.status as TaskStatus,
    source: r.source as Task['source'],
    note: r.note,
  }));
}

export function setTaskStatus(id: number, status: TaskStatus): void {
  run('UPDATE tasks SET status = ? WHERE id = ?', [status, id]);
  persist();
}

export function allTasks(): Task[] {
  return rows<{
    id: number;
    node_id: string | null;
    date: string;
    kind: string;
    minutes: number;
    status: string;
    source: string;
    note: string | null;
  }>('SELECT * FROM tasks ORDER BY date, id').map((r) => ({
    id: r.id,
    nodeId: r.node_id,
    date: r.date,
    kind: r.kind as TaskKind,
    minutes: r.minutes,
    status: r.status as TaskStatus,
    source: r.source as Task['source'],
    note: r.note,
  }));
}

/** Tasks dated before today that are still pending become 'missed'. */
export function sweepMissedTasks(now: Date = new Date()): number {
  const today = isoDate(now);
  const before = rows<{ n: number }>(
    "SELECT COUNT(*) AS n FROM tasks WHERE status = 'pending' AND date < ?",
    [today],
  )[0]?.n ?? 0;
  run("UPDATE tasks SET status = 'missed' WHERE status = 'pending' AND date < ?", [today]);
  persist();
  return before;
}

export function missedTasks(): Task[] {
  return allTasks().filter((t) => t.status === 'missed');
}

export function redistributeBacklog(windowDays: number, dailyCapacityMinutes: number): RedistributeResult {
  const missed = missedTasks();
  const items: BacklogItem[] = missed.map((t) => ({ id: t.id, nodeId: t.nodeId, kind: t.kind, minutes: t.minutes }));

  const loadByDate: Record<string, number> = {};
  const start = isoDate(new Date(Date.now() + 86_400_000));
  for (let i = 0; i < 7; i++) {
    const d = new Date(`${start}T00:00:00`);
    d.setDate(d.getDate() + i);
    const key = isoDate(d);
    loadByDate[key] = tasksByDate(key)
      .filter((t) => t.status === 'pending')
      .reduce((sum, t) => sum + t.minutes, 0);
  }

  const result = redistribute(items, {
    startDate: start,
    windowDays,
    dailyCapacityMinutes,
    loadByDate,
  });

  for (const a of result.assignments) {
    run("UPDATE tasks SET date = ?, status = 'pending', source = 'backlog' WHERE id = ?", [a.date, a.taskId]);
  }
  persist();
  return result;
}

// ----------------------------------------------------------------- questions

interface QuestionRow {
  id: string;
  subject: string;
  chapter_id: string;
  topic_id: string;
  exam: string;
  year: number | null;
  shift: string | null;
  difficulty: number;
  qtype: string;
  stem: string;
  options: string;
  answer: string;
  solution: string;
  concept: string;
  hint: string;
  source: string;
}

function mapQuestion(r: QuestionRow): Question {
  return {
    id: r.id,
    subject: r.subject as Question['subject'],
    chapterId: r.chapter_id,
    topicId: r.topic_id,
    exam: r.exam as Question['exam'],
    year: r.year,
    shift: r.shift,
    difficulty: r.difficulty,
    qtype: r.qtype as Question['qtype'],
    stem: r.stem,
    options: JSON.parse(r.options || '[]') as string[],
    answer: r.answer,
    solution: r.solution,
    concept: r.concept,
    hint: r.hint,
    source: r.source as Question['source'],
  };
}

export function allQuestions(): Question[] {
  return rows<QuestionRow>('SELECT * FROM questions ORDER BY id').map(mapQuestion);
}

export function questionCount(): number {
  return rows<{ n: number }>('SELECT COUNT(*) AS n FROM questions')[0]?.n ?? 0;
}

export function recordAttempt(input: {
  questionId: string;
  startedAt: string;
  endedAt: string;
  seconds: number;
  correct: boolean;
  guessed: boolean;
  chosen: string;
  errorTag: ErrorTag | null;
  mode: PracticeMode;
}): void {
  run(
    `INSERT INTO attempts (question_id, started_at, ended_at, seconds, correct, guessed, chosen, error_tag, mode)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.questionId,
      input.startedAt,
      input.endedAt,
      Math.round(input.seconds),
      input.correct ? 1 : 0,
      input.guessed ? 1 : 0,
      input.chosen,
      input.errorTag,
      input.mode,
    ],
  );
  persist();
}

export function allAttempts(): Attempt[] {
  return rows<{
    id: number;
    question_id: string;
    started_at: string;
    ended_at: string;
    seconds: number;
    correct: number;
    guessed: number;
    chosen: string;
    error_tag: string | null;
    mode: string;
  }>('SELECT * FROM attempts ORDER BY id').map((r) => ({
    id: r.id,
    questionId: r.question_id,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    seconds: r.seconds,
    correct: r.correct === 1,
    guessed: r.guessed === 1,
    chosen: r.chosen,
    errorTag: r.error_tag as ErrorTag | null,
    mode: r.mode as PracticeMode,
  }));
}

/** Per-micro-topic attempt statistics, the raw material for SWOT. */
export function topicStats(): Record<string, TopicStat> {
  const questions = allQuestions();
  const byId = new Map(questions.map((q) => [q.id, q]));
  const stats: Record<string, TopicStat> = {};
  for (const a of allAttempts()) {
    const q = byId.get(a.questionId);
    if (!q) continue;
    const entry = stats[q.topicId] ?? { attempts: 0, correct: 0, tagCounts: {} };
    entry.attempts += 1;
    if (a.correct) entry.correct += 1;
    if (a.errorTag) entry.tagCounts[a.errorTag] = (entry.tagCounts[a.errorTag] ?? 0) + 1;
    stats[q.topicId] = entry;
  }
  return stats;
}

export function lastAttempts(): Record<string, { endedAt: string; correct: boolean }> {
  const out: Record<string, { endedAt: string; correct: boolean }> = {};
  for (const a of allAttempts()) {
    const existing = out[a.questionId];
    if (!existing || a.endedAt > existing.endedAt) {
      out[a.questionId] = { endedAt: a.endedAt, correct: a.correct };
    }
  }
  return out;
}

// ------------------------------------------------------------------ sessions

export function createSession(plannedMinutes: number): number {
  run('INSERT INTO sessions (started_at, planned_minutes, completed, emergency_exit) VALUES (?, ?, 0, 0)', [
    new Date().toISOString(),
    Math.round(plannedMinutes),
  ]);
  const id = rows<{ id: number }>('SELECT last_insert_rowid() AS id')[0]?.id ?? 0;
  persist();
  return id;
}

export function endSession(id: number, completed: boolean, emergencyExit: boolean): void {
  run('UPDATE sessions SET ended_at = ?, completed = ?, emergency_exit = ? WHERE id = ?', [
    new Date().toISOString(),
    completed ? 1 : 0,
    emergencyExit ? 1 : 0,
    id,
  ]);
  persist();
}

export function allSessions(): StudySession[] {
  return rows<{
    id: number;
    started_at: string;
    ended_at: string | null;
    planned_minutes: number;
    completed: number;
    emergency_exit: number;
  }>('SELECT * FROM sessions ORDER BY id DESC').map((r) => ({
    id: r.id,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    plannedMinutes: r.planned_minutes,
    completed: r.completed === 1,
    emergencyExit: r.emergency_exit === 1,
  }));
}

// ---------------------------------------------------------------------- swot

export function buildSwotInput(now: Date = new Date()): SwotInput {
  const nodes = allNodes();
  const chapters = new Map(nodes.filter((n) => n.level === 2).map((n) => [n.id, n]));
  const topics = nodes
    .filter((n) => n.level === 3)
    .map((n) => {
      const chapter = n.parentId ? chapters.get(n.parentId) : undefined;
      return {
        id: n.id,
        name: n.name,
        chapterId: n.parentId ?? '',
        chapterName: chapter?.name ?? '',
        subject: n.subject ?? '',
        weightage: chapter?.weightage ?? null,
      };
    });

  const progress = progressMap();
  const tasks = allTasks();
  return {
    topics,
    progress: Object.fromEntries(
      Object.entries(progress).map(([id, p]) => [id, { status: p.status, confidence: p.confidence }]),
    ),
    stats: topicStats(),
    tasks: {
      total: tasks.length,
      missed: tasks.filter((t) => t.status === 'missed').length,
    },
    sessions: allSessions().map((s) => ({
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      completed: s.completed,
      emergencyExit: s.emergencyExit,
    })),
    now,
  };
}

export function swotSnapshot(now: Date = new Date()) {
  return computeSwot(buildSwotInput(now));
}

// ------------------------------------------------------------ notes & backup

export function addSwotNote(quadrant: string, text: string, nodeId: string | null): void {
  run('INSERT INTO swot_notes (quadrant, text, node_id, created_at, resolved) VALUES (?, ?, ?, ?, 0)', [
    quadrant,
    text,
    nodeId,
    new Date().toISOString(),
  ]);
  persist();
}

export function swotNotes(): { id: number; quadrant: string; text: string; nodeId: string | null; createdAt: string }[] {
  return rows<{ id: number; quadrant: string; text: string; node_id: string | null; created_at: string }>(
    'SELECT * FROM swot_notes WHERE resolved = 0 ORDER BY id DESC',
  ).map((r) => ({ id: r.id, quadrant: r.quadrant, text: r.text, nodeId: r.node_id, createdAt: r.created_at }));
}

export function deleteSwotNote(id: number): void {
  run('DELETE FROM swot_notes WHERE id = ?', [id]);
  persist();
}

export function exportJson(): string {
  const payload = {
    app: 'LockIn',
    exportedAt: new Date().toISOString(),
    nodes: allNodes(),
    progress: progressMap(),
    questions: allQuestions(),
    attempts: allAttempts(),
    tasks: allTasks(),
    sessions: allSessions(),
    notes: swotNotes(),
  };
  return JSON.stringify(payload, null, 2);
}

export function importQuestions(raw: string): { added: number; skipped: number } {
  const parsed = JSON.parse(raw) as unknown;
  const list = Array.isArray(parsed) ? parsed : (parsed as { questions?: unknown[] }).questions;
  if (!Array.isArray(list)) throw new Error('Expected a JSON array of questions, or an object with a "questions" array.');

  const known = new Set(allNodes().map((n) => n.id));
  let added = 0;
  let skipped = 0;

  for (const item of list as Record<string, unknown>[]) {
    const subject = String(item.subject ?? '');
    const chapterName = String(item.chapter ?? '');
    const topicName = String(item.topic ?? '');
    const cid = chapterId(subject, chapterName);
    const tid = topicId(subject, chapterName, topicName);
    if (!known.has(cid) || !known.has(tid)) {
      skipped += 1;
      continue;
    }
    run(
      `INSERT OR REPLACE INTO questions
       (id, subject, chapter_id, topic_id, exam, year, shift, difficulty, qtype, stem, options, answer, solution, concept, hint, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'imported')`,
      [
        String(item.id ?? `imp-${Date.now()}-${added}`),
        subject,
        cid,
        tid,
        String(item.exam ?? 'main'),
        item.year == null ? null : Number(item.year),
        item.shift == null ? null : String(item.shift),
        Number(item.difficulty ?? 3),
        String(item.qtype ?? 'single'),
        String(item.stem ?? ''),
        JSON.stringify(item.options ?? []),
        String(item.answer ?? ''),
        String(item.solution ?? ''),
        String(item.concept ?? ''),
        String(item.hint ?? ''),
      ],
    );
    added += 1;
  }
  persist();
  return { added, skipped };
}

export function resetDatabase(): void {
  localStorage.removeItem(STORAGE_KEY);
  db = null;
}
