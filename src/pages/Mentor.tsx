import { useMemo, useState } from 'react';
import { useApp } from '../context';
import { allNodes, dueTopics, gradeReview, progressMap, swotSnapshot } from '../db/api';

const PROMPTS = [
  (topic: string) => `Explain **${topic}** in your own words, as if teaching someone younger. No symbols first — words only.`,
  (topic: string) => `Write the core formula or law for **${topic}** from memory, then state what every symbol means and its unit.`,
  (topic: string) => `What is the single most common mistake students make in **${topic}**? Name it and say how you avoid it.`,
  (topic: string) => `Give one boundary case in **${topic}** where the standard formula stops working, and explain why.`,
];

export default function Mentor() {
  const { version, refresh, toast } = useApp();
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState('');
  const [apiKey, setApiKey] = useState(() => localStorage.getItem('lockin.geminiKey') ?? '');

  const data = useMemo(() => {
    const nodes = allNodes();
    const progress = progressMap();
    const swot = swotSnapshot();
    return {
      due: dueTopics(),
      byId: new Map(nodes.map((n) => [n.id, n])),
      progress,
      weaknesses: swot.items.filter((i) => i.quadrant === 'weaknesses'),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  const prompts = useMemo(() => {
    const pool = data.due.length > 0 ? data.due : [...data.byId.values()].filter((n) => n.level === 3).slice(0, 12);
    return pool.slice(0, 12).map((node, i) => ({
      topicId: node.id,
      name: node.name,
      text: PROMPTS[i % PROMPTS.length](node.name),
    }));
  }, [data]);

  const active = prompts[index % Math.max(1, prompts.length)];

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Mentor</h1>
          <p>
            Active recall works offline today. The Socratic ladder lives inside Practice. The AI layer is a defined
            interface, not a finished feature — see what is wired and what is not.
          </p>
        </div>
      </div>

      <div className="grid cols-2">
        <div className="card">
          <div className="row between">
            <h2 style={{ margin: 0 }}>Active recall</h2>
            <span className="chip">{data.due.length} topics due</span>
          </div>
          <p className="small muted">
            Scoped strictly to micro-topics that are due for revision. Rate your own recall; that rating reschedules the
            topic.
          </p>

          {!active ? (
            <div className="empty">Nothing due. Schedule some revisions first.</div>
          ) : (
            <>
              <div className="swot-item" style={{ background: 'var(--panel-2)' }}>
                <div className="label">{active.text.replace(/\*\*/g, '')}</div>
                <div className="detail">topic · {active.name}</div>
              </div>
              <textarea
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                placeholder="Answer out loud first, then write the key points here…"
                style={{ marginTop: 10 }}
              />
              <div className="row wrap" style={{ gap: 6, marginTop: 10 }}>
                <span className="tiny dim">How well did you recall it?</span>
                {[1, 2, 3, 4, 5].map((c) => (
                  <button
                    key={c}
                    className="btn sm"
                    onClick={() => {
                      gradeReview(active.topicId, { correct: c >= 3, confidence: c });
                      setAnswer('');
                      setIndex(index + 1);
                      refresh();
                      toast('Recall logged.');
                    }}
                  >
                    {c}
                  </button>
                ))}
              </div>
              <button className="btn sm ghost" style={{ marginTop: 8 }} onClick={() => { setAnswer(''); setIndex(index + 1); }}>
                Skip prompt
              </button>
            </>
          )}
        </div>

        <div className="card">
          <h2>Socratic doubt solver</h2>
          <p className="small muted">
            Every question in the bank carries three prepared stages. The third stays locked until you have read the
            first two, which is the whole point: the first answer you see should never be the final one.
          </p>
          <div className="grid" style={{ gap: 8 }}>
            <div className="swot-item">
              <div className="label">Level 1 — Concept</div>
              <div className="detail">Which principle applies. No numbers, no formula.</div>
            </div>
            <div className="swot-item">
              <div className="label">Level 2 — Setup</div>
              <div className="detail">The first step or the governing equation, still unsolved.</div>
            </div>
            <div className="swot-item">
              <div className="label">Level 3 — Full solution</div>
              <div className="detail">Unlocked after 1 and 2. Never the default.</div>
            </div>
          </div>
          <p className="tiny dim" style={{ marginTop: 12 }}>
            Currently offline and template-driven from the question bank. The Gemini adapter below would fill the same
            three stages for questions that have no prepared solution.
          </p>
        </div>
      </div>

      <div className="grid cols-2" style={{ marginTop: 14 }}>
        <div className="card">
          <h2>AI layer (not wired in v1)</h2>
          <p className="small muted">
            The plan is Gemini with a strict JSON schema so every response stays inside the JEE syllabus. Nothing here
            calls the network yet — there is no request code behind this field.
          </p>
          <label className="field">
            <span>Gemini API key (stored only in this browser)</span>
            <input
              type="password"
              value={apiKey}
              placeholder="AIza…"
              onChange={(e) => {
                setApiKey(e.target.value);
                localStorage.setItem('lockin.geminiKey', e.target.value);
              }}
            />
          </label>
          <div className="alert warn">
            Status: interface defined, implementation pending. Do not expect responses from this screen yet.
          </div>
          <p className="tiny dim" style={{ marginTop: 10 }}>
            TODO: <code>src/domain/mentor.ts</code> → <code>askSocratic(question, level)</code> returning{' '}
            <code>{'{ concept, setup, solution, confidence }'}</code>; a strict prompt that refuses off-topic requests;
            and a hard cap on requests during Study Mode.
          </p>
        </div>

        <div className="card">
          <h2>Rough-work analyzer (not wired in v1)</h2>
          <p className="small muted">
            Intended flow: you photograph or paste your rough work, the model points at the exact line where the logic
            broke, and that mistake type is written straight into the SWOT weakness log.
          </p>
          <div className="alert warn">Status: pending. Requires a vision-capable model and a file picker in the Tauri shell.</div>
          <div className="divider" />
          <h3>Weakness log right now</h3>
          {data.weaknesses.length === 0 ? (
            <p className="small dim">No weaknesses flagged yet.</p>
          ) : (
            <div className="grid" style={{ gap: 6 }}>
              {data.weaknesses.slice(0, 5).map((w) => (
                <div key={w.id} className="swot-item">
                  <div className="label">{w.label}</div>
                  <div className="detail">{w.detail}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
