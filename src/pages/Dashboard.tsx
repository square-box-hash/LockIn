import { useMemo, useState } from 'react';
import { useApp } from '../context';
import {
  allNodes,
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

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

const RUNG_LABEL = ['Rung 1', 'Rung 2', 'Rung 3', 'Rung 4', 'Rung 5'];

export default function Dashboard() {
  const { version, refresh, toast, navigate } = useApp();
  const [grading, setGrading] = useState<string | null>(null);
  const [windowDays, setWindowDays] = useState(5);
  const [capacity, setCapacity] = useState(150);

  const today = isoDate(new Date());

  const data = useMemo(() => {
    const nodes = allNodes();
    const progress = progressMap();
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const swot = swotSnapshot();
    const tasks = tasksByDate(today);
    const missed = missedTasks();
    const due = dueTopics();

    // rung distribution of what is due, e.g. "Rung 2 · 4"
    const rungs = new Map<number, number>();
    for (const topic of due) {
      const step = progress[topic.id]?.step ?? 0;
      rungs.set(step, (rungs.get(step) ?? 0) + 1);
    }

    // "do these first": weaknesses before plain due revisions
    const weaknessIds = swot.items.filter((i) => i.quadrant === 'weaknesses' && i.nodeId).map((i) => i.nodeId!);
    const priority = [
      ...weaknessIds.map((id) => ({ id, needsWork: true })),
      ...due.filter((t) => !weaknessIds.includes(t.id)).map((t) => ({ id: t.id, needsWork: false })),
    ].slice(0, 3);

    return {
      progress,
      byId,
      swot,
      tasks,
      missed,
      due,
      rungs: [...rungs.entries()].sort((a, b) => a[0] - b[0]),
      priority,
      totalTasks: tasks.length + missed.length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, today]);

  const weakIds = data.swot.items.filter((i) => i.quadrant === 'weaknesses' && i.nodeId).map((i) => i.nodeId!);
  const backlogPct = data.totalTasks ? (data.missed.length / data.totalTasks) * 100 : 0;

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
          <div className="eyebrow">
            {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
          </div>
          <h1>{greeting()}, Gourav.</h1>
        </div>
        <button className="btn primary" onClick={() => navigate('focus')}>
          Start Study Mode
        </button>
      </div>

      <div className="dash-top" style={{ marginBottom: 16 }}>
        <div className="card lime" style={{ padding: '26px 26px 22px', display: 'flex', flexDirection: 'column' }}>
          <div className="card-title" style={{ marginBottom: 'auto' }}>
            Reviews due today
          </div>
          <div className="stat-huge" style={{ margin: '26px 0 20px' }}>
            {data.due.length}
          </div>
          <div className="row wrap" style={{ gap: 8 }}>
            {data.rungs.length === 0 ? (
              <span className="chip white">Nothing scheduled — pick a topic to start the ladder</span>
            ) : (
              data.rungs.map(([step, count]) => (
                <span key={step} className="chip white">
                  {RUNG_LABEL[step] ?? `Rung ${step + 1}`} · {count}
                </span>
              ))
            )}
          </div>
        </div>

        <div className="card">
          <div className="row between" style={{ marginBottom: 12 }}>
            <div className="card-title">Do these first</div>
            {data.priority.length > 0 && (
              <button className="btn ghost sm" onClick={() => navigate('swot')}>
                SWOT →
              </button>
            )}
          </div>

          {data.priority.length === 0 ? (
            <div className="empty">
              Nothing due. Set status and confidence on the <b>Syllabus</b> page to start the revision ladder.
            </div>
          ) : (
            <div className="grid" style={{ gap: 9 }}>
              {data.priority.map(({ id, needsWork }) => {
                const node = data.byId.get(id);
                const p = data.progress[id];
                if (!node) return null;
                return (
                  <div key={id} className="list-row" style={{ background: needsWork ? 'var(--peach)' : 'var(--lime-soft)' }}>
                    <div style={{ minWidth: 0 }}>
                      <div className="t">{node.name}</div>
                      <div className="s">
                        {node.subject} · confidence {p?.confidence ?? 3}/5
                      </div>
                    </div>
                    <span className={`status-pill ${needsWork ? 'needs' : 'mastered'}`}>
                      {needsWork ? 'Needs work' : 'On track'}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="row between" style={{ marginBottom: 10 }}>
          <div className="card-title">Backlog</div>
          <div className="small" style={{ color: backlogPct > 20 ? 'var(--peach-ink)' : 'var(--ink-3)' }}>
            {Math.round(backlogPct)}% of capacity · limit 20%
          </div>
        </div>
        <div style={{ position: 'relative' }}>
          <div className="bar-track" style={{ height: 14, background: '#e9e6df' }}>
            <div
              className="bar-fill orange"
              style={{ width: `${Math.min(100, backlogPct)}%`, borderRadius: 999 }}
            />
          </div>
          <div
            style={{
              position: 'absolute',
              top: -3,
              bottom: -3,
              left: '20%',
              width: 2,
              background: 'var(--ink)',
              opacity: 0.35,
              borderRadius: 2,
            }}
          />
        </div>
        <div className="row between" style={{ marginTop: 10 }}>
          <span className="tiny dim">
            {data.missed.length} missed of {data.totalTasks} planned tasks
          </span>
          {data.missed.length > 0 && (
            <div className="row" style={{ gap: 8 }}>
              <select
                value={windowDays}
                onChange={(e) => setWindowDays(Number(e.target.value))}
                style={{ width: 'auto', padding: '6px 30px 6px 12px', fontSize: 12 }}
              >
                {[3, 4, 5, 6, 7].map((d) => (
                  <option key={d} value={d}>
                    spread over {d} days
                  </option>
                ))}
              </select>
              <input
                type="number"
                value={capacity}
                min={30}
                max={600}
                step={10}
                onChange={(e) => setCapacity(Number(e.target.value))}
                style={{ width: 110, padding: '6px 12px', fontSize: 12 }}
              />
              <button className="btn sm" onClick={runRedistributor}>
                Redistribute
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="grid cols-2">
        <div className="card">
          <div className="row between" style={{ marginBottom: 12 }}>
            <div>
              <div className="card-title">Today's plan</div>
              <div className="tiny dim">
                {data.tasks.length} blocks · {data.tasks.reduce((s, t) => s + t.minutes, 0)} min
              </div>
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
            <div className="grid" style={{ gap: 8 }}>
              {data.tasks.map((task) => {
                const node = task.nodeId ? data.byId.get(task.nodeId) : undefined;
                return (
                  <div key={task.id} className="list-row" style={{ background: 'var(--surface-2)' }}>
                    <div style={{ minWidth: 0 }}>
                      <div
                        className="t"
                        style={{ textDecoration: task.status === 'done' ? 'line-through' : 'none', opacity: task.status === 'done' ? 0.6 : 1 }}
                      >
                        {node ? node.name : 'General'}
                      </div>
                      <div className="s">
                        {task.kind} · {task.minutes} min · {task.source}
                      </div>
                    </div>
                    {task.status === 'pending' ? (
                      <div className="row" style={{ gap: 6 }}>
                        <button className="btn sm" onClick={() => { setTaskStatus(task.id, 'done'); refresh(); }}>
                          Done
                        </button>
                        <button className="btn ghost sm" onClick={() => { setTaskStatus(task.id, 'missed'); refresh(); }}>
                          Miss
                        </button>
                      </div>
                    ) : (
                      <span className={`status-pill ${task.status === 'missed' ? 'needs' : 'mastered'}`}>{task.status}</span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="card">
          <div className="row between" style={{ marginBottom: 12 }}>
            <div className="card-title">Due revisions</div>
            <span className="chip lime-soft">{data.due.length}</span>
          </div>
          {data.due.length === 0 ? (
            <div className="empty">Nothing due right now.</div>
          ) : (
            <div className="grid" style={{ gap: 8 }}>
              {data.due.slice(0, 4).map((topic) => {
                const p = data.progress[topic.id];
                const overdue = daysOverdue(p?.dueAt ?? null);
                return (
                  <div key={topic.id} className="list-row" style={{ background: 'var(--surface-2)', display: 'block' }}>
                    <div className="row between">
                      <div className="t">
                        <MathText text={topic.name} />
                      </div>
                      {overdue > 0 && <span className="chip peach">{overdue}d late</span>}
                    </div>
                    <div className="s" style={{ marginBottom: grading === topic.id ? 8 : 0 }}>
                      step {p?.step ?? 0} · interval {p?.intervalDays ?? 0}d · confidence {p?.confidence ?? 3}/5
                    </div>
                    {grading === topic.id ? (
                      <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
                        <span className="tiny dim">Recall:</span>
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
                      <button className="btn ghost sm" style={{ paddingLeft: 0 }} onClick={() => setGrading(topic.id)}>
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
    </>
  );
}
