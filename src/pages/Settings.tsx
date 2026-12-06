import { useMemo, useState } from 'react';
import { useApp } from '../context';
import { allQuestions, exportJson, importQuestions, questionCount, resetDatabase } from '../db/api';
import { getBlocker } from '../platform/blocker';

const SAMPLE = `[
  {
    "id": "main-2023-s1-001",
    "subject": "Physics",
    "chapter": "Kinematics",
    "topic": "Projectile motion",
    "exam": "main",
    "year": 2023,
    "shift": "S1",
    "difficulty": 3,
    "qtype": "single",
    "stem": "A particle is projected at $30^\\\\circ$ …",
    "options": ["10 m", "20 m", "30 m", "40 m"],
    "answer": "2",
    "concept": "Projectile range",
    "hint": "Resolve the velocity first.",
    "solution": "$R = u^2 \\\\sin 2\\\\theta / g$ …"
  }
]`;

export default function Settings() {
  const { version, refresh, toast } = useApp();
  const [payload, setPayload] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const [apiKey, setApiKey] = useState(() => localStorage.getItem('lockin.geminiKey') ?? '');

  const stats = useMemo(() => {
    const questions = allQuestions();
    return {
      total: questionCount(),
      imported: questions.filter((q) => q.source === 'imported').length,
      demo: questions.filter((q) => q.source === 'demo').length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  const caps = getBlocker().capabilities();

  const download = () => {
    const blob = new Blob([exportJson()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lockin-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast('Backup downloaded.');
  };

  const doImport = () => {
    try {
      const result = importQuestions(payload);
      setPayload('');
      refresh();
      toast(`Imported ${result.added} questions${result.skipped ? `, skipped ${result.skipped} (unknown topic)` : ''}.`);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Import failed.');
    }
  };

  const onFile = (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setPayload(String(reader.result ?? ''));
    reader.readAsText(file);
  };

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Everything is local</div>
          <h1>Settings</h1>
        </div>
        <span className="chip lime">Offline mode</span>
      </div>

      <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', alignItems: 'start' }}>
        <div className="card">
          <div className="card-title" style={{ marginBottom: 12 }}>
            Question bank
          </div>
          <div className="row wrap" style={{ gap: 8, marginBottom: 18 }}>
            <span className="chip lime-soft">{stats.total} total</span>
            <span className="chip grey">{stats.imported} imported</span>
            <span className="chip lilac">{stats.demo} demo</span>
          </div>

          <h3>Import PYQs</h3>
          <p className="small muted">
            Paste JSON or pick a file. <code>subject</code>, <code>chapter</code> and <code>topic</code> must match the
            seeded syllabus names exactly, or the row is skipped and counted. Format:{' '}
            <code>docs/pyq-import-format.md</code>.
          </p>
          <input type="file" accept="application/json,.json" onChange={(e) => onFile(e.target.files?.[0] ?? null)} />
          <textarea
            value={payload}
            onChange={(e) => setPayload(e.target.value)}
            placeholder="Paste question JSON here…"
            style={{ marginTop: 10, minHeight: 150, fontFamily: 'var(--mono)', fontSize: 12 }}
          />
          <div className="row" style={{ marginTop: 10, gap: 8 }}>
            <button className="btn primary" onClick={doImport} disabled={!payload.trim()}>
              Import
            </button>
            <button className="btn outline" onClick={() => setPayload(SAMPLE)}>
              Load sample
            </button>
          </div>
        </div>

        <div className="grid" style={{ gap: 16 }}>
          <div className="card">
            <div className="card-title" style={{ marginBottom: 8 }}>
              Backup and reset
            </div>
            <p className="small muted">
              The export is a full restore file: syllabus state, progress, attempts, tasks, sessions and notes.
            </p>
            <button className="btn" onClick={download}>
              Download JSON backup
            </button>

            <div className="divider" />

            <h3>Reset local database</h3>
            <p className="small muted">
              Deletes every attempt, task, session and progress record, then reseeds the syllabus and demo questions. This
              cannot be undone.
            </p>
            {!confirmReset ? (
              <button className="btn danger" onClick={() => setConfirmReset(true)}>
                Reset…
              </button>
            ) : (
              <div className="row" style={{ gap: 8 }}>
                <button
                  className="btn danger"
                  onClick={() => {
                    resetDatabase();
                    window.location.reload();
                  }}
                >
                  Yes, delete everything
                </button>
                <button className="btn ghost" onClick={() => setConfirmReset(false)}>
                  Cancel
                </button>
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-title" style={{ marginBottom: 8 }}>
              AI layer (not wired)
            </div>
            <p className="small muted">
              Planned: Gemini with a strict JSON schema so every reply stays inside the JEE syllabus. There is no request
              code behind this field yet.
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
            <div className="alert warn">Status: interface defined, implementation pending.</div>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="card-title" style={{ marginBottom: 10 }}>
          Study Mode blocker
        </div>
        <table>
          <tbody>
            <tr>
              <td>Bridge</td>
              <td className="mono tiny">{getBlocker().kind}</td>
            </tr>
            <tr>
              <td>Process blocking</td>
              <td className="mono tiny">{caps.processBlock ? 'available' : 'unavailable in this build'}</td>
            </tr>
            <tr>
              <td>Network blocking</td>
              <td className="mono tiny">{caps.networkBlock ? 'available' : 'unavailable in this build'}</td>
            </tr>
            <tr>
              <td>Crash recovery</td>
              <td className="mono tiny">{caps.crashRecovery ? 'available' : 'not applicable'}</td>
            </tr>
          </tbody>
        </table>
        <p className="tiny dim" style={{ marginTop: 10, marginBottom: 0 }}>
          LockIn v0.1.0 · React + TypeScript + SQLite (WASM) · offline-first. Bundled questions are original demo items,
          not real JEE papers. Weightage scores are editorial planning aids, not official NTA data.
        </p>
      </div>
    </>
  );
}
