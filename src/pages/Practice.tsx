import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../context';
import { allNodes, allQuestions, gradeReview, lastAttempts, recordAttempt, swotSnapshot } from '../db/api';
import { ERROR_TAGS, type ErrorTag, type PracticeMode, type Question } from '../domain/types';
import { MODE_BLURB, MODE_LABEL, isCorrect, selectQuestions, timeLimitSeconds } from '../domain/practice';
import { MathText } from '../components/MathText';

type Phase = 'pick' | 'run' | 'summary';

interface Row {
  questionId: string;
  topicId: string;
  topicName: string;
  correct: boolean;
  seconds: number;
  errorTag: ErrorTag | null;
}

const MODES: PracticeMode[] = ['swot', 'speed', 'deep', 'errors'];

function fmt(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export default function Practice() {
  const { version, refresh, toast } = useApp();

  const [phase, setPhase] = useState<Phase>('pick');
  const [mode, setMode] = useState<PracticeMode>('swot');
  const [queue, setQueue] = useState<Question[]>([]);
  const [index, setIndex] = useState(0);
  const [chosen, setChosen] = useState('');
  const [guessed, setGuessed] = useState(false);
  const [result, setResult] = useState<{ correct: boolean; seconds: number } | null>(null);
  const [errorTag, setErrorTag] = useState<ErrorTag | null>(null);
  const [reveal, setReveal] = useState(0);
  const [rows, setRows] = useState<Row[]>([]);
  const [elapsed, setElapsed] = useState(0);
  const [confidence, setConfidence] = useState<Record<string, number>>({});
  const startRef = useRef<number>(Date.now());

  const bank = useMemo(() => {
    const questions = allQuestions();
    const nodes = allNodes();
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const swot = swotSnapshot();
    return {
      questions,
      byId,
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

  useEffect(() => {
    if (phase !== 'run' || result) return;
    const id = window.setInterval(() => setElapsed((Date.now() - startRef.current) / 1000), 250);
    return () => window.clearInterval(id);
  }, [phase, result, index]);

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
    setRows([]);
    setConfidence({});
    setChosen('');
    setGuessed(false);
    setResult(null);
    setErrorTag(null);
    setReveal(0);
    setElapsed(0);
    startRef.current = Date.now();
    setPhase('run');
  };

  const submit = useCallback(() => {
    if (!current) return;
    const correct = isCorrect(current, chosen);
    const seconds = (Date.now() - startRef.current) / 1000;
    setResult({ correct, seconds });
    setElapsed(seconds);
  }, [current, chosen]);

  const needsTag = result !== null && (!result.correct || guessed);

  const next = () => {
    if (!current || !result) return;
    if (needsTag && !errorTag) {
      toast('Tag the mistake first — it drives the SWOT weakness log.');
      return;
    }
    const tag = needsTag ? errorTag : null;
    recordAttempt({
      questionId: current.id,
      startedAt: new Date(Date.now() - result.seconds * 1000).toISOString(),
      endedAt: new Date().toISOString(),
      seconds: result.seconds,
      correct: result.correct,
      guessed,
      chosen,
      errorTag: tag,
      mode,
    });
    setRows((prev) => [
      ...prev,
      {
        questionId: current.id,
        topicId: current.topicId,
        topicName: bank.byId.get(current.topicId)?.name ?? current.topicId,
        correct: result.correct,
        seconds: result.seconds,
        errorTag: tag,
      },
    ]);

    if (index + 1 >= queue.length) {
      setPhase('summary');
      refresh();
      return;
    }
    setIndex(index + 1);
    setChosen('');
    setGuessed(false);
    setResult(null);
    setErrorTag(null);
    setReveal(0);
    setElapsed(0);
    startRef.current = Date.now();
  };

  const topicSummary = useMemo(() => {
    const map = new Map<string, { name: string; attempts: number; correct: number }>();
    for (const row of rows) {
      const entry = map.get(row.topicId) ?? { name: row.topicName, attempts: 0, correct: 0 };
      entry.attempts += 1;
      if (row.correct) entry.correct += 1;
      map.set(row.topicId, entry);
    }
    return [...map.entries()];
  }, [rows]);

  const saveConfidence = () => {
    for (const [topicId, agg] of topicSummary) {
      gradeReview(topicId, {
        correct: agg.correct / agg.attempts >= 0.5,
        confidence: confidence[topicId] ?? 3,
      });
    }
    refresh();
    toast(`Scheduled ${topicSummary.length} topics from this session.`);
    setPhase('pick');
  };

  // --------------------------------------------------------------- pick view

  if (phase === 'pick') {
    return (
      <>
        <div className="page-head">
          <div>
            <h1>Practice</h1>
            <p>
              Four ways in. Every question is timed — per-question time is what exposes a Time Pressure weakness, so the
              clock never hides.
            </p>
          </div>
          <span className="chip">{bank.questions.length} questions in the local bank</span>
        </div>

        <div className="grid cols-2">
          {MODES.map((m) => (
            <button key={m} className="mode-card" onClick={() => start(m)}>
              <div className="row between">
                <h3>{MODE_LABEL[m]}</h3>
                <span className="chip">{preview[m]} ready</span>
              </div>
              <p className="small muted" style={{ margin: 0 }}>
                {MODE_BLURB[m]}
              </p>
              {m === 'swot' && bank.weaknessTopicIds.length === 0 && (
                <p className="tiny dim" style={{ marginTop: 8, marginBottom: 0 }}>
                  No weaknesses flagged yet, so this set draws from the whole bank.
                </p>
              )}
            </button>
          ))}
        </div>

        <div className="alert info" style={{ marginTop: 16 }}>
          The bundled questions are original demo items written for this project — they are not real JEE papers. Import
          your own archive in <b>Settings → Import</b>; imported rows are badged as your source.
        </div>
      </>
    );
  }

  // ---------------------------------------------------------------- summary

  if (phase === 'summary') {
    const total = rows.length;
    const correct = rows.filter((r) => r.correct).length;
    const avg = total ? rows.reduce((s, r) => s + r.seconds, 0) / total : 0;
    const tagged = rows.filter((r) => r.errorTag).length;

    return (
      <>
        <div className="page-head">
          <div>
            <h1>Session summary</h1>
            <p>
              {MODE_LABEL[mode]} · {correct}/{total} correct
            </p>
          </div>
          <button className="btn" onClick={() => setPhase('pick')}>
            Back to modes
          </button>
        </div>

        <div className="grid cols-4" style={{ marginBottom: 16 }}>
          <div className="card tight">
            <div className="stat-label">Accuracy</div>
            <div className="stat-value">{total ? `${Math.round((correct / total) * 100)}%` : '—'}</div>
          </div>
          <div className="card tight">
            <div className="stat-label">Avg time</div>
            <div className="stat-value">{fmt(avg)}</div>
          </div>
          <div className="card tight">
            <div className="stat-label">Slowest</div>
            <div className="stat-value">{fmt(Math.max(0, ...rows.map((r) => r.seconds)))}</div>
          </div>
          <div className="card tight">
            <div className="stat-label">Mistakes tagged</div>
            <div className="stat-value">{tagged}</div>
          </div>
        </div>

        <div className="card">
          <h2>Update confidence</h2>
          <p className="small muted">
            This closes the loop: self-rated recall plus this session's accuracy sets the next review date for each
            topic.
          </p>
          <table>
            <thead>
              <tr>
                <th>Micro-topic</th>
                <th>Accuracy</th>
                <th>Confidence after this session</th>
              </tr>
            </thead>
            <tbody>
              {topicSummary.map(([topicId, agg]) => (
                <tr key={topicId}>
                  <td>{agg.name}</td>
                  <td className="mono small">
                    {agg.correct}/{agg.attempts}
                  </td>
                  <td>
                    <div className="confidence">
                      {[1, 2, 3, 4, 5].map((c) => (
                        <button
                          key={c}
                          className={`conf-dot${(confidence[topicId] ?? 3) >= c ? ' on' : ''}${c <= 2 ? ' low' : ''}`}
                          onClick={() => setConfidence({ ...confidence, [topicId]: c })}
                          aria-label={`Confidence ${c}`}
                        />
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="row" style={{ marginTop: 14 }}>
            <button className="btn primary" onClick={saveConfidence}>
              Save and schedule revisions
            </button>
            <button className="btn ghost" onClick={() => setPhase('pick')}>
              Skip
            </button>
          </div>
        </div>
      </>
    );
  }

  // --------------------------------------------------------------------- run

  if (!current) return null;

  const limit = timeLimitSeconds(mode, current.difficulty);
  const over = limit !== null && elapsed > limit;

  return (
    <>
      <div className="row between wrap" style={{ marginBottom: 12 }}>
        <div className="row wrap" style={{ gap: 8 }}>
          <span className="chip accent">{MODE_LABEL[mode]}</span>
          <span className="chip">
            {index + 1} / {queue.length}
          </span>
          <span className="chip">{current.subject}</span>
          <span className="chip">difficulty {current.difficulty}/5</span>
          {current.source === 'demo' && <span className="chip amber">demo question</span>}
          {current.exam !== 'demo' && (
            <span className="chip blue">
              {current.exam}
              {current.year ? ` ${current.year}` : ''}
            </span>
          )}
        </div>
        <span className={`timer-chip${over ? ' over' : limit !== null && elapsed > limit * 0.75 ? ' warn' : ''}`}>
          {limit !== null ? `${fmt(Math.max(0, limit - elapsed))} left` : fmt(elapsed)}
        </span>
      </div>

      <div className="progress-bar" style={{ marginBottom: 16 }}>
        <div style={{ width: `${((index + (result ? 1 : 0)) / queue.length) * 100}%` }} />
      </div>

      <div className="card">
        <div className="q-stem">
          <MathText text={current.stem} />
        </div>

        {current.qtype === 'single' || current.qtype === 'multi' ? (
          <div>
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
                  className={`option${cls}`}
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
                  <span className="option-key">{String.fromCharCode(65 + i)}</span>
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

        {!result && (
          <div className="row wrap" style={{ marginTop: 16, gap: 12 }}>
            <button className="btn primary" onClick={submit} disabled={chosen.trim() === ''}>
              Submit answer
            </button>
            <label className="row small muted" style={{ gap: 6, cursor: 'pointer' }}>
              <input type="checkbox" checked={guessed} onChange={(e) => setGuessed(e.target.checked)} />
              I guessed
            </label>
          </div>
        )}

        {result && (
          <>
            <div className={`alert ${result.correct ? 'info' : ''}`} style={{ marginTop: 16 }}>
              {result.correct ? 'Correct.' : 'Incorrect.'} Correct answer:{' '}
              <b>
                {current.qtype === 'single' || current.qtype === 'multi'
                  ? current.answer
                      .split(',')
                      .map((i) => String.fromCharCode(65 + Number(i.trim())))
                      .join(', ')
                  : current.answer}
              </b>{' '}
              · took {fmt(result.seconds)}
            </div>

            <div className="reveal">
              <p className="tiny dim" style={{ textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                Socratic solver — answers come in stages, not at once
              </p>
              {reveal === 0 && (
                <button className="btn sm" onClick={() => setReveal(1)}>
                  Level 1 — what concept is this?
                </button>
              )}
              {reveal >= 1 && (
                <p>
                  <b>Concept.</b> <MathText text={current.concept} />
                </p>
              )}
              {reveal === 1 && (
                <button className="btn sm" onClick={() => setReveal(2)}>
                  Level 2 — first step
                </button>
              )}
              {reveal >= 2 && (
                <p>
                  <b>Setup.</b> <MathText text={current.hint} />
                </p>
              )}
              {reveal === 2 && (
                <button className="btn sm" onClick={() => setReveal(3)}>
                  Level 3 — full solution
                </button>
              )}
              {reveal >= 3 && (
                <p>
                  <b>Solution.</b> <MathText text={current.solution} />
                </p>
              )}
            </div>

            {needsTag && (
              <div style={{ marginTop: 8 }}>
                <p className="small" style={{ color: 'var(--amber)' }}>
                  Mandatory: why did this go wrong? This feeds the SWOT weakness log.
                </p>
                <div className="tag-grid">
                  {ERROR_TAGS.map((tag) => (
                    <button
                      key={tag}
                      className={`tag-btn${errorTag === tag ? ' on' : ''}`}
                      onClick={() => setErrorTag(tag)}
                    >
                      {tag}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="row wrap" style={{ marginTop: 18, gap: 12 }}>
              <button className="btn primary" onClick={next} disabled={needsTag && !errorTag}>
                {index + 1 >= queue.length ? 'Finish session' : 'Next question'}
              </button>
              <span className="tiny dim">
                {mode === 'speed'
                  ? 'Speed drill: keep the pace, do not chase perfection.'
                  : 'Read the full solution before moving on.'}
              </span>
            </div>
          </>
        )}
      </div>
    </>
  );
}
