import { useMemo, useState } from 'react';
import { useApp } from '../context';
import { addSwotNote, allAttempts, createTask, deleteSwotNote, swotNotes, swotSnapshot } from '../db/api';
import { isoDate } from '../domain/srs';
import type { Quadrant } from '../domain/types';

const QUADS: { key: Quadrant; title: string; cls: string; rule: string }[] = [
  { key: 'strengths', title: 'Strengths', cls: 's', rule: '80%+ over 15+ attempts' },
  { key: 'weaknesses', title: 'Weaknesses', cls: 'w', rule: 'under 50% over 5+ attempts' },
  { key: 'opportunities', title: 'Opportunities', cls: 'o', rule: 'high-weightage, not started' },
  { key: 'threats', title: 'Threats', cls: 't', rule: 'backlog, early exits, late sessions' },
];

const UNLOCK_AT = 5;

export default function Swot() {
  const { version, refresh, toast, navigate } = useApp();
  const [noteFor, setNoteFor] = useState<Quadrant | null>(null);
  const [noteText, setNoteText] = useState('');

  const data = useMemo(() => {
    const attempts = allAttempts();
    return {
      snapshot: swotSnapshot(),
      notes: swotNotes(),
      attemptCount: attempts.length,
      today: isoDate(new Date()),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  const locked = data.attemptCount < UNLOCK_AT;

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

  const scheduleAll = () => {
    const targets = data.snapshot.items.filter((i) => i.quadrant === 'weaknesses' && i.nodeId);
    if (targets.length === 0) {
      toast('No weaknesses flagged yet.');
      return;
    }
    for (const item of targets.slice(0, 6)) schedule('weaknesses', item.nodeId, item.label);
  };

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">
            {locked ? 'First run' : 'Recomputed from your attempts every time you open this'}
          </div>
          <h1>SWOT</h1>
        </div>
        {locked ? (
          <button className="btn primary" onClick={() => navigate('practice')}>
            Start {UNLOCK_AT - data.attemptCount} questions
          </button>
        ) : (
          <button className="btn primary" onClick={scheduleAll}>
            Schedule all weaknesses
          </button>
        )}
      </div>

      {!locked && (
        <div className="row wrap" style={{ gap: 8, marginBottom: 16 }}>
          <span className="chip lime">Lime: good</span>
          <span className="chip peach">Orange: needs work</span>
          <span className="chip lilac">Lavender: opportunity</span>
          <span className="chip grey">Grey: warning</span>
        </div>
      )}

      {locked && (
        <div className="card" style={{ textAlign: 'center', padding: '40px 24px', marginBottom: 16 }}>
          <h2 style={{ fontSize: 26 }}>Do {UNLOCK_AT} questions to unlock your SWOT</h2>
          <p className="muted" style={{ maxWidth: 520, margin: '0 auto 6px' }}>
            Your strengths and weak spots are worked out from your own attempts, so there is nothing to show yet.
          </p>
          <div className="segments">
            {Array.from({ length: UNLOCK_AT }, (_, i) => (
              <span key={i} className={`segment${i < data.attemptCount ? ' on' : ''}`} />
            ))}
          </div>
          <div className="small dim">
            {Math.min(data.attemptCount, UNLOCK_AT)} of {UNLOCK_AT} done
          </div>
        </div>
      )}

      <div className="grid cols-2">
        {QUADS.map((quad) => {
          const items = locked ? [] : data.snapshot.items.filter((i) => i.quadrant === quad.key);
          const notes = data.notes.filter((n) => n.quadrant === quad.key);

          if (locked) {
            return (
              <div className="quad-empty" key={quad.key}>
                <div className="head">
                  <h2>{quad.title}</h2>
                </div>
              </div>
            );
          }

          return (
            <div className={`quad-card ${quad.cls}`} key={quad.key}>
              <div className="head">
                <h2>{quad.title}</h2>
                <span className="rule">{quad.rule}</span>
              </div>

              {items.length === 0 && notes.length === 0 && (
                <div className="small" style={{ color: 'var(--ink-3)', padding: '8px 0' }}>
                  Nothing here right now.
                </div>
              )}

              {items.slice(0, 4).map((item) => (
                <div className="list-row" key={item.id}>
                  <div style={{ minWidth: 0 }}>
                    <div className="t">{item.label}</div>
                    <div className="s">{item.detail}</div>
                  </div>
                  {(quad.key === 'weaknesses' || quad.key === 'opportunities') && item.nodeId && (
                    <button className="btn outline sm" onClick={() => schedule(quad.key, item.nodeId, item.label)}>
                      Schedule 45 min
                    </button>
                  )}
                </div>
              ))}

              {items.length > 4 && (
                <div className="small" style={{ color: 'var(--ink-3)', paddingLeft: 4 }}>
                  +{items.length - 4} more — see the dashboard counts
                </div>
              )}

              {notes.map((note) => (
                <div className="list-row" key={`n-${note.id}`} style={{ borderStyle: 'dashed' }}>
                  <div style={{ minWidth: 0 }}>
                    <div className="t">{note.text}</div>
                    <div className="s">your note</div>
                  </div>
                  <button className="btn ghost sm" onClick={() => { deleteSwotNote(note.id); refresh(); }}>
                    Remove
                  </button>
                </div>
              ))}

              {noteFor === quad.key ? (
                <div className="row" style={{ gap: 8 }}>
                  <input
                    type="text"
                    autoFocus
                    placeholder={`Add a ${quad.key} note…`}
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && noteText.trim()) {
                        addSwotNote(quad.key, noteText.trim(), null);
                        setNoteText('');
                        setNoteFor(null);
                        refresh();
                      }
                    }}
                  />
                  <button
                    className="btn sm"
                    onClick={() => {
                      if (!noteText.trim()) return;
                      addSwotNote(quad.key, noteText.trim(), null);
                      setNoteText('');
                      setNoteFor(null);
                      refresh();
                    }}
                  >
                    Add
                  </button>
                </div>
              ) : (
                <button
                  className="btn ghost sm"
                  style={{ alignSelf: 'flex-start', paddingLeft: 2 }}
                  onClick={() => { setNoteFor(quad.key); setNoteText(''); }}
                >
                  + note
                </button>
              )}
            </div>
          );
        })}
      </div>

      {!locked && (
        <p className="tiny dim" style={{ marginTop: 16 }}>
          Thresholds live in one <code>RULES</code> object in <code>src/domain/swot.ts</code>. Backlog at{' '}
          {Math.round(data.snapshot.threats.backlogRatio * 100)}% · {data.snapshot.threats.earlyExits7d} emergency exits in
          7 days · {data.snapshot.threats.lateNight14d} late sessions in 14 days.
        </p>
      )}
    </>
  );
}
