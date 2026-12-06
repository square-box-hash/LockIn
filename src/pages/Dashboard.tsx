import { useMemo, useState } from 'react';
import { useApp } from '../context';
import {
  allAttempts,
  allNodes,
  allTasks,
  createTask,
  dueTopics,
  gradeReview,
  missedTasks,
  progressMap,
  redistributeBacklog,
  setTaskStatus,
  swotSnapshot,
  tasksByDate,
} from '../db/api';
import { isoDate, daysOverdue } from '../domain/srs';
import { generateDailyPlan } from '../domain/planner';
import { MathText } from '../components/MathText';

export default function Dashboard() {
  const { version, refresh, toast, navigate } = useApp();
  const [windowDays, setWindowDays] = useState(5);
  const [capacity, setCapacity] = useState(150);
  const [grading, setGrading] = useState<string | null>(null);

  const today = isoDate(new Date());

  const data = useMemo(() => {
    const nodes = allNodes();
    const progress = progressMap();
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const swot = swotSnapshot();
    const tasks = tasksByDate(today);
    const missed = missedTasks();
    const attempts = allAttempts();

    const weekAgo = Date.now() - 7 * 86_400_000;
    const recent = attempts.filter((a) => new Date(a.endedAt).getTime() >= weekAgo);
    const accuracy = recent.length ? recent.filter((a) => a.correct).length / recent.length : null;
    const minutes = Math.round(recent.reduce((sum, a) => sum + a.seconds, 0) / 60);

    return {
      nodes,
      progress,
      byId,
      swot,
      tasks,
      missed,
      allTasks: allTasks(),
      due: dueTopics(),
      accuracy,
      minutes,
      attemptsToday: attempts.filter((a) => a.endedAt.slice(0, 10) === today).length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, today]);

  const weakIds = data.swot.items.filter((i) => i.quadrant === 'weaknesses' && i.nodeId).map((i) => i.nodeId!);

  const generatePlan = () => {
    const topics = data.due.map((t) => {
      const p = data.progress[t.id];
      return {
        nodeId: t.id,
        name: t.name,
        confidence: p?.confidence ?? 3,
        isWeakness: weakIds.includes(t.id),
        isStrength: (p?.confidence ?? 3) >= 4,
        dueInDays: daysOverdue(p?.dueAt ?? null),
      };
    });
    const blocks = generateDailyPlan(topics, { capacityMinutes: 180 });
    if (blocks.length === 0) {
      toast('Nothing is due right now — mark a few topics as Revised first.');
      return;
    }
    for (const block of blocks) {
      createTask({
        nodeId: block.nodeId,
        date: today,
        kind: block.kind,
        minutes: block.minutes,
        source: 'srs',
        note: block.slot === 'high_energy' ? 'High-energy slot: weakness repair' : 'Low-energy slot: revision',
      });
    }
    refresh();
    toast(`${blocks.length} blocks planned (${blocks.reduce((s, b) => s + b.minutes, 0)} min).`);
  };

  const runRedistributor = () => {
    const result = redistributeBacklog(windowDays, capacity);
    refresh();
    toast(
      `${result.assignments.length} missed tasks spread over ${windowDays} days` +
        (result.overloadedDates.length ? ` — ${result.overloadedDates.length} day(s) over capacity.` : '.'),
    );
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Today</h1>
          <p>
            {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })} · every task
            here is tied to a syllabus micro-topic, a revision cycle or a SWOT action.
          </p>
        </div>
        <button className="btn primary" onClick={() => navigate('focus')}>
          Start Study Mode
        </button>
      </div>

      <div className="grid cols-4" style={{ marginBottom: 16 }}>
        <div className="card tight">
          <div className="stat-label">Due today</div>
          <div className="stat-value">{data.due.length}</div>
          <div className="tiny dim">revisions scheduled</div>
        </div>
        <div className="card tight">
          <div className="stat-label">Backlog</div>
          <div className="stat-value" style={{ color: data.missed.length ? 'var(--red)' : undefined }}>
            {data.missed.length}
          </div>
          <div className="tiny dim">missed tasks</div>
        </div>
        <div className="card tight">
          <div className="stat-label">7-day accuracy</div>
          <div className="stat-value">{data.accuracy === null ? '—' : `${Math.round(data.accuracy * 100)}%`}</div>
          <div className="tiny dim">{data.attemptsToday} attempts today</div>
        </div>
        <div className="card tight">
          <div className="stat-label">7-day practice</div>
          <div className="stat-value">{data.minutes}</div>
          <div className="tiny dim">minutes on questions</div>
        </div>
      </div>

      <div className="grid cols-2">
        <div className="card">
          <div className="row between" style={{ marginBottom: 12 }}>
            <h2 style={{ margin: 0 }}>Today's plan</h2>
            <button className="btn sm" onClick={generatePlan}>
              Generate plan
            </button>
          </div>

          {data.tasks.length === 0 ? (
            <div className="empty">
              No blocks yet. Press <b>Generate plan</b> to build a schedule from your due revisions, or add one from the
              SWOT board.
            </div>
          ) : (
            <div className="grid" style={{ gap: 8 }}>
              {data.tasks.map((task) => {
                const node = task.nodeId ? data.byId.get(task.nodeId) : undefined;
                return (
                  <div
                    key={task.id}
                    className="row between"
                    style={{
                      border: '1px solid var(--line-soft)',
                      borderRadius: 9,
                      padding: '9px 11px',
                      background: 'var(--bg-soft)',
                      opacity: task.status === 'done' ? 0.55 : 1,
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 13, textDecoration: task.status === 'done' ? 'line-through' : 'none' }}>
                        {node ? node.name : 'General'}
                      </div>
                      <div className="tiny dim">
                        {task.kind} · {task.minutes} min · {task.source}
                        {task.note ? ` · ${task.note}` : ''}
                      </div>
                    </div>
                    <div className="row" style={{ gap: 6 }}>
                      <span className={`chip${task.status === 'missed' ? ' red' : task.status === 'done' ? ' accent' : ''}`}>
                        {task.status}
                      </span>
                      {task.status === 'pending' && (
                        <>
                          <button className="btn sm" onClick={() => { setTaskStatus(task.id, 'done'); refresh(); }}>
                            Done
                          </button>
                          <button className="btn sm ghost" onClick={() => { setTaskStatus(task.id, 'missed'); refresh(); }}>
                            Missed
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="card">
          <h2>Due revisions</h2>
          {data.due.length === 0 ? (
            <div className="empty">
              Nothing due. Set status and confidence on the <b>Syllabus</b> page to start the revision ladder.
            </div>
          ) : (
            <div className="grid" style={{ gap: 8 }}>
              {data.due.slice(0, 6).map((topic) => {
                const p = data.progress[topic.id];
                const overdue = daysOverdue(p?.dueAt ?? null);
                return (
                  <div
                    key={topic.id}
                    style={{ border: '1px solid var(--line-soft)', borderRadius: 9, padding: '9px 11px', background: 'var(--bg-soft)' }}
                  >
                    <div className="row between">
                      <div style={{ fontSize: 13 }}>{topic.name}</div>
                      {overdue > 0 && <span className="due-pill">{overdue}d late</span>}
                    </div>
                    <div className="tiny dim" style={{ marginBottom: grading === topic.id ? 8 : 0 }}>
                      step {p?.step ?? 0} · interval {p?.intervalDays ?? 0}d · confidence {p?.confidence ?? 3}/5
                    </div>
                    {grading === topic.id ? (
                      <div className="row wrap" style={{ gap: 6 }}>
                        <span className="tiny dim">Recall confidence:</span>
                        {[1, 2, 3, 4, 5].map((c) => (
                          <button
                            key={c}
                            className="btn sm"
                            onClick={() => {
                              gradeReview(topic.id, { correct: c >= 3, confidence: c });
                              setGrading(null);
                              refresh();
                              toast('Scheduled. Next review in the ladder.');
                            }}
                          >
                            {c}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <button className="btn sm ghost" style={{ marginTop: 6 }} onClick={() => setGrading(topic.id)}>
                        Log a recall
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="grid cols-2" style={{ marginTop: 14 }}>
        <div className="card">
          <h2>Backlog redistributor</h2>
          <p className="small muted">
            Missed tasks are spread evenly across the next few days. Nothing is deleted and no day goes over its capacity
            unless the backlog cannot fit.
          </p>
          {data.missed.length === 0 ? (
            <div className="alert info">No missed tasks. Nothing to redistribute.</div>
          ) : (
            <>
              <div className="row wrap" style={{ gap: 12, marginBottom: 10 }}>
                <label className="field" style={{ marginBottom: 0, width: 170 }}>
                  <span>Spread over</span>
                  <select value={windowDays} onChange={(e) => setWindowDays(Number(e.target.value))}>
                    {[3, 4, 5, 6, 7].map((d) => (
                      <option key={d} value={d}>
                        {d} days
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field" style={{ marginBottom: 0, width: 170 }}>
                  <span>Minutes per day</span>
                  <input type="number" value={capacity} min={30} max={600} step={10} onChange={(e) => setCapacity(Number(e.target.value))} />
                </label>
              </div>
              <button className="btn primary" onClick={runRedistributor}>
                Redistribute {data.missed.length} missed tasks
              </button>
            </>
          )}
        </div>

        <div className="card">
          <h2>SWOT snapshot</h2>
          <div className="grid cols-4" style={{ gap: 8 }}>
            {(
              [
                ['strengths', 'S', 'var(--green)'],
                ['weaknesses', 'W', 'var(--red)'],
                ['opportunities', 'O', 'var(--blue)'],
                ['threats', 'T', 'var(--amber)'],
              ] as const
            ).map(([key, letter, color]) => (
              <div key={key} className="card tight" style={{ background: 'var(--bg-soft)' }}>
                <div className="stat-label" style={{ color }}>{letter}</div>
                <div className="stat-value" style={{ fontSize: 22 }}>{data.swot.counts[key]}</div>
              </div>
            ))}
          </div>
          <p className="small muted" style={{ marginTop: 12 }}>
            Weakness repair is prioritised in high-energy slots. Backlog at{' '}
            <b>{Math.round(data.swot.threats.backlogRatio * 100)}%</b>, {data.swot.threats.earlyExits7d} emergency exits in
            7 days.
          </p>
          <button className="btn" onClick={() => navigate('swot')}>
            Open SWOT board
          </button>
        </div>
      </div>

      {data.allTasks.length > 0 && (
        <div className="card" style={{ marginTop: 14 }}>
          <h2>Recent activity</h2>
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Task</th>
                <th>Kind</th>
                <th>Minutes</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {[...data.allTasks]
                .sort((a, b) => b.date.localeCompare(a.date))
                .slice(0, 8)
                .map((task) => {
                  const node = task.nodeId ? data.byId.get(task.nodeId) : undefined;
                  return (
                    <tr key={task.id}>
                      <td className="mono tiny">{task.date}</td>
                      <td>{node ? <MathText text={node.name} /> : 'General'}</td>
                      <td className="small muted">{task.kind}</td>
                      <td className="small">{task.minutes}</td>
                      <td>
                        <span className={`chip${task.status === 'missed' ? ' red' : task.status === 'done' ? ' accent' : ''}`}>
                          {task.status}
                        </span>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
