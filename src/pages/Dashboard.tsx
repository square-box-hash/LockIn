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
import { Ring } from '../components/Ring';

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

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

    // last 7 days of practice minutes, oldest first
    const days = Array.from({ length: 7 }, (_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - (6 - i));
      const key = isoDate(d);
      const mins = attempts
        .filter((a) => a.endedAt.slice(0, 10) === key)
        .reduce((sum, a) => sum + a.seconds, 0) / 60;
      return {
        key,
        label: d.toLocaleDateString('en-IN', { weekday: 'narrow' }),
        minutes: Math.round(mins),
        isToday: key === today,
      };
    });

    // 28-day consistency heat
    const heat = Array.from({ length: 28 }, (_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - (27 - i));
      const key = isoDate(d);
      const count = attempts.filter((a) => a.endedAt.slice(0, 10) === key).length;
      const level = count === 0 ? 0 : count < 3 ? 1 : count < 6 ? 2 : count < 10 ? 3 : 4;
      return { key, count, level };
    });

    const done = tasks.filter((t) => t.status === 'done').length;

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
      days,
      heat,
      done,
      attemptsToday: attempts.filter((a) => a.endedAt.slice(0, 10) === today).length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, today]);

  const weakIds = data.swot.items.filter((i) => i.quadrant === 'weaknesses' && i.nodeId).map((i) => i.nodeId!);
  const completion = data.tasks.length ? (data.done / data.tasks.length) * 100 : 0;
  const maxMinutes = Math.max(30, ...data.days.map((d) => d.minutes));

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
          <div className="tiny dim" style={{ marginBottom: 4, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
            {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
          </div>
          <h1>{greeting()}</h1>
          <p>Let's make today productive. Every block below is tied to a micro-topic, a revision cycle or a SWOT action.</p>
        </div>
        <button className="btn primary" onClick={() => navigate('focus')}>
          Start Study Mode
        </button>
      </div>

      <div className="dash-top" style={{ marginBottom: 16 }}>
        <div className="hero">
          <Ring value={completion} caption="planned" size={138} />
          <div>
            <div className="stat-label" style={{ marginBottom: 8 }}>
              Today's progress
            </div>
            <div className="hero-metric">
              <span className="n">{data.tasks.length}</span>
              <span className="l">blocks planned today</span>
            </div>
            <div className="hero-metric">
              <span className="n" style={{ color: '#7ef0b6' }}>{data.done}</span>
              <span className="l">completed</span>
            </div>
            <div className="hero-metric">
              <span className="n" style={{ color: '#ffb4c4' }}>{data.missed.length}</span>
              <span className="l">carried over from earlier days</span>
            </div>
          </div>
        </div>

        <div className="grid cols-2" style={{ gap: 14 }}>
          <div className="tile mint">
            <div className="stat-label">Due today</div>
            <div className="stat-value">{data.due.length}</div>
            <div className="tiny dim">revisions scheduled</div>
          </div>
          <div className="tile violet">
            <div className="stat-label">7-day accuracy</div>
            <div className="stat-value">{data.accuracy === null ? '—' : `${Math.round(data.accuracy * 100)}%`}</div>
            <div className="tiny dim">{data.attemptsToday} attempts today</div>
          </div>
          <div className="tile sky">
            <div className="stat-label">Practice</div>
            <div className="stat-value">{data.minutes}</div>
            <div className="tiny dim">minutes in 7 days</div>
          </div>
          <div className="tile orange">
            <div className="stat-label">Backlog</div>
            <div className="stat-value">{data.missed.length}</div>
            <div className="tiny dim">missed tasks</div>
          </div>
        </div>
      </div>

      <div className="grid cols-2" style={{ marginBottom: 16 }}>
        <div className="card">
          <div className="row between" style={{ marginBottom: 14 }}>
            <div>
              <h2 style={{ margin: 0 }}>Today's plan</h2>
              <div className="tiny dim">{data.tasks.length} blocks · {data.tasks.reduce((s, t) => s + t.minutes, 0)} min</div>
            </div>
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
            <div className="grid" style={{ gap: 9 }}>
              {data.tasks.map((task) => {
                const node = task.nodeId ? data.byId.get(task.nodeId) : undefined;
                return (
                  <div
                    key={task.id}
                    className="row between"
                    style={{
                      borderRadius: 16,
                      padding: '12px 14px',
                      background: '#faf9fd',
                      opacity: task.status === 'done' ? 0.6 : 1,
                    }}
                  >
                    <div className="row" style={{ gap: 10, minWidth: 0 }}>
                      <span
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: 999,
                          flex: 'none',
                          background:
                            task.status === 'missed' ? 'var(--rose)' : task.status === 'done' ? 'var(--mint)' : 'var(--violet)',
                        }}
                      />
                      <div style={{ minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: 13,
                            fontWeight: 550,
                            textDecoration: task.status === 'done' ? 'line-through' : 'none',
                          }}
                        >
                          {node ? node.name : 'General'}
                        </div>
                        <div className="tiny dim">
                          {task.kind} · {task.minutes} min · {task.source}
                          {task.note ? ` · ${task.note}` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="row" style={{ gap: 6, flex: 'none' }}>
                      {task.status === 'pending' ? (
                        <>
                          <button className="btn sm" onClick={() => { setTaskStatus(task.id, 'done'); refresh(); }}>
                            Done
                          </button>
                          <button className="btn sm ghost" onClick={() => { setTaskStatus(task.id, 'missed'); refresh(); }}>
                            Miss
                          </button>
                        </>
                      ) : (
                        <span className={`chip${task.status === 'missed' ? ' red' : ' green'}`}>{task.status}</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="card">
          <div className="row between" style={{ marginBottom: 14 }}>
            <h2 style={{ margin: 0 }}>Due revisions</h2>
            <span className="chip accent">{data.due.length}</span>
          </div>
          {data.due.length === 0 ? (
            <div className="empty">
              Nothing due. Set status and confidence on the <b>Syllabus</b> page to start the revision ladder.
            </div>
          ) : (
            <div className="grid" style={{ gap: 9 }}>
              {data.due.slice(0, 5).map((topic) => {
                const p = data.progress[topic.id];
                const overdue = daysOverdue(p?.dueAt ?? null);
                return (
                  <div key={topic.id} style={{ borderRadius: 16, padding: '12px 14px', background: '#faf9fd' }}>
                    <div className="row between">
                      <div style={{ fontSize: 13, fontWeight: 550 }}>{topic.name}</div>
                      {overdue > 0 && <span className="due-pill">{overdue}d late</span>}
                    </div>
                    <div className="tiny dim" style={{ marginBottom: grading === topic.id ? 8 : 0 }}>
                      step {p?.step ?? 0} · interval {p?.intervalDays ?? 0}d · confidence {p?.confidence ?? 3}/5
                    </div>
                    {grading === topic.id ? (
                      <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
                        <span className="tiny dim">Recall confidence:</span>
                        {[1, 2, 3, 4, 5].map((c) => (
                          <button
                            key={c}
                            className="btn sm"
                            onClick={() => {
                              gradeReview(topic.id, { correct: c >= 3, confidence: c });
                              setGrading(null);
                              refresh();
                              toast('Scheduled. Next review is on the ladder.');
                            }}
                          >
                            {c}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <button className="btn sm ghost" style={{ marginTop: 6, paddingLeft: 0 }} onClick={() => setGrading(topic.id)}>
                        Log a recall →
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="grid cols-2" style={{ marginBottom: 16 }}>
        <div className="card">
          <div className="row between" style={{ marginBottom: 6 }}>
            <h2 style={{ margin: 0 }}>Practice minutes</h2>
            <span className="chip">last 7 days</span>
          </div>
          {data.days.every((d) => d.minutes === 0) ? (
            <div className="empty" style={{ padding: '30px 10px' }}>
              No practice logged in the last 7 days. Start a set from <b>Practice</b> — every answer is timed, so the
              chart fills itself.
            </div>
          ) : (
          <div className="bars">
            {data.days.map((day) => (
              <div className="bar-col" key={day.key}>
                <span className="bar-val">{day.minutes > 0 ? day.minutes : ''}</span>
                <div
                  className={`bar${day.isToday ? ' today' : ''}`}
                  style={{ height: `${Math.max(6, Math.round((day.minutes / maxMinutes) * 84))}px` }}
                  title={`${day.minutes} minutes`}
                />
                <span className="bar-day">{day.label}</span>
              </div>
            ))}
          </div>
          )}
        </div>

        <div className="card">
          <div className="row between" style={{ marginBottom: 12 }}>
            <h2 style={{ margin: 0 }}>Consistency</h2>
            <div className="heat-legend">
              less
              <span className="heat-cell" style={{ width: 10, height: 10 }} />
              <span className="heat-cell h1" style={{ width: 10, height: 10 }} />
              <span className="heat-cell h2" style={{ width: 10, height: 10 }} />
              <span className="heat-cell h3" style={{ width: 10, height: 10 }} />
              <span className="heat-cell h4" style={{ width: 10, height: 10 }} />
              more
            </div>
          </div>
          <div className="heat">
            {data.heat.map((cell) => (
              <div
                key={cell.key}
                className={`heat-cell${cell.level > 0 ? ` h${cell.level}` : ''}`}
                title={`${cell.key}: ${cell.count} attempts`}
              />
            ))}
          </div>
          <p className="tiny dim" style={{ marginTop: 12, marginBottom: 0 }}>
            Attempts per day over the last 4 weeks. Gaps are the days the plan did not survive.
          </p>
        </div>
      </div>

      <div className="grid cols-2">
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
              <div className="row wrap" style={{ gap: 12, marginBottom: 12 }}>
                <label className="field" style={{ marginBottom: 0, width: 160 }}>
                  <span>Spread over</span>
                  <select value={windowDays} onChange={(e) => setWindowDays(Number(e.target.value))}>
                    {[3, 4, 5, 6, 7].map((d) => (
                      <option key={d} value={d}>
                        {d} days
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field" style={{ marginBottom: 0, width: 160 }}>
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
          <div className="row between" style={{ marginBottom: 12 }}>
            <h2 style={{ margin: 0 }}>SWOT snapshot</h2>
            <button className="btn sm ghost" onClick={() => navigate('swot')}>
              Open →
            </button>
          </div>
          <div className="grid cols-4" style={{ gap: 9 }}>
            {(
              [
                ['strengths', 'S', 'mint'],
                ['weaknesses', 'W', 'orange'],
                ['opportunities', 'O', 'sky'],
                ['threats', 'T', 'lemon'],
              ] as const
            ).map(([key, letter, tint]) => (
              <div key={key} className={`tile ${tint}`} style={{ padding: '12px 14px' }}>
                <div className="stat-label" style={{ marginBottom: 2 }}>{letter}</div>
                <div className="stat-value" style={{ fontSize: 24 }}>{data.swot.counts[key]}</div>
              </div>
            ))}
          </div>
          <p className="small muted" style={{ marginTop: 14, marginBottom: 0 }}>
            Weakness repair is prioritised in high-energy slots. Backlog at{' '}
            <b>{Math.round(data.swot.threats.backlogRatio * 100)}%</b>, {data.swot.threats.earlyExits7d} emergency exits in 7
            days.
          </p>
        </div>
      </div>

      {data.allTasks.length > 0 && (
        <div className="card" style={{ marginTop: 16 }}>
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
                        <span className={`chip${task.status === 'missed' ? ' red' : task.status === 'done' ? ' green' : ''}`}>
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
