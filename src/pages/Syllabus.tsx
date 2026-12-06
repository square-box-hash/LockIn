import { useMemo, useState } from 'react';
import { useApp } from '../context';
import { allNodes, progressMap, setConfidence, setTopicStatus } from '../db/api';
import { STATUSES, STATUS_LABEL, type Status } from '../domain/types';
import { daysOverdue } from '../domain/srs';
import { MathText } from '../components/MathText';

export default function Syllabus() {
  const { version, refresh, toast } = useApp();
  const [openSubjects, setOpenSubjects] = useState<Record<string, boolean>>({});
  const [openChapters, setOpenChapters] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState('');

  const data = useMemo(() => {
    const nodes = allNodes();
    const progress = progressMap();
    const subjects = nodes.filter((n) => n.level === 1);
    const chapters = nodes.filter((n) => n.level === 2);
    const topics = nodes.filter((n) => n.level === 3);
    return { nodes, progress, subjects, chapters, topics };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  const stats = useMemo(() => {
    const bySubject = new Map<string, { total: number; mastered: number; inProgress: number }>();
    for (const topic of data.topics) {
      const chapter = data.nodes.find((n) => n.id === topic.parentId);
      if (!chapter?.parentId) continue;
      const entry = bySubject.get(chapter.parentId) ?? { total: 0, mastered: 0, inProgress: 0 };
      entry.total += 1;
      const p = data.progress[topic.id];
      if (p?.status === 'mastered') entry.mastered += 1;
      if (p && p.status !== 'not_started') entry.inProgress += 1;
      bySubject.set(chapter.parentId, entry);
    }
    return bySubject;
  }, [data]);

  const q = query.trim().toLowerCase();
  const matches = (name: string) => q.length === 0 || name.toLowerCase().includes(q);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Syllabus tracker</h1>
          <p>
            Three levels: subject → chapter → micro-topic. Status and confidence feed the revision ladder: a topic is
            scheduled 1, 3, 7, 21, then 45 days out, shortened when confidence is low and reset when you miss one.
          </p>
        </div>
      </div>

      <div className="grid cols-4" style={{ marginBottom: 18 }}>
        <div className="tile mint">
          <div className="stat-label">Mastered</div>
          <div className="stat-value">{data.topics.filter((t) => data.progress[t.id]?.status === 'mastered').length}</div>
          <div className="tiny dim">of {data.topics.length} micro-topics</div>
        </div>
        <div className="tile violet">
          <div className="stat-label">In progress</div>
          <div className="stat-value">
            {data.topics.filter((t) => {
              const st = data.progress[t.id]?.status;
              return st === 'in_progress' || st === 'revised';
            }).length}
          </div>
          <div className="tiny dim">touched at least once</div>
        </div>
        <div className="tile sky">
          <div className="stat-label">Chapters</div>
          <div className="stat-value">{data.chapters.length}</div>
          <div className="tiny dim">across 3 subjects</div>
        </div>
        <div className="tile orange">
          <div className="stat-label">Untouched</div>
          <div className="stat-value">{data.topics.filter((t) => (data.progress[t.id]?.status ?? 'not_started') === 'not_started').length}</div>
          <div className="tiny dim">not started yet</div>
        </div>
      </div>

      <div className="row" style={{ marginBottom: 14, gap: 10 }}>
        <input
          type="search"
          placeholder="Filter micro-topics…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ maxWidth: 340 }}
        />
        <button
          className="btn sm ghost"
          onClick={() => {
            const all: Record<string, boolean> = {};
            for (const s of data.subjects) all[s.id] = true;
            for (const c of data.chapters) all[c.id] = true;
            setOpenSubjects(all);
            setOpenChapters(all);
          }}
        >
          Expand all
        </button>
        <button className="btn sm ghost" onClick={() => { setOpenSubjects({}); setOpenChapters({}); }}>
          Collapse all
        </button>
      </div>

      {data.subjects.map((subject) => {
        const s = stats.get(subject.id);
        const subjectChapters = data.chapters.filter((c) => c.parentId === subject.id);
        const visible = subjectChapters.some(
          (c) => matches(c.name) || data.topics.some((t) => t.parentId === c.id && matches(t.name)),
        );
        if (!visible) return null;
        const isOpen = openSubjects[subject.id] ?? false;

        return (
          <div className="tree-subject" key={subject.id}>
            <button className="tree-subject-head" onClick={() => setOpenSubjects({ ...openSubjects, [subject.id]: !isOpen })}>
              <span className={`caret${isOpen ? ' open' : ''}`}>▶</span>
              <b>{subject.name}</b>
              <span className="chip">{s ? `${s.mastered}/${s.total} mastered` : '0 topics'}</span>
              {s && s.inProgress > 0 && <span className="chip blue">{s.inProgress} touched</span>}
            </button>

            {isOpen &&
              subjectChapters.map((chapter) => {
                const topics = data.topics.filter((t) => t.parentId === chapter.id);
                const visibleTopics = topics.filter((t) => matches(t.name) || matches(chapter.name));
                if (visibleTopics.length === 0) return null;
                const chapterOpen = openChapters[chapter.id] ?? q.length > 0;
                const mastered = topics.filter((t) => data.progress[t.id]?.status === 'mastered').length;

                return (
                  <div className="tree-chapter" key={chapter.id}>
                    <button
                      className="tree-chapter-head"
                      onClick={() => setOpenChapters({ ...openChapters, [chapter.id]: !chapterOpen })}
                    >
                      <span className={`caret${chapterOpen ? ' open' : ''}`}>▶</span>
                      <span style={{ flex: 1 }}>{chapter.name}</span>
                      {chapter.weightage === 3 && <span className="chip amber">high yield</span>}
                      <span className="chip">
                        {mastered}/{topics.length}
                      </span>
                    </button>

                    {chapterOpen &&
                      visibleTopics.map((topic) => {
                        const p = data.progress[topic.id];
                        const status = (p?.status ?? 'not_started') as Status;
                        const overdue = daysOverdue(p?.dueAt ?? null);
                        return (
                          <div className="tree-topic" key={topic.id}>
                            <span style={{ flex: 1, minWidth: 220 }}>
                              <MathText text={topic.name} />
                              {overdue > 0 && <span className="due-pill" style={{ marginLeft: 8 }}>{overdue}d late</span>}
                            </span>

                            <select
                              className="status-select"
                              value={status}
                              onChange={(e) => {
                                setTopicStatus(topic.id, e.target.value as Status);
                                refresh();
                              }}
                            >
                              {STATUSES.map((s) => (
                                <option key={s} value={s}>
                                  {STATUS_LABEL[s]}
                                </option>
                              ))}
                            </select>

                            <span className="confidence" title="Confidence 1-5">
                              {[1, 2, 3, 4, 5].map((c) => (
                                <button
                                  key={c}
                                  className={`conf-dot${(p?.confidence ?? 0) >= c ? ' on' : ''}${c <= 2 ? ' low' : ''}`}
                                  onClick={() => {
                                    setConfidence(topic.id, c);
                                    refresh();
                                  }}
                                  aria-label={`Set confidence ${c}`}
                                />
                              ))}
                            </span>

                            <span className="tiny dim" style={{ minWidth: 96, textAlign: 'right' }}>
                              {p?.dueAt ? `due ${p.dueAt.slice(5)}` : 'not scheduled'}
                            </span>
                          </div>
                        );
                      })}
                  </div>
                );
              })}
          </div>
        );
      })}

      <p className="small dim" style={{ marginTop: 18 }}>
        Setting confidence to 1-2 flags the topic for the SWOT weaknesses quadrant. Marking a topic{' '}
        <b>Mastered</b> moves it to strengths.
        {data.topics.length > 0 && (
          <>
            {' '}
            {data.topics.length} micro-topics across {data.chapters.length} chapters.
          </>
        )}
      </p>
      <button
        className="btn ghost sm"
        onClick={() => {
          toast('Tip: log a recall from the Dashboard to schedule the first revision.');
        }}
      >
        How scheduling works
      </button>
    </>
  );
}
