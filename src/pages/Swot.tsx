import { useMemo, useState } from 'react';
import { useApp } from '../context';
import { addSwotNote, allNodes, createTask, deleteSwotNote, swotNotes, swotSnapshot } from '../db/api';
import { isoDate } from '../domain/srs';
import type { Quadrant } from '../domain/types';

const QUADRANTS: { key: Quadrant; letter: string; title: string; cls: string; blurb: string }[] = [
  {
    key: 'strengths',
    letter: 'S',
    title: 'Strengths',
    cls: 's',
    blurb: 'Mastered micro-topics, or 80%+ accuracy over 15+ attempts.',
  },
  {
    key: 'weaknesses',
    letter: 'W',
    title: 'Weaknesses',
    cls: 'w',
    blurb: 'Under 50% accuracy, confidence ≤ 2, or a repeating error tag.',
  },
  {
    key: 'opportunities',
    letter: 'O',
    title: 'Opportunities',
    cls: 'o',
    blurb: 'High-weightage chapters that are untouched or need revision.',
  },
  {
    key: 'threats',
    letter: 'T',
    title: 'Threats',
    cls: 't',
    blurb: 'Backlog over 20%, repeated early exits, late-night fatigue.',
  },
];

export default function Swot() {
  const { version, refresh, toast } = useApp();
  const [noteText, setNoteText] = useState<Record<string, string>>({});

  const data = useMemo(() => {
    const snapshot = swotSnapshot();
    const nodes = allNodes();
    return {
      snapshot,
      notes: swotNotes(),
      nameById: new Map(nodes.map((n) => [n.id, n.name])),
      today: isoDate(new Date()),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  const schedule = (quadrant: Quadrant, nodeId: string | null, label: string) => {
    if (!nodeId) {
      toast('This threat is process-level: fix it with the planner, not a study block.');
      return;
    }
    createTask({
      nodeId,
      date: data.today,
      kind: quadrant === 'weaknesses' ? 'practice' : 'learn',
      minutes: 45,
      source: 'swot',
      note: `From SWOT ${quadrant}: ${label}`,
    });
    refresh();
    toast('45-minute block added to today.');
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>SWOT board</h1>
          <p>
            Recalculated on every render from attempts, error tags, confidence, backlog and session history. Nothing here
            is typed by hand except your own notes.
          </p>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <span className="chip red">{Math.round(data.snapshot.threats.backlogRatio * 100)}% backlog</span>
          <span className="chip amber">{data.snapshot.threats.earlyExits7d} exits / 7d</span>
          <span className="chip blue">{data.snapshot.threats.lateNight14d} late sessions</span>
        </div>
      </div>

      <div className="swot-grid">
        {QUADRANTS.map((quadrant) => {
          const items = data.snapshot.items.filter((i) => i.quadrant === quadrant.key);
          const notes = data.notes.filter((n) => n.quadrant === quadrant.key);
          return (
            <div className={`quad ${quadrant.cls}`} key={quadrant.key}>
              <div className="quad-head">
                <span>{quadrant.letter}</span>
                <span>{quadrant.title}</span>
                <span className="chip" style={{ marginLeft: 'auto' }}>
                  {items.length}
                </span>
              </div>
              <div className="quad-body">
                {items.length === 0 && notes.length === 0 && (
                  <p className="tiny dim" style={{ margin: 0 }}>
                    {quadrant.blurb}
                  </p>
                )}

                {items.map((item) => (
                  <div className="swot-item" key={item.id}>
                    <div className="label">{item.label}</div>
                    <div className="detail">{item.detail}</div>
                    {(quadrant.key === 'weaknesses' || quadrant.key === 'opportunities') && item.nodeId && (
                      <button
                        className="btn sm ghost"
                        style={{ marginTop: 7 }}
                        onClick={() => schedule(quadrant.key, item.nodeId, item.label)}
                      >
                        Schedule a block
                      </button>
                    )}
                  </div>
                ))}

                {notes.map((note) => (
                  <div className="swot-item" key={`n-${note.id}`} style={{ borderStyle: 'dashed' }}>
                    <div className="label">
                      <span className="chip purple">note</span> {note.text}
                    </div>
                    <button className="btn sm ghost" style={{ marginTop: 6 }} onClick={() => { deleteSwotNote(note.id); refresh(); }}>
                      Remove
                    </button>
                  </div>
                ))}

                <div className="row" style={{ gap: 6 }}>
                  <input
                    type="text"
                    placeholder={`Add a ${quadrant.key} note…`}
                    value={noteText[quadrant.key] ?? ''}
                    onChange={(e) => setNoteText({ ...noteText, [quadrant.key]: e.target.value })}
                  />
                  <button
                    className="btn sm"
                    onClick={() => {
                      const text = (noteText[quadrant.key] ?? '').trim();
                      if (!text) return;
                      addSwotNote(quadrant.key, text, null);
                      setNoteText({ ...noteText, [quadrant.key]: '' });
                      refresh();
                    }}
                  >
                    Add
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h2>How each quadrant is computed</h2>
        <table>
          <thead>
            <tr>
              <th>Quadrant</th>
              <th>Rule</th>
            </tr>
          </thead>
          <tbody>
            {QUADRANTS.map((q) => (
              <tr key={q.key}>
                <td>
                  <span className={`chip ${q.cls === 's' ? 'accent' : q.cls === 'w' ? 'red' : q.cls === 'o' ? 'blue' : 'amber'}`}>
                    {q.letter}
                  </span>{' '}
                  {q.title}
                </td>
                <td className="small muted">{q.blurb}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="tiny dim" style={{ marginTop: 12, marginBottom: 0 }}>
          Thresholds live in <code>src/domain/swot.ts</code> as a single <code>RULES</code> object, so they can be tuned
          without touching the UI.
        </p>
      </div>
    </>
  );
}
