import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../context';
import { allSessions, createSession, dueTopics, endSession } from '../db/api';
import {
  DEFAULT_APP_TARGETS,
  DEFAULT_WHITELIST,
  describeCapabilities,
  getBlocker,
  type BlockTarget,
  type BlockerReport,
} from '../platform/blocker';

type Phase = 'setup' | 'active' | 'done';

const COMMITMENT_PHRASE =
  'I chose this block of study myself, and I am choosing to finish it. Nothing waiting on the other side of this screen is worth the rank I am working for, so I will sit here and do the work until the timer ends.';

const EMERGENCY_WAIT_SECONDS = 5 * 60;
const DURATIONS = [25, 45, 60, 90, 120];

function fmt(total: number): string {
  const s = Math.max(0, Math.ceil(total));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
    : `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

function normalise(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Looping brown noise from WebAudio, so the app ships no audio assets. */
function useNoise() {
  const ctxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const [playing, setPlaying] = useState(false);

  const stop = useCallback(() => {
    sourceRef.current?.stop();
    sourceRef.current?.disconnect();
    sourceRef.current = null;
    setPlaying(false);
  }, []);

  const start = useCallback(() => {
    if (sourceRef.current) return;
    const AudioCtor =
      window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = ctxRef.current ?? new AudioCtor();
    ctxRef.current = ctx;

    const buffer = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.5;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = 0.3;
    source.connect(gain).connect(ctx.destination);
    source.start();
    sourceRef.current = source;
    setPlaying(true);
  }, []);

  useEffect(() => () => { stop(); ctxRef.current?.close(); }, [stop]);

  return { playing, start, stop };
}

export default function StudyMode() {
  const { version, refresh, toast } = useApp();
  const blocker = getBlocker();

  const [phase, setPhase] = useState<Phase>('setup');
  const [duration, setDuration] = useState(90);
  const [targets, setTargets] = useState<BlockTarget[]>(DEFAULT_APP_TARGETS);
  const [whitelist, setWhitelist] = useState(DEFAULT_WHITELIST.join('\n'));
  const [report, setReport] = useState<BlockerReport | null>(null);
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [deadline, setDeadline] = useState(0);
  const [remaining, setRemaining] = useState(0);
  const [exitArmedAt, setExitArmedAt] = useState<number | null>(null);
  const [exitRemaining, setExitRemaining] = useState(0);
  const [typed, setTyped] = useState('');
  const [dump, setDump] = useState(() => localStorage.getItem('lockin.braindump') ?? '');
  const [outcome, setOutcome] = useState<'completed' | 'emergency' | null>(null);
  const noise = useNoise();

  const caps = useMemo(() => blocker.capabilities(), [blocker]);
  const history = useMemo(() => allSessions().slice(0, 6), [version]);
  const focusTopic = useMemo(() => dueTopics()[0]?.name ?? null, [version]);

  // Crash recovery: close any session left open and release the blocker.
  useEffect(() => {
    const open = allSessions().filter((s) => s.endedAt === null);
    if (open.length > 0) {
      for (const s of open) endSession(s.id, false, false);
      void blocker.deactivate();
      refresh();
      toast('Recovered an interrupted session and released any active block.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    localStorage.setItem('lockin.braindump', dump);
  }, [dump]);

  useEffect(() => {
    if (phase !== 'active') return;
    const tick = () => {
      const left = (deadline - Date.now()) / 1000;
      setRemaining(left);
      if (left <= 0) {
        setPhase('done');
        setOutcome('completed');
        if (sessionId !== null) endSession(sessionId, true, false);
        void blocker.deactivate().then(setReport);
        noise.stop();
        refresh();
      }
    };
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [phase, deadline, sessionId, blocker, noise, refresh]);

  useEffect(() => {
    if (exitArmedAt === null) return;
    const tick = () => setExitRemaining((exitArmedAt + EMERGENCY_WAIT_SECONDS * 1000 - Date.now()) / 1000);
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [exitArmedAt]);

  useEffect(() => {
    if (phase !== 'active') return;
    const beat = window.setInterval(() => void blocker.heartbeat(), 15000);
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
      return '';
    };
    window.addEventListener('beforeunload', guard);
    return () => {
      window.clearInterval(beat);
      window.removeEventListener('beforeunload', guard);
    };
  }, [phase, blocker]);

  const startSession = async () => {
    const nextReport = await blocker.activate(targets);
    setReport(nextReport);
    const id = createSession(duration);
    setSessionId(id);
    setDeadline(Date.now() + duration * 60_000);
    setRemaining(duration * 60);
    setTyped('');
    setExitArmedAt(null);
    setOutcome(null);
    setPhase('active');
    refresh();
  };

  const completeEmergencyExit = async () => {
    if (normalise(typed) !== normalise(COMMITMENT_PHRASE)) {
      toast('The phrase does not match yet.');
      return;
    }
    if (sessionId !== null) endSession(sessionId, false, true);
    setReport(await blocker.deactivate());
    noise.stop();
    setPhase('done');
    setOutcome('emergency');
    refresh();
  };

  const progressPct = phase === 'active' ? Math.min(100, ((duration * 60 - remaining) / (duration * 60)) * 100) : 0;
  const endsAt = new Date(deadline).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });

  // ------------------------------------------------------------------ setup

  if (phase === 'setup') {
    return (
      <>
        <div className="page-head">
          <div>
            <div className="eyebrow">A timer you cannot casually cancel</div>
            <h1>Study Mode</h1>
          </div>
          <span className="chip grey">{describeCapabilities(caps)}</span>
        </div>

        <div className="grid" style={{ gridTemplateColumns: '1fr 340px', alignItems: 'start' }}>
          <div className="card">
            <div className="card-title" style={{ marginBottom: 12 }}>
              Block length
            </div>
            <div className="row wrap" style={{ gap: 8, marginBottom: 20 }}>
              {DURATIONS.map((d) => (
                <button
                  key={d}
                  className={`pill-tab${duration === d ? ' active' : ''}`}
                  style={{ padding: '9px 18px', fontSize: 13 }}
                  onClick={() => setDuration(d)}
                >
                  {d} min
                </button>
              ))}
            </div>

            <div className="card-title" style={{ marginBottom: 10 }}>
              Targets to block
            </div>
            <div className="grid cols-2" style={{ gap: 6, marginBottom: 18 }}>
              {DEFAULT_APP_TARGETS.map((target) => {
                const on = targets.some((t) => t.id === target.id);
                return (
                  <label key={target.id} className="row small" style={{ gap: 8, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={(e) =>
                        setTargets(e.target.checked ? [...targets, target] : targets.filter((t) => t.id !== target.id))
                      }
                    />
                    {target.label}
                  </label>
                );
              })}
            </div>

            <label className="field">
              <span>Whitelisted hosts (one per line)</span>
              <textarea value={whitelist} onChange={(e) => setWhitelist(e.target.value)} style={{ minHeight: 80 }} />
            </label>

            <button className="btn primary block" onClick={() => void startSession()}>
              Start {duration}-minute block
            </button>
            <p className="tiny dim" style={{ marginTop: 10, marginBottom: 0, textAlign: 'center' }}>
              Once started there is no cancel button. An emergency exit costs a five-minute wait and a typed phrase, and
              lands in your threat log.
            </p>
          </div>

          <div className="grid" style={{ gap: 16 }}>
            <div className="card">
              <h2 style={{ fontSize: 19 }}>What this build can do</h2>
              <table>
                <tbody>
                  <tr>
                    <td>Kill blacklisted processes</td>
                    <td className="mono tiny">{caps.processBlock ? 'yes' : 'needs Tauri'}</td>
                  </tr>
                  <tr>
                    <td>Restrict network to a whitelist</td>
                    <td className="mono tiny">{caps.networkBlock ? 'yes' : 'needs Tauri'}</td>
                  </tr>
                  <tr>
                    <td>Timer, commitment lock, threat log</td>
                    <td className="mono tiny">yes</td>
                  </tr>
                </tbody>
              </table>
              <p className="tiny dim" style={{ marginTop: 10, marginBottom: 0 }}>
                A web page cannot kill Chrome or rewrite <code>/etc/hosts</code>. The Rust side of this contract is in{' '}
                <code>docs/tauri-roadmap.md</code>.
              </p>
            </div>

            <div className="card">
              <h2 style={{ fontSize: 19 }}>Recent blocks</h2>
              {history.length === 0 ? (
                <p className="small muted" style={{ marginBottom: 0 }}>
                  No sessions yet.
                </p>
              ) : (
                <div className="grid" style={{ gap: 8 }}>
                  {history.map((s) => (
                    <div key={s.id} className="list-row" style={{ background: 'var(--surface-2)' }}>
                      <div>
                        <div className="t" style={{ fontSize: 12.5 }}>
                          {new Date(s.startedAt).toLocaleString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </div>
                        <div className="s">{s.plannedMinutes} min</div>
                      </div>
                      <span
                        className={`status-pill ${s.completed ? 'mastered' : s.emergencyExit ? 'needs' : 'revised'}`}
                      >
                        {s.completed ? 'completed' : s.emergencyExit ? 'early exit' : 'interrupted'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </>
    );
  }

  // ------------------------------------------------------------------- done

  if (phase === 'done') {
    return (
      <>
        <div className="page-head">
          <div>
            <div className="eyebrow">{outcome === 'completed' ? 'Full block' : 'Logged'}</div>
            <h1>{outcome === 'completed' ? 'Block complete' : 'Block ended early'}</h1>
          </div>
          <button className="btn primary" onClick={() => setPhase('setup')}>
            Back to setup
          </button>
        </div>

        {outcome === 'emergency' && (
          <div className="alert warn" style={{ marginBottom: 14 }}>
            Emergency exit recorded. Two of these in a week flips the "repeated early exits" threat on the SWOT board.
          </div>
        )}

        <div className="card">
          <div className="card-title" style={{ marginBottom: 4 }}>
            Brain dump
          </div>
          <p className="small muted">Everything you parked during the block.</p>
          <textarea value={dump} onChange={(e) => setDump(e.target.value)} style={{ minHeight: 160 }} />
          <button className="btn ghost sm" style={{ marginTop: 8 }} onClick={() => setDump('')}>
            Clear
          </button>
        </div>
      </>
    );
  }

  // ----------------------------------------------------------------- active

  return (
    <div className="focus-stage">
      <div className="focus-top">
        <span className="focus-wordmark">LockIn</span>
        <span className="focus-pill">{focusTopic ?? 'Deep focus'}</span>
        <span className="focus-pill">
          {caps.processBlock ? 'Desktop mode: blocking active' : 'Browser mode: blocking needs the desktop app'}
        </span>
      </div>

      <div className="focus-main">
        <div className="focus-kicker">
          Deep focus · {duration} min block
        </div>
        <div className="focus-clock">{fmt(remaining)}</div>
        <div className="focus-track">
          <div style={{ width: `${progressPct}%` }} />
        </div>
        <div className="focus-caption">Ends at {endsAt}. No cancel button.</div>
      </div>

      <div className="focus-grid">
        <div className="dark-card">
          <div className="row between" style={{ marginBottom: 10 }}>
            <h2 style={{ margin: 0 }}>Brain dump</h2>
            <button className="btn sm dark-outline" onClick={noise.playing ? noise.stop : noise.start}>
              {noise.playing ? 'Stop noise' : 'Brown noise'}
            </button>
          </div>
          <textarea
            className="dark-input"
            value={dump}
            onChange={(e) => setDump(e.target.value)}
            placeholder="Check sign of torque in Q7 before moving on."
          />
        </div>

        <div className="dark-card">
          <h2>Threat log</h2>
          <p style={{ marginBottom: 14 }}>
            {history.filter((s) => s.emergencyExit).length} early exits this week. An emergency exit means a 5-minute
            wait, then typing your commitment phrase exactly. It is logged.
          </p>

          {report && <p className="tiny" style={{ color: '#9a958c' }}>{report.note}</p>}

          {exitArmedAt === null ? (
            <>
              <button className="btn dark-outline" onClick={() => setExitArmedAt(Date.now())}>
                Emergency exit
              </button>
              <div className="row wrap" style={{ gap: 6, marginTop: 14 }}>
                {targets.slice(0, 6).map((t) => (
                  <span key={t.id} className="focus-pill" style={{ padding: '4px 12px', fontSize: 11.5 }}>
                    {t.label}
                  </span>
                ))}
              </div>
            </>
          ) : (
            <>
              <p style={{ color: '#ffd489' }}>
                Emergency exit unlocks in <b className="mono">{fmt(exitRemaining)}</b>. Use the wait to check whether you
                actually need to leave.
              </p>
              {exitRemaining <= 0 ? (
                <>
                  <p className="tiny" style={{ color: '#9a958c' }}>
                    Type this exactly:
                  </p>
                  <div className="commit-phrase">{COMMITMENT_PHRASE}</div>
                  <textarea
                    className="dark-input"
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                    placeholder="Type the phrase above…"
                    style={{ marginTop: 8, minHeight: 90 }}
                  />
                  <button
                    className="btn dark-outline"
                    style={{ marginTop: 8, borderColor: '#5c2b2e', color: '#ff9db0' }}
                    disabled={normalise(typed) !== normalise(COMMITMENT_PHRASE)}
                    onClick={() => void completeEmergencyExit()}
                  >
                    End the block and log the exit
                  </button>
                </>
              ) : (
                <button className="btn dark-outline" disabled>
                  Wait {fmt(exitRemaining)} before this unlocks
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
