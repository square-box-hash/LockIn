import { useMemo, useState } from 'react';
import { useApp } from '../context';
import { allNodes, progressMap, setConfidence, setTopicStatus } from '../db/api';
import { STATUSES, STATUS_LABEL, type Status, type Subject } from '../domain/types';
import { daysOverdue, isoDate, addDays } from '../domain/srs';
import { MathText } from '../components/MathText';

const SUBJECTS: Subject[] = ['Physics', 'Chemistry', 'Mathematics'];

const STATUS_CLASS: Record<Status, string> = {
  mastered: 'mastered',
  revised: 'revised',
  in_progress: 'not_started',
  not_started: 'not_started',
};

const STATUS_TINT: Record<Status, { bg: string; fg: string }> = {
  mastered: { bg: 'var(--lime-soft)', fg: 'var(--lime-ink)' },
  revised: { bg: 'var(--green-soft)', fg: '#2f4a12' },
  in_progress: { bg: 'var(--lilac)', fg: 'var(--violet-ink)' },
  not_started: { bg: 'var(--lilac)', fg: 'var(--violet-ink)' },
};

/** Weighted completion of a chapter: mastered counts fully, revised 70%, in progress 35%. */
function chapterPercent(statuses: Status[]): number {
  if (statuses.length === 0) return 0;
  const score = statuses.reduce((sum, s) => {
    if (s === 'mastered') return sum + 1;
    if (s === 'revised') return sum + 0.7;
    if (s === 'in_progress') return sum + 0.35;
    return sum;
  }, 0);
  return Math.round((score / statuses.length) * 100);
}

export default function Syllabus() {
  const { version, refresh } = useApp();
  const [subject, setSubject] = useState<Subject>('Physics');
  const [selectedChapter, setSelectedChapter] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const data = useMemo(() => {
    const nodes = allNodes();
    const progress = progressMap();
    const chapters = nodes.filter((n) => n.level === 2);
    const topics = nodes.filter((n) => n.level === 3);
    return { nodes, progress, chapters, topics };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  const chapters = data.chapters.filter((c) => c.subject === subject);
  const q = query.trim().toLowerCase();

  const rows = chapters
    .map((chapter) => {
      const topics = data.topics.filter((t) => t.parentId === chapter.id);
      const statuses = topics.map((t) => (data.progress[t.id]?.status ?? 'not_started') as Status);
      return { chapter, topics, pct: chapterPercent(statuses) };
    })
    .filter((r) => q === '' || r.chapter.name.toLowerCase().includes(q));

  const active =
    rows.find((r) => r.chapter.id === selectedChapter) ??
    rows.find((r) => r.pct > 0 && r.pct < 100) ??
    rows[0];

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">
            {data.chapters.length} chapters · {data.topics.length} micro-topics
          </div>
          <h1>Syllabus</h1>
        </div>
        <input
          type="search"
          placeholder="Filter chapters…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ maxWidth: 240 }}
        />
      </div>

      <div className="pill-tabs">
        {SUBJECTS.map((s) => (
          <button
            key={s}
            className={`pill-tab${subject === s ? ' active' : ''}`}
            onClick={() => {
              setSubject(s);
              setSelectedChapter(null);
            }}
          >
            {s}
          </button>
        ))}
      </div>

      <div className="grid" style={{ gridTemplateColumns: '1fr 1.05fr', alignItems: 'start' }}>
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
          {rows.length === 0 && <div className="empty">No chapters match “{query}”.</div>}
          {rows.map(({ chapter, pct }) => (
            <button
              key={chapter.id}
              className={`chapter-row${pct < 50 && pct > 0 ? ' needs' : ''}${active?.chapter.id === chapter.id ? ' selected' : ''}`}
              onClick={() => setSelectedChapter(chapter.id)}
            >
              <div className="top">
                <span className="name">{chapter.name}</span>
                <span className="pct">{pct}%</span>
              </div>
              <div className="bar-track">
                <div className={`bar-fill${pct < 50 ? ' orange' : ''}`} style={{ width: `${pct}%` }} />
              </div>
            </button>
          ))}
        </div>

        <div className="card">
          {!active ? (
            <div className="empty">Select a chapter to see its micro-topics.</div>
          ) : (
            <>
              <div className="row between" style={{ marginBottom: 14, alignItems: 'baseline' }}>
                <h2 style={{ margin: 0, fontSize: 19 }}>{active.chapter.name}</h2>
                <span className="tiny dim" style={{ whiteSpace: 'nowrap' }}>
                  {active.chapter.weightage === 3 ? 'High-yield' : 'Standard'} · weightage {active.chapter.weightage ?? 1}
                </span>
              </div>

              <div className="grid" style={{ gap: 8 }}>
                {active.topics.map((topic) => {
                  const p = data.progress[topic.id];
                  const status = (p?.status ?? 'not_started') as Status;
                  const overdue = daysOverdue(p?.dueAt ?? null);
                  const nextReview = p?.dueAt
                    ? overdue > 0
                      ? `Due ${overdue}d ago`
                      : p.dueAt.slice(0, 10) === isoDate(new Date())
                        ? 'Due today'
                        : `Next review in ${Math.max(1, Math.round((new Date(p.dueAt).getTime() - Date.now()) / 86_400_000))} days`
                    : 'Not scheduled';

                  return (
                    <div key={topic.id} className="topic-row">
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="name">
                          <MathText text={topic.name} />
                        </div>
                        <div className="meta">{nextReview}</div>
                      </div>

                      <div className="dots" title="Confidence 1-5">
                        {[1, 2, 3, 4, 5].map((c) => (
                          <button
                            key={c}
                            className={`dot${(p?.confidence ?? 0) >= c ? ' on' : ''}`}
                            onClick={() => {
                              setConfidence(topic.id, c);
                              refresh();
                            }}
                            aria-label={`Set confidence ${c}`}
                          />
                        ))}
                      </div>

                      <select
                        value={status}
                        onChange={(e) => {
                          setTopicStatus(topic.id, e.target.value as Status);
                          refresh();
                        }}
                        className={`status-pill ${STATUS_CLASS[status]}`}
                        style={{
                          width: 'auto',
                          background: STATUS_TINT[status].bg,
                          color: STATUS_TINT[status].fg,
                          border: 0,
                          padding: '5px 26px 5px 12px',
                          fontSize: 11.5,
                          fontWeight: 650,
                          borderRadius: 999,
                        }}
                      >
                        {STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {STATUS_LABEL[s]}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>

              <p className="tiny dim" style={{ marginTop: 14, marginBottom: 0 }}>
                Confidence 1-2 flags the topic for SWOT weaknesses. Marking it <b>Mastered</b> moves it to strengths. The
                revision ladder is 1, 3, 7, 21, then 45 days — next check{' '}
                {isoDate(addDays(new Date(), 1)).slice(5)}.
              </p>
            </>
          )}
        </div>
      </div>
    </>
  );
}
