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
          <h1>Settings</h1>
          <p>Everything is local. Nothing leaves this machine unless you export it.</p>
        </div>
      </div>

      <div className="grid cols-2">
        <div className="card">
          <h2>Question bank</h2>
          <div className="grid cols-3" style={{ gap: 8, marginBottom: 14 }}>
            <div className="card tight" style={{ background: 'var(--bg-soft)' }}>
              <div className="stat-label">Total</div>
              <div className="stat-value" style={{ fontSize: 22 }}>{stats.total}</div>
            </div>
            <div className="card tight" style={{ background: 'var(--bg-soft)' }}>
              <div className="stat-label">Imported</div>
              <div className="stat-value" style={{ fontSize: 22 }}>{stats.imported}</div>
            </div>
            <div className="card tight" style={{ background: 'var(--bg-soft)' }}>
              <div className="stat-label">Demo</div>
              <div className="stat-value" style={{ fontSize: 22 }}>{stats.demo}</div>
            </div>
          </div>

          <h3>Import PYQs</h3>
          <p className="small muted">
            Paste JSON or pick a file. <code>subject</code>, <code>chapter</code> and <code>topic</code> must match the
            seeded syllabus names exactly, otherwise the row is skipped and counted. Full format:{' '}
            <code>docs/pyq-import-format.md</code>.
          </p>
          <input type="file" accept="application/json,.json" onChange={(e) => onFile(e.target.files?.[0] ?? null)} />
          <textarea
            value={payload}
            onChange={(e) => setPayload(e.target.value)}
            placeholder="Paste question JSON here…"
            style={{ marginTop: 10, minHeight: 160, fontFamily: 'var(--mono)', fontSize: 12 }}
          />
          <div className="row" style={{ marginTop: 10, gap: 8 }}>
            <button className="btn primary" onClick={doImport} disabled={!payload.trim()}>
              Import
            </button>
            <button className="btn ghost" onClick={() => setPayload(SAMPLE)}>
              Load sample
            </button>
          </div>
        </div>

        <div className="card">
          <h2>Backup and reset</h2>
          <p className="small muted">
            The export includes the syllabus state, progress, attempts, tasks, sessions and notes — a full restore file,
            not just questions.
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
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <h2>Study Mode blocker</h2>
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
          OS-level blocking is implemented in the Tauri shell, not here. The browser build enforces the timer,
          commitment lock and threat log only.
        </p>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <h2>About</h2>
        <p className="small muted" style={{ marginBottom: 0 }}>
          LockIn v0.1.0 · React + TypeScript + SQLite (WASM) · offline-first. Bundled questions are original demo items,
          not real JEE papers. Weightage scores are editorial planning aids, not official NTA data.
        </p>
      </div>
    </>
  );
}
