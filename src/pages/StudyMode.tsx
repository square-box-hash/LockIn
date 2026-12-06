import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../context';
import { allSessions, createSession, endSession } from '../db/api';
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

/** Looping brown noise, generated with WebAudio so the app stays asset-free. */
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
    const AudioCtor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = ctxRef.current ?? new AudioCtor();
    ctxRef.current = ctx;

    const seconds = 4;
    const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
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
    gain.gain.value = 0.35;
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
  const [duration, setDuration] = useState(45);
  const [targets, setTargets] = useState<BlockTarget[]>(DEFAULT_APP_TARGETS);
  const [whitelist, setWhitelist] = useState(DEFAULT_WHITELIST.join('\n'));
  const [report, setReport] = useState<BlockerReport | null>(null);
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [deadline, setDeadline] = useState<number>(0);
  const [remaining, setRemaining] = useState(0);
  const [exitArmedAt, setExitArmedAt] = useState<number | null>(null);
  const [exitRemaining, setExitRemaining] = useState(0);
  const [typed, setTyped] = useState('');
  const [dump, setDump] = useState(() => localStorage.getItem('lockin.braindump') ?? '');
  const [outcome, setOutcome] = useState<'completed' | 'emergency' | null>(null);
  const noise = useNoise();

  const caps = useMemo(() => blocker.capabilities(), [blocker]);
  const history = useMemo(() => allSessions().slice(0, 8), [version]);

  // Crash recovery: any session left open (tab closed, process killed) is closed
  // and the blocker is released before a new one can start.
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

  // Main countdown.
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

  // Emergency-exit countdown.
  useEffect(() => {
    if (exitArmedAt === null) return;
    const tick = () => setExitRemaining((exitArmedAt + EMERGENCY_WAIT_SECONDS * 1000 - Date.now()) / 1000);
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [exitArmedAt]);

  // Heartbeat + unload guard while Study Mode is live.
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

  // ------------------------------------------------------------------ setup

  if (phase === 'setup') {
    return (
      <>
        <div className="page-head">
          <div>
            <h1>Study Mode</h1>
            <p>
              A timer you cannot casually cancel. Once a block starts there is no "stop" button — only a five-minute
              waiting period and a typed commitment phrase, and every early exit is logged as a threat.
            </p>
          </div>
        </div>

        <div className="grid cols-2">
          <div className="card">
            <h2>Block setup</h2>
            <label className="field">
              <span>Length</span>
              <div className="row wrap" style={{ gap: 8 }}>
                {DURATIONS.map((d) => (
                  <button
                    key={d}
                    className={`btn sm${duration === d ? ' primary' : ''}`}
                    onClick={() => setDuration(d)}
                  >
                    {d} min
                  </button>
                ))}
              </div>
            </label>

            <label className="field">
              <span>Targets to block</span>
              <div className="grid" style={{ gap: 6 }}>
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
                      <span className="chip" style={{ marginLeft: 'auto' }}>
                        {target.kind}
                      </span>
                    </label>
                  );
                })}
              </div>
            </label>

            <label className="field">
              <span>Whitelisted hosts (one per line)</span>
              <textarea value={whitelist} onChange={(e) => setWhitelist(e.target.value)} style={{ minHeight: 80 }} />
            </label>

            <button className="btn primary block" onClick={() => void startSession()}>
              Start {duration}-minute block
            </button>
          </div>

          <div className="card">
            <h2>What this build can and cannot do</h2>
            <div className={`alert ${caps.processBlock ? 'info' : 'warn'}`} style={{ marginBottom: 12 }}>
              {describeCapabilities(caps)}
            </div>
            <table>
              <tbody>
                <tr>
                  <td>Kill blacklisted processes</td>
                  <td className="mono tiny">{caps.processBlock ? 'yes' : 'no — needs Tauri'}</td>
                </tr>
                <tr>
                  <td>Restrict network to a whitelist</td>
                  <td className="mono tiny">{caps.networkBlock ? 'yes' : 'no — needs Tauri'}</td>
                </tr>
                <tr>
                  <td>Restore hosts file after a crash</td>
                  <td className="mono tiny">{caps.crashRecovery ? 'yes' : 'n/a'}</td>
                </tr>
                <tr>
                  <td>Timer, commitment lock, threat log</td>
                  <td className="mono tiny">yes — enforced here</td>
                </tr>
              </tbody>
            </table>
            <p className="small muted" style={{ marginTop: 12 }}>
              A web page cannot kill Chrome or rewrite <code>/etc/hosts</code>, and pretending otherwise would be a lie.
              The Rust side of this contract is specified in <code>docs/tauri-roadmap.md</code>, including the watchdog
              that restores host state if the app dies mid-block.
            </p>

            <div className="divider" />
            <h3>Recent blocks</h3>
            {history.length === 0 ? (
              <p className="small dim">No sessions yet.</p>
            ) : (
              <table>
                <tbody>
                  {history.map((s) => (
                    <tr key={s.id}>
                      <td className="mono tiny">{new Date(s.startedAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                      <td className="small">{s.plannedMinutes} min</td>
                      <td>
                        <span className={`chip${s.completed ? ' accent' : s.emergencyExit ? ' red' : ' amber'}`}>
                          {s.completed ? 'completed' : s.emergencyExit ? 'early exit' : 'interrupted'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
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
            <h1>{outcome === 'completed' ? 'Block complete' : 'Block ended early'}</h1>
            <p>
              {outcome === 'completed'
                ? 'The block ran its full length. That is one more entry in your strengths column.'
                : 'Logged as an early exit in the Threats quadrant. No judgement — the data is the point.'}
            </p>
          </div>
          <button className="btn" onClick={() => setPhase('setup')}>
            Back to setup
          </button>
        </div>

        {outcome === 'emergency' && (
          <div className="alert" style={{ marginBottom: 14 }}>
            Emergency exit recorded. Two of these in a week flips the "repeated early exits" threat on the SWOT board.
          </div>
        )}

        {report && <div className="alert info" style={{ marginBottom: 14 }}>{report.note}</div>}

        <div className="card">
          <h2>Brain dump</h2>
          <p className="small muted">Everything you parked during the block. Clear it when it stops being useful.</p>
          <textarea value={dump} onChange={(e) => setDump(e.target.value)} style={{ minHeight: 160 }} />
          <button className="btn sm ghost" style={{ marginTop: 8 }} onClick={() => setDump('')}>
            Clear
          </button>
        </div>
      </>
    );
  }

  // ----------------------------------------------------------------- active

  return (
    <div className="focus-stage">
      <div className="row between">
        <span className="chip accent">Study Mode · locked</span>
        <span className="chip">{caps.processBlock ? 'OS blocking active' : 'in-app lockdown only'}</span>
      </div>

      <div style={{ textAlign: 'center', marginTop: 26 }}>
        <div className="focus-clock">{fmt(remaining)}</div>
        <div className="progress-bar" style={{ maxWidth: 520, margin: '18px auto 0' }}>
          <div style={{ width: `${progressPct}%` }} />
        </div>
        <p className="small dim" style={{ marginTop: 10 }}>
          {duration} minute block · started {new Date(deadline - duration * 60_000).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
        </p>
      </div>

      <div className="focus-grid">
        <div className="card">
          <div className="row between" style={{ marginBottom: 8 }}>
            <h3 style={{ margin: 0 }}>Brain dump</h3>
            <button className="btn sm ghost" onClick={noise.playing ? noise.stop : noise.start}>
              {noise.playing ? 'Stop noise' : 'Brown noise'}
            </button>
          </div>
          <p className="tiny dim">Anything that pulls at you goes here, not into a browser tab.</p>
          <textarea
            className="dump-area"
            value={dump}
            onChange={(e) => setDump(e.target.value)}
            placeholder="Thoughts, worries, things to look up later…"
          />
        </div>

        <div className="card">
          <h3>Block status</h3>
          <p className="small muted" style={{ marginBottom: 10 }}>
            {describeCapabilities(caps)}
          </p>
          <div className="row wrap" style={{ gap: 6, marginBottom: 12 }}>
            {targets.map((t) => (
              <span key={t.id} className="chip red">
                {t.label}
              </span>
            ))}
          </div>
          {report && <div className="lock-note">{report.note}</div>}

          <div className="divider" />

          {exitArmedAt === null ? (
            <>
              <button className="btn danger block" onClick={() => setExitArmedAt(Date.now())}>
                Request emergency exit
              </button>
              <p className="tiny dim" style={{ marginTop: 8, marginBottom: 0 }}>
                There is no cancel button. An emergency exit costs five minutes of waiting, then a typed commitment
                phrase, and lands in your threat log.
              </p>
            </>
          ) : (
            <>
              <p className="small" style={{ color: 'var(--amber)' }}>
                Emergency exit unlocks in <b className="mono">{fmt(exitRemaining)}</b>. Use the wait to check whether you
                actually need to leave.
              </p>
              {exitRemaining <= 0 ? (
                <>
                  <p className="tiny dim">Type this exactly:</p>
                  <div className="commit-phrase">{COMMITMENT_PHRASE}</div>
                  <textarea
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                    placeholder="Type the phrase above…"
                    style={{ marginTop: 8, minHeight: 90 }}
                  />
                  <button
                    className="btn danger block"
                    style={{ marginTop: 8 }}
                    disabled={normalise(typed) !== normalise(COMMITMENT_PHRASE)}
                    onClick={() => void completeEmergencyExit()}
                  >
                    End the block and log the exit
                  </button>
                </>
              ) : (
                <button className="btn ghost block" disabled>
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
