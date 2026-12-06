import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../context';
import { NAV } from '../nav';
import { Icon } from '../components/Icons';
import { allNodes, allQuestions, gradeReview, lastAttempts, recordAttempt, swotSnapshot } from '../db/api';
import { ERROR_TAGS, type ErrorTag, type PracticeMode, type Question } from '../domain/types';
import { MODE_BLURB, MODE_LABEL, isCorrect, selectQuestions } from '../domain/practice';
import { MathText } from '../components/MathText';

type Phase = 'pick' | 'run' | 'summary';

interface Answered {
  chosen: string;
  correct: boolean;
  seconds: number;
  tag: ErrorTag | null;
  marked: boolean;
}

const MODES: PracticeMode[] = ['swot', 'speed', 'deep', 'errors'];
const SUBJECTS = ['Physics', 'Chemistry', 'Mathematics'] as const;
const SECONDS_PER_QUESTION = 180;

function fmt(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(sec).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export default function Practice() {
  const { version, refresh, toast, navigate } = useApp();

  const [phase, setPhase] = useState<Phase>('pick');
  const [mode, setMode] = useState<PracticeMode>('swot');
  const [queue, setQueue] = useState<Question[]>([]);
  const [index, setIndex] = useState(0);
  const [chosen, setChosen] = useState('');
  const [guessed, setGuessed] = useState(false);
  const [result, setResult] = useState<{ correct: boolean; seconds: number } | null>(null);
  const [errorTag, setErrorTag] = useState<ErrorTag | null>(null);
  const [reveal, setReveal] = useState(0);
  const [answers, setAnswers] = useState<Record<string, Answered>>({});
  const [visited, setVisited] = useState<Set<string>>(new Set());
  const [confidence, setConfidence] = useState<Record<string, number>>({});
  const [questionElapsed, setQuestionElapsed] = useState(0);
  const [sessionElapsed, setSessionElapsed] = useState(0);
  const [drawer, setDrawer] = useState(false);
  const questionStart = useRef(Date.now());
  const sessionStart = useRef(Date.now());

  const bank = useMemo(() => {
    const questions = allQuestions();
    const nodes = allNodes();
    const swot = swotSnapshot();
    return {
      questions,
      byId: new Map(nodes.map((n) => [n.id, n])),
      weaknessTopicIds: swot.items.filter((i) => i.quadrant === 'weaknesses' && i.nodeId).map((i) => i.nodeId!),
      lastAttemptByQuestion: lastAttempts(),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  const ctx = useMemo(
    () => ({
      questions: bank.questions,
      weaknessTopicIds: bank.weaknessTopicIds,
      lastAttemptByQuestion: bank.lastAttemptByQuestion,
      now: new Date(),
    }),
    [bank],
  );

  const preview = useMemo(
    () => Object.fromEntries(MODES.map((m) => [m, selectQuestions(m, ctx).length])) as Record<PracticeMode, number>,
    [ctx],
  );

  const current = queue[index];
  const budget = queue.length * SECONDS_PER_QUESTION;

  // clocks
  useEffect(() => {
    if (phase !== 'run') return;
    const id = window.setInterval(() => {
      setQuestionElapsed((Date.now() - questionStart.current) / 1000);
      setSessionElapsed((Date.now() - sessionStart.current) / 1000);
    }, 250);
    return () => window.clearInterval(id);
  }, [phase, index]);

  useEffect(() => {
    if (phase !== 'run' || !current) return;
    setVisited((prev) => (prev.has(current.id) ? prev : new Set(prev).add(current.id)));
  }, [phase, current]);

  const start = (selected: PracticeMode) => {
    const picked = selectQuestions(selected, ctx);
    if (picked.length === 0) {
      toast(
        selected === 'errors'
          ? 'Nothing in the error queue yet — a missed question returns after 7 days.'
          : 'No questions available. Import a PYQ set from Settings.',
      );
      return;
    }
    setMode(selected);
    setQueue(picked);
    setIndex(0);
    setAnswers({});
    setVisited(new Set());
    setConfidence({});
    setChosen('');
    setGuessed(false);
    setResult(null);
    setErrorTag(null);
    setReveal(0);
    setQuestionElapsed(0);
    setSessionElapsed(0);
    questionStart.current = Date.now();
    sessionStart.current = Date.now();
    setPhase('run');
  };

  const goTo = (next: number) => {
    if (next < 0 || next >= queue.length) return;
    const q = queue[next];
    const existing = answers[q.id];
    setIndex(next);
    setChosen(existing?.chosen ?? '');
    setResult(existing ? { correct: existing.correct, seconds: existing.seconds } : null);
    setErrorTag(existing?.tag ?? null);
    setGuessed(false);
    setReveal(0);
    setQuestionElapsed(0);
    questionStart.current = Date.now();
  };

  const needsTag = result !== null && (!result.correct || guessed);

  const saveAndNext = (mark = false) => {
    if (!current) return;
    if (result === null) {
      // no answer yet: just move on
      goTo(index + 1);
      return;
    }
    if (needsTag && !errorTag) {
      toast('Tag the mistake first — it drives the SWOT weakness log.');
      return;
    }
    if (!answers[current.id]) {
      recordAttempt({
        questionId: current.id,
        startedAt: new Date(Date.now() - result.seconds * 1000).toISOString(),
        endedAt: new Date().toISOString(),
        seconds: result.seconds,
        correct: result.correct,
        guessed,
        chosen,
        errorTag: needsTag ? errorTag : null,
        mode,
      });
    }
    setAnswers((prev) => ({
      ...prev,
      [current.id]: {
        chosen,
        correct: result.correct,
        seconds: result.seconds,
        tag: needsTag ? errorTag : null,
        marked: mark || prev[current.id]?.marked || false,
      },
    }));
    refresh();
    goTo(index + 1);
  };

  const submitAnswer = useCallback(() => {
    if (!current) return;
    const correct = isCorrect(current, chosen);
    const seconds = (Date.now() - questionStart.current) / 1000;
    setResult({ correct, seconds });
    setQuestionElapsed(seconds);
  }, [current, chosen]);

  // keyboard: A-D choose, Enter save & next, H hint
  useEffect(() => {
    if (phase !== 'run' || !current) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;
      const key = e.key.toLowerCase();
      if (['a', 'b', 'c', 'd'].includes(key) && result === null) {
        const i = key.charCodeAt(0) - 97;
        if (current.options[i] !== undefined) setChosen(String(i));
      } else if (e.key === 'Enter' && result !== null) {
        saveAndNext();
      } else if (key === 'h' && reveal < 3) {
        setReveal((r) => Math.min(3, r + 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const topicSummary = useMemo(() => {
    const map = new Map<string, { name: string; attempts: number; correct: number }>();
    for (const [qid, a] of Object.entries(answers)) {
      const q = bank.questions.find((x) => x.id === qid);
      if (!q) continue;
      const entry = map.get(q.topicId) ?? { name: bank.byId.get(q.topicId)?.name ?? q.topicId, attempts: 0, correct: 0 };
      entry.attempts += 1;
      if (a.correct) entry.correct += 1;
      map.set(q.topicId, entry);
    }
    return [...map.entries()];
  }, [answers, bank]);

  const saveConfidence = () => {
    for (const [topicId, agg] of topicSummary) {
      gradeReview(topicId, { correct: agg.correct / agg.attempts >= 0.5, confidence: confidence[topicId] ?? 3 });
    }
    refresh();
    toast(`Scheduled ${topicSummary.length} topics from this session.`);
    setPhase('pick');
  };

  const answeredCount = Object.keys(answers).length;
  const markedCount = Object.values(answers).filter((a) => a.marked).length;
  const unvisitedCount = queue.length - visited.size;

  const drawerPanel = drawer && (
    <div
      style={{
        position: 'fixed',
        top: 70,
        left: 16,
        zIndex: 90,
        background: 'var(--surface)',
        borderRadius: 'var(--r-lg)',
        padding: 12,
        boxShadow: '0 20px 50px -20px rgba(21,21,21,.4)',
        width: 220,
      }}
    >
      {NAV.map((item) => (
        <button key={item.id} className="nav-item" onClick={() => { setDrawer(false); navigate(item.id); }}>
          <Icon name={item.icon} />
          <span>{item.label}</span>
        </button>
      ))}
      <button className="nav-item" onClick={() => { setDrawer(false); navigate('settings'); }}>
        <Icon name="settings" />
        <span>Settings</span>
      </button>
    </div>
  );

  // ------------------------------------------------------------------- pick

  if (phase === 'pick') {
    return (
      <>
        {drawerPanel}
        <div className="cbt-bar">
          <button className="btn ghost" onClick={() => setDrawer((d) => !d)} aria-label="Menu">
            <Icon name="menu" size={20} />
          </button>
          <span className="title">JEE Main · Practice</span>
          <span className="chip grey" style={{ marginLeft: 'auto' }}>
            {bank.questions.length} questions in the local bank
          </span>
        </div>

        <div className="practice-layout">
          <div className="card">
            <h2 style={{ marginBottom: 4 }}>Choose a set</h2>
            <p className="small muted" style={{ marginBottom: 16 }}>
              Every question is timed. Per-question time is what exposes a Time Pressure weakness, so the clock never
              hides.
            </p>
            <div className="grid" style={{ gap: 10 }}>
              {MODES.map((m) => (
                <button
                  key={m}
                  className="list-row"
                  style={{ background: 'var(--surface-2)', border: 0, cursor: 'pointer', textAlign: 'left', width: '100%' }}
                  onClick={() => start(m)}
                >
                  <div>
                    <div className="t">{MODE_LABEL[m]}</div>
                    <div className="s">{MODE_BLURB[m]}</div>
                  </div>
                  <span className="chip white">{preview[m]} ready</span>
                </button>
              ))}
            </div>

            <div className="alert warn" style={{ marginTop: 16 }}>
              The bundled questions are original demo items written for this project — not real JEE papers. Import your
              own archive in <b>Settings → Import</b>.
            </div>
          </div>

          <div className="rail">
            <div className="student-chip">
              <div className="avatar">G</div>
              <div>
                <div style={{ fontWeight: 700, fontSize: 13.5 }}>Gourav</div>
                <div className="tiny dim">Practice bank · {bank.questions.length} questions</div>
              </div>
            </div>
            <div className="small" style={{ fontWeight: 650, marginBottom: 8 }}>
              Weaknesses flagged
            </div>
            <p className="small muted">
              {bank.weaknessTopicIds.length === 0
                ? 'None yet. The SWOT set will draw from the whole bank until a few attempts are logged.'
                : `${bank.weaknessTopicIds.length} micro-topics currently pull the SWOT targeted set.`}
            </p>
          </div>
        </div>
      </>
    );
  }

  // ---------------------------------------------------------------- summary

  if (phase === 'summary') {
    const total = Object.keys(answers).length;
    const correct = Object.values(answers).filter((a) => a.correct).length;
    const tagged = Object.values(answers).filter((a) => a.tag).length;

    return (
      <>
        <div className="cbt-bar">
          <span className="title">JEE Main · Practice</span>
          <span className="chip lime" style={{ marginLeft: 'auto' }}>
            Submitted
          </span>
        </div>

        <div className="practice-layout">
          <div className="card">
            <h2>Session summary</h2>
            <p className="small muted">
              {MODE_LABEL[mode]} · {correct}/{total} correct · {tagged} mistakes tagged
            </p>

            <div className="grid cols-3" style={{ margin: '16px 0' }}>
              <div className="card tight" style={{ background: 'var(--lime-soft)', boxShadow: 'none' }}>
                <div className="tiny" style={{ color: 'var(--lime-ink)', fontWeight: 650 }}>Accuracy</div>
                <div style={{ fontSize: 30, fontWeight: 800, letterSpacing: '-0.04em' }}>
                  {total ? Math.round((correct / total) * 100) : 0}%
                </div>
              </div>
              <div className="card tight" style={{ background: 'var(--surface-2)', boxShadow: 'none' }}>
                <div className="tiny dim" style={{ fontWeight: 650 }}>Answered</div>
                <div style={{ fontSize: 30, fontWeight: 800, letterSpacing: '-0.04em' }}>{total}</div>
              </div>
              <div className="card tight" style={{ background: 'var(--surface-2)', boxShadow: 'none' }}>
                <div className="tiny dim" style={{ fontWeight: 650 }}>Time</div>
                <div style={{ fontSize: 30, fontWeight: 800, letterSpacing: '-0.04em' }}>{fmt(sessionElapsed)}</div>
              </div>
            </div>

            <h3 style={{ marginTop: 18 }}>Update confidence</h3>
            <p className="small muted">
              Self-rated recall plus this session's accuracy sets the next review date for each topic.
            </p>
            <div className="grid" style={{ gap: 8 }}>
              {topicSummary.map(([topicId, agg]) => (
                <div key={topicId} className="list-row" style={{ background: 'var(--surface-2)' }}>
                  <div>
                    <div className="t">{agg.name}</div>
                    <div className="s">
                      {agg.correct}/{agg.attempts} correct
                    </div>
                  </div>
                  <div className="dots">
                    {[1, 2, 3, 4, 5].map((c) => (
                      <button
                        key={c}
                        className={`dot${(confidence[topicId] ?? 3) >= c ? ' on' : ''}`}
                        onClick={() => setConfidence({ ...confidence, [topicId]: c })}
                        aria-label={`Confidence ${c}`}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <div className="row" style={{ marginTop: 18, gap: 10 }}>
              <button className="btn primary" onClick={saveConfidence}>
                Save and schedule revisions
              </button>
              <button className="btn outline" onClick={() => setPhase('pick')}>
                Back to sets
              </button>
            </div>
          </div>

          <div className="rail">
            <div className="student-chip">
              <div className="avatar">G</div>
              <div>
                <div style={{ fontWeight: 700, fontSize: 13.5 }}>Gourav</div>
                <div className="tiny dim">{MODE_LABEL[mode]}</div>
              </div>
            </div>
            <div className="legend-row">
              <span className="legend-box answered">{correct}</span> Correct
            </div>
            <div className="legend-row">
              <span className="legend-box unanswered">{total - correct}</span> Wrong
            </div>
            <div className="legend-row">
              <span className="legend-box marked">{tagged}</span> Mistakes tagged
            </div>
          </div>
        </div>
      </>
    );
  }

  // -------------------------------------------------------------------- run

  if (!current) return null;

  const subjectTabs = SUBJECTS;
  const limitSeconds = mode === 'speed' ? 120 + (current.difficulty - 1) * 30 : null;
  const overLimit = limitSeconds !== null && questionElapsed > limitSeconds;
  const answerState = answers[current.id];

  return (
    <>
      {drawerPanel}
      <div className="cbt-bar">
        <button className="btn ghost" onClick={() => setDrawer((d) => !d)} aria-label="Menu">
          <Icon name="menu" size={20} />
        </button>
        <span className="title">JEE Main · Practice paper</span>
        <div className="cbt-tabs">
          {subjectTabs.map((s) => (
            <button key={s} className={`cbt-tab${current.subject === s ? ' active' : ''}`}>
              {s}
            </button>
          ))}
        </div>
        <div className="time-box">
          Time left
          <b style={{ color: sessionElapsed > budget * 0.9 ? 'var(--red)' : undefined }}>
            {fmt(Math.max(0, budget - sessionElapsed))}
          </b>
        </div>
      </div>

      <div className="practice-layout">
        <div className="card">
          <div className="q-head">
            <div>
              <div className="q-num">Question {index + 1}</div>
              <div className="q-meta">
                {current.qtype === 'multi'
                  ? 'Multiple correct'
                  : current.qtype === 'integer'
                    ? 'Integer type'
                    : current.qtype === 'subjective'
                      ? 'Subjective'
                      : 'Single correct'}{' '}
                · +4 / −1 · {current.source === 'demo' ? 'Demo question' : `${current.exam} ${current.year ?? ''}`}
              </div>
            </div>
            <div className="row" style={{ gap: 14 }}>
              <div style={{ textAlign: 'right' }}>
                <div className="tiny dim">On this question</div>
                <div
                  className="mono"
                  style={{ fontSize: 20, fontWeight: 700, color: overLimit ? 'var(--red)' : 'var(--ink)' }}
                >
                  {fmt(questionElapsed)}
                </div>
              </div>
              <div
                style={{
                  width: 46,
                  height: 46,
                  borderRadius: 999,
                  border: '1.5px solid var(--line)',
                  display: 'grid',
                  placeItems: 'center',
                  background: reveal > 0 ? 'var(--lime)' : 'var(--surface)',
                  color: reveal > 0 ? 'var(--lime-ink)' : 'var(--faint)',
                }}
                title={reveal > 0 ? 'Hint unlocked' : 'Hint available'}
              >
                <Icon name="bulb" size={20} />
              </div>
            </div>
          </div>

          <div className="q-stem">
            <MathText text={current.stem} />
          </div>

          {current.qtype === 'single' || current.qtype === 'multi' ? (
            <div className="option-grid">
              {current.options.map((option, i) => {
                const selected =
                  current.qtype === 'multi'
                    ? chosen.split(',').filter(Boolean).map(Number).includes(i)
                    : chosen === String(i);
                const isAnswer = current.answer.split(',').map((s) => s.trim()).includes(String(i));
                const cls = result
                  ? isAnswer
                    ? ' correct'
                    : selected
                      ? ' wrong'
                      : ''
                  : selected
                    ? ' selected'
                    : '';
                return (
                  <button
                    key={i}
                    className={`option-card${cls}`}
                    disabled={result !== null}
                    onClick={() => {
                      if (current.qtype === 'multi') {
                        const set = new Set(chosen.split(',').filter(Boolean));
                        const key = String(i);
                        if (set.has(key)) set.delete(key);
                        else set.add(key);
                        setChosen([...set].sort().join(','));
                      } else {
                        setChosen(String(i));
                      }
                    }}
                  >
                    <span className="radio" />
                    <span className="key">{String.fromCharCode(65 + i)}</span>
                    <span style={{ flex: 1 }}>
                      <MathText text={option} />
                    </span>
                  </button>
                );
              })}
            </div>
          ) : current.qtype === 'integer' ? (
            <input
              type="text"
              inputMode="decimal"
              placeholder="Enter the numeric answer"
              value={chosen}
              disabled={result !== null}
              onChange={(e) => setChosen(e.target.value)}
              style={{ maxWidth: 280 }}
            />
          ) : (
            <textarea
              placeholder="Write your solution, then compare with the worked solution."
              value={chosen}
              disabled={result !== null}
              onChange={(e) => setChosen(e.target.value)}
            />
          )}

          {result && (
            <div
              className="alert"
              style={{
                marginTop: 14,
                background: result.correct ? 'var(--lime-soft)' : '#fbf0f0',
                color: result.correct ? 'var(--lime-ink)' : '#8f1d1d',
              }}
            >
              {result.correct ? 'Correct.' : 'Incorrect.'} Answer:{' '}
              <b>
                {current.qtype === 'single' || current.qtype === 'multi'
                  ? current.answer
                      .split(',')
                      .map((i) => String.fromCharCode(65 + Number(i.trim())))
                      .join(', ')
                  : current.answer}
              </b>{' '}
              · {fmt(result.seconds)}
            </div>
          )}

          {needsTag && (
            <div className="hint-panel" style={{ background: 'var(--peach)' }}>
              <div className="hint-title" style={{ color: 'var(--peach-ink)' }}>
                Mandatory: why did this go wrong?
              </div>
              <div className="row wrap" style={{ gap: 8, marginTop: 8 }}>
                {ERROR_TAGS.map((tag) => (
                  <button
                    key={tag}
                    className={`chip${errorTag === tag ? '' : ' white'}`}
                    style={{
                      background: errorTag === tag ? 'var(--peach-ink)' : '#fff',
                      color: errorTag === tag ? '#fff' : 'var(--peach-ink)',
                      border: 0,
                      cursor: 'pointer',
                      padding: '8px 14px',
                    }}
                    onClick={() => setErrorTag(tag)}
                  >
                    {tag}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="hint-panel">
            <div className="hint-head">
              <span className="hint-title">Hint {Math.min(reveal, 3)} of 3</span>
              <span className="hint-note">Hints are logged and change your review schedule</span>
            </div>
            <div className="hint-body">
              {reveal === 0 && <span className="muted">Ask for the first nudge when you are stuck — it names the concept, not the answer.</span>}
              {reveal === 1 && <MathText text={current.concept} />}
              {reveal === 2 && <MathText text={current.hint} />}
              {reveal >= 3 && <MathText text={current.solution} />}
            </div>
            <div className="hint-actions">
              <button
                className="btn sm"
                disabled={reveal >= 3}
                onClick={() => setReveal((r) => Math.min(3, r + 1))}
              >
                {reveal === 0 ? 'Show first hint' : reveal >= 3 ? 'All hints shown' : 'Show next hint'}
              </button>
              <span className="locked-note">
                {reveal < 1 && '2 · 3 locked'}
                {reveal === 1 && '2 · 3 locked'}
                {reveal === 2 && '3 · full solution locked'}
                {reveal >= 3 && 'Everything unlocked'}
              </span>
            </div>
          </div>

          <div className="q-footer">
            <button className="btn violet sm" onClick={() => saveAndNext(true)}>
              Mark for Review &amp; Next
            </button>
            <button className="btn outline sm" onClick={() => { setChosen(''); setResult(null); setReveal(0); questionStart.current = Date.now(); }}>
              Clear Response
            </button>
            <div className="spacer" />
            <button className="btn outline sm" onClick={() => goTo(index - 1)} disabled={index === 0}>
              Back
            </button>
            {result === null ? (
              <button className="btn primary sm" onClick={submitAnswer} disabled={chosen.trim() === ''}>
                Save answer
              </button>
            ) : (
              <button className="btn primary sm" onClick={() => saveAndNext()} disabled={needsTag && !errorTag}>
                {index + 1 >= queue.length ? 'Finish' : 'Save & Next'}
              </button>
            )}
          </div>

          <div className="keys-hint">
            Keys: <kbd>A</kbd>–<kbd>D</kbd> choose · <kbd>Enter</kbd> Save &amp; Next · <kbd>H</kbd> hint
          </div>
        </div>

        <div className="rail">
          <div className="student-chip">
            <div className="avatar">G</div>
            <div>
              <div style={{ fontWeight: 700, fontSize: 13.5 }}>Gourav</div>
              <div className="tiny dim">
                {current.subject} · {queue.length} questions
              </div>
            </div>
          </div>

          <div className="legend-row">
            <span className="legend-box answered">{answeredCount}</span> Answered
          </div>
          <div className="legend-row">
            <span className="legend-box unanswered">{Math.max(0, visited.size - answeredCount)}</span> Not answered
          </div>
          <div className="legend-row">
            <span className="legend-box">{unvisitedCount}</span> Not visited
          </div>
          <div className="legend-row">
            <span className="legend-box marked">{markedCount}</span> For review
          </div>

          <div className="divider" />

          <div className="small" style={{ fontWeight: 700, marginBottom: 8 }}>
            Choose a question
          </div>
          <div className="palette">
            {queue.map((q, i) => {
              const a = answers[q.id];
              const classes = ['palette-btn'];
              if (a) classes.push(a.marked ? 'marked' : 'answered');
              if (i === index) classes.push('current');
              return (
                <button key={q.id} className={classes.join(' ')} onClick={() => goTo(i)}>
                  {i + 1}
                </button>
              );
            })}
          </div>

          <button className="btn outline block" onClick={() => { setPhase('summary'); refresh(); }}>
            Submit
          </button>
          {answerState && (
            <p className="tiny dim" style={{ marginTop: 10, marginBottom: 0, textAlign: 'center' }}>
              {answerState.correct ? 'Answered correctly' : 'Answered incorrectly'}
            </p>
          )}
        </div>
      </div>
    </>
  );
}
